/**
 * Opening sealed loot boxes (sealedLootBoxes.ts openCharacterLootBoxes): every unit of every sealed box gives its
 * gold and items. A box awarded without contents rolls them now, for its tier and type. Received items stack
 * with matching unequipped items already carried.
 */
import { oweTithe } from '../actors/worship'
import { addStats } from '../effects/game-stats'
import { lootTiers, lootTypes, tierRules, type LootTier, type LootType } from '../crawlspace-shared/shared/lootData'
import { finalizeLootItem, type InventoryItem } from '../crawlspace-shared/shared/inventoryItems'
import { boxSummary, contextFor, foundryItemData } from './database'
import { rollBox } from './loot-tables'
import { goldAllowed } from '../crawlspace-shared/shared/lootGenerator'
import { markFromBox } from '../actors/item-value'
import { isEmptyBox, isRolledQuantity, mergeSameItems, neverEmpty, openedQuantity, openingGold, stacksFromBox, tierGoldFormula } from '../rules/box-contents'

export type BoxContents = { gold: number; items: InventoryItem[]; note?: string; goldFormula?: string }

/** Which box each received item came out of, for its History (actors/item-value.ts). */
const sourceBox = new WeakMap<object, any>()

export const isSealedBox = (item: any) => item.type === 'lootBox' && item.system.sealed && (Number(item.system.quantity) || 0) > 0

/** A box's tier and type as the loot rules know them: Bronze and Custom when unrecognized. */
const boxKind = (box: any) => ({
  tier: (Object.keys(tierRules).includes(box.system.tier) ? box.system.tier : 'Bronze') as LootTier,
  type: (lootTypes.find((known) => known.toLowerCase() === String(box.system.boxType).toLowerCase()) ?? 'Custom') as LootType,
})

/**
 * The contents one unit of a box gives: its sealed contents (with its Gold rolled now when the box says so), or a
 * fresh roll for its tier and type on the selected loot ruleset (loot/loot-tables.ts). No box opens empty: sealed
 * contents that come to nothing roll fresh, and a roll that gives nothing rolls again, then as an Adventurer box of
 * its tier, then gives the tier's Gold.
 */
async function unitContents(actor: any, box: any): Promise<BoxContents> {
  const sealed = box.system.loot
  const { tier, type } = boxKind(box)
  const { context } = await contextFor(actor)
  // Sealed items, and Gold either sealed too or rolled now (each unit its own roll): the tier's standard Gold on the
  // opener's floor, with Foundry's dice, whatever loot ruleset the world uses.
  if (sealed && Array.isArray(sealed.items)) {
    let contents: BoxContents
    if (!box.system.goldOnOpen) contents = { gold: openingGold(sealed.gold, false, () => 0), items: sealed.items }
    else {
      const formula = tierGoldFormula(tierRules[tier], goldAllowed(tier, context.floor, type))
      const rolled = formula ? (await new Roll(formula).evaluate()).total : 0
      contents = { gold: openingGold(sealed.gold, true, () => rolled), items: sealed.items, ...(formula ? { goldFormula: formula } : {}) }
    }
    if (!isEmptyBox(contents)) return contents
  }
  const roll = (as: LootType) => async (): Promise<BoxContents> => {
    const rolled = await rollBox(tier, as, context)
    return { gold: rolled.gold, items: rolled.items.map((entry) => entry.item), note: rolled.isDefault ? undefined : rolled.notes.join('; ') || undefined }
  }
  return neverEmpty([roll(type), ...(type === 'Adventurer' ? [] : [roll('Adventurer')]), () => fallbackGold(tier)])
}

/** The last resort for a box nothing else fills: its tier's standard Gold (Celestial, which has none, Legendary's). */
async function fallbackGold(tier: LootTier): Promise<BoxContents> {
  const rule = lootTiers
    .slice(0, lootTiers.indexOf(tier) + 1)
    .reverse()
    .map((known) => tierRules[known])
    .find((known) => known?.dice && known.sides)
  const formula = tierGoldFormula(rule, true)
  if (!formula) return { gold: 1, items: [] }
  return { gold: Math.max(1, Math.floor((await new Roll(formula).evaluate()).total)), items: [], goldFormula: formula }
}

/** A sealed count's formula, rolled with Foundry's dice. Whoever opens the box isn't asked its prompts: defaults stand. */
const rollQuantity = async (formula: string) => {
  const roll = Roll.create(formula)
  roll.ask = false
  return (await roll.evaluate()).total
}

/**
 * A unit's items with their counts settled: formulas ("2d6") rolled now, each unit its own roll, at least 1. What the
 * chat card shows keeps the formula beside the count.
 */
async function settleCounts(items: InventoryItem[]) {
  const given: InventoryItem[] = []
  const shown: InventoryItem[] = []
  for (const item of items) {
    const count = await openedQuantity(item.quantity, rollQuantity)
    const formula = isRolledQuantity(item.quantity) ? String(item.quantity).trim() : ''
    shown.push({ ...item, quantity: formula ? `${count} (${formula})` : String(count) })
    given.push({ ...item, quantity: String(count) })
  }
  return { given, shown }
}

/** One opened unit of a box: what it was, and the Gold and items it gave (the actor's items they went into). */
export type OpenedBox = {
  name: string
  img: string
  tier: LootTier
  boxType: LootType
  gold: number
  /** "7 Gold (1d10)" when the Gold was rolled at opening. */
  goldText: string
  /** `item` is the crawler's item the loot was added to (a new one, or a stack it joined); `shown` its count as rolled. */
  items: { item: any; quantity: number; shown: string }[]
  note?: string
}
/** One crawler's opened boxes. */
export type OpenedLoot = { actor: any; gold: number; boxes: OpenedBox[] }
/**
 * Who opened them: one box from a sheet (`single`), or the GM's upkeep for everyone. A module that shows the openings
 * sets `holdCards` (actor id → milliseconds) while the hook runs, so a player's card waits until their boxes have
 * opened on screen.
 */
export type LootOpening = { userId: string; single: boolean; holdCards: Map<string, number> }

/** While the GM opens several crawlers' boxes in one action, their results gather here and are announced together. */
let batch: OpenedLoot[] | null = null

/**
 * Run `work` (upkeep that opens boxes for several crawlers) and announce every box it opened at once, so a module
 * can show them together.
 */
export async function openingLootTogether<T>(work: () => Promise<T>): Promise<T> {
  if (batch) return work()
  const results: OpenedLoot[] = (batch = [])
  try {
    return await work()
  } finally {
    batch = null
    if (results.length) await announceOpened(results, { userId: game.user.id, single: false, holdCards: new Map() })
  }
}

/**
 * Open the given boxes (or every sealed box) on an actor, add the loot, and report it to chat. `single` is one box
 * opened from its sheet.
 */
export async function openLootBoxes(actor: any, boxes?: any[], options: { single?: boolean } = {}) {
  const sealed = (boxes ?? [...actor.items]).filter(isSealedBox)
  if (!sealed.length) return ui.notifications.info(game.i18n.format('CRAWLSPACE.Loot.NoBoxes', { name: actor.name }))
  let gold = 0
  const received: { entry: InventoryItem; unit: number; shown: string }[] = []
  const opened: OpenedBox[] = []
  for (const box of sealed)
    for (let unit = 0; unit < Number(box.system.quantity); unit++) {
      const contents = await unitContents(actor, box)
      const counts = await settleCounts(contents.items)
      const items = counts.given.map((item) => finalizeLootItem({ ...foundry.utils.deepClone(item), id: foundry.utils.randomID(), equipped: false, expanded: false }))
      gold += contents.gold
      items.forEach((item, index) => {
        sourceBox.set(item, box)
        received.push({ entry: item, unit: opened.length, shown: String(counts.shown[index]?.quantity ?? item.quantity ?? 1) })
      })
      // Gold rolled at opening shows its dice, as a rolled count does: "7 Gold (1d10)".
      const goldText = contents.gold ? boxSummary({ gold: contents.gold })[0] + (contents.goldFormula ? ` (${contents.goldFormula})` : '') : ''
      opened.push({ name: box.name, img: box.img, ...renameKind(boxKind(box)), gold: contents.gold, goldText, items: [], note: contents.note })
    }
  // Stack onto unequipped items of the same name and type, as addLootToInventory does.
  const creates: any[] = []
  const updates = new Map<string, number>()
  const landed: ({ create: number } | { update: string })[] = []
  for (const { entry } of received) {
    const data = foundryItemData(entry)
    const box = sourceBox.get(entry)
    if (box) markFromBox(data, box)
    const stacks = stacksFromBox(data.type)
    const match = stacks && actor.items.find((item: any) => item.name === data.name && item.type === data.type && !item.system.equipped && 'quantity' in item.system)
    if (match) {
      updates.set(match.id, (updates.get(match.id) ?? (Number(match.system.quantity) || 0)) + (Number(data.system.quantity) || 1))
      landed.push({ update: match.id })
    } else {
      const pending = stacks ? creates.findIndex((item) => item.name === data.name && item.type === data.type) : -1
      if (pending >= 0) creates[pending].system.quantity = (Number(creates[pending].system.quantity) || 1) + (Number(data.system.quantity) || 1)
      else creates.push(data)
      landed.push({ create: pending >= 0 ? pending : creates.length - 1 })
    }
  }
  const created: any[] = creates.length ? await actor.createEmbeddedDocuments('Item', creates) : []
  if (updates.size) await actor.updateEmbeddedDocuments('Item', [...updates].map(([_id, quantity]) => ({ _id, 'system.quantity': quantity })))
  received.forEach(({ entry, unit, shown }, index) => {
    const where = landed[index]
    const item = 'create' in where ? created[where.create] : actor.items.get(where.update)
    opened[unit].items.push({ item, quantity: Number(entry.quantity) || 1, shown })
  })
  // The same item from two rolls of one box is one line (and one preview): Healing Potion ×5, not ×3 and ×2.
  for (const box of opened) box.items = mergeSameItems(box.items, (entry) => entry.item?.id)
  await actor.deleteEmbeddedDocuments('Item', sealed.map((box: any) => box.id))
  // Gameplay stats: every box opened (a stack of three is three). Gold gained is counted as the gold arrives.
  await addStats(actor, { lootBoxes: sealed.reduce((sum: number, box: any) => sum + Math.max(0, Math.floor(Number(box.system.quantity) || 0)), 0) })
  if (gold) await actor.update({ 'system.details.gold': (Number(actor.system.details.gold) || 0) + gold })
  if (gold) await oweTithe(actor, gold)
  const result: OpenedLoot = { actor, gold, boxes: opened }
  if (batch) batch.push(result)
  else await announceOpened([result], { userId: game.user.id, single: !!options.single, holdCards: new Map() })
  return result
}

/** The box's tier and type under the names OpenedBox uses. */
const renameKind = ({ tier, type }: { tier: LootTier; type: LootType }) => ({ tier, boxType: type })

const escape = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))

/** A box's part of a chat card: its name, then its Gold and each item (a content link) on a line of its own. */
function boxBlock(box: OpenedBox) {
  const lines = box.items.map(({ item, shown }) => {
    const name = item?.name ?? '?'
    // A content link's label can't hold brackets or braces.
    const label = item?.uuid ? `@UUID[${item.uuid}]{${String(name).replace(/[[\]{}]/g, '')}}` : escape(name)
    return `<li><span class="loot-item">${label}</span><span class="loot-count">×${escape(shown)}</span></li>`
  })
  if (box.goldText) lines.unshift(`<li class="loot-gold"><span class="loot-item"><i class="fa-solid fa-coins"></i> ${escape(box.goldText)}</span></li>`)
  if (!lines.length) lines.push(`<li class="hint">${escape(game.i18n.localize('CRAWLSPACE.Loot.Empty'))}</li>`)
  return `<div class="loot-box tier-${box.tier.toLowerCase()}"><div class="loot-box-name"><i class="fa-solid fa-box-open"></i> ${escape(box.name)}</div><ul class="loot-items">${lines.join('')}</ul>${box.note ? `<p class="hint">${escape(box.note)}</p>` : ''}</div>`
}

/** One crawler's boxes; `named` heads them with the crawler's name (the GM's card lists several). */
const crawlerSection = ({ actor, boxes }: OpenedLoot, named: boolean) =>
  `<section class="loot-crawler">${named ? `<h5>${escape(actor.name)}</h5>` : ''}${boxes.map(boxBlock).join('')}</section>`

const card = (title: string, body: string) => `<div class="crawl-card loot-opened"><h4 class="card-title"><i class="fa-solid fa-box-open"></i> ${escape(title)}</h4>${body}</div>`

/** The players who own a crawler (the GM has the summary). */
const ownerIds = (actor: any) => game.users.filter((user: any) => !user.isGM && actor.testUserPermission(user, 'OWNER')).map((user: any) => user.id)

/**
 * Tell the table what was opened. The GM is whispered one card listing everything, with links to the items; each
 * crawler's players are whispered their own crawler's loot, and no one else's.
 * A module (crawlspace-loot-boxes) shows the openings through the `crawlspace.lootBoxesOpened` hook (results,
 * opening), after the loot is in the inventory.
 */
async function announceOpened(results: OpenedLoot[], opening: LootOpening) {
  Hooks.call('crawlspace.lootBoxesOpened', results, opening)
  await ChatMessage.create({
    whisper: game.users.filter((user: any) => user.isGM).map((user: any) => user.id),
    content: card(game.i18n.localize('CRAWLSPACE.Loot.Distributed'), results.map((result) => crawlerSection(result, true)).join('')),
    flags: { crawlspace: { lootCard: 'gm' } },
  })
  for (const result of results) {
    const whisper = ownerIds(result.actor)
    if (!whisper.length) continue
    const post = () =>
      ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: result.actor }),
        whisper,
        content: card(game.i18n.format('CRAWLSPACE.Loot.Opened', { name: result.actor.name }), crawlerSection(result, false)),
        flags: { crawlspace: { lootCard: 'crawler' } },
      })
    // A player's card waits for their boxes to finish opening on screen, so it doesn't give the loot away early.
    const hold = Math.max(0, Math.floor(Number(opening.holdCards.get(result.actor.id)) || 0))
    if (hold) setTimeout(() => void post().catch((error: Error) => console.error('CrawlSpace | loot card', error)), hold)
    else await post()
  }
}

/** Foundry shows the GM every whisper; a crawler's own loot card is left to its players, as the GM has the summary. */
export function registerLootCards() {
  Hooks.on('renderChatMessageHTML', (message: any, html: HTMLElement) => {
    if (message.getFlag?.('crawlspace', 'lootCard') === 'crawler' && game.user.isGM && !message.whisper.includes(game.user.id)) html.hidden = true
  })
}
