/**
 * Extra Damage Taken: a curse, tattoo or race that makes some enemies hurt its bearer more. A rule covers a hit by who
 * dealt it (rules/attack-foes.ts), whether it came from up close, and its damage types. Pure module.
 *
 * - add: more damage on top of the hit (a number or dice).
 * - percent: that share of the hit more.
 * - double: a vulnerability to everything that enemy deals, so it comes after DR and doesn't stack with another one.
 *
 * With damage types named, percent and double count only those types' even share of the hit, as a vulnerability does.
 */
import { foeMatches, type Against } from './attack-foes.ts'
import type { DamageResponse } from './core.ts'

export const TAKEN_HOW = ['add', 'percent', 'double'] as const
export type TakenRule = { source?: string; how?: string; value?: string; scope?: string; damageTypes?: string[]; against?: Against; stacks?: number }
export type TakenHit = { attacker?: any; sources?: readonly string[]; types?: readonly string[] }

const lower = (list: readonly string[] = []) => [...new Set(list.map((entry) => String(entry).trim().toLowerCase()).filter(Boolean))]

/** The share (0 to 1) of a hit's damage types that a rule covers. */
function typeShare(rule: TakenRule, types: readonly string[] = []) {
  const wanted = lower(rule.damageTypes)
  if (!wanted.length) return 1
  const have = lower(types)
  return have.length ? have.filter((type) => wanted.includes(type)).length / have.length : 0
}

/** Whether a rule covers a hit. One that counts only some enemies needs to know who dealt it. */
export function takenApplies(rule: TakenRule, hit: TakenHit) {
  // Certain enemies, and none described yet: nothing so far.
  if (rule.against && !Object.values(rule.against).some(Boolean)) return false
  const sources = lower(hit.sources)
  if ((rule.scope === 'melee' || rule.scope === 'ranged') && !sources.includes(rule.scope)) return false
  return typeShare(rule, hit.types) > 0 && foeMatches(rule.against, hit.attacker)
}

/** What a percent rule adds to a hit, rounded down. */
export function percentTaken(rule: TakenRule, amount: number, types: readonly string[] = []) {
  const percent = Math.max(0, Number(String(rule.value ?? '').replace(/[%+\s]/g, '')) || 0) * Math.max(1, Number(rule.stacks) || 1)
  const covered = lower(rule.damageTypes).length ? Math.floor(amount * typeShare(rule, types)) : amount
  return Math.floor((covered * percent) / 100)
}

/** A double rule as the vulnerabilities it gives against this hit. */
export const doubleTaken = (rule: TakenRule): DamageResponse[] => {
  const types = (rule.damageTypes ?? []).filter(Boolean)
  return (types.length ? types : ['All']).map((damageType) => ({ damageType, response: 'Vulnerability' }))
}
