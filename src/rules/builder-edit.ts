/**
 * The character builder on a crawler that already exists (apps/builder.ts): reading its choices back, and what changing
 * them does to the sheet. Pure.
 *
 * A crawler made with the builder keeps its choices, so they come back as they were made. Any other crawler's are read
 * from its sheet as well as they can be. Saving works by difference: a skill the old choice gave loses the ranks that
 * choice gave it and the new one gains its own, so ranks and stat points earned in play stay.
 */
import { builderBackgroundOptions, newBuilderDraft, type BuilderCatalogEntry } from '../crawlspace-shared/shared/characterBuilder'
import { builderStages, builderStoryKeys, type BuilderCombat, type BuilderStage } from '../crawlspace-shared/shared/characterBuilderCatalog'
import { normalizeSkillName } from '../crawlspace-shared/shared/characterSheetRules'
import { baseAttackOf, cleanExtras, isStage, PAGES, pageIssue, type Draft, type ExtraItem, type Issue } from './builder-pages'

/** The rank each stage's skills start at: childhood, adolescence, career, hobby. */
export const STAGE_RANKS = [1, 1, 3, 2]
/** The rank of the starting attack and the combat choice. */
const COMBAT_RANK = 3
/** Ranks a change of choice can bring a skill up to. */
const MAX_RANK = 15

export type OwnedSkill = { type: 'skill' | 'spell'; name: string; rank: number; stage?: string; granted?: boolean }
/** What the builder reads from a crawler. */
export type CrawlerRead = {
  name: string
  number: string
  race: string
  size: string
  floor: number
  /** The crawler's own base stats, STR to CHA, without what its race, class and items add. */
  stats: string[]
  level: number
  /** The level stat points have been placed through, and points left over from those levels. */
  allocated: number
  banked: number
  /** Stat points placed, by stat, once they are kept track of; and points from potions. */
  points: number[] | null
  potions: number[]
  backgrounds: Record<BuilderStage, { name: string; skills: string[] }>
  skills: OwnedSkill[]
  weapons: { name: string; skill: string }[]
  hotlist: string[]
  story: Draft['story']
  /** The choices the builder kept, and how its stats were set when it kept nothing else. */
  saved?: Partial<Draft> | null
  statMode?: string
}

export const freshDraft = (): Draft => ({ ...newBuilderDraft(), rollMessages: [], custom: {}, customOn: [], extras: [], noWeapon: false })
const number = (value: unknown) => Math.floor(Number(value) || 0)
const same = (a: unknown, b: unknown) => normalizeSkillName(String(a ?? '')) === normalizeSkillName(String(b ?? ''))
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

/** Human or animal: whichever the backgrounds belong to, else whichever starting attack it has. */
function speciesOf(read: CrawlerRead, rows: BuilderCatalogEntry[]): Draft['species'] {
  const score = (species: Draft['species']) =>
    builderStages.filter((stage) => read.backgrounds[stage].name && builderBackgroundOptions(rows, species, stage).some((option) => same(option.name, read.backgrounds[stage].name))).length
  const [human, animal] = [score('human'), score('animal')]
  if (human !== animal) return animal > human ? 'animal' : 'human'
  const has = (name: string) => read.skills.some((skill) => skill.type === 'skill' && same(skill.name, name) && skill.rank >= COMBAT_RANK)
  return has('Slice Attack') && !has('Unarmed Combat') ? 'animal' : 'human'
}

/** One stage as the sheet has it: its background, and the two of its skills the crawler most likely took. */
function readStage(draft: Draft, read: CrawlerRead, rows: BuilderCatalogEntry[], stage: BuilderStage) {
  const found = read.backgrounds[stage]
  const rank = STAGE_RANKS[builderStages.indexOf(stage)]
  const option = builderBackgroundOptions(rows, draft.species, stage).find((entry) => same(entry.name, found.name))
  const names = option?.skills ?? found.skills
  const others = builderStages.filter((key) => key !== stage).flatMap((key) => draft.backgrounds[key].skills)
  const owned = names
    .map((name) => ({ name, owned: read.skills.find((skill) => skill.type === 'skill' && same(skill.name, name)) }))
    .filter((entry) => entry.name && entry.owned && !others.some((other) => same(other, entry.name)))
    // Marked as this stage's first, then those at least at the rank it gives.
    .sort((a, b) => Number(b.owned!.stage === stage) - Number(a.owned!.stage === stage) || Number(b.owned!.rank >= rank) - Number(a.owned!.rank >= rank))
  const picked = owned.slice(0, 2).map((entry) => entry.name)
  draft.customOn = draft.customOn.filter((key) => key !== stage)
  draft.backgrounds[stage] = { name: option?.name ?? found.name, skills: names.filter((name) => picked.includes(name)) }
  if (!option && found.name) {
    draft.customOn.push(stage)
    draft.custom[stage] = { name: found.name, skills: [0, 1, 2].map((index) => names[index] ?? '') }
  }
}

/** The combat choice that best fits what the crawler has: its skill (and effect) at Rank 3 or more, then its weapon. */
function readCombat(draft: Draft, read: CrawlerRead, combats: BuilderCombat[]) {
  const taken = [baseAttackOf(draft), ...builderStages.flatMap((stage) => draft.backgrounds[stage].skills)]
  const rankOf = (type: string, name: string) => read.skills.find((skill) => skill.type === type && same(skill.name, name))?.rank ?? 0
  let best: { combat: BuilderCombat; score: number } | null = null
  for (const combat of combats) {
    const spell = combat.kind === 'spell'
    const rank = rankOf(spell ? 'spell' : 'skill', combat.skill)
    if (rank < COMBAT_RANK || (!spell && taken.some((name) => same(name, combat.skill)))) continue
    if (combat.effect && rankOf('skill', combat.effect) < COMBAT_RANK) continue
    const score =
      rank +
      (combat.effect ? 20 : 0) +
      (combat.kind === 'weapon' && read.weapons.some((weapon) => same(weapon.name, combat.name)) ? 40 : 0) +
      (combat.kind === 'weapon' && read.weapons.some((weapon) => same(weapon.skill, combat.skill)) ? 20 : 0) +
      (spell && read.hotlist.some((name) => same(name, combat.skill)) ? 20 : 0) +
      (same(combat.name, combat.skill) ? 0.5 : 0)
    if (!best || score > best.score) best = { combat, score }
  }
  return best?.combat
}

/** Stat points a crawler gets for each level after the first. */
const POINTS_PER_LEVEL = 3
const total = (values: unknown[] = []) => values.reduce<number>((sum, value) => sum + number(value), 0)
/**
 * Fill in the points placed since creation, and whatever else changed each stat, from what the sheet says beyond the
 * starting stats. Points placed before they were kept track of are recognised when they account for all of it.
 */
function readPoints(draft: Draft, read: CrawlerRead) {
  const start = draft.sheetStats ?? draft.stats
  const rest = read.stats.map((value, index) => number(value) - number(start[index]) - read.potions[index])
  const placed = (read.allocated - 1) * POINTS_PER_LEVEL - read.banked
  const points = read.points ?? (placed > 0 && total(rest) === placed && rest.every((value) => value >= 0) ? rest : [0, 0, 0, 0, 0])
  draft.points = points.map(String)
  draft.other = rest.map((value, index) => String(value - points[index]))
}

/**
 * Points left to place. Ones placed before they were kept track of are somewhere in the starting stats or the other
 * changes, so taking them out of there gives them back to place.
 */
export function pointsLeft(before: Draft, after: Draft, read: Pick<CrawlerRead, 'level' | 'allocated' | 'banked'>) {
  const waiting = Math.max(0, read.level - Math.max(1, read.allocated)) * POINTS_PER_LEVEL + read.banked
  const unknown = Math.max(0, (Math.max(1, read.allocated) - 1) * POINTS_PER_LEVEL - read.banked - total(before.points))
  const elsewhere = (draft: Draft) => total(draft.sheetStats) + total(draft.other)
  const moved = Math.min(unknown, Math.max(0, elsewhere(before) - elsewhere(after)))
  return { waiting, unknown, left: waiting + moved - (total(after.points) - total(before.points)) }
}

/** The builder's choices for a crawler: the ones it was built with, brought up to date, or read from its sheet. */
export function readCrawler(read: CrawlerRead, rows: BuilderCatalogEntry[], combats: BuilderCombat[]): Draft {
  const fresh = freshDraft()
  const saved = read.saved ? clone(read.saved) : null
  const draft: Draft = saved ? { ...fresh, ...saved, backgrounds: { ...fresh.backgrounds, ...saved.backgrounds }, extras: cleanExtras(saved.extras) } : fresh
  Object.assign(draft, { name: read.name, crawlerNumber: read.number, story: { ...fresh.story, ...read.story } })
  if (!saved) {
    draft.species = speciesOf(read, rows)
    if (draft.species === 'animal') Object.assign(draft, { animal: read.race, size: ['2', '3', '4'].includes(read.size) ? read.size : '4' })
  }
  for (const stage of builderStages) {
    // A made-up background is in the list once it has been saved.
    const kept = draft.backgrounds[stage]
    if (draft.customOn.includes(stage)) {
      const option = builderBackgroundOptions(rows, draft.species, stage).find((entry) => same(entry.name, kept.name))
      if (option && kept.skills.every((name) => option.skills.includes(name))) draft.customOn = draft.customOn.filter((key) => key !== stage)
    }
    // The sheet wins when its background was changed there.
    if (read.backgrounds[stage].name && !same(read.backgrounds[stage].name, kept.name)) readStage(draft, read, rows, stage)
  }
  if (saved) {
    readPoints(draft, read)
    return draft
  }

  const start = read.stats.map((value, index) => String(number(value) - (read.points?.[index] ?? 0) - read.potions[index]))
  if (start.every((value) => /^[2-6]$/.test(value)) && read.floor < 3 && (read.statMode === 'roll' || [...start].sort().join() === '2,3,4,5,6')) {
    draft.statMode = read.statMode === 'roll' ? 'roll' : 'array'
    draft.stats = start
    draft.rolledStats = draft.statMode === 'roll' ? [...start] : null
  } else draft.sheetStats = start
  readPoints(draft, read)

  const combat = readCombat(draft, read, combats)
  draft.combat = combat?.name ?? ''
  draft.noWeapon = !(combat?.kind === 'weapon' && read.weapons.some((weapon) => same(weapon.name, combat.name)))
  return draft
}

// ---------- What changing them does ----------

type Grant = { type: 'skill' | 'spell'; name: string; rank: number; page: string }
/** The skills and spells the choices give, at the ranks they start at. */
function grants(draft: Draft, combat: BuilderCombat | undefined): Grant[] {
  return [
    ...builderStages.flatMap((stage, index) => draft.backgrounds[stage].skills.map((name) => ({ type: 'skill' as const, name, rank: STAGE_RANKS[index], page: stage as string }))),
    { type: 'skill', name: baseAttackOf(draft), rank: COMBAT_RANK, page: 'crawler' },
    ...(combat ? [{ type: combat.kind === 'spell' ? ('spell' as const) : ('skill' as const), name: combat.skill, rank: COMBAT_RANK, page: 'combat' }] : []),
    ...(combat?.effect ? [{ type: 'skill' as const, name: combat.effect, rank: COMBAT_RANK, page: 'combat' }] : []),
  ]
}

/** The starting items: what the combat choice brings, the four gear slots and the added items. */
function startingItems(draft: Draft, combat: BuilderCombat | undefined, weapon: { name: string; uuid?: string } | null): (ExtraItem & { weapon?: boolean; plain?: boolean })[] {
  // The useful and weird items are only names; clothing is the item with that name when there is one.
  const named = (name: string, plain: boolean) => (name.trim() ? [{ name: name.trim(), quantity: 1, plain }] : [])
  return [
    ...(weapon && !draft.noWeapon ? [{ ...weapon, quantity: 1, weapon: true }] : []),
    ...(combat?.kind === 'spell' ? [{ name: 'Mana Potion', quantity: 5 }] : []),
    ...(combat?.kind === 'unarmed' ? [{ name: 'Bronze Weapon Box', quantity: 1 }] : []),
    ...named(draft.clothing, false),
    ...named(draft.usefulItem, true),
    ...named(draft.weirdItem, true),
    ...cleanExtras(draft.extras),
  ]
}

export type SkillChange = { type: 'skill' | 'spell'; name: string; page: string; from: number | null; to: number | null }
/** `add` puts the item in the inventory; otherwise it comes out. */
export type GearChange = { key: string; add: boolean; name: string; quantity: number; uuid?: string; weapon?: boolean; plain?: boolean }
export type Changes = {
  /** Pages whose choices are different. */
  pages: string[]
  skills: SkillChange[]
  stats: { index: number; from: number; to: number }[]
  gear: GearChange[]
}
export type Choice = { draft: Draft; combat?: BuilderCombat; weapon?: { name: string; uuid?: string } | null }

/** One page's choices, to compare. */
function pageValue(draft: Draft, page: string) {
  if (page === 'crawler') return [draft.name.trim(), draft.crawlerNumber.trim(), draft.species, ...(draft.species === 'animal' ? [draft.animal.trim(), draft.size] : [])]
  if (isStage(page)) return [draft.backgrounds[page].name, [...draft.backgrounds[page].skills].sort(), draft.customOn.includes(page) ? draft.custom[page] : null]
  if (page === 'combat') return draft.combat
  if (page === 'stats') return draft.sheetStats ?? draft.stats
  if (page === 'points') return [draft.points?.map(number), draft.other?.map(number)]
  if (page === 'gear') return [draft.noWeapon, draft.clothing.trim(), draft.usefulItem.trim(), draft.weirdItem.trim(), draft.extras]
  if ((builderStoryKeys as readonly string[]).includes(page)) return draft.story[page as keyof Draft['story']].trim()
  return null
}
export const pageChanged = (before: Draft, after: Draft, page: string) => JSON.stringify(pageValue(before, page)) !== JSON.stringify(pageValue(after, page))


/** What the new choices change on the sheet as it is now. */
export function planChanges(before: Choice, after: Choice, read: Pick<CrawlerRead, 'skills' | 'stats'>): Changes {
  const pages = PAGES.map((page) => page.id).filter((id) => pageChanged(before.draft, after.draft, id))
  const old = grants(before.draft, before.combat)
  const next = grants(after.draft, after.combat)
  const key = (entry: { type: string; name: string }) => `${entry.type}:${normalizeSkillName(entry.name)}`
  // A page that was blank had nothing to tell from: filling it in names what the crawler has, so ranks aren't added on top.
  const blank = (page: string) => (isStage(page) ? !before.draft.backgrounds[page].skills.length : page === 'combat' && !before.combat)
  const skills: SkillChange[] = []
  for (const id of new Set([...old, ...next].map(key))) {
    const was = old.find((entry) => key(entry) === id)
    const now = next.find((entry) => key(entry) === id)
    if (was?.rank === now?.rank) continue
    const owned = read.skills.find((skill) => key(skill) === id)
    if (!now && !owned) continue
    const current = owned?.rank ?? 0
    const filling = !!now && !was && blank(now.page)
    const sum = filling ? Math.max(current, now.rank) : current - (was?.rank ?? 0) + (now?.rank ?? 0)
    const to = Math.max(0, Math.min(sum, Math.max(MAX_RANK, current)))
    // Nothing left of it: it goes, unless a race, class or item gives it ranks too.
    const change: SkillChange = { type: (now ?? was)!.type, name: owned?.name ?? now!.name, page: (now ?? was)!.page, from: owned ? current : null, to: !now && to <= 0 && !owned?.granted ? null : to }
    if (change.from !== change.to) skills.push(change)
  }

  const statOf = (draft: Draft, index: number) => number((draft.sheetStats ?? draft.stats)[index]) + number(draft.points?.[index]) + number(draft.other?.[index])
  const stats = read.stats.flatMap((_value, index) => {
    const by = statOf(after.draft, index) - statOf(before.draft, index)
    const from = number(read.stats[index])
    return by ? [{ index, from, to: Math.max(0, from + by) }] : []
  })

  const gear: GearChange[] = []
  const [had, has] = [startingItems(before.draft, before.combat, before.weapon ?? null), startingItems(after.draft, after.combat, after.weapon ?? null)]
  const itemKey = (item: ExtraItem) => normalizeSkillName(item.name)
  const count = (items: ExtraItem[], id: string) => items.filter((item) => itemKey(item) === id).reduce((sum, item) => sum + item.quantity, 0)
  for (const id of new Set([...had, ...has].map(itemKey))) {
    const by = count(has, id) - count(had, id)
    if (!by) continue
    const item = (by > 0 ? has : had).find((entry) => itemKey(entry) === id)!
    gear.push({ key: `${by > 0 ? 'add' : 'remove'}:${id}`, add: by > 0, name: item.name, quantity: Math.abs(by), ...(item.uuid ? { uuid: item.uuid } : {}), ...(item.weapon ? { weapon: true } : {}), ...(item.plain ? { plain: true } : {}) })
  }
  return { pages, skills, stats, gear }
}

/** What a page still needs on a crawler that already exists: only what was changed is checked. `left`: see pointsLeft. */
export function editIssue(before: Draft, after: Draft, rows: BuilderCatalogEntry[], combat: BuilderCombat | undefined, page: string, left = 0): Issue | null {
  const changed = (id: string) => pageChanged(before, after, id)
  if (page === 'crawler') {
    if (!after.name.trim()) return { key: 'Issue.Name' }
    return changed(page) && (after.crawlerNumber !== before.crawlerNumber || after.species !== before.species || after.animal !== before.animal) ? pageIssue(after, rows, page) : null
  }
  if (isStage(page)) return changed(page) ? pageIssue(after, rows, page) : null
  if (page === 'combat') return changed(page) || (after.combat && builderStages.some(changed)) ? pageIssue(after, rows, page) : null
  if (page === 'points' && (changed(page) || changed('stats'))) {
    if ([...(after.points ?? []), ...(after.other ?? [])].some((value) => !/^-?\d{1,4}$/.test(value.trim())) || after.points?.some((value) => number(value) < 0)) return { key: 'Issue.WholePoints' }
    return left < 0 ? { key: 'Issue.TooManyPoints', data: { points: String(-left) } } : null
  }
  if (page === 'stats' && (changed(page) || changed('combat'))) {
    if (!after.sheetStats) return pageIssue(after, rows, page)
    if (after.sheetStats.some((value) => !/^\d{1,4}$/.test(value.trim()))) return { key: 'Issue.WholeStats' }
    if (combat?.kind === 'spell' && changed('combat') && number(after.sheetStats[1]) < 4) return { key: 'Issue.SpellInt' }
  }
  return null
}

// ---------- Names in text ----------

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
/**
 * A benefit's text as HTML, with the skills and spells it names as links. Names count only as written (Stealth, not
 * stealth), whole, and longest first. One plain word starting a sentence is just that word ("Climb most walls") unless
 * "Skill" or "Spell" follows it, alone or at the end of a list.
 */
export function linkNames(text: string, names: Map<string, string>): string {
  const list = [...names.keys()].filter((name) => name.length > 2 && !/^(skill|spell)s?$/i.test(name)).sort((a, b) => b.length - a.length)
  if (!list.length) return escape(text)
  const pattern = new RegExp(`(?<![\\p{L}\\d])(?:${list.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\d])`, 'gu')
  let html = ''
  let at = 0
  for (const match of text.matchAll(pattern)) {
    const end = match.index + match[0].length
    const starts = !text.slice(0, match.index).trim() || /[.!?:]\s*$/.test(text.slice(0, match.index))
    if (starts && !/\s/.test(match[0]) && !/^(?:,?\s+(?:(?:and|or)\s+)?[A-Z][\w'’-]*)*\s+(?:Skills?|Spells?)\b/.test(text.slice(end))) continue
    html += `${escape(text.slice(at, match.index))}<a data-action="openItem" data-uuid="${escape(names.get(match[0])!)}">${escape(match[0])}</a>`
    at = end
  }
  return html + escape(text.slice(at))
}
