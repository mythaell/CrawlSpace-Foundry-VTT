/**
 * Handing items between characters: which moves count as a trade and how many go (actors/item-transfer.ts), and what
 * each side of a trade window may offer (apps/trade.ts). Pure module.
 */

/** How players' trades work (world setting): straight away, or once the GM approves them. */
export type TradeRule = 'free' | 'ask'

/**
 * Is a player's move a trade? One to someone they don't own, or from one crawler to another even when they own both.
 * Filling a loot chest, or giving gear to their own pet, mount or minion, isn't.
 */
export const isTrade = (from: string | undefined, to: string | undefined, ownsTarget: boolean) =>
  !!from && to !== 'lootChest' && (!ownsTarget || (from === 'crawler' && to === 'crawler'))

/** How many of a stack go: what was asked for, from 1 to all there are (all when no number was given). */
export function tradeAmount(stack: unknown, asked?: unknown) {
  const all = Math.max(1, Math.floor(Number(stack) || 0))
  const wanted = Math.floor(Number(asked))
  return asked === undefined || asked === null || asked === '' || !Number.isFinite(wanted) ? all : Math.min(all, Math.max(1, wanted))
}

/** One item in an offer. `max` is how many its owner has. */
export type TradeLine = { id: string; name: string; img: string; quantity: number; max: number }
export type TradeOffer = { items: TradeLine[]; gold: number }
/** One trader: the user, the character they trade as, their offer, and whether they accept the trade as it stands. */
export type TradeSide = TradeOffer & { userId: string; actorUuid: string; name: string; img: string; maxGold: number; accepted: boolean }
/**
 * asked: the other player hasn't answered. open: both are choosing. closing: both accepted, a moment to back out.
 * gm: a GM has to approve it. `rev` goes up with every change of offer, so nobody accepts something they haven't seen.
 */
export type TradeStage = 'asked' | 'open' | 'closing' | 'gm'
export type TradeState = { id: string; hostId: string; private: boolean; stage: TradeStage; rev: number; sides: [TradeSide, TradeSide] }

/** What a trader has to offer: their items, and the gold they can hand over. */
export type TradeStock = { items: { id: string; name: string; img: string; quantity: unknown }[]; gold: number }

/** An offer cut down to what its owner really has: each item once, 1 to all of it, and no more gold than theirs. */
export function cleanOffer(asked: any, stock: TradeStock): TradeOffer {
  const items: TradeLine[] = []
  for (const line of Array.isArray(asked?.items) ? asked.items : []) {
    const item = stock.items.find((entry) => entry.id === line?.id)
    if (!item || items.some((entry) => entry.id === item.id)) continue
    items.push({ id: item.id, name: item.name, img: item.img, quantity: tradeAmount(item.quantity, line.quantity), max: tradeAmount(item.quantity) })
  }
  const purse = Math.max(0, Math.floor(Number(stock.gold) || 0))
  return { items, gold: Math.min(purse, Math.max(0, Math.floor(Number(asked?.gold) || 0))) }
}

/** Do two offers hand over the same things? */
export const sameOffer = (a: TradeOffer, b: TradeOffer) =>
  a.gold === b.gold && a.items.length === b.items.length && a.items.every((line) => b.items.some((other) => other.id === line.id && other.quantity === line.quantity))

export const emptyOffer = (offer: TradeOffer) => !offer.items.length && !offer.gold
