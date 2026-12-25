/**
 * Base (unenhanced) stats, free of Foundry so it can be tested. An actor's saved score is its own points; Base Stat
 * rules (a race, class or item) add to it while they last. Sheets show both together, so what is saved must leave
 * the rules' part out, or it would be added again each time. A factor (a Lajabless's halved or doubled Strength)
 * multiplies the score after the rules have added to it.
 */

const whole = (value: unknown) => Math.floor(Number(value) || 0)

/** The unenhanced and enhanced scores, both times the factor and rounded down. `base` is null for a blank score. */
export function statScores(base: number | null | undefined, bonuses: number, factor = 1): { value: number | null; total: number | null } {
  if (base === null || base === undefined) return { value: null, total: null }
  return { value: Math.floor(base * factor), total: Math.floor((base + bonuses) * factor) }
}

/**
 * The score to save for one typed in a box that shows `shown`, when the actor's own score is `own` (null = blank).
 * With a factor, `base` is the score before it: own points and rules together.
 */
export function ownStat(typed: number | null | undefined, shown: number | null | undefined, own: number | null | undefined, { base = shown, factor = 1 }: { base?: number | null; factor?: number } = {}): number | null {
  if (typed === null || typed === undefined) return null
  if (typed === (shown ?? null)) return own ?? null
  return Math.max(0, Math.floor(typed / (factor || 1)) - (whole(base) - whole(own)))
}

/** The actor's own score with points added (stat points, potions), without what Base Stat rules give. */
export const addToOwnStat = (actor: any, key: string, points: number) => whole(actor?._source?.system?.attributes?.[key]?.value) + whole(points)
