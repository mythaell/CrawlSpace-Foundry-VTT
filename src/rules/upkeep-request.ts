/**
 * A player's upkeep request on the GM's card (apps/upkeep.ts): who it can be approved for, whether it can skip the
 * clock, and what an approval does to the other requests for the same thing. Pure module.
 */

/** Activities that take time, so the GM chooses whether approving one moves the clock. */
const TIMED = new Set(['short', 'long', 'full', 'hourly', 'grinding'])
export const takesTime = (kind: string) => TIMED.has(kind)

/** How long after a skip a request for the same activity is still taken to be about it, in game seconds. */
export const SAME_SKIP_SECONDS = 600

export type UpkeepRequest = {
  uuids: string[]
  upkeep: string
  hours: number
  answered?: string | null
  /** An approved request: everyone it was done for, and the game time its skip ended at (null without a skip). */
  done?: string[]
  skippedTo?: number | null
}

/** The rows of choices on the card: the crawlers asked for, then the whole party when that adds anyone. */
export function approvalGroups(asked: string[], party: string[]): { party: boolean; uuids: string[] }[] {
  const everyone = [...new Set([...asked, ...party])]
  return [{ party: false, uuids: asked }, ...(everyone.length > asked.length ? [{ party: true, uuids: everyone }] : [])]
}

const sameActivity = (a: UpkeepRequest, b: UpkeepRequest) => a.upkeep === b.upkeep && (!['hourly', 'grinding'].includes(a.upkeep) || a.hours === b.hours)

/**
 * The crawlers a waiting request still needs once another was approved for `done`. Level Up isn't shared: asking
 * twice means two levels.
 */
export function stillWaiting(request: UpkeepRequest, approved: UpkeepRequest, done: string[]) {
  if (approved.upkeep === 'level' || !sameActivity(request, approved)) return request.uuids
  return request.uuids.filter((uuid) => !done.includes(uuid))
}

/** The approved request whose time skip just covered this activity for other crawlers, or undefined. */
export function skipAlreadyMade(request: UpkeepRequest, others: UpkeepRequest[], now: number) {
  if (!takesTime(request.upkeep)) return undefined
  return others.findLast((other) =>
    other.answered === 'approved' && typeof other.skippedTo === 'number' && sameActivity(request, other) &&
    now >= other.skippedTo && now - other.skippedTo <= SAME_SKIP_SECONDS &&
    !request.uuids.some((uuid) => other.done?.includes(uuid)))
}
