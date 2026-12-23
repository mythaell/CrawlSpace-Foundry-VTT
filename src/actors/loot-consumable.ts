/**
 * A potion kept as a Loot item (typed into a loot table, added with the inventory's plain "+", imported by name) has
 * no amount to restore and nothing to spend, so using it only posted "used". Using one now makes it the consumable
 * of the same name first.
 */
import { consumableNames, isManaPotionName } from '../rules/mana-restore'

/** The world's consumable of that name, else a compendium's; null when there is none. */
async function consumableNamed(names: string[]): Promise<any | null> {
  for (const name of names) {
    const own = game.items.find((item: any) => item.type === 'consumable' && item.name.trim().toLowerCase() === name)
    if (own) return own
    for (const pack of game.packs) {
      if (pack.documentName !== 'Item' || !pack.visible) continue
      const entry = pack.index.find((row: any) => row.type === 'consumable' && String(row.name).trim().toLowerCase() === name)
      if (entry) return pack.getDocument(entry._id)
    }
  }
  return null
}

/** Loot item data as the consumable of the same name (keeping its quantity and place), or null when it isn't one. */
export async function consumableData(item: any): Promise<any | null> {
  if (item?.type !== 'loot') return null
  const found = await consumableNamed(consumableNames(item.name))
  if (!found && !isManaPotionName(item.name)) return null
  const data = found
    ? game.items.fromCompendium(found, { clearFolder: true, clearSort: true, clearOwnership: true })
    : { name: item.name, type: 'consumable', img: item.img, system: { description: item.system?.description ?? '', consumableType: 'potion', manaRestore: '100%' } }
  delete data._id
  data.sort = item.sort ?? 0
  data.system = { ...data.system, quantity: item.system?.quantity ?? 1 }
  return data
}

/** Turn this loot item into the consumable it is; null when it isn't one. */
export async function consumableFromLoot(item: any): Promise<any | null> {
  if (item?.type !== 'loot' || !item.actor?.isOwner || (Number(item.system.quantity) || 0) <= 0) return null
  const data = await consumableData(item)
  if (!data) return null
  // In place, so hotlist slots and hotbar macros that point at it still do.
  const actor = item.actor
  await item.update({ name: data.name, type: data.type, img: data.img, system: data.system }, { diff: false, recursive: false })
  const made = actor.items.get(item.id)
  if (made?.type !== 'consumable') return null
  if (data.effects?.length) await made.createEmbeddedDocuments('ActiveEffect', data.effects)
  return made
}
