/**
 * Rules that depend on the hit or on the bearer's health (a Goblin's Spunk and abilities like it). Pure module.
 *
 * - Damage and Attack Bonus "Only when": always, below full health, or at half health or less.
 * - Health Slot Cap: a hit of the covered kind (melee, ranged or any) takes at most N health slots, unless the attack
 *   was an Amazing Success or better (or a Critical, or never).
 */

import { resolveFormulaTokens, safeArithmetic } from './core.ts'

export type HealthWhen = '' | 'hurt' | 'half'
export const HEALTH_WHEN: HealthWhen[] = ['', 'hurt', 'half']

/** Does the bearer's health (value out of max) meet the rule's "Only when"? */
export function healthAllows(when: unknown, value: number, max: number) {
  if (when === 'hurt') return max > 0 && value < max
  if (when === 'half') return max > 0 && value <= max / 2
  return true
}

/** A bonus written as a number or with the floor in it ("3", "F", "+F", "2*F", "F+1"), rounded down; 0 when it is neither. */
export function floorAmount(value: unknown, floor: number) {
  const text = String(value ?? '').trim().replace(/^\+/, '').replace(/@F\b/g, 'F')
  return safeArithmetic(resolveFormulaTokens(text, { floor })) ?? 0
}

export type SlotCapScope = 'melee' | 'ranged' | 'all'
export type SlotCapUnless = 'amazing' | 'critical' | 'never'
export type SlotCap = { value?: unknown; scope?: unknown; unless?: unknown }

const TIER_RANK: Record<string, number> = { normal: 0, amazing: 1, critical: 2 }

/** Does this cap cover a hit with these sources (its "Melee" or "Ranged") and damage tier? */
export function slotCapApplies(cap: SlotCap, hit: { sources?: string[]; tier?: string }) {
  const sources = (hit.sources ?? []).map((source) => String(source).toLowerCase())
  const scope = cap.scope === 'ranged' || cap.scope === 'all' ? cap.scope : 'melee'
  if (scope === 'melee' && !sources.includes('melee')) return false
  if (scope === 'ranged' && !sources.includes('ranged')) return false
  const unless = cap.unless === 'critical' || cap.unless === 'never' ? cap.unless : 'amazing'
  if (unless === 'never') return true
  return (TIER_RANK[String(hit.tier ?? 'normal')] ?? 0) < TIER_RANK[unless]
}

/** The most health slots this hit may take: the lowest cap that covers it, or null for none. */
export function slotCapFor(caps: SlotCap[], hit: { sources?: string[]; tier?: string }): number | null {
  const covering = caps.filter((cap) => slotCapApplies(cap, hit)).map((cap) => Math.max(0, Math.floor(Number(cap.value) || 0)))
  return covering.length ? Math.min(...covering) : null
}
