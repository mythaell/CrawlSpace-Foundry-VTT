/**
 * Loot chests (actors/loot-chest.ts): an actor that is only an inventory, placed on a map. Players loot it like a
 * body while it is unlocked. Each item in it can be:
 * - persistent: taking it gives a copy and it stays (a neighborhood map anyone may take);
 * - locked: listed, but nobody can take it until the GM unlocks it;
 * - for certain crawlers only: hidden from everyone else.
 * The settings live on the item (flags.crawlspace.chest) and come off the copy a crawler takes. Pure module.
 */

export type ChestItemFlags = { persistent?: boolean; locked?: boolean; visibleTo?: string[] }

/** Who may see the item: everyone, unless it names crawlers (their world actor UUIDs). The GM sees everything. */
export function chestItemVisible(flags: ChestItemFlags | undefined, looterUuid: string, isGM = false) {
  if (isGM) return true
  const only = (flags?.visibleTo ?? []).filter(Boolean)
  return !only.length || only.includes(looterUuid)
}

/** May the looter take the item: the chest is open, the item isn't locked, and they can see it. */
export function chestItemTakeable(flags: ChestItemFlags | undefined, looterUuid: string, chestLocked: boolean, isGM = false) {
  if (chestLocked && !isGM) return false
  if (flags?.locked && !isGM) return false
  return chestItemVisible(flags, looterUuid, isGM)
}

/** How many leave the chest when `count` are taken: none of a persistent item. */
export const chestLeaves = (flags: ChestItemFlags | undefined, count: number) => (flags?.persistent ? 0 : count)
