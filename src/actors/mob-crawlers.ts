/**
 * A mob made a crawler (its Crawler box: data/actors.ts becomeCrawler) gets what every crawler starts with and it
 * doesn't have yet: Unarmed Combat at Rank 3, and Heal at Rank 1 on its hotlist (rules/starting-kit.ts). Given once:
 * taking one off the sheet afterwards keeps it off.
 */
import { kitItem } from './starting-kit'
import { partyKeyFor } from './party'
import { hotlistSlots, placeInSlot } from '../rules/hotlist'
import { isMobCrawler } from '../rules/mob-crawler'
import { missingKit } from '../rules/starting-kit'

const GIVEN = 'crawlerKit'
const giving = new Set<string>()

export async function giveCrawlerKit(actor: any) {
  if (!isMobCrawler(actor) || actor.getFlag('crawlspace', GIVEN) || giving.has(actor.uuid)) return
  giving.add(actor.uuid)
  try {
    const items: any[] = []
    let slots: string[] = hotlistSlots(actor._source.system.hotlist?.items ?? [], actor.system.hotlist?.capacity ?? 10)
    for (const entry of missingKit([...actor.items])) {
      const item: any = await kitItem(entry)
      item._id = foundry.utils.randomID()
      foundry.utils.setProperty(item, 'system.rank.value', entry.rank)
      items.push(item)
      const empty = slots.indexOf('')
      if (entry.hotlist && empty >= 0) slots = placeInSlot(slots, slots.length, empty, item._id)
    }
    if (items.length) await actor.createEmbeddedDocuments('Item', items, { keepId: true })
    await actor.update({ 'system.hotlist.items': slots, [`flags.crawlspace.${GIVEN}`]: true })
  } finally {
    giving.delete(actor.uuid)
  }
}

/**
 * A mob crawler in a party is one person, so its token shares its sheet: new tokens are linked to it, and so is the one
 * already placed (its lost health moves to the sheet). Several tokens, or one with items or effects of its own, stay as they are.
 */
async function linkPartyToken(actor: any) {
  if (!isMobCrawler(actor) || actor.isToken || actor.pack || !partyKeyFor(actor)) return
  if (actor.prototypeToken.actorLink) return
  await actor.update({ 'prototypeToken.actorLink': true })
  const tokens = game.scenes.contents.flatMap((scene: any) => scene.tokens.filter((token: any) => token.actorId === actor.id))
  if (tokens.length !== 1 || tokens[0].actorLink) return
  const delta = tokens[0].delta?._source ?? {}
  if (delta.items?.length || delta.effects?.length) return
  const lost = delta.system?.slotsLost
  if (lost !== undefined) await actor.update({ 'system.slotsLost': lost })
  await tokens[0].update({ actorLink: true })
}

/** Called once the world is ready: mobs made crawlers from now on, and those that already were. */
export function registerMobCrawlers() {
  const give = (actor: any) => void giveCrawlerKit(actor).catch((error) => console.error('CrawlSpace | mob crawler skills', error))
  const link = (actor: any) => void linkPartyToken(actor).catch((error) => console.error('CrawlSpace | mob crawler token', error))
  Hooks.on('updateActor', (actor: any, changes: any, _options: any, userId: string) => {
    if (userId !== game.user.id) return
    if (foundry.utils.getProperty(changes, 'system.crawler') === true) give(actor)
    const flags = changes.flags?.crawlspace
    if (flags && ('inParty' in flags || 'partyId' in flags)) link(actor)
  })
  Hooks.on('createActor', (actor: any, _options: any, userId: string) => {
    if (userId === game.user.id && !actor.pack) give(actor)
  })
  if (!game.user.isActiveGM) return
  for (const actor of game.actors) {
    give(actor)
    link(actor)
  }
}
