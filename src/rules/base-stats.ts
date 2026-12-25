/**
 * Base (unenhanced) stats, free of Foundry so it can be tested. An actor's saved score is its own points; Base Stat
 * rules (a race, class or item) add to it while they last. Sheets show both together, so what is saved must leave
 * the rules' part out, or it would be added again each time.
 */

const whole = (value: unknown) => Math.floor(Number(value) || 0)

/** The score to save for one typed in a box that shows `shown`, when the actor's own score is `own` (null = blank). */
export function ownStat(typed: number | null | undefined, shown: number | null | undefined, own: number | null | undefined): number | null {
  if (typed === null || typed === undefined) return null
  if (typed === (shown ?? null)) return own ?? null
  return Math.max(0, typed - (whole(shown) - whole(own)))
}

/** The actor's own score with points added (stat points, potions), without what Base Stat rules give. */
export const addToOwnStat = (actor: any, key: string, points: number) => whole(actor?._source?.system?.attributes?.[key]?.value) + whole(points)
