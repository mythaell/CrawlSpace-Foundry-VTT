/** The Crawler Sheet tutorial: which crawler it shows, and its window. The steps are in crawler-sheet-steps.ts. */
import { partyCrawlers } from '../actors/party'
import type { Tutorial, TutorialContext } from '../rules/tutorials'
import { addButton, addedRow, browserFor, browseTarget, findEntry, haveEntry, markAdded, type AddKind } from './add-from-browser'
import { CRAWLER_SHEET_STEPS } from './crawler-sheet-steps'

/** The crawler to show: the user's own, or for the GM the selected token's, then one of the party's, then any. */
export function tutorialCrawler(): any {
  const own = (actor: any) => actor?.type === 'crawler' && actor.isOwner
  const selected = game.user.isGM ? (canvas?.tokens?.controlled ?? []).map((token: any) => token.actor && game.actors.get(token.actor.id)) : []
  return [game.user.character, ...selected, ...partyCrawlers(), ...game.actors].find(own) ?? null
}

const KINDS: AddKind[] = ['weapon', 'skill', 'spell']
const eachKind = (suffix: string, run: (context: TutorialContext, kind: AddKind) => unknown) =>
  Object.fromEntries(KINDS.map((kind) => [`${kind}${suffix}`, (context: TutorialContext) => run(context, kind)]))

export const CRAWLER_SHEET: Tutorial = {
  ...CRAWLER_SHEET_STEPS,
  context: () => {
    const actor = tutorialCrawler()
    const context: TutorialContext = { actor, data: { name: actor?.name ?? '' }, browse: browseTarget }
    context.add = (kind: AddKind) => addButton(context, kind)
    context.row = (kind: AddKind) => addedRow(context, kind)
    return context
  },
  missing: ({ actor }) => (actor ? null : game.user.isGM ? 'CRAWLSPACE.Tutorial.NeedCrawlerGM' : 'CRAWLSPACE.Tutorial.NeedCrawler'),
  windows: { sheet: ({ actor }) => actor.sheet, ...eachKind('Browser', browserFor) },
  setups: { ...eachKind('Find', findEntry), ...eachKind('Have', haveEntry) },
  start: (context) => {
    context.stopMarking = markAdded(context)
    context.hadBrowser = foundry.applications.instances.has('crawl-compendium-browser')
  },
  end: (context) => {
    context.stopMarking?.()
    if (context.hadBrowser) return
    return foundry.applications.instances.get('crawl-compendium-browser')?.close()
  },
}
