/**
 * Worship in play (rules/worship.ts): a crawler's `deity` item holds their standing, and this offers what the rules
 * ask for: the ranking, the daily offering, the tithe on looted gold, offenses and penance, Boons, Divine Debuffs and
 * smites. When the game day turns over, the GM gets a card naming everyone who made no offering. Nothing punishes a
 * crawler by itself: the GM answers the card, and deals out the rest from the Faith panel (Character tab).
 */
import { STATS, STAT_KEYS, type StatKey } from '../config'
import { levelPetsWith } from './pets'
import { gameDay } from '../game-day'
import { rankCap } from '../effects/rank-cap'
import { advances } from '../rules/upkeep'
import {
  BOON_DAYS,
  BOONS,
  DIVINE_DEBUFFS,
  SMITES,
  benefitTier,
  boonChanges,
  boonStat,
  commitOffense,
  divineDebuffChanges,
  forgive,
  freshWorship,
  fromDie,
  isWorshiper,
  makeOffering,
  owesOffering,
  payPenance,
  settleDay,
  tithePercent,
  titheOn,
  type Boon,
  type DivineDebuff,
  type Worship,
} from '../rules/worship'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Worship.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Worship.${key}`))
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const { DialogV2 } = foundry.applications.api
const DAY_TEXT = '30 hours'

export const deityOf = (actor: any) => actor?.items?.find((item: any) => item.type === 'deity') ?? null
const stateOf = (deity: any): Worship => ({ ...freshWorship(), ...(deity.system.worship.toObject?.() ?? foundry.utils.deepClone(deity.system.worship)) })
const save = (deity: any, state: Worship) => deity.update({ 'system.worship': state })
const names = (text: unknown) => String(text ?? '').split(/,(?![^()]*\))/).map((name) => name.trim()).filter(Boolean)
const statKey = (text: unknown): StatKey | undefined => STAT_KEYS.find((key) => [STATS[key].code, STATS[key].label].some((name) => name.toLowerCase() === String(text ?? '').trim().toLowerCase()))
const floorOf = (actor: any) => Math.floor(Number(actor.system.details.floor) || 0)

const post = (icon: string, title: string, lines: string[], { whisper = false, buttons = '', flags = {} }: { whisper?: boolean; buttons?: string; flags?: Record<string, unknown> } = {}) =>
  ChatMessage.create({
    speaker: { alias: game.i18n.localize('CRAWLSPACE.Combat.SystemAI') },
    ...(whisper ? { whisper: ChatMessage.getWhisperRecipients('GM') } : {}),
    content: `<div class="crawl-card worship-card"><h4 class="card-title"><i class="fa-solid ${icon}"></i> ${esc(title)}</h4>${lines.map((line) => `<p>${line}</p>`).join('')}${buttons ? `<div class="card-buttons" data-gm-only>${buttons}</div>` : ''}</div>`,
    flags: { crawlspace: { kind: 'worship', ...flags } },
  })

const smiteButton = (actor: any) => `<button type="button" data-crawl-action="worship-smite" data-actor="${esc(actor.uuid)}"><i class="fa-solid fa-bolt-lightning"></i> ${esc(t('Smite'))}</button>`

/** Ask for one of some choices; null when closed. A single choice needs no asking. */
async function pick(title: string, label: string, options: { value: string; label: string }[]): Promise<string | null> {
  if (options.length < 2) return options[0]?.value ?? null
  return DialogV2.prompt({
    window: { title },
    classes: ['crawlspace'],
    rejectClose: false,
    content: `<label>${esc(label)} <select name="choice">${options.map((option) => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join('')}</select></label>`,
    ok: { callback: (_event: Event, button: any) => button.form.elements.choice.value },
  })
}

const confirm = (title: string, text: string) => DialogV2.confirm({ window: { title }, classes: ['crawlspace'], content: `<p>${esc(text)}</p>`, rejectClose: false })

/* Standing ------------------------------------------------------------------------------------------------------ */

const fallenEffect = (actor: any) => actor.effects.find((effect: any) => effect.flags?.crawlspace?.fallenFromGrace)

/** The ranking in the church. A Zealot also picks the signature Skill that can reach Rank 16. */
export async function setRanking(actor: any, tier: number) {
  const deity = deityOf(actor)
  if (!deity) return
  const state = stateOf(deity)
  const next = Math.max(0, Math.min(3, Math.floor(tier)))
  if (next === state.tier) return
  if (!next) return leaveFaith(actor)
  if (state.fallen || fallenEffect(actor)) return ui.notifications.warn(t('CannotWorship', { name: actor.name }))
  if (next === 3 && !deity.effects.some((effect: any) => effect.flags?.crawlspace?.zealotGift)) {
    const stat = statKey(deity.system.favoredStat)
    const signature = [...names(deity.system.favoredSkills), ...names(deity.system.favoredSpells)]
    const skill = signature.length ? await pick(t('Zealot'), t('ZealotSkill'), signature.map((name) => ({ value: name, label: name }))) : ''
    if (skill === null) return
    const changes = [
      ...(stat ? [{ key: `system.attributes.${stat}.bonus`, type: 'add', value: 5, phase: 'initial' }] : []),
      ...(skill ? [{ key: 'rankCap', type: 'crawlspace.special', value: JSON.stringify({ target: skill, value: '16' }), phase: 'initial' }] : []),
    ]
    if (changes.length) await deity.createEmbeddedDocuments('ActiveEffect', [{ name: t('ZealotGift', { deity: deity.name }), img: deity.img, transfer: true, system: { changes }, flags: { crawlspace: { zealotGift: true, worshipTier: 3 } } }])
  }
  // The day they join counts: the first offering is due tomorrow.
  await save(deity, { ...state, tier: next, ...(state.tier ? {} : { offeredDay: gameDay(), streak: 0, missed: 0 }) })
  await post('fa-place-of-worship', deity.name, [esc(t('Ranked', { name: actor.name, rank: t(`Tier.${next}`), deity: deity.name, tithe: tithePercent({ ...state, tier: next }) }))])
}

/** Leaving by choice: the god smites those who do. */
export async function leaveFaith(actor: any) {
  const deity = deityOf(actor)
  if (!deity || !(await confirm(t('Leave'), t('LeaveAsk', { name: actor.name, deity: deity.name })))) return
  await clearDivineDebuffs(actor)
  await save(deity, freshWorship())
  await post('fa-person-walking-arrow-right', deity.name, [esc(t('Left', { name: actor.name, deity: deity.name }))], { buttons: smiteButton(actor) })
}

export async function offer(actor: any) {
  const deity = deityOf(actor)
  if (!deity) return
  const made = makeOffering(stateOf(deity), gameDay())
  if (!made.made) return ui.notifications.info(t('AlreadyOffered'))
  await save(deity, made.state)
  // The debuff a second missed day brought lifts; a Shunned worshiper's waits for penance.
  if (!made.state.shunned) await clearDivineDebuffs(actor)
  await post('fa-hands-praying', deity.name, [esc(t('Offered', { name: actor.name, deity: deity.name, streak: made.state.streak })), ...(made.boon ? [esc(t('BoonEarned', { name: actor.name, days: BOON_DAYS }))] : [])], { buttons: made.boon ? boonButton(actor) : '' })
}

const boonButton = (actor: any) => `<button type="button" data-crawl-action="worship-boon" data-actor="${esc(actor.uuid)}"><i class="fa-solid fa-gift"></i> ${esc(t('Boon'))}</button>`

/** Looted gold: the god's share is noted as owed (the shrine gets it when the crawler pays). */
export async function oweTithe(actor: any, gold: number) {
  const deity = actor?.type === 'crawler' ? deityOf(actor) : null
  const state = deity && stateOf(deity)
  const share = state ? titheOn(gold, state) : 0
  if (share) await deity.update({ 'system.worship.owed': state.owed + share })
}

export async function payTithe(actor: any) {
  const deity = deityOf(actor)
  if (!deity) return
  const owed = stateOf(deity).owed
  const gold = Math.floor(Number(actor.system.details.gold) || 0)
  const paid = Math.min(owed, gold)
  if (!paid) return ui.notifications.info(t(owed ? 'NoGold' : 'NothingOwed'))
  await actor.update({ 'system.details.gold': gold - paid })
  await deity.update({ 'system.worship.owed': owed - paid })
  await post('fa-coins', deity.name, [esc(t('Paid', { name: actor.name, gold: paid.toLocaleString(), deity: deity.name })), ...(owed > paid ? [esc(t('StillOwed', { gold: (owed - paid).toLocaleString() }))] : [])])
}

/* The GM's answers ---------------------------------------------------------------------------------------------- */

async function offense(actor: any) {
  const deity = deityOf(actor)
  if (!deity) return
  const { state, result } = commitOffense(stateOf(deity))
  await save(deity, state)
  if (result === 'smite') return post('fa-bolt-lightning', deity.name, [esc(t('ThirdOffense', { name: actor.name, deity: deity.name }))], { buttons: smiteButton(actor) })
  await post('fa-ban', deity.name, [esc(t('Shunned', { name: actor.name, deity: deity.name, tithe: tithePercent(state) }))])
  await divineDebuff(actor)
}

async function penance(actor: any) {
  const deity = deityOf(actor)
  if (!deity) return
  await save(deity, payPenance(stateOf(deity)))
  await clearDivineDebuffs(actor)
  await post('fa-dove', deity.name, [esc(t('Atoned', { name: actor.name, deity: deity.name }))])
}

async function pardon(actor: any) {
  const deity = deityOf(actor)
  if (deity) await save(deity, forgive(stateOf(deity)))
  await clearDivineDebuffs(actor)
  await fallenEffect(actor)?.delete()
}

async function clearDivineDebuffs(actor: any) {
  const effects = actor.effects.filter((effect: any) => effect.flags?.crawlspace?.divineDebuff)
  if (effects.length) await actor.deleteEmbeddedDocuments('ActiveEffect', effects.map((effect: any) => effect.id))
}

const giveEffect = (actor: any, data: { name: string; img: string; type: 'buff' | 'debuff'; until: string; text: string; changes?: any[]; flags?: Record<string, unknown> }) =>
  actor.createEmbeddedDocuments('ActiveEffect', [{ name: data.name, img: data.img, description: `<p>${esc(data.text)}</p>`, system: { conditionType: data.type, durationText: data.until, changes: data.changes ?? [] }, flags: { crawlspace: data.flags ?? {} } }])

/** A Divine Debuff (d8, or the GM's choice), lasting until the crawler makes amends. */
export async function divineDebuff(actor: any, chosen?: DivineDebuff) {
  const roll = chosen ? null : await new Roll('1d8').evaluate()
  const kind = chosen ?? fromDie(DIVINE_DEBUFFS, roll!.total)
  const text = t(`Debuff.${kind}`)
  if (kind === 'muted') {
    const muted = await actor.addDebuff('muted')
    // Not the usual five minutes or one fight: it lasts until amends are made.
    await muted?.update?.({ 'duration.value': null, 'duration.expiry': null, 'system.durationText': t('UntilAmends'), 'flags.crawlspace.divineDebuff': kind })
  } else {
    const changes = divineDebuffChanges(kind, {
      stats: Object.fromEntries(STAT_KEYS.map((key) => [key, Number(actor.system.attributes[key].total) || 0])),
      skills: actor.items.filter((item: any) => item.type === 'skill').map((item: any) => ({ name: item.name, rank: Number(item.system.rank.total) || 0 })),
      move: Number(actor.system.move?.total) || 0,
    })
    await giveEffect(actor, { name: t('DebuffName', { kind: t(`DebuffKind.${kind}`) }), img: 'icons/svg/lightning.svg', type: 'debuff', until: t('UntilAmends'), text, changes: changes ?? [], flags: { divineDebuff: kind } })
  }
  await post('fa-skull', t('DivineDebuff'), [`${roll ? `<b>${roll.total}</b> · ` : ''}${esc(t('Suffers', { name: actor.name, text }))}`])
}

/** Skills and Spells the crawler attacks with, for the Boons that improve one. */
const attackNames = (actor: any) => actor.items.filter((item: any) => ['skill', 'spell'].includes(item.type) && (item.system.isAttack || item.system.damage?.formula) && (item.type === 'spell' || Number(item.system.rank.total) > 0))

/** A Boon (d8, or the GM's choice), with whatever it needs picked. */
export async function grantBoon(actor: any, chosen?: Boon) {
  const deity = deityOf(actor)
  if (!deity) return
  let kind = chosen
  if (!kind) {
    const answer = await pick(t('Boon'), t('BoonWhich'), [{ value: 'roll', label: t('RollD8') }, ...BOONS.map((boon) => ({ value: boon, label: t(`BoonKind.${boon}`) }))])
    if (!answer) return
    kind = answer === 'roll' ? fromDie(BOONS, (await new Roll('1d8').evaluate()).total) : (answer as Boon)
  }
  const title = t(`BoonKind.${kind}`)
  const spells = names(deity.system.favoredSpells)
  const signature = [...names(deity.system.favoredSkills), ...spells]
  const owned = (name: string) => actor.items.find((item: any) => ['skill', 'spell'].includes(item.type) && item.name.trim().toLowerCase() === name.toLowerCase())
  const lines: string[] = []
  let changes: any[] | null = null
  if (kind === 'forgiven') await pardon(actor)
  else if (kind === 'rankUp') {
    const floor = floorOf(actor)
    const used: { floor: number; skills: string[] } = actor.getFlag('crawlspace', 'boonRankUps') ?? { floor, skills: [] }
    const spent = used.floor === floor ? used.skills : []
    const open = signature.filter((name) => owned(name) && !spent.includes(name) && Number(owned(name).system.rank.base) < rankCap(actor, owned(name).name))
    if (!open.length) return ui.notifications.warn(t('NoRankUp', { name: actor.name }))
    const name = await pick(title, t('PickSignature'), open.map((entry) => ({ value: entry, label: entry })))
    if (!name) return
    const item = owned(name)
    const rank = Number(item.system.rank.base) || 0
    const roll = await new Roll('1d20').evaluate()
    const advanced = advances(roll.total, rank)
    if (advanced) await item.update({ 'system.rank.value': (Number(item._source.system.rank.value) || 0) + 1 })
    await actor.setFlag('crawlspace', 'boonRankUps', { floor, skills: [...spent, name] })
    lines.push(esc(game.i18n.format(advanced ? 'CRAWLSPACE.Upkeep.Advanced' : 'CRAWLSPACE.Upkeep.NotAdvanced', { name, roll: roll.total, rank, next: rank + 1 })))
  } else if (kind === 'statAdvantage') {
    const roll = (await new Roll('1d8').evaluate()).total
    const code = boonStat(roll, STATS[statKey(deity.system.favoredStat) ?? 'str'].code)
    changes = boonChanges(kind, { stat: code, skills: actor.items.filter((item: any) => ['skill', 'spell'].includes(item.type) && String(item.system.stat).toUpperCase() === code).map((item: any) => item.name) })
    lines.push(`<b>${roll}</b> · ${esc(code)}`)
  } else if (kind === 'attackAdvantage' || kind === 'damage') {
    const attacks = attackNames(actor)
    if (!attacks.length) return ui.notifications.warn(t('NoAttacks', { name: actor.name }))
    const name = await pick(title, t('PickAttack'), attacks.map((item: any) => ({ value: item.name, label: item.name })))
    if (!name) return
    changes = boonChanges(kind, { skill: name, skillStat: String(owned(name)?.system.stat || 'STR') })
    lines.push(esc(name))
  } else if (kind === 'signatureSkill') {
    const name = signature.length ? await pick(title, t('PickSignature'), signature.map((entry) => ({ value: entry, label: entry }))) : null
    if (!name) return signature.length ? undefined : ui.notifications.warn(t('NoSignature', { deity: deity.name }))
    changes = boonChanges(kind, { skill: name, rank: Number(owned(name)?.system.rank.total) || 0, spell: spells.includes(name) })
    lines.push(esc(name))
  } else if (kind === 'evade') changes = boonChanges(kind, {})
  if (changes || kind === 'signatureBuff') await giveEffect(actor, { name: t('BoonName', { deity: deity.name, kind: title }), img: 'icons/svg/holy-shield.svg', type: 'buff', until: DAY_TEXT, text: t(`BoonText.${kind}`), changes: changes ?? [], flags: { boon: kind } })
  await post('fa-gift', t('BoonName', { deity: deity.name, kind: title }), [esc(t('Blessed', { name: actor.name })), esc(t(`BoonText.${kind}`)), ...lines])
}

/** A smite the crawler might live through (d4): what it does is the GM's to play out. */
export async function smite(actor: any) {
  const deity = deityOf(actor)
  const roll = await new Roll('1d4').evaluate()
  const kind = fromDie(SMITES, roll.total)
  const own = String(deity?.system.smite ?? '').trim()
  if (kind === 'watched') await giveEffect(actor, { name: t('Watched'), img: 'icons/svg/eye.svg', type: 'debuff', until: t('UntilNextFloorEnds'), text: t('SmiteText.watched') })
  await post('fa-bolt-lightning', t('SmiteTitle', { deity: deity?.name ?? t('AGod'), name: actor.name }), [`<b>${roll.total}</b> · ${esc(kind === 'signature' && own ? own : t(`SmiteText.${kind}`))}`])
}

/** Once a floor each: a level for killing a rival's worshiper, and one for grinding where the Mobs worship a rival. */
async function rivalLevel(actor: any, how: 'kill' | 'grind') {
  const deity = deityOf(actor)
  if (!deity) return
  const state = stateOf(deity)
  const floor = floorOf(actor)
  const key = how === 'kill' ? 'killFloor' : 'grindFloor'
  if (!benefitTier(state)) return ui.notifications.warn(t('NoBenefits', { name: actor.name }))
  if (state[key] === floor) return ui.notifications.warn(t('RivalUsed', { name: actor.name }))
  await save(deity, { ...state, [key]: floor })
  await actor.update({ 'system.details.level': (Number(actor.system.details.level) || 0) + 1 })
  await levelPetsWith(actor, 1)
  await post('fa-arrow-up', deity.name, [esc(t(how === 'kill' ? 'RivalKill' : 'RivalGrind', { name: actor.name, rival: deity.system.rival || t('ARival') }))])
}

const GM_OPS: Record<string, (actor: any) => unknown> = {
  offense,
  penance,
  boon: (actor) => grantBoon(actor),
  debuff: (actor) => divineDebuff(actor),
  smite,
  rivalKill: (actor) => rivalLevel(actor, 'kill'),
  rivalGrind: (actor) => rivalLevel(actor, 'grind'),
}

/** A button of the Faith panel. */
export function worshipAction(actor: any, op: string) {
  if (!actor.isOwner) return
  if (op === 'join') return setRanking(actor, 1)
  if (op === 'leave') return leaveFaith(actor)
  if (op === 'offer') return offer(actor)
  if (op === 'tithe') return payTithe(actor)
  if (!game.user.isGM) return ui.notifications.warn(t('GMOnly'))
  return GM_OPS[op]?.(actor)
}

/** The Faith panel's numbers. */
export function faithContext(actor: any) {
  const deity = deityOf(actor)
  if (!deity) return null
  const state = stateOf(deity)
  const worshiping = isWorshiper(state)
  const works = benefitTier(state)
  return {
    id: deity.id,
    name: deity.name,
    img: deity.img,
    tier: state.tier,
    tiers: [1, 2, 3].map((value) => ({ value, label: t(`Tier.${value}`), selected: value === state.tier })),
    rank: t(`Tier.${state.tier}`),
    worshiping,
    fallen: state.fallen,
    standing: t(state.fallen ? 'Standing.fallen' : !state.tier ? 'Standing.none' : state.shunned ? 'Standing.shunned' : state.missed ? 'Standing.behind' : 'Standing.good', { days: state.missed }),
    good: works > 0,
    offering: deity.system.noOffering ? t('NoOffering') : deity.system.offering,
    offered: state.offeredDay === gameDay(),
    noOffering: deity.system.noOffering,
    streak: state.streak,
    toBoon: BOON_DAYS - (state.streak % BOON_DAYS),
    owed: state.owed,
    tithe: tithePercent(state),
    benefits: [1, 2, 3].filter((tier) => tier <= Math.max(1, state.tier)).map((tier) => ({ label: t(`Tier.${tier}`), text: String(deity.system[['acolyte', 'devotee', 'zealot'][tier - 1]] ?? '').trim(), off: tier > works })).filter((entry) => entry.text),
    gm: game.user.isGM,
  }
}

/* The day turning over ------------------------------------------------------------------------------------------ */

type DayEntry = { uuid: string; name: string; deity: string; days: number[]; answer?: string }

const dayCard = (entries: DayEntry[]) =>
  `<div class="crawl-card worship-card"><h4 class="card-title"><i class="fa-solid fa-hands-praying"></i> ${esc(t('DayTitle'))}</h4><p class="hint">${esc(t('DayHint'))}</p><ul class="worship-days">${entries
    .map(
      (entry) =>
        `<li><span><b>${esc(entry.name)}</b> · ${esc(entry.deity)}${entry.days.length > 1 ? ` · ${esc(t('Days', { n: entry.days.length }))}` : ''}</span>${
          entry.answer
            ? `<em>${esc(entry.answer)}</em>`
            : `<span class="worship-answers"><button type="button" data-crawl-action="worship-day" data-actor="${esc(entry.uuid)}" data-made="1">${esc(t('DayOffered'))}</button><button type="button" data-crawl-action="worship-day" data-actor="${esc(entry.uuid)}" data-made="">${esc(t('DayMissed'))}</button></span>`
        }</li>`,
    )
    .join('')}</ul></div>`

/** Every worshiper who made no offering on the days that just ended, on one card for the GM. */
async function askForDays(from: number, to: number) {
  const entries: DayEntry[] = []
  for (const actor of game.actors) {
    const deity = actor.type === 'crawler' ? deityOf(actor) : null
    if (!deity) continue
    const state = stateOf(deity)
    // A jump of many days (a new floor) asks about the last three: three missed is as bad as it gets.
    const days = Array.from({ length: Math.min(3, to - from) }, (_, index) => to - Math.min(3, to - from) + index).filter((day) => owesOffering(state, deity.system.noOffering, day))
    if (days.length) entries.push({ uuid: actor.uuid, name: actor.name, deity: deity.name, days })
  }
  if (!entries.length) return
  await ChatMessage.create({ speaker: { alias: game.i18n.localize('CRAWLSPACE.Combat.SystemAI') }, whisper: ChatMessage.getWhisperRecipients('GM'), content: dayCard(entries), flags: { crawlspace: { kind: 'worshipDays', worshipDays: entries } } })
}

/** GM: the card's answer for one crawler. */
export async function answerDay(message: any, uuid: string, made: boolean) {
  if (!game.user.isGM) return
  const entries: DayEntry[] = foundry.utils.deepClone(message.flags?.crawlspace?.worshipDays ?? [])
  const entry = entries.find((row) => row.uuid === uuid)
  const actor: any = await fromUuid(uuid)
  const deity = deityOf(actor)
  if (!entry || entry.answer) return
  if (!deity) return ui.notifications.warn(t('NoDeity', { name: entry.name }))
  let state = stateOf(deity)
  let boon = false
  const results: string[] = []
  for (const day of entry.days) {
    const settled = settleDay(state, day, made)
    state = settled.state
    boon ||= settled.result === 'boon'
    results.push(settled.result)
  }
  entry.answer = t(`DayResult.${results.at(-1)}`)
  // Marked first, so a second click finds it answered.
  await message.update({ content: dayCard(entries), 'flags.crawlspace.worshipDays': entries })
  await save(deity, state)
  if (made && !state.shunned) await clearDivineDebuffs(actor)
  if (boon) await post('fa-gift', deity.name, [esc(t('BoonEarned', { name: actor.name, days: BOON_DAYS }))], { whisper: true, buttons: boonButton(actor) })
  if (results.includes('debuff')) await divineDebuff(actor)
  if (results.includes('fallen')) await fall(actor, deity)
}

/** Three days missed: out of every church, and a coin toss for a smite. */
async function fall(actor: any, deity: any) {
  if (!fallenEffect(actor)) await giveEffect(actor, { name: t('Fallen'), img: 'icons/svg/downgrade.svg', type: 'debuff', until: '', text: t('FallenText'), flags: { fallenFromGrace: true } })
  const smitten = (await new Roll('1d2').evaluate()).total === 1
  await post('fa-cloud-bolt', t('Fallen'), [esc(t('Fell', { name: actor.name, deity: deity.name })), esc(t(smitten ? 'FellSmite' : 'FellSpared', { name: actor.name }))], { buttons: smitten ? smiteButton(actor) : '' })
}

/* Setup --------------------------------------------------------------------------------------------------------- */

export const worshipApi = { deityOf, setRanking, offer, payTithe, leave: leaveFaith, boon: grantBoon, divineDebuff, smite }

export function registerWorship() {
  game.settings.register('crawlspace', 'worshipReminders', { name: 'CRAWLSPACE.Worship.Setting', hint: 'CRAWLSPACE.Worship.SettingHint', scope: 'world', config: true, restricted: true, type: Boolean, default: true })
  // The last game day the clock was seen on.
  game.settings.register('crawlspace', 'worshipDay', { scope: 'world', config: false, type: Number, default: 0 })
  let seen: number | null = null
  // A world new to this starts counting from the day it is on.
  Hooks.once('ready', () => {
    if (game.user.isActiveGM && !game.settings.get('crawlspace', 'worshipDay')) void game.settings.set('crawlspace', 'worshipDay', gameDay())
  })
  Hooks.on('updateWorldTime', () => {
    if (!game.user.isActiveGM) return
    const day = gameDay()
    const last = seen ?? (Number(game.settings.get('crawlspace', 'worshipDay')) || 0)
    if (day === last) return
    seen = day
    void game.settings.set('crawlspace', 'worshipDay', day)
    if (last && day > last && game.settings.get('crawlspace', 'worshipReminders')) void askForDays(last, day)
  })
  // One god at a time.
  Hooks.on('preCreateItem', (item: any) => {
    if (item.type !== 'deity' || item.parent?.type !== 'crawler') return
    const current = deityOf(item.parent)
    if (current && current.id !== item.id) {
      ui.notifications.warn(t('OneGod', { name: item.parent.name, deity: current.name }))
      return false
    }
    item.updateSource({ 'system.worship': freshWorship() })
  })
  Hooks.on('createItem', (item: any, _options: any, userId: string) => {
    if (userId === game.user.id && item.type === 'deity' && item.parent?.type === 'crawler') void item.parent.update({ 'system.details.deity': item.name })
  })
  Hooks.on('deleteItem', (item: any, _options: any, userId: string) => {
    if (userId === game.user.id && item.type === 'deity' && item.parent?.type === 'crawler' && item.parent.system.details.deity === item.name) void item.parent.update({ 'system.details.deity': '' })
  })
}
