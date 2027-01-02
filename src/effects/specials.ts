/**
 * Readers for the `crawlspace.special` effects an actor carries (conditionEffects.ts). The change handler
 * collects them into `actor.system.specials`; rolls, damage and the round tick read them here.
 */
import { resolveFormulaTokens } from '../rules/core.ts'
import { namedRank, tagsCover } from '../rules/attack-tags.ts'
import { foesMatch, type Against } from '../rules/attack-foes.ts'
import { doubleTaken, percentTaken, takenApplies, type TakenHit } from '../rules/damage-taken.ts'
import { healthAllows, slotCapFor } from '../rules/hit-limits.ts'
import { durationSeconds } from '../rules/time.ts'
export { durationSeconds } from '../rules/time.ts'

export type Special = {
  type: string
  source: string
  target?: string
  value?: string
  damageTypes?: string[]
  damageScope?: string
  armorPiercing?: boolean
  interval?: string
  fastInterval?: string
  fastStat?: string
  /** The item whose effect this is (a skill's rank-gated bonus scales with that skill's Rank). */
  itemId?: string
  effectId?: string
  stacks?: number
  /** The Rank of the condition carrying it (a cast buff such as Astral Paw). */
  rank?: number
  /** A Damage or Attack Bonus's "Only when": '' always, 'hurt' below full health, 'half' at half health or less. */
  when?: string
  /** A Damage or Attack Bonus's "Only with tags": damage types or item tags, any of which will do (rules/attack-tags.ts). */
  tags?: string
  /** A Damage or Attack Bonus's or Exploding Damage's "Only against": the enemies it counts against (rules/attack-foes.ts). */
  against?: Against
  /** The skill or spell whose Rank RANK and RANK_DIE mean, in place of the attack's. */
  rankOf?: string
  /** Health Slot Cap: which hits it covers (melee, ranged, all) and what result gets past it. */
  scope?: string
  unless?: string
  /** Extra Damage Taken: add, percent or double (rules/damage-taken.ts). */
  how?: string
}

export type DamageKind = 'skill' | 'spell' | undefined
export type DamageBonus = { label: string; formula: string; types: string[] }

const names = (target: unknown) =>
  String(target ?? '')
    .split(/[,;\n]/)
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)

export const specialsOf = (actor: any, type: string): Special[] =>
  (actor?.system?.specials ?? []).filter((special: Special) => special.type === type)

/**
 * `Weapon` matches any weapon attack, and other targets match the skill or spell the attack uses. The melee and
 * ranged scopes take any attack of that kind that isn't a spell (Rage: your melee attacks), narrowed to the named
 * skills or weapons when the rule names any. Tags narrow all of that, or pick the attacks on their own when the rule
 * names nothing else. A rule that only counts against some enemies needs every target to be one (none picked: no).
 */
function damageModifierApplies(special: Special, sources: string[], weapon: boolean, kind: DamageKind, ranged?: boolean, tags: readonly string[] = [], targets: readonly any[] = []) {
  if (!foesMatch(special.against, targets)) return false
  if (!tagsCover(special.tags, tags)) return false
  const list = names(special.target)
  if (!list.length && !special.damageScope && String(special.tags ?? '').trim()) return true
  const lowered = sources.map((source) => source.toLowerCase())
  if (special.damageScope === 'all' || list.includes('all')) return true
  if (special.damageScope === 'weapon') return weapon
  if (special.damageScope === 'melee' || special.damageScope === 'ranged') {
    if (kind === 'spell' || ranged === undefined || ranged !== (special.damageScope === 'ranged')) return false
    return !list.length || lowered.some((source) => list.includes(source))
  }
  if (special.damageScope) {
    const named = lowered.some((source) => list.includes(source))
    return list.length ? named : kind === (special.damageScope === 'skills' ? 'skill' : 'spell')
  }
  return (weapon && list.includes('weapon')) || lowered.some((source) => list.includes(source))
}

/**
 * Rank for RANK and RANK_DIE in a special's formula: the skill or spell the rule names, else the skill or spell that owns it, else the Rank of the
 * skill or spell making the attack (a condition or gear bonus aimed at that skill).
 */
const ownerRank = (actor: any, special: Special, attackRank: number) => {
  const chosen = namedRank(actor?.items, special.rankOf)
  if (chosen !== null) return chosen
  const item = special.itemId ? actor.items.get(special.itemId) : null
  if (item?.system?.rank) return Number(item.system.rank.total) || 0
  return Number(special.rank) > 0 ? Number(special.rank) : attackRank
}

/** Damage Modifier bonuses that cover an attack. Stacks multiply a condition's bonus. */
export function damageBonuses(actor: any, sources: string[], weapon: boolean, kind: DamageKind, attackRank = 0, ranged?: boolean, tags: readonly string[] = [], targets: readonly any[] = []): DamageBonus[] {
  return specialsOf(actor, 'damageBonus')
    .filter((special) => String(special.value ?? '').trim() && damageModifierApplies(special, sources, weapon, kind, ranged, tags, targets) && healthWhen(actor, special.when))
    .map((special) => {
      const formula = resolveFormulaTokens(String(special.value), { rank: ownerRank(actor, special, attackRank), floor: Number(actor?.system?.details?.floor ?? actor?.system?.floor) || 0 }).replace(/^\+/, '')
      const stacks = Math.max(1, Number(special.stacks) || 1)
      return { label: special.source, formula: stacks > 1 ? `${stacks}*(${formula})` : formula, types: special.damageTypes ?? [] }
    })
}

/** Whether any rule of theirs counts only against some enemies, so the numbers shown follow who is targeted. */
export const hasFoeRules = (actor: any) => ['damageBonus', 'attackBonus', 'explodingDamage'].some((key) => specialsOf(actor, key).some((special) => !!special.against))

/** Whether an Exploding Damage rule covers an attack: every die of its damage explodes. */
export const explodesDamage = (actor: any, sources: string[], weapon: boolean, kind: DamageKind, ranged?: boolean, tags: readonly string[] = [], targets: readonly any[] = []) =>
  specialsOf(actor, 'explodingDamage').some((special) => damageModifierApplies(special, sources, weapon, kind, ranged, tags, targets) && healthWhen(actor, special.when))

/** The bearer's health against a rule's "Only when" (a crawler's points, anyone else's slots). */
export function healthWhen(actor: any, when: unknown) {
  if (!when) return true
  const health = actor?.system?.health ?? {}
  return healthAllows(when, Number(health.value) || 0, Number(health.max) || 0)
}

/**
 * Attack Bonus rules that cover an attack, added up: to-hit for a crawler's roll, or a mob's attack to-hit.
 * Its value may use F (the floor) and RANK, as damage formulas do.
 */
export function attackBonus(actor: any, sources: string[], weapon: boolean, kind: DamageKind, attackRank = 0, ranged?: boolean, tags: readonly string[] = [], targets: readonly any[] = []): number {
  let total = 0
  for (const special of specialsOf(actor, 'attackBonus')) {
    if (!String(special.value ?? '').trim() || !damageModifierApplies(special, sources, weapon, kind, ranged, tags, targets) || !healthWhen(actor, special.when)) continue
    const formula = resolveFormulaTokens(String(special.value), { rank: ownerRank(actor, special, attackRank), floor: Number(actor?.system?.details?.floor ?? actor?.system?.floor) || 0 })
    let value = Number(formula)
    if (!Number.isFinite(value)) {
      try {
        value = Number((globalThis as any).Roll?.safeEval?.(formula))
      } catch {
        value = 0
      }
    }
    total += Math.floor(Number.isFinite(value) ? value : 0) * Math.max(1, Number(special.stacks) || 1)
  }
  return total
}

/** What a hit's Extra Damage Taken rules do to it: formulas and points to add, and vulnerabilities for this hit only. */
export function extraDamageTaken(actor: any, hit: TakenHit & { amount: number }) {
  const added: { source: string; formula: string }[] = []
  const doubled: { source: string; responses: ReturnType<typeof doubleTaken> }[] = []
  for (const special of specialsOf(actor, 'damageTaken')) {
    if (!takenApplies(special, hit) || !healthWhen(actor, special.when)) continue
    if (special.how === 'double') doubled.push({ source: special.source, responses: doubleTaken(special) })
    else if (special.how === 'percent') added.push({ source: special.source, formula: String(percentTaken(special, hit.amount, hit.types)) })
    else if (String(special.value ?? '').trim()) {
      const formula = resolveFormulaTokens(String(special.value), { rank: ownerRank(actor, special, 0), floor: Number(actor?.system?.details?.floor ?? actor?.system?.floor) || 0 }).replace(/^\+/, '')
      const stacks = Math.max(1, Number(special.stacks) || 1)
      added.push({ source: special.source, formula: stacks > 1 ? `${stacks}*(${formula})` : formula })
    }
  }
  return { added, doubled }
}

/** The most health slots a hit with these sources and damage tier may take from this actor (Spunk), or null. */
export function healthSlotCap(actor: any, hit: { sources?: string[]; tier?: string }) {
  return slotCapFor(specialsOf(actor, 'slotCap'), hit)
}

/**
 * An attack ignores DR when an Armor Piercing effect sits on the weapon, skill or spell it uses, or when a
 * Damage Modifier that covers it is marked Armor Piercing (rollDamage.ts attackArmorPiercing).
 */
export function piercesArmor(actor: any, itemIds: string[], sources: string[], weapon: boolean, kind: DamageKind, ranged?: boolean, tags: readonly string[] = [], targets: readonly any[] = []) {
  return (actor?.system?.specials ?? []).some(
    (special: Special) =>
      (special.type === 'armorPiercing' && !!special.itemId && itemIds.includes(special.itemId)) ||
      (special.type === 'damageBonus' && special.armorPiercing === true && damageModifierApplies(special, sources, weapon, kind, ranged, tags, targets)),
  )
}

/**
 * Anti-Piercing: the DR that still stops Armor Piercing damage. On a piece of armor (or a shield) it is that
 * piece's DR while it is worn and whole; on the actor itself, all of its DR.
 */
export function piercingDr(actor: any) {
  const total = Math.max(0, Number(actor?.system?.dr?.total) || 0)
  let dr = 0
  for (const special of specialsOf(actor, 'antiPiercing')) {
    const item = special.itemId ? actor.items?.get(special.itemId) : null
    if (!item) return total
    if (item.type === 'equipment' && item.system?.equipped && !item.system?.broken) dr += Math.max(0, (Number(item.system.armorDr) || 0) - (Number(item.system.drLost) || 0))
  }
  return Math.min(total, Math.floor(dr))
}

/** Wisp Armor: incoming magic damage from this kind of source is capped. */
export const capsMagicDamage = (actor: any, kind: DamageKind = 'spell') =>
  specialsOf(actor, 'magicDamageCap').some(
    (special) => !special.target || special.target === (kind === 'skill' ? 'Skills' : 'Spells'),
  )

export const halvesAreaDamage = (actor: any) => specialsOf(actor, 'areaDamageHalf').length > 0

/** Takes no extra damage from a Major or Critical Fail on an Evade Check. */
export const guardsEvadeFails = (actor: any) => specialsOf(actor, 'evadeFailGuard').length > 0

/** conditionEffects.ts regenAmount: a number, a stat code (its modifier), or a percentage of the maximum. */
export function regenAmount(value: unknown, maximum: number, statMod: (code: string) => number) {
  const text = String(value ?? '').trim()
  const percent = /^(\d+(?:\.\d+)?)\s*%$/.exec(text)
  if (percent) return Math.floor((maximum * Number(percent[1])) / 100)
  if (/^(STR|INT|CON|DEX|CHA)$/i.test(text)) return Math.max(0, Math.floor(statMod(text.toUpperCase())))
  return Math.max(0, Math.floor(Number(text) || 0))
}

/** Whether an actor has anything for regenAdvance to do. */
export const hasRegen = (actor: any) =>
  (actor?.system?.specials ?? []).some((special: Special) => special.type === 'manaPerRound' || special.type === 'regenPerRound')

/**
 * Regen effects count in-game seconds (a round is 10). Given the seconds already counted per effect and the
 * seconds that just passed, returns the mana and health slots restored and the seconds to keep per effect.
 */
export function regenAdvance(actor: any, elapsed: Record<string, number>, seconds: number, worldTime?: number) {
  const statMod = (code: string) => Number(actor.system.statMod?.(code)) || 0
  let mana = 0
  let slots = 0
  const next: Record<string, number> = {}
  for (const special of actor.system.specials ?? []) {
    if (special.type !== 'manaPerRound' && special.type !== 'regenPerRound') continue
    const key = `${special.effectId || special.source}-${special.type}`
    const item = special.itemId ? actor.items.get(special.itemId) : null
    const fast = !!special.fastInterval && !!special.fastStat && !!item && (Number(item.system?.rank?.total) || 0) >= statMod(special.fastStat)
    const interval = Math.max(1, durationSeconds(fast ? special.fastInterval : special.interval) ?? 10)
    const effect = item?.effects?.get(special.effectId) ?? actor.effects?.get(special.effectId)
    const start = effect?.start?.time
    const duration = effect?.duration?.seconds
    // A two-minute regeneration effect cannot restore eight hours of resources during a long rest.
    const activeSeconds = worldTime != null && Number.isFinite(start) && Number.isFinite(duration)
      ? Math.max(0, Math.min(worldTime, start + duration) - Math.max(worldTime - seconds, start))
      : seconds
    const total = (elapsed[key] ?? 0) + activeSeconds
    const ticks = Math.floor(total / interval)
    next[key] = total - ticks * interval
    if (!ticks) continue
    if (special.type === 'manaPerRound') mana += ticks * regenAmount(special.value, Number(actor.system.mana?.max) || 0, statMod)
    else slots += ticks * regenAmount(special.value, 10, () => 0)
  }
  return { mana, slots, elapsed: next }
}
