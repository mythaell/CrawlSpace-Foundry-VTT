import { flattenBrackets, mapDice, outsidePrompts } from './dice-formula.ts'
import { isBossLike, mobBaseStat } from './mob-kinds.ts'
/** Pure rules ported from CrawlSpace `src/shared`. No Foundry globals here, so tests can import it directly. */

/** abilityScores.ts: crawler/creature ability score bands. Blank or invalid values give 0. */
export function abilityScoreModifier(value: unknown): number {
  if (value === '' || value === undefined || value === null || !Number.isFinite(Number(value))) return 0
  const tier = [2, 5, 9, 19, 49, 99, 149, 199, 299].findIndex((limit) => Number(value) <= limit)
  return tier < 0 ? 10 : tier + 1
}

export type AttackOutcome = 'Crit miss' | 'Major miss' | 'Miss' | 'Hit' | 'Amazing hit' | 'Critical hit'
export const SUCCESS_OUTCOMES: AttackOutcome[] = ['Hit', 'Amazing hit', 'Critical hit']

/** combat.ts attackOutcome: natural 1/20 first, then the margin against the difficulty. */
export function attackOutcome(total: number, difficulty: number, natural?: number): AttackOutcome {
  if (natural === 1) return 'Crit miss'
  if (natural === 20) return 'Critical hit'
  const margin = total - difficulty
  return margin <= -10 ? 'Major miss' : margin < 0 ? 'Miss' : margin >= 10 ? 'Amazing hit' : 'Hit'
}

export const outcomeLabel = (outcome: AttackOutcome, check = false) =>
  check
    ? (
        {
          'Crit miss': 'Critical Fail',
          'Major miss': 'Major Fail',
          Miss: 'Fail',
          Hit: 'Success',
          'Amazing hit': 'Amazing Success',
          'Critical hit': 'Critical Success',
        } as const
      )[outcome]
    : outcome

/** Core Rulebook p.176, Table 37: the die a RANK_DIE token stands for at a Rank (healing.ts healingRankDie). */
export function rankDie(rank: number) {
  if (rank >= 20) return '2d10'
  if (rank >= 18) return '1d10+1d8'
  if (rank >= 16) return '2d8'
  if (rank >= 14) return '1d8+1d6'
  if (rank >= 12) return '1d12'
  if (rank >= 10) return '1d10'
  if (rank >= 8) return '1d8'
  if (rank >= 6) return '1d6'
  if (rank >= 4) return '1d4'
  if (rank >= 2) return '1d2'
  return rank >= 1 ? '1' : '0'
}

/** Replace F (floor), RANK and RANK_DIE tokens in published formulas such as `1d8+F` or `18+F`. */
export function resolveFormulaTokens(formula: string, values: { floor?: number; rank?: number } = {}) {
  // Inline rolls inside a formula ([[1d6]]d6) become parentheses here, so the code that doubles or splits it sees them.
  return outsidePrompts(flattenBrackets(String(formula ?? '')), (text) => text
    // Stat tokens mean the stat's modifier (creatureMath.ts); Foundry fills @xMod from roll data.
    .replace(/(?<!@)\b(STR|INT|CON|DEX|CHA)(?:\s*MOD)?\b/gi, (_match, stat: string) => `@${stat.toLowerCase()}Mod`)
    .replace(/\bRANK_DIE\b/gi, `(${rankDie(values.rank ?? 0)})`)
    .replace(/\bRANK\b/gi, String(values.rank ?? 0))
    .replace(/(?<![a-z])F(?![a-z])/g, String(values.floor ?? 0))
    .replace(/\s+/g, ''))
}

/** Critical hits double the dice of a damage formula, never its flat modifiers. */
/**
 * A damage formula split into its base and its Rank dice (rollDamage.ts splitRankDamageFormula): a Critical Hit
 * doubles the base dice, but Rank dice are added once. The base keeps any RANK token.
 */
export function splitRankDice(formula: string, rank: number) {
  let count = 0
  const take = (text: string) => text.replace(/([+-]?)\s*(?:(\d+)\s*\*\s*)?\bRANK_DIE\b/gi, (_match, sign: string, coefficient?: string) => {
    count += (sign === '-' ? -1 : 1) * Number(coefficient ?? 1)
    return sign ? '' : '0'
  })
  // Rank dice an answer can give (?{Bonus|RANK_DIE}) stay in the prompt.
  const base = outsidePrompts(String(formula ?? ''), take, true)
  const dice = count ? `${count < 0 ? '-' : ''}${Array.from({ length: Math.abs(count) }, () => `(${rankDie(rank)})`).join('+')}` : ''
  return { base, dice }
}

export function doubleDice(formula: string) {
  // A rolled number of dice ("(1d4)d6") is rolled once, then doubled.
  return mapDice(String(formula), ({ count, faces, modifiers }) => `${count.startsWith('(') ? `(${count}*2)` : (Number(count) || 1) * 2}d${faces}${modifiers}`, { nested: false })
}

export type DamageResponse = { damageType: string; response: 'Resistance' | 'Vulnerability' | 'Immunity' }

/** damageResponses.ts: each typed share of the damage is halved, doubled or zeroed. */
export function applyDamageResponses(damage: number, types: readonly string[], responses: readonly DamageResponse[]) {
  const selected = [...new Set(types.map((type) => type.trim().toLowerCase()).filter(Boolean))]
  const kinds = (selected.length ? selected : ['']).map((type) => {
    const matches = responses.filter((entry) => {
      const target = String(entry.damageType ?? '')
        .trim()
        .toLowerCase()
      return target === 'all' || (type && target === type)
    })
    const has = (kind: string) => matches.some((entry) => String(entry.response).trim().toLowerCase() === kind)
    return { type, resistance: has('resistance'), vulnerability: has('vulnerability'), immunity: has('immunity') }
  })
  // Split evenly, rounding down; the odd points left over go to the type that hurts most (a vulnerability first,
  // never a resisted or immune type while another is plain), the first such type on a tie.
  const share = Math.floor(damage / kinds.length)
  const leftover = Math.max(0, Math.floor(damage) - share * kinds.length)
  const weight = (kind: (typeof kinds)[number]) => (kind.immunity ? 0 : (kind.vulnerability ? 2 : 1) * (kind.resistance ? 0.5 : 1))
  const favoured = kinds.reduce((best, kind, index) => (weight(kind) > weight(kinds[best]) ? index : best), 0)
  const portions = kinds.map((kind, index) => {
    let amount = share + (index === favoured ? leftover : 0)
    const resistanceBlocked = kind.resistance ? amount - Math.floor(amount / 2) : 0
    if (kind.resistance) amount = Math.floor(amount / 2)
    if (kind.vulnerability) amount *= 2
    if (kind.immunity) amount = 0
    return { damageType: kind.type || 'unspecified', damage: amount, immune: kind.immunity, resistanceBlocked }
  })
  return {
    damage: portions.reduce((total, portion) => total + portion.damage, 0),
    resistanceBlocked: portions.reduce((total, portion) => total + portion.resistanceBlocked, 0),
    portions,
  }
}

/** rollDamage.ts: a successful Physical Shield Block halves damage; Rank 15 also subtracts Strength. */
export function blockedDamage(amount: number, rank: number, strength: number) {
  return Math.max(0, Math.floor(amount / 2 - (rank >= 15 ? Math.max(0, strength) : 0)))
}

/** `nonMagic` shields let magic damage through. */
export type ConditionShield = { id: string; remaining: number; perSlot: number; nonMagic?: boolean }

export type SlotDamageOptions = {
  armorPiercing?: boolean
  damageTypes?: readonly string[]
  responses?: readonly DamageResponse[]
  shieldBlock?: { rank: number; strength: number }
  conditionShields?: readonly ConditionShield[]
  magic?: boolean
  /** Wisp Armor: magic damage is first reduced to the spell's Rank 1 base damage. */
  magicDamageCap?: number
  /** Anti-Piercing: the DR that still counts against Armor Piercing damage (never more than the DR there is). */
  piercingDr?: number
  /** Debuff damage (Burned, Poisoned…) bypasses DR; resistances and immunities still apply. */
  ignoreDr?: boolean
}

/**
 * health.ts applySlotDamage. Order: condition shields → magical shield slots → Shield Block → DR →
 * resistance/vulnerability/immunity → whole health slots. A slot is only lost when the remaining damage
 * reaches that slot's value.
 */
export function applySlotDamage(
  incomingDamage: number,
  shields: boolean[],
  shieldValue: number,
  dr: number,
  healthValues: number[],
  options: SlotDamageOptions = {},
) {
  let damage =
    options.magic && options.magicDamageCap !== undefined
      ? Math.min(incomingDamage, Math.max(0, options.magicDamageCap))
      : incomingDamage
  const magicCapBlockedDamage = incomingDamage - damage
  const conditionShields = (options.conditionShields ?? []).map((shield) => ({ ...shield }))
  let conditionBlocked = 0
  for (const shield of conditionShields) {
    if (shield.nonMagic && options.magic) continue
    while (shield.remaining > 0 && damage > 0 && shield.perSlot > 0 && damage >= shield.perSlot) {
      damage -= shield.perSlot
      conditionBlocked += shield.perSlot
      shield.remaining--
    }
  }
  const afterConditionShields = damage
  const shieldStates = [...shields]
  if (Number.isFinite(shieldValue) && shieldValue > 0) {
    for (let index = 0; index < shieldStates.length && damage > 0; index++) {
      if (!shieldStates[index]) continue
      if (damage < shieldValue) break
      damage -= shieldValue
      shieldStates[index] = false
    }
  }
  const shieldBlockedDamage = conditionBlocked + afterConditionShields - damage
  const beforeBlock = damage
  if (options.shieldBlock) damage = blockedDamage(damage, options.shieldBlock.rank, options.shieldBlock.strength)
  const physicalShieldBlockedDamage = beforeBlock - damage
  const beforeDr = damage
  const drApplied = options.ignoreDr ? 0 : options.armorPiercing ? Math.min(Math.max(0, dr), Math.max(0, options.piercingDr ?? 0)) : dr
  if (Number.isFinite(drApplied)) damage = Math.max(0, damage - Math.max(0, drApplied))
  const drBlockedDamage = beforeDr - damage
  const adjusted = applyDamageResponses(damage, options.damageTypes ?? [], options.responses ?? [])
  damage = adjusted.damage
  const damageReachingHealth = damage
  let slotsLost = 0
  for (const slotValue of healthValues) {
    if (damage <= 0 || !Number.isFinite(slotValue) || slotValue <= 0 || damage < slotValue) break
    damage -= slotValue
    slotsLost++
  }
  return {
    shieldStates,
    conditionShields,
    magicCapBlockedDamage,
    shieldBlockedDamage,
    physicalShieldBlockedDamage,
    drBlockedDamage,
    resistanceBlockedDamage: adjusted.resistanceBlocked,
    damageReachingHealth,
    slotsLost,
    portions: adjusted.portions,
  }
}

/** crawlerHealth.ts: entering the 10 (0% HP) state from above makes a crawler Dying; ≤0 is dead. */
export function crawlerIsCorpse(health: number, dying: boolean) {
  return health <= 0 || (health <= 10 && !dying)
}

/** Ensure the Dying debuff follows the health value the way CrawlSpace's crawlerHealthConditions does. */
export function dyingAfterHealthChange(previous: number, next: number, currentlyDying: boolean) {
  if (next > 10 || next <= 0) return false
  if (next === 10 && previous > 10) return true
  return currentlyDying
}

/** Mob/boss derived values (mobRules.ts getMobDerived). */
export function mobDerived(input: {
  kind: string
  level: number
  floor: number
  bossTier: { healthSlots: number; statsPerLevel: number }
  conMod: number
  dexMod: number
  intMod: number
  publishedEvade?: number | null
  publishedSurprise?: number | null
  publishedHealthSlots?: number | null
}) {
  // Feral gods and gods are boss-like: a tier's health slots and points per level.
  const isBoss = isBossLike(input.kind)
  return {
    healthSlots:
      input.publishedHealthSlots ?? (isBoss ? input.bossTier.healthSlots + input.floor : Math.min(input.level, 10)),
    healthPerSlot: input.conMod,
    evade: input.publishedEvade ?? 10 + input.dexMod + input.floor,
    surprise: input.publishedSurprise ?? 10 + input.intMod + input.floor,
    statPoints: input.level * (isBoss ? input.bossTier.statsPerLevel : 3),
    /** Every stat starts here before the level's points: 1 for mobs, 5 for bosses and deities. */
    baseStat: mobBaseStat(input.kind),
  }
}

/** mobRules.ts mobAttackModifier: a published "to hit" (e.g. `18+F`) or 10 + stat mod + floor. Null = auto-hit. */
export function mobToHit(publishedToHit: string, statMod: number, floor: number): number | null {
  const published = String(publishedToHit ?? '').trim()
  if (/^(none|auto-hit)$/i.test(published)) return null
  if (published) {
    const resolved = resolveFormulaTokens(published, { floor })
    const value = safeArithmetic(resolved)
    if (value !== null) return value
  }
  return 10 + statMod + floor
}

/** Evaluate `+ - * /` integer arithmetic without dice; null when the text is anything else. */
export function safeArithmetic(text: string): number | null {
  const expression = String(text).replace(/\s+/g, '')
  if (!expression || !/^[\d+\-*/().]+$/.test(expression)) return null
  try {
    const value = Function(`"use strict"; return (${expression})`)()
    return Number.isFinite(value) ? Math.floor(value) : null
  } catch {
    return null
  }
}

/** upkeep.ts: three stat points per level. */
export const STAT_POINTS_PER_LEVEL = 3
