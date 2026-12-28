/**
 * Fame (Core Rulebook, chapter 6): Sponsors, a Bard's patron and interview shows, as plain functions free of Foundry
 * so they can be tested. apps/celebrity.ts is the GM's window.
 */
import type { AttackOutcome } from './core.ts'

/* Interview shows ----------------------------------------------------------------------------------------------- */

/** An appearance's Popularity: a Near Miss (crb-rules.ts) changes nothing. A great one also wins over the host. */
export function interviewPopularity(outcome: AttackOutcome, near = false): number {
  if (near) return 0
  return { 'Crit miss': -2, 'Major miss': -2, Miss: -1, Hit: 1, 'Amazing hit': 2, 'Critical hit': 2 }[outcome]
}

/* Sponsors ------------------------------------------------------------------------------------------------------ */

export const SPONSOR_LIMIT = 3
export const BOX_TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Legendary', 'Celestial'] as const
export type BoxTier = (typeof BOX_TIERS)[number]

export type SponsorDeal = {
  type: string
  reason: string
  /** The floor they signed on, the last floor they sent a box for playing to them, and a floor they send none on. */
  floor: number | null
  boxFloor: number | null
  blockedFloor: number | null
  /** Tiers the next box drops after a poor show. */
  downgrade: number
}
export const emptyDeal = (): SponsorDeal => ({ type: '', reason: '', floor: null, boxFloor: null, blockedFloor: null, downgrade: 0 })

/** Why a crawler can't sign another Sponsor now, or ''. One a floor, unless a Sponsor dropped them. */
export function signingBlock(deals: { name: string; floor: number | null }[], floor: number, replacing = false): '' | 'full' | 'floor' {
  const signed = deals.filter((deal) => deal.name.trim())
  if (signed.length >= SPONSOR_LIMIT) return 'full'
  return !replacing && signed.some((deal) => deal.floor === floor) ? 'floor' : ''
}

export type SponsorResult = { result: 'box'; tier: BoxTier } | { result: 'interest' | 'none' | 'spent' | 'blocked' | 'downgrade' | 'dropped' }

/**
 * Playing to the Sponsors. `high` picks the better of the two boxes a result offers. With no Sponsor, a success
 * only draws interest and a failure costs nothing.
 */
export function playToSponsors(outcome: AttackOutcome, near: boolean, deal: SponsorDeal | null, floor: number, high = false): { deal: SponsorDeal | null; result: SponsorResult } {
  const good = outcome === 'Hit' || outcome === 'Amazing hit' || outcome === 'Critical hit'
  if (!deal) return { deal, result: { result: good ? 'interest' : 'none' } }
  if (good) {
    if (deal.blockedFloor === floor) return { deal, result: { result: 'blocked' } }
    if (deal.boxFloor === floor) return { deal, result: { result: 'spent' } }
    const base = (outcome === 'Hit' ? 0 : 2) + (high ? 1 : 0)
    const tier = BOX_TIERS[Math.max(0, base - Math.max(0, deal.downgrade))]
    return { deal: { ...deal, boxFloor: floor, downgrade: 0 }, result: { result: 'box', tier } }
  }
  if (near) return { deal, result: { result: 'none' } }
  if (outcome === 'Miss') return { deal: { ...deal, downgrade: deal.downgrade + 1 }, result: { result: 'downgrade' } }
  if (outcome === 'Major miss') return { deal: { ...deal, blockedFloor: floor }, result: { result: 'blocked' } }
  return { deal, result: { result: 'dropped' } }
}

/* Patrons ------------------------------------------------------------------------------------------------------- */

export const ATTITUDES = ['opposed', 'reluctant', 'willing', 'enthusiastic'] as const
export type Attitude = (typeof ATTITUDES)[number]
export const AUDITION_CHECKS = 3

export type AuditionStep = { attitude: Attitude; event: '' | 'humiliation' | 'benefit'; over: boolean }

/**
 * One of an audition's three Checks. The attitude stays between Opposed and Enthusiastic. Falling while Opposed ends
 * it with a humiliation; rising while Enthusiastic earns a benefit. `forgiving` is the benefit that softens failures.
 */
export function auditionStep(attitude: Attitude, outcome: AttackOutcome, near = false, forgiving = false): AuditionStep {
  const at = ATTITUDES.indexOf(attitude)
  let shift = { 'Crit miss': -2, 'Major miss': -2, Miss: -1, Hit: 1, 'Amazing hit': 2, 'Critical hit': 2 }[outcome]
  if (near && (attitude === 'opposed' || attitude === 'enthusiastic')) shift = 0
  if (forgiving && shift < 0) shift = outcome === 'Miss' ? 0 : -1
  if (shift < 0 && at === 0) return { attitude, event: 'humiliation', over: true }
  if (shift > 0 && at === ATTITUDES.length - 1) return { attitude, event: 'benefit', over: false }
  return { attitude: ATTITUDES[Math.max(0, Math.min(ATTITUDES.length - 1, at + shift))], event: '', over: false }
}

/** They take the crawler on unless they are Opposed at the end. */
export const patronAgrees = (attitude: Attitude) => attitude !== 'opposed'

/** An hour's performance at a venue the patron booked: a fifth goes to the patron. */
export function gigEarnings(outcome: AttackOutcome, rank: number, floor: number, modifier = 0) {
  const base = Math.max(0, Math.floor(rank) * (10 + Math.floor(floor) + Math.floor(modifier)))
  const total = outcome === 'Critical hit' ? base * 3 : outcome === 'Amazing hit' ? base * 2 : outcome === 'Hit' ? base : Math.floor(base / 2)
  const patron = Math.floor(total / 5)
  return { total, patron, crawler: total - patron }
}
