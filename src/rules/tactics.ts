/**
 * The Tactics skill: on a Success the party gains +1 to one combat discipline (Attack, Damage or Evade), and +1 more
 * for each higher degree. From Rank 5 it can be rolled with Advantage, from Rank 10 a Call a Play in the same combat
 * rolls d10s, and from Rank 15 the bonus covers all three disciplines. Pure, so tests can import it.
 */
import type { AttackOutcome } from './core.ts'
import { ruleById } from '../effects/rules.ts'
import { dieChangeFor, resizeFormula, type DieSizeEntry } from './die-size.ts'

export const TACTICS = 'Tactics'
export const DISCIPLINES = ['attack', 'damage', 'evade'] as const
export type Discipline = (typeof DISCIPLINES)[number]

export const isTactics = (name: unknown) => String(name ?? '').trim().toLowerCase() === 'tactics'

/** The bonus a result gives: 1 for a Success, 2 for an Amazing one, 3 for a Critical one, else 0. */
export function tacticsBonus(outcome: AttackOutcome | string | null | undefined): number {
  return ({ Hit: 1, 'Amazing hit': 2, 'Critical hit': 3 } as Record<string, number>)[String(outcome ?? '')] ?? 0
}

/** Rank 5: Advantage after watching the foes and battlefield for 5 minutes before the fight. */
export const tacticsAdvantage = (rank: number) => rank >= 5
/** Rank 10: Call a Play rolls d10s once Tactics was used in the combat. */
export const tacticsBetterPlays = (rank: number) => rank >= 10
/** Rank 15: the bonus applies to every discipline. */
export const tacticsAllDisciplines = (rank: number) => rank >= 15

/** The known disciplines in a list, each once, in order. */
export const cleanDisciplines = (list: unknown): Discipline[] => DISCIPLINES.filter((entry) => Array.isArray(list) && list.includes(entry))

/** The effect rules for a bonus to these disciplines, every attack and all damage included. */
export function tacticsChanges(disciplines: readonly Discipline[], bonus: number) {
  const value = String(bonus)
  return disciplines.map((discipline) => {
    if (discipline === 'evade') return ruleById('evade').write({ value: bonus })
    return ruleById(discipline === 'attack' ? 'attackBonus' : 'damageBonus').write({ target: 'All', value, scope: 'all' })
  })
}

/** Call a Play's dice: 2d6 keep highest, or 2d10 with Tactics' Rank 10. A Die Size effect never makes the d10s smaller by setting a size. */
export function playFormula(entries: DieSizeEntry[] | undefined, betterPlays: boolean): string {
  const change = dieChangeFor(entries, ['Call a Play'])
  return resizeFormula('2d6kh', betterPlays ? { ...change, set: Math.max(change.set ?? 0, 10) } : change)
}
