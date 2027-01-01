/**
 * Mob crawlers: GM-run crawlers kept on the mob sheet (rules/party.ts isCrawler). They follow crawlers' rules for
 * health slots, Mana, Evade, Actions and combat phases. Pure module.
 */
import { isCrawler } from './party.ts'

type Crawling = { type?: string; system?: { crawler?: boolean; minion?: { temporary?: boolean } } } | null | undefined

/** A crawler's Health Bar. */
export const CRAWLER_SLOTS = 10

/** A mob marked as a crawler, and not a crawler actor. One raised as a minion fights as a minion. */
export const isMobCrawler = (actor: Crawling) => actor?.type === 'mob' && isCrawler(actor) && !actor.system?.minion?.temporary

/** The actor's type as crawler rules see it: a mob crawler is a crawler. */
export const crawlType = (actor: Crawling) => (isMobCrawler(actor) ? 'crawler' : (actor?.type ?? 'mob'))

/** Plays by crawlers' rules: a crawler actor or a mob crawler. */
export const playsAsCrawler = (actor: Crawling) => crawlType(actor) === 'crawler'

/** Slots lost when the Health Bar changes length: the same share of it, rounded down; an empty bar stays empty. */
export function rescaledLoss(lost: number, from: number, to: number) {
  const whole = Math.max(0, Math.floor(Number(lost) || 0))
  if (!(from > 0) || !(to > 0)) return 0
  return whole >= from ? to : Math.floor((whole / from) * to)
}

/** A mob's Evade Difficulty (10 + DEX + Floor, or published) as the bonus a crawler adds to an Evade check. */
export const evadeCheckBonus = (difficulty: number, floor: number) => Math.floor(Number(difficulty) || 0) - 10 - Math.floor(Number(floor) || 0)

/** What each health slot holds, the first to be lost first: the slot size plus bonuses for that slot (10 = the 100% slot). */
export const slotThresholds = (max: number, perSlot: number, bonuses: Record<string, unknown> = {}) =>
  Array.from({ length: Math.max(0, Math.floor(max)) }, (_, index) => {
    const slot = Math.floor(max) - index
    return Math.max(0, Math.floor((Number(perSlot) || 0) + (Number(bonuses[String(slot)]) || 0)))
  })
