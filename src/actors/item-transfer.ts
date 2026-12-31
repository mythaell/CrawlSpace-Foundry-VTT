/**
 * Giving items: an item dropped on an actor's token, or anywhere on its sheet, goes into its inventory. From another
 * actor's inventory it moves (hold Ctrl to copy instead); from the item list, a compendium or a journal link it is a
 * new copy. Stackable items join a matching stack. A loot chest's persistent item is always copied, so it stays.
 *
 * A player may drop anything on actors they own. On anyone else's (a friend's crawler, a loot chest) they may only
 * hand over an item of their own, and the active GM makes the move. The GM may give anything to anyone.
 *
 * A player's trade (rules/trades.ts) asks how many of a stack to hand over. If someone else plays the character it goes
 * to and is logged in, they are asked to accept it. The Trading between players setting then has it go through at once,
 * or as a card the GMs approve or decline. Both sides get a note of it. Two-sided trades are in apps/trade.ts.
 */
import { gmTool, hostTool, registerClientTool, registerGmTool, tellUsers } from '../socket'
import { planStacking, type StackItem } from '../rules/item-stacking'
import { isLootType } from '../rules/looting'
import { isTrade, tradeAmount, type TradeRule } from '../rules/trades'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Give.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Give.${key}`))

/** The item kinds that live in an inventory and can be handed around. */
export const isGiveable = (item: any) => item?.documentName === 'Item' && isLootType(item.type)

/** A loot chest's item settings (actors/loot-chest.ts): kept on the item while it sits in the chest. */
export const chestFlags = (item: any) => item?.flags?.crawlspace?.chest ?? {}

const stackItemOf = (item: any): StackItem => ({
  type: item.type,
  name: item.name,
  system: item.system,
  source: (item.inCompendium ? item.uuid : item._stats?.compendiumSource) || undefined,
})

/** Each actor's incoming items, one at a time, so quick drops see the stack the last one made. */
const queues = new Map<string, Promise<unknown>>()
function queued<T>(actor: any, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(actor.uuid) ?? Promise.resolve()).catch(() => undefined).then(task)
  queues.set(actor.uuid, run)
  void run.finally(() => queues.get(actor.uuid) === run && queues.delete(actor.uuid)).catch(() => undefined)
  return run
}

/** The item as it arrives: a fresh copy, unequipped and out of hand, without the chest's settings. */
function incomingData(item: any, quantity?: number) {
  const data = item.inCompendium ? game.items.fromCompendium(item, { clearFolder: true }) : item.toObject()
  delete data._id
  delete data.folder
  data.system = { ...data.system, ...('equipped' in (data.system ?? {}) ? { equipped: false } : {}), ...('hand' in (data.system ?? {}) ? { hand: '' } : {}) }
  if (quantity && 'quantity' in data.system) data.system.quantity = quantity
  if (data.flags?.crawlspace?.chest) delete data.flags.crawlspace.chest
  return data
}

/** Put the item into the actor's inventory, onto a matching stack where there is one. Returns the item it landed in. */
export async function receiveItem(actor: any, item: any, quantity?: number) {
  return queued(actor, async () => {
    const data = incomingData(item, quantity)
    const owned = actor.items.contents
    const incoming: StackItem = { type: item.type, name: item.name, system: data.system, source: (item.inCompendium ? item.uuid : item._stats?.compendiumSource) || undefined }
    const plan = planStacking(owned.map(stackItemOf), [incoming])
    if (plan.updates.length) {
      const { index, quantity: total } = plan.updates[0]
      await owned[index].update({ 'system.quantity': total })
      return owned[index]
    }
    const [created] = await actor.createEmbeddedDocuments('Item', [data])
    return created
  })
}

/** Whether this move takes the item off its old owner: from an actor, not a chest's persistent item, not a copy. */
const moves = (item: any, copy: boolean) => !copy && item.parent?.documentName === 'Actor' && !chestFlags(item).persistent

/** Move or copy the item (`quantity` of its stack, else all of it) to the actor, here (the caller may do it). */
export async function transfer(item: any, target: any, copy: boolean, quantity?: number) {
  if (!item || !target || item.parent?.uuid === target.uuid) return null
  const left = quantity === undefined ? 0 : tradeAmount(item.system?.quantity) - quantity
  const landed = await receiveItem(target, item, quantity)
  if (moves(item, copy)) await (left > 0 ? item.update({ 'system.quantity': left }) : item.delete())
  return landed
}

/** May this user give the item to the actor themselves, or ask the GM to? */
function allowed(user: any, item: any, target: any, copy: boolean) {
  if (user.isGM) return true
  const ownsTarget = target.testUserPermission(user, 'OWNER')
  const fromActor = item.parent?.documentName === 'Actor'
  // Taking from an actor needs that actor's owner rights (a chest is looted from its loot window instead).
  if (fromActor && !item.parent.testUserPermission(user, 'OWNER')) return false
  // On someone else's actor: only one of your own items, moved (no copies out of thin air).
  if (!ownsTarget) return fromActor && !copy
  return true
}

export const tradeRule = (): TradeRule => (game.settings.get('crawlspace', 'playerTrades') === 'ask' ? 'ask' : 'free')

/** Is this user's move a trade between characters? The GM's never is. */
const tradeFor = (user: any, item: any, target: any) =>
  !user.isGM && item.parent?.documentName === 'Actor' && isTrade(item.parent.type, target.type, target.testUserPermission(user, 'OWNER'))

/** How many of a stack to hand over: all of a single item, null when the window is closed. */
async function askAmount(item: any, target: any): Promise<number | null> {
  const all = tradeAmount(item.system?.quantity)
  if (all < 2) return all
  const esc = foundry.utils.escapeHTML
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: t('AmountTitle', { item: item.name, name: target.name }), icon: 'fa-solid fa-hand-holding' },
    classes: ['crawlspace'],
    rejectClose: false,
    content: `<div class="form-group"><label>${esc(t('Amount', { all }))}</label><input name="amount" type="number" min="1" max="${all}" step="1" value="${all}" autofocus></div>`,
    ok: { label: t('Hand'), callback: (_event: Event, button: any) => button.form.elements.amount.value },
  })
  return value === null || value === undefined ? null : tradeAmount(all, value)
}

/** "3 × Healing Potion", or just the name for one. */
export const amountLabel = (name: string, quantity: number) => (quantity > 1 ? `${quantity} × ${name}` : name)

/**
 * Give the item to the actor: a drop on its token or sheet. `copy` keeps the item where it was (Ctrl held).
 * Anything the user may not do themselves goes to the active GM, who checks it again.
 */
export async function giveItem(item: any, target: any, options: { copy?: boolean } = {}) {
  if (!isGiveable(item) || !target || target.documentName !== 'Actor') return null
  const copy = !!options.copy
  if (!allowed(game.user, item, target, copy)) return ui.notifications.warn(t('NotAllowed'))
  let quantity: number | undefined
  if (tradeFor(game.user, item, target)) {
    const amount = await askAmount(item, target)
    if (amount === null) return null
    quantity = amount
    const taker = takerFor(game.user, target)
    if (taker || tradeRule() === 'ask') {
      const data = { item: amountLabel(item.name, quantity), name: target.name, user: taker?.name ?? '' }
      if (game.users.activeGM) ui.notifications.info(t(taker ? 'Offered' : 'Asked', data))
      await gmTool('giveItem', item.uuid, target.uuid, copy, quantity)
      return null
    }
  }
  const mayHere = game.user.isGM || (target.isOwner && (!moves(item, copy) || item.parent?.isOwner))
  if (!mayHere) {
    await gmTool('giveItem', item.uuid, target.uuid, copy, quantity)
    return null
  }
  const landed = await transfer(item, target, copy, quantity)
  if (landed && item.parent?.documentName === 'Actor' && item.parent.uuid !== target.uuid) ui.notifications.info(t('Gave', { item: amountLabel(item.name, quantity ?? 1), name: target.name }))
  return landed
}

/** GM side of a player's give: the same checks, then the move, or the card asking for it. */
async function gmGive(userId: string, itemUuid: string, targetUuid: string, copy: unknown, asked?: unknown) {
  const user = game.users.get(userId)
  const item: any = await fromUuid(itemUuid).catch(() => null)
  const target: any = await fromUuid(targetUuid).catch(() => null)
  if (!user || !isGiveable(item) || target?.documentName !== 'Actor' || !allowed(user, item, target, !!copy)) return
  if (!tradeFor(user, item, target)) return transfer(item, target, !!copy)
  const quantity = tradeAmount(item.system?.quantity, asked)
  const taker = takerFor(user, target)
  if (taker) return offerGift(user, taker, item, target, !!copy, quantity)
  if (tradeRule() === 'ask') return postTradeRequest(user, item, target, !!copy, quantity)
  await trade(user, item, target, !!copy, quantity)
}

/** The player to ask whether they want it: another one who is logged in and owns the character (their own one first). */
function takerFor(user: any, target: any) {
  if (target.testUserPermission(user, 'OWNER')) return null
  const owners = game.users.filter((entry: any) => entry.active && !entry.isGM && entry.id !== user.id && target.testUserPermission(entry, 'OWNER'))
  return owners.find((entry: any) => entry.character?.id === target.id) ?? owners[0] ?? null
}

/** Offers waiting for the other player's answer, on the GM's client that took them. */
type Gift = { userId: string; takerId: string; itemUuid: string; targetUuid: string; copy: boolean; quantity: number; item: string; to: string }
const gifts = new Map<string, Gift>()
const giftData = (gift: Gift) => ({ item: amountLabel(gift.item, gift.quantity), name: gift.to, user: game.users.get(gift.takerId)?.name ?? '' })

function offerGift(user: any, taker: any, item: any, target: any, copy: boolean, quantity: number) {
  // The same item offered again: the new offer takes the old one's place.
  for (const [id, gift] of gifts) {
    if (gift.userId !== user.id || gift.itemUuid !== item.uuid || gift.targetUuid !== target.uuid) continue
    gifts.delete(id)
    tellUsers([gift.takerId], 'giftClosed', id)
  }
  const id = foundry.utils.randomID()
  gifts.set(id, { userId: user.id, takerId: taker.id, itemUuid: item.uuid, targetUuid: target.uuid, copy, quantity, item: item.name, to: target.name })
  tellUsers([taker.id], 'giftOffered', { id, hostId: game.user.id, from: item.parent.name, to: target.name, item: amountLabel(item.name, quantity), img: item.img })
}

/** The other player's window: take it or not. Closing it is a no. */
async function giftOffered(offer: { id: string; hostId: string; from: string; to: string; item: string; img: string }) {
  const esc = foundry.utils.escapeHTML
  const accepted = await foundry.applications.api.DialogV2.wait({
    id: `crawl-gift-${offer.id}`,
    window: { title: t('OfferTitle'), icon: 'fa-solid fa-hand-holding' },
    classes: ['crawlspace', 'crawl-gift'],
    rejectClose: false,
    content: `<div class="crawl-gift-item"><img src="${esc(offer.img)}" alt=""><strong>${esc(offer.item)}</strong></div><p>${esc(t('OfferText', { from: offer.from, to: offer.to }))}</p>`,
    buttons: [
      { action: 'accept', label: t('Accept'), icon: 'fa-solid fa-check', default: true, callback: () => true },
      { action: 'decline', label: t('Decline'), icon: 'fa-solid fa-xmark', callback: () => false },
    ],
  })
  await hostTool(offer.hostId, 'giftAnswer', offer.id, accepted === true)
}

async function giftAnswer(userId: string, id: string, accepted: unknown) {
  const gift = gifts.get(id)
  if (!gift || gift.takerId !== userId) return accepted && tellUsers([userId], 'tradeNotice', 'OfferOver', {}, true)
  gifts.delete(id)
  if (!accepted) return tellUsers([gift.userId], 'tradeNotice', 'OfferDeclined', giftData(gift), true)
  const user = game.users.get(gift.userId)
  const item: any = await fromUuid(gift.itemUuid).catch(() => null)
  const target: any = await fromUuid(gift.targetUuid).catch(() => null)
  const sound = !!user && isGiveable(item) && target?.documentName === 'Actor' && allowed(user, item, target, gift.copy) && tradeAmount(item.system?.quantity) >= gift.quantity
  if (sound && tradeRule() === 'ask') {
    await postTradeRequest(user, item, target, gift.copy, gift.quantity)
    return tellUsers([gift.userId, userId], 'tradeNotice', 'OfferToGM', giftData(gift))
  }
  if (!sound || !(await trade(user, item, target, gift.copy, gift.quantity))) return tellUsers([gift.userId, userId], 'tradeNotice', 'TellGone', giftData(gift), true)
  tellUsers([gift.userId], 'tradeNotice', 'OfferAccepted', giftData(gift))
}

type TradeRequest = { userId: string; itemUuid: string; targetUuid: string; copy: boolean; quantity: number; item: string; img: string; from: string; to: string }

/** Trades run one at a time, so two of them never hand over the same item. */
export const oneTrade = <T>(task: () => Promise<T>) => queued({ uuid: 'crawlspace-trades' }, task)

/** Make the trade, one at a time, and tell both sides. False when there isn't that much of it left. */
function trade(user: any, item: any, target: any, copy: boolean, quantity: number) {
  return oneTrade(async () => {
    const giver = item.parent
    if (!giver?.items?.has(item.id) || tradeAmount(item.system?.quantity) < quantity) return false
    const line = t('Traded', { from: giver.name, item: amountLabel(item.name, quantity), to: target.name })
    if (!(await transfer(item, target, copy, quantity))) return false
    const near = game.users.filter((entry: any) => entry.isGM || entry.id === user.id || [giver, target].some((actor) => actor.testUserPermission(entry, 'OWNER')))
    await ChatMessage.create({
      content: `<div class="crawl-card craft-card trade-card"><p class="craft-card-output"><img src="${foundry.utils.escapeHTML(item.img)}" alt=""> <span>${foundry.utils.escapeHTML(line)}</span></p></div>`,
      speaker: { alias: user.name },
      whisper: near.map((entry: any) => entry.id),
    })
    return true
  })
}

/** The GMs' card for a trade: what goes from whom to whom, with its buttons or the answer it got. */
function tradeRequestContent(request: TradeRequest, answer = '') {
  const esc = foundry.utils.escapeHTML
  const good = answer === 'Approved'
  return `<div class="crawl-card craft-card trade-card"><h4 class="card-title"><i class="fa-solid fa-handshake"></i> ${esc(t('RequestTitle'))}</h4>
    <p class="craft-card-output"><img src="${esc(request.img)}" alt=""> <span>${esc(amountLabel(request.item, request.quantity))}${request.copy ? ` (${esc(t('Copy'))})` : ''}</span></p>
    <p>${esc(request.from)} <i class="fa-solid fa-arrow-right"></i> ${esc(request.to)}</p>
    ${
      answer
        ? `<p class="craft-answer craft-answer-${good ? 'approved' : 'declined'}">${esc(t(answer))}</p>`
        : `<div class="card-buttons"><button type="button" data-crawl-action="trade-approve"><i class="fa-solid fa-check"></i> ${esc(t('Approve'))}</button><button type="button" data-crawl-action="trade-decline"><i class="fa-solid fa-xmark"></i> ${esc(t('Decline'))}</button></div>`
    }</div>`
}

async function postTradeRequest(user: any, item: any, target: any, copy: boolean, quantity: number) {
  const request: TradeRequest = { userId: user.id, itemUuid: item.uuid, targetUuid: target.uuid, copy, quantity, item: item.name, img: item.img, from: item.parent.name, to: target.name }
  // The same item dropped again while its card waits: the card takes the new amount.
  const waiting = game.messages.find((message: any) => {
    const flags = message.flags?.crawlspace
    return flags?.kind === 'tradeRequest' && !flags.answered && flags.userId === user.id && flags.itemUuid === item.uuid && flags.targetUuid === target.uuid
  })
  if (waiting) return waiting.update({ content: tradeRequestContent(request), 'flags.crawlspace.quantity': quantity, 'flags.crawlspace.copy': copy })
  return ChatMessage.create({
    content: tradeRequestContent(request),
    speaker: { alias: user.name },
    whisper: game.users.filter((entry: any) => entry.isGM).map((entry: any) => entry.id),
    flags: { crawlspace: { kind: 'tradeRequest', ...request } },
  })
}

/** A GM answers a trade card. Everything is checked again: the item may have been used, sold or handed on since. */
export async function answerTradeRequest(message: any, approve: boolean) {
  const flags = message.flags?.crawlspace
  if (!game.user.isGM || flags?.kind !== 'tradeRequest' || flags.answered) return
  await message.update({ 'flags.crawlspace.answered': approve ? 'approved' : 'declined' })
  const user = game.users.get(flags.userId)
  let answer = 'Declined'
  if (approve) {
    const item: any = await fromUuid(flags.itemUuid).catch(() => null)
    const target: any = await fromUuid(flags.targetUuid).catch(() => null)
    const done = !!user && isGiveable(item) && target?.documentName === 'Actor' && allowed(user, item, target, flags.copy) && (await trade(user, item, target, flags.copy, flags.quantity))
    answer = done ? 'Approved' : 'Gone'
  }
  await message.update({ content: tradeRequestContent(flags, answer) })
  // An approved trade has its own note for both sides.
  if (user && answer !== 'Approved')
    await ChatMessage.create({ content: `<p>${foundry.utils.escapeHTML(t(`Tell${answer}`, { item: amountLabel(flags.item, flags.quantity), name: flags.to }))}</p>`, whisper: [user.id] })
}

/** The topmost visible token under a canvas point. */
export const tokenAt = (x: number, y: number) =>
  canvas.tokens.placeables
    .filter((placeable: any) => placeable.visible && placeable.bounds?.contains(x, y))
    .sort((a: any, b: any) => (b.document.sort ?? 0) - (a.document.sort ?? 0))[0] ?? null

export function registerItemTransfer() {
  registerGmTool('giveItem', gmGive)
  registerGmTool('giftAnswer', giftAnswer)
  registerClientTool('giftOffered', giftOffered)
  registerClientTool('giftClosed', (id: string) => foundry.applications.instances.get(`crawl-gift-${id}`)?.close())
  registerClientTool('tradeNotice', (key: string, data: Record<string, unknown>, warn?: boolean) => ui.notifications[warn ? 'warn' : 'info'](t(key, data)))
  // They logged off before answering.
  Hooks.on('userConnected', (user: any, connected: boolean) => {
    if (connected) return
    for (const [id, gift] of gifts) if (gift.takerId === user.id) {
      gifts.delete(id)
      tellUsers([gift.userId], 'tradeNotice', 'OfferLeft', giftData(gift), true)
    }
  })
  game.settings.register('crawlspace', 'playerTrades', {
    name: 'CRAWLSPACE.Give.Setting',
    hint: 'CRAWLSPACE.Give.SettingHint',
    scope: 'world',
    config: true,
    type: String,
    choices: { free: 'CRAWLSPACE.Give.SettingFree', ask: 'CRAWLSPACE.Give.SettingAsk' },
    default: 'free',
  })
  // An item dropped on a token goes into that token's actor's inventory (conditions are given as conditions elsewhere).
  Hooks.on('dropCanvasData', (_canvas: any, data: any, event?: DragEvent) => {
    if (data?.type !== 'Item' || !data.uuid) return
    const token = tokenAt(data.x, data.y)
    if (!token?.actor) return
    const copy = !!(event?.ctrlKey || event?.metaKey)
    void (async () => {
      const item: any = await fromUuid(data.uuid)
      if (isGiveable(item)) await giveItem(item, token.actor, { copy })
    })().catch((error: any) => ui.notifications.error(error.message))
  })
}
