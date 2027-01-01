/**
 * Character builder (CharacterBuilder.tsx, characterBuilder.ts). Six steps: backgrounds, combat, stats, story,
 * starting gear and a recap. The CrawlSpace rules build the sheet; the backup importer turns it into a crawler.
 *
 * Three columns: every choice on the left, the current choice's options in the middle, and the details of the picked
 * one on the right. Pages can be filled in any order (rules/builder-pages.ts says what each still needs).
 *
 * CrawlSpace's server rolls and logs builder stats. Here every stat roll is a Foundry roll posted to chat, and
 * a player's finished crawler is created by the active GM's client, which checks the choices again and checks
 * each rolled stat against that player's latest roll message for it.
 *
 * It also opens on a crawler that already exists (rules/builder-edit.ts reads its choices back and works out what a
 * change does to the sheet). Its owner's own client saves that. Race and class are picked here from floor 3.
 */
import { consumableData } from '../actors/loot-consumable'
import { isManaPotionName } from '../rules/mana-restore'
import { buildCrawler, builderBackgroundOptions, builderCombatOptions, builderEntryKey, newBuilderDraft, randomBuilderDraft, randomCrawlerNumber, type BuilderCatalogEntry } from '../crawlspace-shared/shared/characterBuilder'
import { bookStories, builderStages, builderStoryKeys, type BuilderStage } from '../crawlspace-shared/shared/characterBuilderCatalog'
import { attributes } from '../crawlspace-shared/shared/characterSheetModel'
import type { BuilderCombat } from '../crawlspace-shared/shared/characterBuilderCatalog'
import { getAttributeModifier, normalizeSkillName } from '../crawlspace-shared/shared/characterSheetRules'
import { crawlerEvade } from '../crawlspace-shared/shared/crawlerEvade'
import { databaseRows, packSource } from '../loot/database'
import { withoutGrantedSkills } from '../actors/granted-skills'
import { PHYSICAL_TYPES } from '../actors/item-value'
import { characterToActor, toHtml } from '../import/convert'
import { fillDamageData, findCompendiumEntry } from '../import/fill-damage'
import { STAT_KEYS } from '../config'
import { readChoice, readPickOne } from '../effects/benefit-rules'
import { builtInBuilderHomebrew, foundryCombatRow, useChosenItem } from '../rules/builder-combat'
import { editIssue, freshDraft, linkNames, planChanges, pointsLeft, readCrawler, STAGE_RANKS, type Changes, type CrawlerRead, type SkillChange } from '../rules/builder-edit'
import { assignStat, baseAttackOf, cleanCustom, cleanExtras, customIssue, customRows, isStage, MAX_EXTRAS, PAGES, pageIssue, type Draft, type Issue } from '../rules/builder-pages'
import { stripRankUpgradeText } from '../rules/rank-upgrade-text'
import { builderHomebrewOn } from '../settings/homebrew'
import { canAssignStats } from '../rules/upkeep'
import { gmTool, registerGmTool } from '../socket'
import { applyBuildItem, benefitOf, chooseBenefits, type BenefitPicks } from './build-drop'
import { buildEntries, type BuildEntry } from './build-picker'

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api

export type { Draft }

const STEPS = ['Background', 'Combat', 'Stats', 'Story', 'Gear', 'Floor3', 'Recap']
type BuildKind = 'race' | 'class'
const isBuild = (page: string): page is BuildKind => page === 'race' || page === 'class'
/** Crawlers pick a race and class when they reach this floor. */
const BUILD_FLOOR = 3
const STORY_LABELS: Record<string, string> = { pastTrauma: 'PastTrauma', looseEnds: 'LooseEnd', regrets: 'Regret' }
const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Builder.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Builder.${key}`))
const issueText = (issue: Issue) => ('text' in issue ? issue.text : t(issue.key, issue.data ?? {}))
const enrich = (html: string, relativeTo?: any): Promise<string> => foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? '', { relativeTo, secrets: false })
const pick = <T>(options: T[]) => options[Math.floor(Math.random() * options.length)]

/**
 * Builder rows: every compendium and world record, typed as the CrawlSpace catalog, plus skills and spells made in
 * Foundry without a record (by hand or with the Skill Creator), so attack ones can be Starting Combat choices.
 * World items come before compendium ones with the same name.
 */
const catalogRows = async () => {
  const all: any[] = await databaseRows()
  // A world item renamed from a game record (a GM's "Earth Bending" made from Dirt Clod) is made in this game.
  const gameNames = new Set(all.filter((row) => row.source === 'game' && !String(row.uuid).startsWith('Item.')).map((row) => `${row.content_type}:${row.name.trim().toLowerCase()}`))
  const rows: any[] = all
    .filter((row) => builderHomebrewOn() || !builtInBuilderHomebrew(row))
    .map((row) => (row.source === 'game' && String(row.uuid).startsWith('Item.') && !gameNames.has(`${row.content_type}:${row.name.trim().toLowerCase()}`) ? { ...row, source: 'world' } : row))
  const seen = new Set(rows.map((row) => `${row.content_type}:${row.name.toLowerCase()}`))
  const add = (item: any, uuid: string) => {
    const row = foundryCombatRow(item, uuid)
    const key = row && `${row.content_type}:${row.name.toLowerCase()}`
    if (!row || !key || seen.has(key)) return
    seen.add(key)
    rows.push(row)
  }
  for (const item of game.items) add(item, item.uuid)
  // Only the GM's own compendiums: the game content's packs (pet and mob skills) aren't made in this game.
  for (const pack of game.packs.filter((pack: any) => pack.documentName === 'Item' && packSource(pack) === 'world')) {
    const index = await pack.getIndex({ fields: ['type', 'flags.crawlspace', 'system.isAttack', 'system.isUnarmed', 'system.checkType', 'system.stat', 'system.damage', 'system.healing', 'system.mana', 'system.range'] })
    for (const entry of index) add(entry, entry.uuid ?? `Compendium.${pack.collection}.Item.${entry._id}`)
  }
  return rows as BuilderCatalogEntry[]
}

/** Roll the given stats (1d6, rerolling 1s) as one chat message; returns its id and the new values. */
async function rollStats(indexes: number[], name: string) {
  const rolls = await Promise.all(indexes.map(() => new Roll('1d6rr1').evaluate()))
  const values = Object.fromEntries(indexes.map((index, at) => [index, String(rolls[at].total)]))
  const lines = indexes.map((index, at) => `<li><strong>${attributes[index].code}</strong> ${rolls[at].total}</li>`).join('')
  const message = await ChatMessage.create({
    speaker: { alias: name || game.user.name },
    content: `<div class="crawl-card builder-roll"><h4 class="card-title"><i class="fa-solid fa-dice"></i> ${t('StatRoll', { name: foundry.utils.escapeHTML(name || game.user.name) })}</h4><ul>${lines}</ul></div>`,
    rolls,
    flags: { crawlspace: { builderStats: values } },
  })
  return { id: message?.id ?? '', values }
}

/** Every rolled stat must equal that user's roll message for it. */
function checkRolls(draft: Draft, user: any) {
  if (draft.statMode !== 'roll') return
  draft.stats.forEach((value, index) => {
    const message = game.messages.get(draft.rollMessages?.[index] ?? '')
    const rolled = message?.flags?.crawlspace?.builderStats?.[index]
    if (!message || message.author?.id !== user.id || rolled !== value) throw new Error(t('RollMismatch', { stat: attributes[index].code }))
  })
}

const RANGED = /\b(bow|crossbow|handgun|shotgun|slingshot|pistol|gun|catapult)\b/i
const THROWN = /\b(javelin|shuriken|throwing)\b/i

/**
 * The starting weapon (book weapons arrive as plain gear) becomes a weapon: equipped and linked to its skill, so it
 * shows on the Attacks table straight away.
 */
export function armStartingWeapon(items: any[], combat: { name: string; skill: string; kind: string } | undefined) {
  if (combat?.kind !== 'weapon') return
  const item = items.find((entry) => entry.name === combat.name && ['weapon', 'loot'].includes(entry.type))
  if (!item) return
  const system = item.system ?? {}
  if (item.type !== 'weapon') {
    item.type = 'weapon'
    item.img = item.img && !/\/(bag|loot|chest)/i.test(item.img) ? item.img : 'icons/svg/sword.svg'
    item.system = {
      description: system.description ?? '',
      notes: system.notes ?? '',
      quantity: 1,
      tags: system.tags ?? [],
      weaponType: RANGED.test(combat.name) ? 'ranged' : THROWN.test(combat.name) ? 'thrown' : 'melee',
      skill: combat.skill,
      equipped: true,
    }
    return
  }
  item.system = { ...system, equipped: true, skill: system.skill || combat.skill }
}

/** Whether this user may open an item: anything else is offered by name only. */
const mayView = (doc: any, user: any = game.user) => !!doc && (user.isGM || doc.testUserPermission(user, 'OBSERVER'))

type ItemEntry = { uuid: string; name: string; type: string; img: string; skill: string; source: string }
/** Every item that can go in an inventory, from the world and the compendiums this user can open, A to Z. */
async function itemEntries(): Promise<ItemEntry[]> {
  const entries: ItemEntry[] = []
  const add = (item: any, uuid: string, source: string) => {
    if (PHYSICAL_TYPES.includes(item.type)) entries.push({ uuid, name: item.name, type: item.type, img: item.img || 'icons/svg/item-bag.svg', skill: item.type === 'weapon' ? String(item.system?.skill ?? '') : '', source })
  }
  for (const item of game.items) if (mayView(item)) add(item, item.uuid, game.i18n.localize('CRAWLSPACE.BuildPicker.World'))
  for (const pack of game.packs) {
    if (pack.documentName !== 'Item' || !pack.visible) continue
    const index = await pack.getIndex({ fields: ['img', 'system.skill'] })
    for (const entry of index) add(entry, entry.uuid ?? `Compendium.${pack.collection}.Item.${entry._id}`, pack.metadata.label)
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name))
}

/** A weapon that uses this skill: one with the skill's name, else the first A to Z. */
const weaponUsing = (entries: ItemEntry[], skill: string) => {
  const key = normalizeSkillName(skill)
  const using = entries.filter((entry) => entry.type === 'weapon' && entry.skill && normalizeSkillName(entry.skill) === key)
  return using.find((entry) => normalizeSkillName(entry.name) === key) ?? using[0]
}

/** An item's data for a new crawler, with an id of its own. */
const itemCopy = (doc: any, quantity: number) => {
  const { _id, folder, sort, ownership, ...data } = doc.toObject()
  return { ...data, _id: foundry.utils.randomID(), system: { ...data.system, quantity }, _stats: { ...data._stats, compendiumSource: doc.uuid } }
}

/** Keep the made-up backgrounds as world items, so they can be picked again. */
async function saveCustomBackgrounds(rows: BuilderCatalogEntry[]) {
  if (!rows.length) return
  await Item.implementation.createDocuments(
    rows.map((row) => ({
      name: row.name,
      type: 'background',
      img: 'icons/svg/house.svg',
      ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
      system: { stage: row.data.stage, species: row.data.species, skills: row.data.skills },
    })),
  )
  ui.notifications.info(t('CustomSaved', { names: rows.map((row) => row.name).join(', ') }))
}

/** Save made-up backgrounds from this client, or through the GM's when this user can't make items. */
async function keepCustomBackgrounds(rows: BuilderCatalogEntry[]) {
  if (!rows.length) return
  if (game.user.can('ITEM_CREATE')) return saveCustomBackgrounds(rows)
  if (game.users.activeGM) return gmTool('saveBackgrounds', rows)
  ui.notifications.warn(t('CustomNotSaved'))
}

/** Text as it was typed, from a journal field's HTML. */
function plainText(html: string) {
  const body = new DOMParser().parseFromString(String(html ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>\s*/gi, '$&\n\n'), 'text/html').body
  return (body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

/** The choices the builder kept on a crawler, or null. */
function savedDraft(actor: any): Partial<Draft> | null {
  try {
    return JSON.parse(actor.flags?.crawlspace?.builder?.draft ?? 'null')
  } catch {
    return null
  }
}

/** What the builder needs to know of a crawler that already exists. */
function readActor(actor: any): CrawlerRead {
  const { system } = actor._source
  const items = [...actor.items]
  const ledger = actor.flags?.crawlspace?.builder ?? {}
  const builds = new Set(items.filter((item: any) => isBuild(item.type)).map((item: any) => item.name))
  return {
    name: actor.name,
    number: String(system.details.crawlerNumber ?? ''),
    race: items.some((item: any) => item.type === 'race') ? '' : String(system.details.race ?? ''),
    size: String(system.details.size ?? ''),
    floor: Number(system.details.floor) || 1,
    stats: STAT_KEYS.map((key: string) => String(system.attributes[key]?.value ?? 0)),
    level: Math.max(1, Number(system.details.level) || 1),
    allocated: Math.max(1, Number(system.upkeep.allocatedThroughLevel) || 1),
    banked: Number(system.upkeep.pendingStatPoints) || 0,
    points: ledger.points ? STAT_KEYS.map((key: string) => Number(ledger.points[key]) || 0) : null,
    potions: STAT_KEYS.map((key: string) => Number(ledger.potions?.[key]) || 0),
    backgrounds: Object.fromEntries(
      builderStages.map((stage) => {
        const item = items.find((entry: any) => entry.type === 'background' && entry.system.stage === stage)
        return [stage, { name: String(system.background?.[stage] || item?.name || '').trim(), skills: (item?.system.skills ?? []).map(String).filter(Boolean) }]
      }),
    ) as CrawlerRead['backgrounds'],
    skills: items
      .filter((item: any) => ['skill', 'spell'].includes(item.type))
      .map((item: any) => ({ type: item.type, name: item.name, rank: Number(item._source.system.rank?.value) || 0, stage: item.flags?.crawlspace?.backgroundStage, granted: !!item.flags?.crawlspace?.autoGranted || builds.has(item.flags?.crawlspace?.grantedBy) })),
    weapons: items.filter((item: any) => item.type === 'weapon').map((item: any) => ({ name: item.name, skill: String(item.system.skill ?? '') })),
    hotlist: (system.hotlist?.items ?? []).map((id: string) => actor.items.get(id)?.name ?? ''),
    story: Object.fromEntries(builderStoryKeys.map((key) => [key, plainText(system.journal?.[key])])) as Draft['story'],
    saved: savedDraft(actor),
    statMode: actor.flags?.crawlspace?.builder?.statMode,
  }
}

/** Build and create the crawler. Runs on the GM's client for players. */
export async function createBuiltCrawler(draft: Draft, userId: string) {
  const user = game.users.get(userId)
  if (!user) throw new Error(t('NoUser'))
  const catalog = await catalogRows()
  for (const stage of builderStages) {
    const issue = draft.customOn?.includes(stage) ? customIssue(draft, stage, catalog) : null
    if (issue) throw new Error(issueText(issue))
  }
  const custom = customRows(draft)
  const rows = [...catalog, ...custom]
  const sheet = buildCrawler(draft, rows, { noWeapon: draft.noWeapon })
  if (!user.isGM) checkRolls(draft, user)
  const data: any = characterToActor({ data: sheet, name: sheet.character.name })
  const combat = builderCombatOptions(rows).find((option) => option.name === draft.combat)
  armStartingWeapon(data.items ?? [], combat)
  // A choice made in this game gives the crawler that very skill or spell.
  const chosen: any = combat?.entryKey && rows.find((row) => builderEntryKey(row) === combat.entryKey)
  if (chosen?.uuid) {
    const source = await fromUuid(chosen.uuid)
    useChosenItem(data.items ?? [], chosen.name, chosen.content_type, source?.toObject(), chosen.uuid)
  }
  // Starting mana potions arrive as plain gear: make them the potion, so they can be drunk.
  for (const item of data.items ?? []) {
    const potion = isManaPotionName(item.name) ? await consumableData(item) : null
    if (potion) Object.assign(item, { name: potion.name, type: potion.type, img: potion.img, system: potion.system, effects: potion.effects ?? [] })
  }
  await fillDamageData(data.items ?? [])
  data.items ??= []
  // A skill made in this game brings the weapon that uses it, when there is one.
  if (combat?.skillOnly && draft.weaponUuid && !draft.noWeapon) {
    const weapon = await fromUuid(draft.weaponUuid)
    if (weapon?.type === 'weapon' && mayView(weapon, user) && normalizeSkillName(weapon.system.skill) === normalizeSkillName(combat.skill)) {
      const copy = itemCopy(weapon, 1)
      data.items.push({ ...copy, system: { ...copy.system, equipped: true } })
    }
  }
  const extras = cleanExtras(draft.extras)
  for (const extra of extras) {
    const doc = extra.uuid ? await fromUuid(extra.uuid) : null
    if (doc && PHYSICAL_TYPES.includes(doc.type) && mayView(doc, user)) data.items.push(itemCopy(doc, extra.quantity))
    else data.items.push({ _id: foundry.utils.randomID(), name: extra.name, type: 'loot', system: { quantity: extra.quantity } })
  }
  data.ownership = { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, [user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }
  foundry.utils.setProperty(data, 'flags.crawlspace.builder', { userId: user.id, statMode: draft.statMode, rollMessages: draft.statMode === 'roll' ? draft.rollMessages : [], draft: JSON.stringify({ ...draft, extras }) })
  // Which background each skill came from, as a background dropped on the sheet marks its own.
  builderStages.forEach((stage, index) => {
    for (const item of data.items) if (item.type === 'skill' && draft.backgrounds[stage].skills.includes(item.name)) foundry.utils.mergeObject(item, { flags: { crawlspace: { grantedBy: draft.backgrounds[stage].name, backgroundStage: stage, backgroundRank: STAGE_RANKS[index] } } })
  })
  const actor = await Actor.implementation.create(data, { keepEmbeddedIds: true })
  if (actor && !user.isGM && !user.character) await user.update({ character: actor.id })
  if (actor && game.user.can('ITEM_CREATE')) await saveCustomBackgrounds(custom)
  else if (actor && custom.length) ui.notifications.warn(t('CustomNotSaved'))
  // The GM made this for a player: say what they start with beyond the usual.
  if (actor && user.id !== game.user.id && extras.length) ui.notifications.info(t('ExtrasNotice', { name: actor.name, items: extras.map((extra) => `${extra.name} ×${extra.quantity}`).join(', ') }))
  return actor
}

type Option = { value: string; name: string; sub?: string; img?: string; icon?: string; tag?: string; warn?: string; selected: boolean }
type Group = { label?: string; options: Option[] }
/** How many search results the gear page shows at once. */
const RESULTS = 60

export class CharacterBuilder extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS: any = {
    id: 'crawl-character-builder',
    tag: 'form',
    classes: ['crawlspace', 'character-builder'],
    position: { width: 1080, height: 720 },
    window: { title: 'CRAWLSPACE.Builder.Title', resizable: true, icon: 'fa-solid fa-user-plus' },
    form: { submitOnChange: true, closeOnSubmit: false, handler: CharacterBuilder.#onChange },
    actions: {
      page: CharacterBuilder.#onPage,
      choose: CharacterBuilder.#onChoose,
      next: CharacterBuilder.#onNext,
      back: CharacterBuilder.#onBack,
      roll: CharacterBuilder.#onRoll,
      rollNumber: CharacterBuilder.#onRollNumber,
      rollStats: CharacterBuilder.#onRollStats,
      randomize: CharacterBuilder.#onRandomize,
      openItem: CharacterBuilder.#onOpenItem,
      toggleWeapon: CharacterBuilder.#onToggleWeapon,
      addItem: CharacterBuilder.#onAddItem,
      addNamed: CharacterBuilder.#onAddNamed,
      removeItem: CharacterBuilder.#onRemoveItem,
    },
  }

  static PARTS = {
    form: { template: 'systems/crawlspace/templates/apps/builder.hbs', templates: ['systems/crawlspace/templates/apps/builder-item.hbs', 'systems/crawlspace/templates/apps/builder-build.hbs'], scrollable: ['.builder-nav', '.builder-options', '.builder-detail'] },
  }

  /** The crawler being changed; none when making a new one. */
  actor: any = null
  /** Its choices as they were when the builder opened. */
  before: Draft | null = null
  /** Every race and class, and the ones this crawler has, has picked and is looking at, by uuid. */
  builds: Record<BuildKind, BuildEntry[]> = { race: [], class: [] }
  has: Record<BuildKind, string> = { race: '', class: '' }
  picked: Record<BuildKind, string> = { race: '', class: '' }
  looking: Record<BuildKind, string> = { race: '', class: '' }
  /** Item changes left out of the save, by key. */
  skip = new Set<string>()
  draft: Draft = freshDraft()
  rows: BuilderCatalogEntry[] = []
  combats: BuilderCombat[] = []
  items: ItemEntry[] = []
  loading = true
  loadError = ''
  error = ''
  busy = false
  page = 'crawler'
  /** The gear page's open slot: weapon, clothing, usefulItem, weirdItem, add, or an added item's place. */
  slot = 'weapon'
  search = ''
  /** The pages opened so far, in any order: these are marked finished or still missing something. */
  seen = new Set<string>()
  /** The skills ticked for each background looked at, so coming back to one keeps them. */
  #ticked = new Map<string, string[]>()
  #byName = new Map<string, any>()
  #docs = new Map<string, any>()
  #shown = ''

  _initializeApplicationOptions(options: any) {
    const made = super._initializeApplicationOptions(options)
    // Never larger than the screen it opens on.
    made.position.width = Math.min(Number(made.position.width) || 1080, window.innerWidth - 40)
    made.position.height = Math.min(Number(made.position.height) || 720, window.innerHeight - 60)
    return made
  }

  async #load() {
    this.loading = false
    try {
      this.rows = await catalogRows()
      this.combats = builderCombatOptions(this.rows)
      this.items = await itemEntries()
      // The first row with a name is the one the crawler gets (buildCrawler), so its details are the ones shown.
      for (const row of this.rows as any[]) {
        const type = ['skill', 'spell'].includes(row.content_type) || row.content_type.startsWith('background_') ? row.content_type : /^(weapon|consumable|other|equipment_.*)$/.test(row.content_type) ? 'item' : ''
        const key = `${type}:${normalizeSkillName(row.name)}`
        if (type && !this.#byName.has(key)) this.#byName.set(key, row)
      }
      for (const kind of ['race', 'class'] as const) this.builds[kind] = (await buildEntries(kind)).filter((entry) => !entry.uuid.startsWith('Item.') || mayView(fromUuidSync(entry.uuid)))
      if (this.actor) this.#readActor()
    } catch (error: any) {
      this.loadError = error.message
    }
  }

  /** Fill everything in from the crawler. */
  #readActor() {
    this.before = readCrawler(readActor(this.actor), this.rows, this.combats)
    this.draft = foundry.utils.deepClone(this.before)
    for (const kind of ['race', 'class'] as const) {
      const item = this.actor.items.find((entry: any) => entry.type === kind)
      if (!item) continue
      let entry = this.builds[kind].find((found) => found.uuid === item._stats?.compendiumSource) ?? this.builds[kind].find((found) => found.name === item.name)
      // Its own copy, when it came from nowhere this user can see.
      if (!entry) {
        entry = { uuid: item.uuid, name: item.name, img: item.img, source: this.actor.name, detail: '', origin: item.system.origin ?? '', earthClass: !!item.system.earthClass, prerequisites: '' }
        this.builds[kind].unshift(entry)
      }
      this.has[kind] = this.picked[kind] = this.looking[kind] = entry.uuid
    }
  }

  /** Race and class can be picked: the crawler is on floor 3, or the GM is picking early. */
  get buildsOpen() {
    return !!this.actor && (game.user.isGM || Number(this.actor.system.details.floor) >= BUILD_FLOOR)
  }
  #buildEntry(kind: BuildKind, uuid = this.picked[kind]) {
    return this.builds[kind].find((entry) => entry.uuid === uuid)
  }

  /** What saving would do to the crawler as it is now. */
  changes(): Changes {
    const before = this.before!
    const combat = this.combats.find((item) => item.name === before.combat)
    const plan = planChanges({ draft: before, combat, weapon: this.#weaponOf(combat) }, { draft: this.draft, combat: this.combat, weapon: this.weapon }, readActor(this.actor))
    // Only what is still there can come out.
    return { ...plan, gear: plan.gear.filter((change) => change.add || this.#owned(change.name)) }
  }
  #owned(name: string) {
    return this.actor.items.find((item: any) => PHYSICAL_TYPES.includes(item.type) && normalizeSkillName(item.name) === normalizeSkillName(name))
  }
  /** The races and classes picked that the crawler doesn't have. */
  get newBuilds() {
    return this.buildsOpen ? (['race', 'class'] as const).filter((kind) => this.picked[kind] !== this.has[kind]) : []
  }

  /** The item behind a catalog row, when this user may open it. */
  async #doc(uuid?: string) {
    if (!uuid) return null
    if (!this.#docs.has(uuid)) this.#docs.set(uuid, await fromUuid(uuid).catch(() => null))
    const doc = this.#docs.get(uuid)
    return mayView(doc) ? doc : null
  }
  #named(type: string, name: string) {
    return this.#byName.get(`${type}:${normalizeSkillName(name)}`)
  }

  get allRows() {
    return [...this.rows, ...customRows(this.draft)]
  }
  get combat() {
    return this.combats.find((item) => item.name === this.draft.combat)
  }
  /** The step (0 to 5) the open page belongs to. */
  get step() {
    return Math.max(0, PAGES.find((page) => page.id === this.page)?.step ?? 0)
  }
  /** The starting weapon the combat choice brings: its name, and the item when there is one. */
  get weapon(): { name: string; uuid?: string } | null {
    return this.#weaponOf(this.combat)
  }
  #weaponOf(combat: BuilderCombat | undefined): { name: string; uuid?: string } | null {
    if (combat?.kind !== 'weapon') return null
    if (!combat.skillOnly) return { name: combat.name, uuid: this.#named('item', combat.name)?.uuid }
    return weaponUsing(this.items, combat.skill) ?? null
  }

  pageLabel(id: string) {
    const stage = builderStages.indexOf(id as BuilderStage)
    if (stage >= 0) return t(`Stage.${this.draft.species}.${id}`)
    if (id in STORY_LABELS) return t(`Story.${STORY_LABELS[id]}`)
    if (isBuild(id)) return game.i18n.localize(`CRAWLSPACE.Crawler.${id === 'race' ? 'Race' : 'Class'}`)
    if (id === 'points') return t('StatPoints')
    if (id === 'stats' && this.actor) return t('StartingStats')
    return id === 'crawler' ? t('Crawler') : t(`Step.${STEPS[PAGES.find((page) => page.id === id)!.step]}`)
  }

  /** Stat points waiting, placed before they were kept track of, and left after the choices here. */
  get points() {
    return this.before ? pointsLeft(this.before, this.draft, readActor(this.actor)) : { waiting: 0, unknown: 0, left: 0 }
  }

  /** What each page still needs before the crawler can be made or saved. */
  issues() {
    return PAGES.flatMap(({ id }) => {
      const issue = this.before ? editIssue(this.before, this.draft, this.rows, this.combat, id, this.points.left) : pageIssue(this.draft, this.rows, id)
      return issue ? [{ page: id, label: this.pageLabel(id), issue: issueText(issue) }] : []
    })
  }

  async _prepareContext(options: any) {
    const context: any = await super._prepareContext(options)
    if (this.loading) await this.#load()
    this.seen.add(this.page)
    const issues = this.loadError ? [] : this.issues()
    const next = this.#beside(1)
    const plan = this.before && !this.loadError ? this.changes() : null
    const changed = !!plan && (plan.pages.length > 0 || this.newBuilds.length > 0)
    const entry = (id: string) => {
      const issue = issues.find((found) => found.page === id)?.issue ?? ''
      const value = this.#value(id)
      return { id, label: this.pageLabel(id), ...value, current: id === this.page, done: id !== 'recap' && !issue && !!value.value, issue: this.seen.has(id) && id !== this.page ? issue : '' }
    }
    Object.assign(context, {
      draft: this.draft,
      page: this.page,
      busy: this.busy,
      error: this.error,
      loadError: this.loadError,
      crawler: entry('crawler'),
      steps: STEPS.map((key, step) => {
        const pages = PAGES.filter((page) => page.step === step && (page.id !== 'points' || this.actor)).map((page) => entry(page.id))
        return { number: step + 1, label: t(`Step.${key}`), pages, single: pages.length === 1 }
      }),
      editing: !!this.actor,
      first: !this.#beside(-1),
      last: this.page === 'recap',
      next: next ? this.pageLabel(next) : '',
      left: issues.length ? t(issues.length === 1 ? 'LeftOne' : 'Left', { count: issues.length }) : t(!plan ? 'Ready' : changed ? 'ReadyToSave' : 'NoChanges'),
      unfinished: issues.length > 0 || (!!plan && !changed),
      title: this.pageLabel(this.page),
      stage: isStage(this.page),
      story: this.page in STORY_LABELS,
    })
    if (this.loadError) return context
    if (this.page === 'crawler') this.#crawlerPage(context)
    else if (isStage(this.page)) await this.#stagePage(context, this.page)
    else if (this.page === 'combat') await this.#combatPage(context)
    else if (this.page === 'stats') this.#statsPage(context)
    else if (this.page === 'points') await this.#pointsPage(context)
    else if (context.story) this.#storyPage(context, this.page as (typeof builderStoryKeys)[number])
    else if (this.page === 'gear') await this.#gearPage(context)
    else if (isBuild(this.page)) await this.#buildPage(context, this.page)
    else if (plan) {
      context.hint = t('SaveHint')
      context.issues = issues
      context.choices = this.#choices()
      if (!issues.length) context.plan = this.#planLines(plan)
    } else {
      context.hint = t('RecapHint')
      context.issues = issues
      if (!issues.length) context.recap = this.recap()
    }
    return context
  }

  /** What the left-hand list says was chosen on a page. */
  #value(id: string): { value: string; sub?: string; plain?: boolean } {
    const draft = this.draft
    if (id === 'crawler') return { value: draft.name.trim(), sub: draft.crawlerNumber ? t('CrawlerN', { number: draft.crawlerNumber }) : '' }
    if (isStage(id)) return { value: draft.customOn.includes(id) ? draft.backgrounds[id].name || t('Custom') : draft.backgrounds[id].name, sub: draft.backgrounds[id].skills.join(', ') }
    if (id === 'combat') return { value: draft.combat }
    if (isBuild(id)) return { value: this.#buildEntry(id)?.name ?? (id === 'class' ? String(this.actor?.system.details.className ?? '') : this.actor && Number(this.actor.system.details.floor) >= BUILD_FLOOR ? String(this.actor.system.details.race ?? '') : '') }
    const stats = draft.sheetStats ?? draft.stats
    if (id === 'stats') return { value: stats.every(Boolean) ? attributes.map((attribute, index) => `${attribute.code} ${stats[index]}`).join(' ') : '', plain: true }
    if (id === 'points') {
      const placed = attributes.flatMap((attribute, index) => (Number(draft.points?.[index]) ? [`${attribute.code} +${Number(draft.points![index])}`] : []))
      const { left } = this.points
      return { value: placed.join(' '), sub: left > 0 ? t(left === 1 ? 'PointsLeftOne' : 'PointsLeft', { points: left }) : '', plain: true }
    }
    if (id === 'gear') {
      const names = [draft.noWeapon ? '' : this.weapon?.name, draft.clothing, draft.usefulItem, draft.weirdItem, ...draft.extras.map((extra) => extra.name)]
      return { value: names.map((name) => name?.trim()).filter(Boolean).join(', '), plain: true }
    }
    return { value: id in STORY_LABELS ? draft.story[id as (typeof builderStoryKeys)[number]].trim() : '', plain: true }
  }

  #crawlerPage(context: any) {
    const { draft } = this
    context.hint = t('CrawlerHint')
    if (this.before) {
      // What couldn't be read back, so it's clear why those pages are blank.
      const missing = PAGES.filter(({ id }) => (isStage(id) && this.before!.backgrounds[id].skills.length < 2) || (id === 'combat' && !this.before!.combat)).map(({ id }) => this.pageLabel(id))
      const kept = !!savedDraft(this.actor)
      context.about = [t(kept ? 'FromBuilder' : 'FromSheet'), ...(missing.length ? [t('NotFound', { pages: missing.join(', ') })] : []), t('Difference')]
    }
    context.groups = [{ options: (['human', 'animal'] as const).map((value) => ({ value, name: t(value === 'human' ? 'Human' : 'Animal'), sub: t(value === 'human' ? 'HumanHint' : 'AnimalHint'), icon: value === 'human' ? 'fa-user' : 'fa-paw', selected: draft.species === value })) }]
    context.isAnimal = draft.species === 'animal'
    context.sizes = ['2', '3', '4'].map((value) => ({ value, label: t(`Size${value}`), selected: draft.size === value }))
  }

  async #stagePage(context: any, stage: BuilderStage) {
    const { draft } = this
    const custom = draft.customOn.includes(stage)
    const options = builderBackgroundOptions(this.rows, draft.species, stage).sort((a, b) => a.name.localeCompare(b.name))
    const chosen = draft.backgrounds[stage]
    const others = builderStages.filter((key) => key !== stage).flatMap((key) => draft.backgrounds[key].skills.map((name) => ({ name, from: this.pageLabel(key) })))
    others.push({ name: baseAttackOf(draft), from: t('BaseAttack') })
    context.hint = t('StageHint')
    context.canRoll = options.length > 0
    context.groups = [
      { options: options.map((option) => ({ value: option.name, name: option.name, sub: option.skills.join(', '), tag: option.homebrew ? t('Homebrew') : '', selected: !custom && option.name === chosen.name })) },
      { label: t('MakeOwn'), options: [{ value: '', name: cleanCustom(draft.custom[stage]).name || t('Custom'), sub: t('CustomHint'), icon: 'fa-pen-to-square', selected: custom }] },
    ] satisfies Group[]
    context.customChoice = true
    const names = custom ? cleanCustom(draft.custom[stage]).skills : options.find((option) => option.name === chosen.name)?.skills
    if (!names) return
    const row: any = custom ? null : [...this.rows].reverse().find((entry) => entry.content_type === `background_${stage}` && entry.name === chosen.name && entry.data.species === draft.species)
    const doc = await this.#doc(row?.uuid)
    context.background = {
      custom,
      name: custom ? (draft.custom[stage]?.name ?? '') : chosen.name,
      uuid: doc?.uuid,
      img: doc?.img,
      description: doc?.system.description ? await enrich(doc.system.description, doc) : '',
      picked: t('PickTwo', { count: chosen.skills.length }),
      issue: custom && draft.custom[stage]?.name ? issueText(customIssue(draft, stage, this.rows) ?? { text: '' }) : '',
      skills: await Promise.all(
        names.map(async (name, index) => {
          const skill = name ? await this.#doc(this.#named('skill', name)?.uuid) : null
          const checked = !!name && chosen.skills.includes(name)
          const taken = others.find((other) => name && normalizeSkillName(other.name) === normalizeSkillName(name))
          return {
            index,
            name,
            checked,
            stat: skill?.system.stat ?? '',
            uuid: skill?.uuid,
            img: skill?.img,
            description: skill?.system.description ? await enrich(stripRankUpgradeText(skill.system.description), skill) : '',
            missing: custom && !!name && !this.#named('skill', name),
            taken: taken ? t('TakenBy', { from: taken.from }) : '',
            disabled: !name || (!checked && (chosen.skills.length >= 2 || !!taken)),
            rank: STAGE_RANKS[builderStages.indexOf(stage)],
          }
        }),
      ),
    }
    if (custom) context.skillNames = [...new Set(this.rows.filter((entry) => entry.content_type === 'skill').map((entry) => entry.name))].sort((a, b) => a.localeCompare(b))
  }

  async #combatPage(context: any) {
    const { draft, combat } = this
    const base = baseAttackOf(draft)
    const baseDoc = await this.#doc(this.#named('skill', base)?.uuid)
    const taken = new Set(builderStages.flatMap((stage) => draft.backgrounds[stage].skills).map(normalizeSkillName))
    context.hint = t('CombatIntro', { attack: base })
    context.filter = true
    context.groups = (['weapon', 'unarmed', 'spell'] as const)
      .map((kind) => ({
        label: t(`Combat.${kind}`),
        options: this.combats
          .filter((item) => item.kind === kind)
          .map((item) => ({
            value: item.name,
            name: item.name,
            sub: normalizeSkillName(item.skill) === normalizeSkillName(item.name) ? '' : item.skill,
            img: fromUuidSync(this.#combatRow(item)?.uuid ?? '')?.img,
            tag: item.homebrew ? t('Homebrew') : '',
            warn: kind !== 'spell' && [item.skill, item.effect].some((name) => name && taken.has(normalizeSkillName(name))) ? t('TakenBackground') : '',
            selected: item.name === draft.combat,
          })),
      }))
      .filter((group) => group.options.length)
    context.base = { name: base, uuid: baseDoc?.uuid }
    if (!combat) return
    const row = this.#combatRow(combat)
    const doc = await this.#doc(row?.uuid)
    const effect = combat.effect ? await this.#doc(this.#named('skill', combat.effect)?.uuid) : null
    context.item = await this.#details(doc, combat.skill, 3)
    context.notes = [
      ...(combat.kind === 'weapon' && this.weapon ? [{ text: t('WeaponAdded'), name: this.weapon.name, uuid: (await this.#doc(this.weapon.uuid))?.uuid }] : []),
      ...(combat.effect ? [{ text: t('EffectHint'), name: combat.effect, uuid: effect?.uuid }] : []),
      ...(combat.kind === 'spell' ? [{ text: t('SpellHint') }] : []),
    ]
    const issue = pageIssue(draft, this.rows, 'combat')
    context.issue = issue ? issueText(issue) : ''
  }

  #combatRow(combat: BuilderCombat): any {
    return combat.entryKey ? this.rows.find((row) => builderEntryKey(row) === combat.entryKey) : this.#named(combat.kind === 'spell' ? 'spell' : 'skill', combat.skill)
  }

  /** What the right-hand side shows about a skill, spell or item. */
  async #details(doc: any, name: string, rank?: number) {
    if (!doc) return { name, rank, unknown: true }
    const system = doc.system
    const facts: { label: string; value: string }[] = []
    const fact = (label: string, value: unknown) => {
      if (value !== undefined && value !== null && value !== '' && value !== 0) facts.push({ label: game.i18n.localize(label), value: String(value) })
    }
    if (rank) fact('CRAWLSPACE.Item.Rank', rank)
    fact('CRAWLSPACE.Item.Stat', system.stat)
    fact('CRAWLSPACE.Item.CheckType', system.checkType)
    if (system.damage?.formula) fact('CRAWLSPACE.Item.Damage', [system.damage.formula, [...(system.damage.types ?? [])].join(', ')].filter(Boolean).join(' '))
    fact('CRAWLSPACE.Item.Healing', system.healing?.formula)
    if (doc.type === 'spell') fact('CRAWLSPACE.Stat.Mana', system.mana)
    fact('CRAWLSPACE.Item.Range', system.range)
    fact('CRAWLSPACE.Item.Cooldown', system.cooldown)
    if (doc.type === 'spell') fact('CRAWLSPACE.Item.Duration', system.duration)
    if (doc.type === 'weapon') fact('CRAWLSPACE.Item.Skill', system.skill)
    fact('CRAWLSPACE.Item.ArmorDr', system.armorDr)
    const upgrades = await Promise.all(
      [5, 10, 15].filter((step) => String(system.upgrades?.[`rank${step}`] ?? '').trim()).map(async (step) => ({ label: t('RankN', { rank: step }), text: await enrich(system.upgrades[`rank${step}`], doc) })),
    )
    return { name: doc.name, uuid: doc.uuid, img: doc.img, type: game.i18n.localize(`TYPES.Item.${doc.type}`), facts, description: await enrich(upgrades.length ? stripRankUpgradeText(system.description) : (system.description ?? ''), doc), upgrades }
  }

  #statsPage(context: any) {
    const { draft } = this
    const now = this.actor ? readActor(this.actor).stats : null
    if (draft.sheetStats) {
      context.hint = t('StatSheetHint')
      context.typed = true
      context.stats = attributes.map((attribute, index) => ({ index, code: attribute.code, name: attribute.name, about: t(`StatAbout.${attribute.code}`), value: draft.sheetStats![index], mod: `+${getAttributeModifier(draft.sheetStats![index])}` }))
      const issue = this.before && editIssue(this.before, draft, this.rows, this.combat, 'stats')
      context.issue = issue ? issueText(issue) : ''
      return
    }
    context.hint = t('StatHint')
    context.groups = [{ options: (['array', 'roll'] as const).map((value) => ({ value, name: t(value === 'array' ? 'StatArray' : 'StatRoll6'), sub: t(value === 'array' ? 'MethodArray' : 'MethodRoll'), icon: value === 'array' ? 'fa-list-ol' : 'fa-dice', selected: draft.statMode === value })) }]
    context.rolling = draft.statMode === 'roll'
    context.stats = attributes.map((attribute, index) => {
      const value = draft.stats[index]
      return { index, code: attribute.code, name: attribute.name, about: t(`StatAbout.${attribute.code}`), now: now && now[index] !== this.before?.stats[index] ? t('StatNow', { value: now[index] }) : '', value, mod: value ? `+${getAttributeModifier(value)}` : '', choices: ['2', '3', '4', '5', '6'].map((choice) => ({ choice, selected: choice === value })) }
    })
    const issue = this.combat?.kind === 'spell' || draft.statMode === 'roll' ? pageIssue(draft, this.rows, 'stats') : null
    context.issue = issue ? issueText(issue) : ''
  }

  /** Every part of each base stat: the starting score, points placed, potions, other changes, race, class and items. */
  async #pointsPage(context: any) {
    const { draft, actor } = this
    const read = readActor(actor)
    const { waiting, unknown, left } = this.points
    const open = canAssignStats(Number(actor.system.details.floor))
    context.hint = t(open ? 'PointsHint' : 'PointsLocked', { floor: BUILD_FLOOR })
    context.pointsLeft = t(left === 1 ? 'PointsLeftOne' : 'PointsLeft', { points: Math.max(0, left) })
    context.pointsNote = unknown > 0 ? t('PointsUnknown', { points: unknown }) : ''
    const whole = (value: unknown) => Math.floor(Number(value) || 0)
    const start = (draft.sheetStats ?? draft.stats).map(whole)
    const sources: { label: string; name?: string; uuid?: string; values: number[] }[] = [
      { label: t('StartingStats'), values: start },
      { label: t('StatPoints'), values: draft.points!.map(whole) },
      { label: t('Potions'), values: read.potions },
      { label: t('OtherChanges'), values: draft.other!.map(whole) },
    ]
    const own = attributes.map((_attribute, index) => sources.reduce((sum, source) => sum + source.values[index], 0))
    // Base Stat rules, by the race, class, item or effect they come from. A race or class just picked counts instead of the old one.
    const swapped = new Set<string>(this.newBuilds)
    const rules = new Map<string, (typeof sources)[number]>()
    for (const effect of actor.allApplicableEffects()) {
      if (!effect.active || swapped.has(effect.parent?.type)) continue
      const from = effect.parent?.documentName === 'Item' ? effect.parent : effect
      if (swapped.size && this.newBuilds.some((kind) => from.flags?.crawlspace?.grantedBy && from.flags.crawlspace.grantedBy === this.#buildEntry(kind, this.has[kind])?.name)) continue
      for (const change of effect.system?.changes ?? []) {
        const index = STAT_KEYS.findIndex((key: string) => change.key === `system.attributes.${key}.value`)
        if (index < 0 || change.type !== 'add') continue
        const row = rules.get(from.uuid) ?? { label: isBuild(from.type) ? this.pageLabel(from.type) : t('Rule'), name: from.name, uuid: from.uuid, values: [0, 0, 0, 0, 0] }
        row.values[index] += whole(change.value)
        rules.set(from.uuid, row)
      }
    }
    for (const kind of this.newBuilds) {
      const doc = await this.#doc(this.picked[kind])
      if (doc) rules.set(kind, { label: this.pageLabel(kind), name: doc.name, uuid: doc.uuid, values: STAT_KEYS.map((key: string) => whole(doc.system.statBonuses?.[key])) })
    }
    const added = [...rules.values()].filter((row) => row.values.some(Boolean))
    const factors = STAT_KEYS.map((key: string) => Number(actor.system.attributes[key].factor ?? 1))
    const sum = own.map((value, index) => Math.floor((value + added.reduce((all, row) => all + row.values[index], 0)) * factors[index]))
    const signed = (value: number) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '')
    context.ledger = {
      codes: attributes.map((attribute) => attribute.code),
      rows: [
        ...sources.filter((row, index) => index < 2 || row.values.some(Boolean)).map((row, index) => ({ ...row, values: row.values.map((value) => (index ? signed(value) : value)) })),
        ...added.map((row) => ({ ...row, values: row.values.map(signed) })),
        ...(factors.some((factor) => factor !== 1) ? [{ label: t('Factor'), values: factors.map((factor) => (factor === 1 ? '' : `×${factor}`)) }] : []),
      ],
      total: sum,
    }
    context.points = attributes.map((attribute, index) => ({ index, code: attribute.code, name: attribute.name, points: draft.points![index], other: draft.other![index], total: sum[index], mod: `+${getAttributeModifier(String(sum[index]))}`, locked: !open }))
    const issue = this.issues().find((found) => found.page === 'points')
    context.issue = issue?.issue ?? ''
    context.noPoints = !waiting && !draft.points!.some((value) => whole(value)) && !unknown ? t('NoPoints') : ''
  }

  #storyPage(context: any, key: (typeof builderStoryKeys)[number]) {
    const text = this.draft.story[key]
    const options = this.storyOptions(key)
    context.hint = t(`StoryHint.${key}`)
    context.canRoll = options.length > 0
    context.groups = [{ options: options.map((value) => ({ value, name: value, selected: value === text })) }, { label: t('MakeOwn'), options: [{ value: '', name: t('WriteOwn'), icon: 'fa-pen', selected: !options.includes(text) }] }]
    context.plain = true
    context.storyText = { key, text }
  }

  async #gearPage(context: any) {
    const { draft, combat } = this
    const weapon = this.weapon
    if (this.slot.startsWith('extra-') && !draft.extras[Number(this.slot.slice(6))]) this.slot = 'add'
    const slot = (id: string, label: string, value: string, icon: string, img = '') => ({ id, label, value, icon, img, current: id === this.slot })
    const image = (uuid?: string) => (uuid ? fromUuidSync(uuid)?.img : '')
    context.hint = t('GearHint')
    context.slots = [
      slot('weapon', t('StartingWeapon'), draft.noWeapon ? t('LeftOut') : (weapon?.name ?? ''), 'fa-khanda', draft.noWeapon ? '' : image(weapon?.uuid)),
      slot('clothing', t('Clothing'), draft.clothing.trim(), 'fa-shirt', image(this.#named('item', draft.clothing)?.uuid)),
      slot('usefulItem', t('Useful'), draft.usefulItem.trim(), 'fa-screwdriver-wrench'),
      slot('weirdItem', t('Weird'), draft.weirdItem.trim(), 'fa-hat-wizard'),
      ...draft.extras.map((extra, index) => slot(`extra-${index}`, t('ExtraItem'), extra.quantity > 1 ? `${extra.name} ×${extra.quantity}` : extra.name, 'fa-box', image(extra.uuid))),
    ]
    context.adding = this.slot === 'add'
    context.gear = { slot: this.slot }
    if (this.slot === 'weapon') {
      context.gear.weapon = true
      if (weapon) {
        context.item = await this.#details(await this.#doc(weapon.uuid), weapon.name)
        context.gear.out = draft.noWeapon
        context.gear.toggle = true
      } else context.gear.text = t(!combat ? 'NoWeaponYet' : combat.kind === 'weapon' ? 'NoWeaponFound' : 'NoWeaponKind', { combat: combat?.name ?? '' })
    } else if (this.slot === 'add') context.gear.search = this.search
    else if (this.slot.startsWith('extra-')) {
      const index = Number(this.slot.slice(6))
      const extra = draft.extras[index]
      context.item = await this.#details(await this.#doc(extra.uuid), extra.name)
      context.gear.extra = { index, quantity: extra.quantity }
    } else {
      const key = this.slot as 'clothing' | 'usefulItem' | 'weirdItem'
      context.gear.field = { key, label: t({ clothing: 'Clothing', usefulItem: 'Useful', weirdItem: 'Weird' }[key]), value: draft[key], hint: t(`GearSlot.${key}`) }
      const match = key === 'clothing' && draft.clothing.trim() ? await this.#doc(this.#named('item', draft.clothing)?.uuid) : null
      if (match) context.item = await this.#details(match, match.name)
    }
  }

  /** Names of the skills and spells this user can open, to link in a race's or class's text. */
  #linkable() {
    this.#links ??= new Map(
      this.rows.filter((row: any) => ['skill', 'spell'].includes(row.content_type) && row.uuid && (!row.uuid.startsWith('Item.') || mayView(fromUuidSync(row.uuid)))).map((row: any) => [row.name, row.uuid]),
    )
    return this.#links
  }
  #links: Map<string, string> | null = null

  async #buildPage(context: any, kind: BuildKind) {
    const open = this.buildsOpen
    const early = Number(this.actor?.system.details.floor ?? 1) < BUILD_FLOOR
    context.hint = t(!open ? 'BuildLocked' : early ? 'BuildEarly' : kind === 'race' ? 'RaceHint' : 'ClassHint', { floor: BUILD_FLOOR })
    context.filter = true
    const shown = this.looking[kind]
    const alien = this.#buildEntry('race')?.origin === 'Alien'
    const option = (entry: BuildEntry) => ({
      value: entry.uuid,
      name: entry.name,
      sub: entry.detail || entry.source,
      img: entry.img,
      tag: entry.uuid === this.has[kind] ? t('Current') : '',
      warn: kind === 'class' && entry.earthClass && alien ? t('EarthOnly') : entry.prerequisites ? t('HasRequirements') : '',
      selected: entry.uuid === shown,
    })
    const of = (origin: string) => this.builds.race.filter((entry) => (['Earth', 'Alien'].includes(entry.origin) ? entry.origin : '') === origin).map(option)
    context.groups =
      kind === 'class'
        ? [{ options: this.builds.class.map(option) }]
        : [{ label: t('Origin.Earth'), options: of('Earth') }, { label: t('Origin.Alien'), options: of('Alien') }, { label: t('Origin.Other'), options: of('') }].filter((group) => group.options.length)
    context.building = true
    context.empty = t(this.builds[kind].length ? (kind === 'race' ? 'ChooseRace' : 'ChooseClass') : 'NoBuilds')
    const doc = shown ? await this.#doc(shown) : null
    if (doc) context.build = await this.#buildDetails(doc)
  }

  /** The right-hand side for a race or class: its bonuses, the skills and spells it gives, benefits and detriments. */
  async #buildDetails(doc: any) {
    const { system } = doc
    const facts: { label: string; value: string }[] = []
    const fact = (label: string, value: unknown) => String(value ?? '').trim() && facts.push({ label: game.i18n.localize(label), value: String(value) })
    const signed = (value: number) => (value > 0 ? `+${value}` : `−${Math.abs(value)}`)
    for (const [index, key] of STAT_KEYS.entries()) if (Number(system.statBonuses?.[key])) facts.push({ label: attributes[index].code, value: signed(Number(system.statBonuses[key])) })
    if (Number(system.drBonus)) facts.push({ label: 'DR', value: signed(Number(system.drBonus)) })
    if (doc.type === 'race') {
      fact('CRAWLSPACE.Crawler.Size', [system.size, system.sizeName && `(${system.sizeName})`].filter(Boolean).join(' '))
      fact('CRAWLSPACE.Builder.OriginLabel', system.origin)
    } else {
      fact('CRAWLSPACE.Build.ClassTypes', system.classTypes)
      if (system.earthClass) facts.push({ label: t('OriginLabel'), value: game.i18n.localize('CRAWLSPACE.Build.EarthClass') })
    }
    const link = (text: string) => linkNames(String(text ?? ''), this.#linkable())
    const row = async (type: 'skill' | 'spell', bonus: any, ranks: string) => {
      const item = (await this.#doc(bonus.uuid || undefined)) ?? (await this.#doc(this.#named(type, bonus.name)?.uuid))
      const training = String(bonus.training ?? 'standard')
      return { name: bonus.name, uuid: item?.uuid, img: item?.img, ranks, notes: [/passive/i.test(training) ? t('Passive') : '', bonus.notes].filter(Boolean).join(' · ') }
    }
    const ranked = (value: number) => t(Math.abs(value) === 1 ? 'RanksOne' : 'Ranks', { ranks: signed(value) })
    const rows = (type: 'skill' | 'spell', bonuses: any[]) => Promise.all((bonuses ?? []).filter((bonus) => String(bonus.name ?? '').trim()).map((bonus) => row(type, bonus, ranked(Number(bonus.ranks) || 0))))
    const effects = [...(doc.effects ?? [])]
    const choosing = new Set(effects.filter((effect: any) => readChoice(effect.flags?.crawlspace?.choice)).map((effect: any) => benefitOf(effect)))
    for (const group of readPickOne(doc.flags?.crawlspace?.pickOne)) for (const name of group.benefits) choosing.add(name.toLowerCase())
    const entries = (list: any[]) =>
      (list ?? [])
        .filter((entry) => String(entry.name ?? '').trim())
        .map((entry) => ({ name: entry.name, html: link([entry.description, entry.target, (entry.links ?? []).map((linked: any) => linked.name).filter(Boolean).join(', ')].filter(Boolean).join('. ')), choice: choosing.has(entry.name.trim().toLowerCase()) }))
    const lists = [
      { label: t('GivesSkills'), rows: await rows('skill', system.skillBonuses) },
      { label: t('GivesSpells'), rows: await rows('spell', system.spellBonuses) },
      // Bonuses picked from a list, which belong to no benefit ("+3 Rapier or Longsword Skill").
      { label: t('YouPick'), rows: effects.flatMap((effect: any) => { const choice = benefitOf(effect) ? null : readChoice(effect.flags?.crawlspace?.choice); return choice ? [{ html: link(choice.prompt || effect.name) }] : [] }) },
      { label: t('Penalties'), rows: [...(await Promise.all((system.skillDetriments ?? []).filter((entry: any) => entry.name).map((entry: any) => row('skill', entry, ranked(-Number(entry.penalty) || 0))))), ...(system.statSkillDetriments ?? []).map((entry: any) => ({ name: t('AllSkills', { stat: String(entry.stat).toUpperCase() }), ranks: signed(-Number(entry.penalty)), notes: entry.notes }))] },
      { label: game.i18n.localize('CRAWLSPACE.Build.HobbySkill'), rows: system.hobbySkill ? [await row('skill', { name: system.hobbySkill }, '')] : [] },
    ]
    return {
      name: doc.name,
      uuid: doc.uuid,
      img: doc.img,
      type: game.i18n.localize(`TYPES.Item.${doc.type}`),
      facts,
      prerequisites: system.prerequisites ? link(system.prerequisites) : '',
      description: await enrich(system.description ?? '', doc),
      lists: lists.filter((list) => list.rows.length),
      benefits: entries(system.benefits),
      detriments: entries(system.detriments),
      popularity: system.popularity ? link(system.popularity) : '',
    }
  }

  /** The choices as they stand, for the recap of a crawler being changed. */
  #choices() {
    return PAGES.filter(({ id }) => id !== 'recap').map(({ id }) => ({ label: this.pageLabel(id), ...this.#value(id) })).filter((entry) => entry.value)
  }

  /** The recap's list of what saving does. */
  #planLines(plan: Changes) {
    const { draft, before } = this
    const title = (key: string) => t(`Change.${key}`)
    const details = plan.pages.filter((id) => id === 'crawler' || isStage(id) || id in STORY_LABELS)
    const { left } = this.points
    const placing = plan.pages.includes('points') ? [{ text: t('Change.Points', { value: this.#value('points').value || '–', points: left }) }] : []
    const lines = [
      { label: title('Details'), rows: details.map((id) => ({ text: id === 'crawler' ? t('Change.Crawler', { name: draft.name.trim(), number: draft.crawlerNumber || '–' }) : isStage(id) ? t('Change.Field', { label: this.pageLabel(id), old: before!.backgrounds[id].name || '–', value: draft.backgrounds[id].name }) : t('Change.Story', { label: this.pageLabel(id) }) })) },
      { label: t('Step.Stats'), rows: [...placing, ...plan.stats.map(({ index, from, to }) => ({ text: `${attributes[index].code}: ${from} → ${to}` }))] },
      { label: t('SkillsSpells'), rows: plan.skills.map((change) => ({ text: t(change.to === null ? 'Change.Remove' : change.from === null ? 'Change.Add' : 'Change.Rank', { name: change.name, from: change.from, to: change.to }) })) },
      { label: title('Items'), rows: plan.gear.map((change) => ({ key: change.key, on: !this.skip.has(change.key), text: t(change.add ? 'Change.ItemAdd' : 'Change.ItemRemove', { name: change.quantity > 1 ? `${change.name} ×${change.quantity}` : change.name }) })) },
      { label: t('Step.Floor3'), rows: this.newBuilds.map((kind) => ({ text: t('Change.Field', { label: this.pageLabel(kind), old: this.#buildEntry(kind, this.has[kind])?.name ?? (String(this.actor.system.details[kind === 'race' ? 'race' : 'className'] ?? '').trim() || '–'), value: this.#buildEntry(kind)?.name }) })) },
    ]
    return lines.filter((group) => group.rows.length)
  }

  /** The gear page's search results, redrawn as the player types. */
  #results() {
    const list = this.element?.querySelector('.builder-results') as HTMLElement | null
    if (!list) return
    const words = this.search.toLowerCase().split(/\s+/).filter(Boolean)
    const found = words.length ? this.items.filter((item) => words.every((word) => item.name.toLowerCase().includes(word))) : []
    const escape = foundry.utils.escapeHTML
    const label = escape(t('AddItem'))
    list.innerHTML = found
      .slice(0, RESULTS)
      .map((item) => `<li data-uuid="${escape(item.uuid)}"><img src="${escape(item.img)}" alt=""><span><a data-action="openItem" data-uuid="${escape(item.uuid)}">${escape(item.name)}</a><small>${escape(game.i18n.localize(`TYPES.Item.${item.type}`))} · ${escape(item.source)}</small></span><button type="button" data-action="addItem" data-uuid="${escape(item.uuid)}" aria-label="${label}: ${escape(item.name)}" data-tooltip="${label}"><i class="fa-solid fa-plus"></i></button></li>`)
      .join('')
    const note = this.element.querySelector('.builder-results-note') as HTMLElement
    note.textContent = !words.length ? t('SearchFirst') : !found.length ? t('NoResults') : found.length > RESULTS ? t('MoreResults', { shown: RESULTS, count: found.length }) : ''
    const named = this.element.querySelector('[data-action="addNamed"]') as HTMLButtonElement
    named.hidden = !this.search.trim()
    named.querySelector('span')!.textContent = t('AddNamed', { name: this.search.trim() })
  }

  _onRender(context: any, options: any) {
    super._onRender(context, options)
    const root = this.element as HTMLElement
    // A page just opened starts at its top, with the picked option in view.
    const shown = `${this.page}:${this.page === 'gear' ? this.slot : ''}`
    if (shown !== this.#shown) {
      const opened = this.#shown.split(':')[0] !== this.page
      if (opened) root.querySelector('.builder-options')?.scrollTo(0, 0)
      root.querySelector('.builder-detail')?.scrollTo(0, 0)
      const show = () => root.querySelector('.builder-options [aria-pressed="true"]')?.scrollIntoView({ block: opened ? 'center' : 'nearest' })
      show()
      // A window just opened isn't at its full size yet.
      if (!this.#shown) setTimeout(show, 100)
      root.querySelector('.builder-nav [aria-current]')?.scrollIntoView({ block: 'nearest' })
      this.#shown = shown
    }
    const filter = root.querySelector<HTMLInputElement>('.builder-filter input')
    filter?.addEventListener('input', () => {
      const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean)
      for (const group of root.querySelectorAll<HTMLElement>('.builder-group')) {
        let left = 0
        for (const option of group.querySelectorAll<HTMLElement>('.builder-option')) {
          option.hidden = !words.every((word) => option.textContent!.toLowerCase().includes(word))
          if (!option.hidden) left++
        }
        group.hidden = !left
      }
    })
    const search = root.querySelector<HTMLInputElement>('.builder-search input')
    if (search) {
      search.addEventListener('input', () => {
        this.search = search.value
        this.#results()
      })
      this.#results()
    }
    for (const box of root.querySelectorAll<HTMLInputElement>('input[data-change]'))
      box.addEventListener('change', (event) => {
        event.stopPropagation()
        if (box.checked) this.skip.delete(box.dataset.change!)
        else this.skip.add(box.dataset.change!)
      })
    // Typing in either box filters the list; it isn't a choice to save.
    for (const input of [filter, search]) input?.addEventListener('change', (event) => event.stopPropagation())
  }

  storyOptions(key: (typeof builderStoryKeys)[number]) {
    return [
      ...bookStories[key],
      ...this.rows
        .filter((entry) => entry.content_type === 'reference_table' && entry.data.builderStory === key)
        .flatMap((entry) => (Array.isArray(entry.data.rows) ? entry.data.rows.map((row: any) => String(row?.[1] ?? '')).filter(Boolean) : [])),
    ]
  }

  recap() {
    const draft = this.draft
    const sheet = buildCrawler(draft, this.allRows, { noWeapon: draft.noWeapon })
    const inventory: { name: string; quantity: string | number }[] = sheet.inventory.map((item: any) => ({ name: item.name, quantity: item.quantity }))
    if (this.combat?.skillOnly && this.weapon && !draft.noWeapon) inventory.unshift({ name: this.weapon.name, quantity: 1 })
    inventory.push(...cleanExtras(draft.extras))
    return {
      sheet,
      backgrounds: builderStages.map((stage, index) => ({ label: this.pageLabel(stage), name: draft.backgrounds[stage].name, skills: draft.backgrounds[stage].skills.join(', '), rank: STAGE_RANKS[index] })),
      method: t(draft.statMode === 'array' ? 'StatArray' : 'StatRolled'),
      stats: attributes.map((attribute, index) => ({ label: attribute.code, value: draft.stats[index], mod: getAttributeModifier(draft.stats[index]) })),
      evade: crawlerEvade(sheet),
      perSlot: getAttributeModifier(draft.stats[2]),
      abilities: [...sheet.skills.map((entry: any) => ['skill', entry]), ...sheet.spells.map((entry: any) => ['spell', entry])].map(([type, entry]: any) => ({ name: entry.name, rank: entry.unenhancedRank, cooldown: entry.cooldown, uuid: this.#named(type, entry.name)?.uuid })),
      achievements: sheet.achievements,
      story: builderStoryKeys.map((key) => ({ label: t(`Story.${STORY_LABELS[key]}`), text: draft.story[key].trim() || t('NotSupplied') })),
      inventory,
      hotlist: sheet.hotlist.filter(Boolean).join(', '),
    }
  }

  /** The page before or after the open one; Race and Class are passed over until they can be picked. */
  #beside(by: 1 | -1) {
    let at = PAGES.findIndex((page) => page.id === this.page) + by
    while (PAGES[at] && ((isBuild(PAGES[at].id) && !this.buildsOpen) || (PAGES[at].id === 'points' && !this.actor))) at += by
    return PAGES[at]?.id ?? ''
  }

  /** Move to any page, in any order: the recap lists what is still missing. */
  goTo(page: string) {
    this.error = ''
    if (PAGES.some((entry) => entry.id === page)) this.page = page
    return this.render()
  }

  #setBackground(stage: BuilderStage, name: string) {
    this.draft.customOn = this.draft.customOn.filter((key) => key !== stage)
    this.draft.backgrounds[stage] = { name, skills: [...(this.#ticked.get(`${stage}:${name}`) ?? [])] }
  }

  static async #onChange(this: CharacterBuilder, _event: Event, _form: HTMLFormElement, formData: any) {
    const values = formData.object
    const draft = this.draft
    this.error = ''
    // A number box gives a number, or null when it's blank.
    const text = (key: string) => (values[key] === null || typeof values[key] === 'number' ? String(values[key] ?? '') : typeof values[key] === 'string' ? values[key] : undefined)
    for (const key of ['name', 'crawlerNumber', 'animal', 'size', 'clothing', 'usefulItem', 'weirdItem'] as const) if (text(key) !== undefined) draft[key] = text(key)!
    for (const key of builderStoryKeys) if (text(`story.${key}`) !== undefined) draft.story[key] = text(`story.${key}`)!
    if (isStage(this.page)) {
      const stage = this.page
      const chosen = draft.backgrounds[stage]
      const custom = draft.customOn.includes(stage)
      if (custom && text('custom.name') !== undefined) {
        draft.custom[stage] = cleanCustom({ name: text('custom.name')!, skills: [0, 1, 2].map((index) => text(`custom.skill.${index}`) ?? '') })
        chosen.name = draft.custom[stage]!.name
      }
      const names = custom ? cleanCustom(draft.custom[stage]).skills : (builderBackgroundOptions(this.rows, draft.species, stage).find((item) => item.name === chosen.name)?.skills ?? [])
      if (Object.keys(values).some((key) => key.startsWith('skill.'))) chosen.skills = [...new Set(names.filter((name, index) => name && values[`skill.${index}`] === true))].slice(0, 2)
      if (!custom) this.#ticked.set(`${stage}:${chosen.name}`, chosen.skills)
    }
    if (this.page === 'stats' && draft.sheetStats) draft.sheetStats = draft.sheetStats.map((value, index) => text(`stat.${index}`)?.trim() ?? value)
    else if (this.page === 'stats' && draft.statMode === 'array') {
      const changed = attributes.findIndex((_attribute, index) => text(`stat.${index}`) && text(`stat.${index}`) !== draft.stats[index])
      if (changed >= 0) draft.stats = assignStat(draft.stats, changed, text(`stat.${changed}`)!)
    }
    if (this.page === 'points') {
      draft.points = draft.points!.map((value, index) => text(`point.${index}`)?.trim() || (text(`point.${index}`) === undefined ? value : '0'))
      draft.other = draft.other!.map((value, index) => text(`other.${index}`)?.trim() || (text(`other.${index}`) === undefined ? value : '0'))
    }
    if (values.quantity !== undefined && this.slot.startsWith('extra-')) {
      const extra = draft.extras[Number(this.slot.slice(6))]
      if (extra) extra.quantity = cleanExtras([{ ...extra, quantity: Number(values.quantity) }])[0]?.quantity ?? 1
    }
    this.render()
  }

  static #onPage(this: CharacterBuilder, _event: Event, target: HTMLElement) {
    return this.goTo(target.dataset.page!)
  }

  /** An option in the middle column. */
  static #onChoose(this: CharacterBuilder, _event: Event, target: HTMLElement) {
    const { draft, page } = this
    const value = target.dataset.value ?? ''
    this.error = ''
    if (page === 'crawler') {
      if (value === draft.species) return
      const fresh = newBuilderDraft()
      Object.assign(draft, { species: value, backgrounds: fresh.backgrounds, combat: '', custom: {}, customOn: [], noWeapon: false })
      // Changing back brings the crawler's own choices back.
      if (this.before?.species === value) Object.assign(draft, foundry.utils.deepClone({ backgrounds: this.before.backgrounds, combat: this.before.combat, custom: this.before.custom, customOn: this.before.customOn, noWeapon: this.before.noWeapon }))
      this.#ticked.clear()
    } else if (isStage(page)) {
      if (value) this.#setBackground(page, value)
      else if (!draft.customOn.includes(page)) {
        const custom = (draft.custom[page] ??= cleanCustom())
        draft.customOn.push(page)
        draft.backgrounds[page] = { name: custom.name, skills: [] }
      }
    } else if (page === 'combat') {
      if (draft.combat !== value) draft.noWeapon = value === this.before?.combat ? this.before.noWeapon : false
      draft.combat = value
    } else if (page === 'stats') {
      if (value === draft.statMode) return
      // As applyStatCommand: the array starts over; roll mode shows the stats rolled so far.
      draft.statMode = value as Draft['statMode']
      draft.stats = value === 'array' ? ['2', '3', '4', '5', '6'] : [...(draft.rolledStats ?? ['', '', '', '', ''])]
    } else if (page === 'gear') this.slot = value
    else if (isBuild(page)) {
      this.looking[page] = value
      if (this.buildsOpen) this.picked[page] = value
    }
    else if (page in STORY_LABELS) draft.story[page as (typeof builderStoryKeys)[number]] = value
    this.render()
  }

  static #onBack(this: CharacterBuilder) {
    return this.goTo(this.#beside(-1) || this.page)
  }

  static async #onNext(this: CharacterBuilder) {
    if (this.page !== 'recap') return this.goTo(this.#beside(1))
    return this.actor ? this.save() : this.create()
  }

  /** A random background or story part for the open page. */
  static #onRoll(this: CharacterBuilder) {
    if (isStage(this.page)) {
      const options = builderBackgroundOptions(this.rows, this.draft.species, this.page)
      if (options.length) this.#setBackground(this.page, pick(options).name)
    } else if (this.page in STORY_LABELS) {
      const key = this.page as (typeof builderStoryKeys)[number]
      this.draft.story[key] = pick(this.storyOptions(key)) ?? ''
    }
    this.#shown = ''
    this.error = ''
    this.render()
  }

  static #onRollNumber(this: CharacterBuilder) {
    this.draft.crawlerNumber = randomCrawlerNumber()
    this.error = ''
    this.render()
  }

  static async #onRollStats(this: CharacterBuilder, _event: Event, target: HTMLElement) {
    const draft = this.draft
    if (draft.statMode !== 'roll' || this.busy) return
    const indexes = target.dataset.index !== undefined ? [Number(target.dataset.index)] : [0, 1, 2, 3, 4]
    this.busy = true
    try {
      const { id, values } = await rollStats(indexes, draft.name.trim())
      const rolled = [...(draft.rolledStats ?? ['', '', '', '', ''])]
      for (const index of indexes) {
        rolled[index] = values[index]
        draft.rollMessages[index] = id
      }
      draft.rolledStats = rolled
      draft.stats = [...rolled]
      this.error = ''
    } finally {
      this.busy = false
      this.render()
    }
  }

  static async #onOpenItem(this: CharacterBuilder, _event: Event, target: HTMLElement) {
    const doc = await this.#doc(target.dataset.uuid)
    if (!doc) return void ui.notifications.warn(t('CantOpen'))
    doc.sheet.render({ force: true })
  }

  static #onToggleWeapon(this: CharacterBuilder) {
    this.draft.noWeapon = !this.draft.noWeapon
    this.render()
  }

  #addExtra(entry: { name: string; uuid?: string }) {
    const { extras } = this.draft
    const same = extras.find((extra) => extra.name === entry.name && extra.uuid === entry.uuid)
    if (same) same.quantity++
    else if (extras.length >= MAX_EXTRAS) return
    else extras.push({ ...entry, quantity: 1 })
    this.render()
  }
  static #onAddItem(this: CharacterBuilder, _event: Event, target: HTMLElement) {
    const item = this.items.find((entry) => entry.uuid === target.dataset.uuid)
    if (item) this.#addExtra({ name: item.name, uuid: item.uuid })
  }
  static #onAddNamed(this: CharacterBuilder) {
    const name = this.search.trim().slice(0, 100)
    if (!name) return
    this.search = ''
    this.#addExtra({ name })
  }
  static #onRemoveItem(this: CharacterBuilder, _event: Event, target: HTMLElement) {
    this.draft.extras.splice(Number(target.dataset.index), 1)
    this.slot = 'add'
    this.render()
  }

  /** Randomize everything: fill every step with random, valid choices and go to the recap. */
  static #onRandomize(this: CharacterBuilder) {
    if (this.busy || this.actor) return
    try {
      const stories = Object.fromEntries(builderStoryKeys.map((key) => [key, this.storyOptions(key)]))
      this.draft = { ...this.draft, ...randomBuilderDraft(this.rows, this.draft, { stories }), customOn: [], noWeapon: false }
      this.error = ''
      this.seen = new Set(PAGES.map((page) => page.id))
      this.page = 'recap'
    } catch (error: any) {
      this.error = error.message
    }
    this.render()
  }

  /** A skill's, spell's or background's data for the crawler, from this game's content or by name alone. */
  async #newItem(type: string, name: string, uuid?: string) {
    const doc = (uuid ? await fromUuid(uuid) : null) ?? (type === 'skill' || type === 'spell' ? await findCompendiumEntry(type, name) : null)
    const data: any = doc ? game.items.fromCompendium(doc) : { name, type, system: {} }
    data._id = foundry.utils.randomID()
    return data
  }
  async #newSkill(change: SkillChange) {
    const { combat, draft } = this
    const own = change.page === 'combat' && combat && normalizeSkillName(combat.skill) === normalizeSkillName(change.name) ? this.#combatRow(combat) : null
    const data = await this.#newItem(change.type, change.name, (own ?? this.#named(change.type, change.name))?.uuid)
    foundry.utils.setProperty(data, 'system.rank.value', change.to)
    if (isStage(change.page)) foundry.utils.mergeObject(data, { flags: { crawlspace: { grantedBy: draft.backgrounds[change.page].name, backgroundStage: change.page, backgroundRank: change.to } } })
    return data
  }

  /** Put the changes on the crawler. Its race's and class's choices are asked first, so cancelling changes nothing. */
  async save() {
    const { actor, draft } = this
    const before = this.before!
    if (this.busy) return
    this.busy = true
    this.error = ''
    this.render()
    try {
      const issue = this.issues()[0]
      if (issue) throw new Error(issue.issue)
      if (!actor.isOwner) throw new Error(t('NotYours'))
      const builds: { doc: any; picks: BenefitPicks }[] = []
      for (const kind of this.newBuilds) {
        const doc = await fromUuid(this.picked[kind])
        if (!doc) throw new Error(t('CantOpen'))
        const picks = await chooseBenefits(actor, doc)
        if (!picks) throw new Error(t('SaveCancelled'))
        builds.push({ doc, picks })
      }
      // Read again: the crawler may have changed while the builder was open.
      const plan = this.changes()
      await withoutGrantedSkills(actor, () => this.#apply(plan, before))
      for (const { doc, picks } of builds) await applyBuildItem(actor, doc, picks)
      await keepCustomBackgrounds(customRows(draft).filter((_row, index) => {
        const stage = builderStages.filter((key) => draft.customOn.includes(key))[index]
        return plan.pages.includes(stage)
      }))
      ui.notifications.info(t('Saved', { name: actor.name }))
      await this.close()
      actor.sheet.render(true)
    } catch (error: any) {
      this.error = error.message
      this.busy = false
      this.render()
    }
  }

  async #apply(plan: Changes, before: Draft) {
    const { actor, draft, combat } = this
    const same = (a: string, b: string) => normalizeSkillName(a) === normalizeSkillName(b)
    // The points and other changes are read from the sheet each time; only which points went where is kept.
    const update: Record<string, any> = { 'flags.crawlspace.builder.draft': JSON.stringify({ ...draft, extras: cleanExtras(draft.extras), points: undefined, other: undefined }) }
    const { left } = this.points
    STAT_KEYS.forEach((key: string, index: number) => (update[`flags.crawlspace.builder.points.${key}`] = Math.floor(Number(draft.points![index]) || 0)))
    if (plan.pages.includes('points') || plan.pages.includes('stats')) {
      update['system.upkeep.allocatedThroughLevel'] = Math.max(1, Number(actor._source.system.details.level) || 1)
      update['system.upkeep.pendingStatPoints'] = Math.max(0, left)
    }
    const creates: any[] = []
    const updates: any[] = []
    const deletes = new Set<string>()

    for (const change of plan.skills) {
      const item = actor.items.find((entry: any) => entry.type === change.type && same(entry.name, change.name))
      if (change.to === null) item && deletes.add(item.id)
      else if (item) updates.push({ _id: item.id, 'system.rank.value': change.to })
      else creates.push(await this.#newSkill(change))
    }
    for (const stage of builderStages) {
      const { name } = draft.backgrounds[stage]
      if (!plan.pages.includes(stage) || same(name, before.backgrounds[stage].name)) continue
      for (const item of actor.items) if (item.type === 'background' && item.system.stage === stage) deletes.add(item.id)
      const row: any = this.allRows.find((entry) => entry.content_type === `background_${stage}` && entry.name === name && entry.data.species === draft.species)
      creates.push(await (async () => { const data = await this.#newItem('background', name, row?.uuid); if (!row?.uuid) Object.assign(data.system, { stage, species: draft.species, skills: row?.data.skills ?? [] }); return data })())
      update[`system.background.${stage}`] = name
    }
    const gear = plan.gear.filter((change) => !this.skip.has(change.key))
    for (const change of gear) {
      if (!change.add) {
        const item = this.#owned(change.name)
        const quantity = Number(item?.system.quantity) || 1
        if (item && quantity > change.quantity) updates.push({ _id: item.id, 'system.quantity': quantity - change.quantity })
        else if (item) deletes.add(item.id)
        continue
      }
      const doc = change.plain ? null : await this.#doc(change.uuid ?? this.#named('item', change.name)?.uuid)
      const data: any = doc && PHYSICAL_TYPES.includes(doc.type) ? itemCopy(doc, change.quantity) : { _id: foundry.utils.randomID(), name: change.name, type: 'loot', system: { quantity: change.quantity } }
      const potion = isManaPotionName(data.name) ? await consumableData(data) : null
      if (potion) Object.assign(data, { name: potion.name, type: potion.type, img: potion.img, system: { ...potion.system, quantity: change.quantity }, effects: potion.effects ?? [] })
      if (change.weapon && combat) armStartingWeapon([data], { name: data.name, skill: combat.skill, kind: 'weapon' })
      creates.push(data)
    }
    if (combat?.kind === 'unarmed' && plan.pages.includes('combat') && !actor.items.some((item: any) => item.type === 'achievement' && item.name === 'Unarmed Combat'))
      creates.push({ _id: foundry.utils.randomID(), name: 'Unarmed Combat', type: 'achievement', system: { reward: 'Bronze Weapon Box' } })
    await fillDamageData(creates)

    if (plan.pages.includes('crawler')) {
      update.name = draft.name.trim()
      if (actor.prototypeToken.name === actor.name) update['prototypeToken.name'] = update.name
      update['system.details.crawlerNumber'] = draft.crawlerNumber.trim()
      // A race picked on floor 3 is the crawler's race; before that it is what they walked in as.
      if (!actor.items.some((item: any) => item.type === 'race')) {
        update['system.details.race'] = draft.species === 'human' ? 'Human' : draft.animal.trim()
        update['system.details.size'] = draft.species === 'human' ? '4' : draft.size
      }
      if (draft.species !== before.species) update['system.details.aiFavor'] = Number(actor._source.system.details.aiFavor) + (draft.species === 'human' ? 1 : -1)
    }
    for (const { index, to } of plan.stats) update[`system.attributes.${STAT_KEYS[index]}.value`] = to
    for (const key of builderStoryKeys) if (plan.pages.includes(key)) update[`system.journal.${key}`] = toHtml(draft.story[key])

    // The sheet's own rows for what is gone go with it; a new starting spell goes on the hotlist, where it can be cast.
    const { system } = actor._source
    if (deletes.size) update['system.attacks'] = system.attacks.filter((row: any) => !deletes.has(row.sourceId) && !deletes.has(row.skillId))
    const hotlist = system.hotlist.items.map((id: string) => (deletes.has(id) ? '' : id))
    const spell = combat?.kind === 'spell' && plan.pages.includes('combat') ? (creates.find((item) => item.type === 'spell' && same(item.name, combat.skill))?._id ?? actor.items.find((item: any) => item.type === 'spell' && same(item.name, combat.skill))?.id) : ''
    if (spell && !hotlist.includes(spell)) {
      const free = hotlist.indexOf('')
      if (free >= 0) hotlist[free] = spell
      else if (hotlist.length < 10) hotlist.push(spell)
    }
    if (hotlist.join() !== system.hotlist.items.join()) update['system.hotlist.items'] = hotlist

    const full = actor.system.mana.value >= actor.system.mana.max
    if (creates.length) await actor.createEmbeddedDocuments('Item', creates, { keepId: true })
    if (updates.length) await actor.updateEmbeddedDocuments('Item', updates)
    if (deletes.size) await actor.deleteEmbeddedDocuments('Item', [...deletes].filter((id) => actor.items.has(id)))
    await actor.update(update)
    if (full && plan.stats.some(({ index }) => STAT_KEYS[index] === 'int')) await actor.update({ 'system.mana.value': actor.system.mana.max })
  }

  async create() {
    this.busy = true
    this.error = ''
    this.render()
    try {
      // Check here first, so a player sees mistakes before anything reaches the GM.
      const issue = this.issues()[0]
      if (issue) throw new Error(issue.issue)
      buildCrawler(this.draft, this.allRows)
      this.draft.weaponUuid = this.combat?.skillOnly ? this.weapon?.uuid : undefined
      // A made-up background is saved to the world, which can take the GM's permission.
      const here = game.user.isGM || (game.user.can('ACTOR_CREATE') && (!this.draft.customOn.length || game.user.can('ITEM_CREATE') || !game.users.activeGM))
      if (here) {
        const actor = await createBuiltCrawler(this.draft, game.user.id)
        await this.close()
        actor?.sheet.render(true)
        return
      }
      if (!game.users.activeGM) throw new Error(game.i18n.localize('CRAWLSPACE.Warn.NeedGM'))
      game.socket.emit('system.crawlspace', { type: 'buildCrawler', draft: this.draft, userId: game.user.id })
      ui.notifications.info(t('SentToGM'))
      // The builder stays open until the crawler arrives; a GM refusal shows as a notification.
      this.busy = false
      this.render()
    } catch (error: any) {
      this.error = error.message
      this.busy = false
      this.render()
    }
  }
}

/** Open the builder for a new crawler (with its name), or on one that already exists, at a page. */
export const openBuilder = (name: any = '', page = 'crawler') => {
  if (name?.documentName === 'Actor') {
    const actor = name
    if (actor.type !== 'crawler' || !actor.isOwner) return void ui.notifications.warn(t('NotYours'))
    const id = `crawl-character-builder-${actor.uuid.replace(/\./g, '-')}`
    const open = foundry.applications.instances.get(id)
    if (open) {
      open.bringToFront()
      return page === 'crawler' ? open : open.goTo(page)
    }
    const builder = new (CharacterBuilder as any)({ id, window: { title: t('TitleFor', { name: actor.name }) } })
    builder.actor = actor
    builder.page = page
    return builder.render(true)
  }
  const existing = foundry.applications.instances.get('crawl-character-builder')
  if (existing) return existing.bringToFront()
  const builder = new CharacterBuilder()
  builder.draft.name = name
  return builder.render(true)
}

/** A player's builder closes and their new crawler opens when the GM has made it. */
export function registerBuilder() {
  registerGmTool('saveBackgrounds', async (_userId, rows: any[]) => {
    const known = await catalogRows()
    const made = (Array.isArray(rows) ? rows : []).slice(0, 4).flatMap((row) => {
      const { name, skills } = cleanCustom({ name: row?.name, skills: row?.data?.skills })
      const [stage, species] = [row?.data?.stage, row?.data?.species === 'animal' ? 'animal' : 'human']
      if (!name || !isStage(stage) || known.some((entry) => entry.content_type === `background_${stage}` && entry.name.toLowerCase() === name.toLowerCase())) return []
      return [{ ...row, name, content_type: `background_${stage}`, data: { stage, species, skills } }]
    })
    await saveCustomBackgrounds(made)
  })
  Hooks.on('createActor', (actor: any) => {
    if (game.user.isGM || actor.flags?.crawlspace?.builder?.userId !== game.user.id) return
    foundry.applications.instances.get('crawl-character-builder')?.close()
    actor.sheet.render(true)
  })
}
