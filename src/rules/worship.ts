/**
 * Worship (Core Rulebook, Deities & Worship): a worshiper's standing with their god, as plain functions free of
 * Foundry so they can be tested. A crawler's deity is a `deity` item on them; its `worship` block is the state here
 * (actors/worship.ts applies it in play).
 *
 * - Rankings: Acolyte (tier 1), Devotee (2) and Zealot (3), with a tithe of 5, 10 and 20% of looted gold.
 * - One day without the offering stops the god's benefits until the next offering, two days in a row bring a Divine
 *   Debuff, and three a fall from grace, with a 50% chance of a smite.
 * - An offense shuns the worshiper until they pay penance (no benefits, a Divine Debuff, and the tithe doubled for a
 *   first offense or quadrupled for a second); a third is a smite.
 * - Every fifth day of offerings in a row earns a Boon.
 */

export type Worship = {
  /** 0: carries the deity but doesn't worship it. */
  tier: number
  /** The game day of the last offering (game-day.ts); null before the first. */
  offeredDay: number | null
  /** Days of offerings in a row, and days missed in a row. */
  streak: number
  missed: number
  offenses: number
  shunned: boolean
  fallen: boolean
  /** Gold owed to the shrine from loot. */
  owed: number
  /** The last floor each once-a-floor level was earned on: a rival's worshiper killed, and grinding among them. */
  killFloor: number | null
  grindFloor: number | null
}

export const MAX_TIER = 3
export const BOON_DAYS = 5
export const TITHE = [0, 5, 10, 20] as const
export const freshWorship = (): Worship => ({ tier: 0, offeredDay: null, streak: 0, missed: 0, offenses: 0, shunned: false, fallen: false, owed: 0, killFloor: null, grindFloor: null })

const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0))

/** Worshiping, and not cast out. */
export const isWorshiper = (state: Pick<Worship, 'tier' | 'fallen'>) => whole(state.tier) > 0 && !state.fallen

/** The highest tier whose benefits work now: 0 while shunned, fallen or behind on offerings. */
export function benefitTier(state: Worship) {
  if (!isWorshiper(state) || state.shunned || whole(state.missed) > 0) return 0
  return Math.min(MAX_TIER, whole(state.tier))
}

/** The share of looted gold owed, in percent: doubled by a first penance, quadrupled by a second. */
export function tithePercent(state: Worship) {
  if (!isWorshiper(state)) return 0
  const base = TITHE[Math.min(MAX_TIER, whole(state.tier))]
  return state.shunned ? base * (whole(state.offenses) >= 2 ? 4 : 2) : base
}

export const titheOn = (gold: number, state: Worship) => Math.floor((whole(gold) * tithePercent(state)) / 100)

/** Today's offering. A second one on the same day changes nothing; every fifth in a row earns a Boon. */
export function makeOffering(state: Worship, day: number): { state: Worship; made: boolean; boon: boolean } {
  if (!isWorshiper(state) || state.offeredDay === day) return { state, made: false, boon: false }
  const streak = whole(state.streak) + 1
  return { state: { ...state, offeredDay: day, streak, missed: 0 }, made: true, boon: streak % BOON_DAYS === 0 }
}

export type MissResult = 'benefits' | 'debuff' | 'fallen'
/** A day went by with no offering. */
export function missOffering(state: Worship): { state: Worship; result: MissResult } {
  const missed = whole(state.missed) + 1
  const result = missed >= 3 ? 'fallen' : missed === 2 ? 'debuff' : 'benefits'
  return { state: { ...state, missed, streak: 0, fallen: state.fallen || result === 'fallen' }, result }
}

/**
 * The GM's answer for a day that has ended. An answer can come late, after today's offering was already made: a
 * missed day then only restarts the row (today's offering brought the benefits back).
 */
export function settleDay(state: Worship, day: number, offered: boolean): { state: Worship; result: 'offered' | 'boon' | 'late' | MissResult } {
  const later = state.offeredDay !== null && state.offeredDay > day
  if (offered) {
    const made = makeOffering(state, day)
    return { state: { ...made.state, offeredDay: later ? state.offeredDay : made.state.offeredDay }, result: made.boon ? 'boon' : 'offered' }
  }
  if (later) return { state: { ...state, streak: 1 }, result: 'late' }
  return missOffering(state)
}

/** The worshiper strayed from their god's commands. */
export function commitOffense(state: Worship): { state: Worship; result: 'shunned' | 'smite' } {
  const offenses = whole(state.offenses) + 1
  return offenses >= 3 ? { state: { ...state, offenses }, result: 'smite' } : { state: { ...state, offenses, shunned: true }, result: 'shunned' }
}

/** Penance paid: the benefits return. The offense still counts toward the next one. */
export const payPenance = (state: Worship): Worship => ({ ...state, shunned: false })
/** The Forgiven boon: a clean slate. */
export const forgive = (state: Worship): Worship => ({ ...state, shunned: false, fallen: false, offenses: 0, missed: 0 })

/** Whether a worshiper owes a day's offering when the clock turns over. Some gods ask for none. */
export const owesOffering = (state: Worship, noOffering: boolean, day: number) => isWorshiper(state) && !noOffering && (state.offeredDay === null || state.offeredDay < day)

/** Boons and Divine Debuffs, in die order (d8 each). */
export const BOONS = ['rankUp', 'statAdvantage', 'signatureBuff', 'attackAdvantage', 'damage', 'signatureSkill', 'evade', 'forgiven'] as const
export type Boon = (typeof BOONS)[number]
export const DIVINE_DEBUFFS = ['stat', 'skill', 'movement', 'actions', 'resistance', 'cooldown', 'debuffs', 'muted'] as const
export type DivineDebuff = (typeof DIVINE_DEBUFFS)[number]
/** Smites a crawler might live through (d4). */
export const SMITES = ['signature', 'servant', 'watched', 'others'] as const
export type Smite = (typeof SMITES)[number]

export const fromDie = <T>(list: readonly T[], roll: number): T => list[Math.max(0, Math.min(list.length - 1, Math.floor(roll) - 1))]

/** What halving takes off a number: 15 → -8, leaving 7. */
export const halvingLoss = (total: unknown) => Math.floor(whole(total) / 2) - whole(total)

type Change = { key: string; type: string; value: any; phase: 'initial' }
const change = (key: string, type: string, value: any): Change => ({ key, type, value, phase: 'initial' })

export type Sufferer = { stats: Record<string, number>; skills: { name: string; rank: number }[]; move: number }

/**
 * A Divine Debuff's rules for this crawler. Null: no rule can carry it, so the GM keeps track (the effect still
 * says what it does). Muted is the standard debuff.
 */
export function divineDebuffChanges(kind: DivineDebuff, who: Sufferer): Change[] | null {
  if (kind === 'stat') {
    const [key, total] = Object.entries(who.stats).sort((a, b) => b[1] - a[1])[0] ?? []
    return key ? [change(`system.attributes.${key}.bonus`, 'add', halvingLoss(total))] : null
  }
  if (kind === 'skill') {
    const best = [...who.skills].sort((a, b) => b.rank - a.rank)[0]
    return best && best.rank > 0 ? [change(best.name, 'crawlspace.skillRank', halvingLoss(best.rank))] : null
  }
  if (kind === 'movement') return who.move > 0 ? [change('system.move.bonus', 'add', halvingLoss(who.move))] : null
  // One Action, every other round: the rule leaves one a round, and the text says the rest.
  if (kind === 'actions') return [change('system.actions.extra', 'add', -1)]
  return null
}

/**
 * A Boon's rules: `stat` a stat code (STR) with the `skills` that use it, `skill` the Skill or Spell it is for.
 * A name with a comma can't be listed in a roll mode's targets, so it is left out.
 */
export function boonChanges(kind: Boon, pick: { stat?: string; skills?: string[]; skill?: string; skillStat?: string; rank?: number; spell?: boolean }): Change[] | null {
  if (kind === 'statAdvantage') return pick.stat ? [change(`checkMode:${[pick.stat, ...(pick.skills ?? []).filter((name) => !name.includes(','))].join(',')}`, 'crawlspace.rollMode', 'advantage')] : null
  if (kind === 'attackAdvantage') return pick.skill ? [change(`attackMode:${pick.skill}`, 'crawlspace.rollMode', 'advantage')] : null
  if (kind === 'damage') return pick.skill && pick.skillStat ? [change('damageBonus', 'crawlspace.special', JSON.stringify({ target: pick.skill, value: pick.skillStat }))] : null
  if (kind === 'evade') return [change('evadeMode:All', 'crawlspace.rollMode', 'advantage')]
  // Rank 5 for a while: whatever Ranks are missing (a Skill they don't have is granted, a Spell becomes inherent).
  if (kind === 'signatureSkill' && pick.spell && pick.skill && !pick.rank) return [change('inherentSpell', 'crawlspace.special', JSON.stringify({ target: pick.skill, value: '5', cooldown: '' }))]
  if (kind === 'signatureSkill' && pick.spell) return pick.skill && (pick.rank ?? 0) < 5 ? [change(pick.skill, 'crawlspace.spellRank', 5 - whole(pick.rank))] : null
  if (kind === 'signatureSkill') return pick.skill && (pick.rank ?? 0) < 5 ? [change(pick.skill, 'crawlspace.skillRank', 5 - whole(pick.rank))] : null
  return null
}

/** d8 for the Stat Boon: each stat once, then the god's own on 6 to 8. */
export function boonStat(roll: number, favored: string) {
  return ['STR', 'CON', 'DEX', 'INT', 'CHA'][Math.floor(roll) - 1] ?? (favored || 'STR')
}
