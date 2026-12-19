/**
 * Giving items: an item dropped on an actor's token, or anywhere on its sheet, goes into its inventory. From another
 * actor's inventory it moves (hold Ctrl to copy instead); from the item list, a compendium or a journal link it is a
 * new copy. Stackable items join a matching stack. A loot chest's persistent item is always copied, so it stays.
 *
 * A player may drop anything on actors they own. On anyone else's (a friend's crawler, a loot chest) they may only
 * hand over an item of their own, and the active GM makes the move. The GM may give anything to anyone.
 */
import { gmTool, registerGmTool } from '../socket'
import { planStacking, type StackItem } from '../rules/item-stacking'
import { isLootType } from '../rules/looting'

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

/** Move or copy the item to the actor, here (the caller may do it). */
async function transfer(item: any, target: any, copy: boolean) {
  if (!item || !target || item.parent?.uuid === target.uuid) return null
  const landed = await receiveItem(target, item)
  if (moves(item, copy)) await item.delete()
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

/**
 * Give the item to the actor: a drop on its token or sheet. `copy` keeps the item where it was (Ctrl held).
 * Anything the user may not do themselves goes to the active GM, who checks it again.
 */
export async function giveItem(item: any, target: any, options: { copy?: boolean } = {}) {
  if (!isGiveable(item) || !target || target.documentName !== 'Actor') return null
  const copy = !!options.copy
  if (!allowed(game.user, item, target, copy)) return ui.notifications.warn(t('NotAllowed'))
  const mayHere = game.user.isGM || (target.isOwner && (!moves(item, copy) || item.parent?.isOwner))
  if (!mayHere) {
    await gmTool('giveItem', item.uuid, target.uuid, copy)
    return null
  }
  const landed = await transfer(item, target, copy)
  if (landed && item.parent?.documentName === 'Actor' && item.parent.uuid !== target.uuid) ui.notifications.info(t('Gave', { item: item.name, name: target.name }))
  return landed
}

/** GM side of a player's give: the same checks, then the move. */
async function gmGive(userId: string, itemUuid: string, targetUuid: string, copy: unknown) {
  const user = game.users.get(userId)
  const item: any = await fromUuid(itemUuid).catch(() => null)
  const target: any = await fromUuid(targetUuid).catch(() => null)
  if (!user || !isGiveable(item) || target?.documentName !== 'Actor' || !allowed(user, item, target, !!copy)) return
  await transfer(item, target, !!copy)
}

/** The topmost visible token under a canvas point. */
export const tokenAt = (x: number, y: number) =>
  canvas.tokens.placeables
    .filter((placeable: any) => placeable.visible && placeable.bounds?.contains(x, y))
    .sort((a: any, b: any) => (b.document.sort ?? 0) - (a.document.sort ?? 0))[0] ?? null

export function registerItemTransfer() {
  registerGmTool('giveItem', gmGive)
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
