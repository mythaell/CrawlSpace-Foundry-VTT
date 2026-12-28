/**
 * The "add it from the Compendium Browser" steps: the browser opens from the sheet's own magnifying glass, and Add
 * really puts an entry on the sheet. The entry is one the crawler doesn't have, so it never joins a stack, and it is
 * marked as practice, so it comes off again.
 */
import { CompendiumBrowser } from '../apps/compendium-browser'
import type { TutorialContext } from '../rules/tutorials'
import { isPractice, makePractice, practiceFlags } from './practice'

export type AddKind = 'weapon' | 'skill' | 'spell'
/** Actions are rows on the Actions tab instead of items, so what is added is looked after by the Chat Log's tutorial. */
type BrowseKind = AddKind | 'action'
const TABS: Record<BrowseKind, { sheet: string; browser: string }> = {
  weapon: { sheet: 'inventory', browser: 'items' },
  skill: { sheet: 'skills', browser: 'skills' },
  spell: { sheet: 'spells', browser: 'spells' },
  action: { sheet: 'actions', browser: 'abilities' },
}

/** The sheet's magnifying glass for a kind of item. */
const GLASS: Partial<Record<BrowseKind, string>> = { weapon: '[data-browse="items"][data-browse-filter*="weapon"]', action: '[data-action-drop="action"] [data-browse="abilities"]' }
export const browseTarget = (kind: BrowseKind) => `.tab.${TABS[kind].sheet} ${GLASS[kind] ?? `.head-controls [data-browse="${TABS[kind].browser}"]`}`

/** An entry of this kind to add: from the system's own compendiums if it can, else any the user can see. */
function pickEntry(actor: any, kind: AddKind): { uuid: string; name: string } | null {
  const owned = new Set(actor.items.filter((item: any) => !isPractice(item)).map((item: any) => item.name.trim().toLowerCase()))
  const packs = game.packs.filter((pack: any) => pack.visible && pack.documentName === 'Item')
  packs.sort((a: any, b: any) => Number(b.metadata.packageName === 'crawlspace') - Number(a.metadata.packageName === 'crawlspace'))
  for (const pack of packs) {
    const entry = [...pack.index].filter((row: any) => row.type === kind && !owned.has(row.name.trim().toLowerCase())).sort((a: any, b: any) => a.name.localeCompare(b.name))[0] as any
    if (entry) return { uuid: entry.uuid ?? `Compendium.${pack.collection}.Item.${entry._id}`, name: entry.name }
  }
  return null
}

export const pickOf = (context: TutorialContext, kind: AddKind) => (context.picks ??= {})[kind] ?? (context.picks[kind] = pickEntry(context.actor, kind))
const added = (context: TutorialContext, kind: AddKind) => context.actor.items.filter((item: any) => item.type === kind && isPractice(item))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The browser, open on this kind and adding to the crawler's sheet. */
export async function browserFor(context: TutorialContext, kind: BrowseKind) {
  const { sheet } = context.actor
  if (!sheet.rendered) await sheet.render({ force: true })
  if (sheet.tabGroups.primary !== TABS[kind].sheet) sheet.changeTab(TABS[kind].sheet, 'primary')
  let app = foundry.applications.instances.get('crawl-compendium-browser') as any
  if (!app || app.opener?.appId !== sheet.element.id || app.activeTab !== TABS[kind].browser) {
    const button = sheet.element.querySelector(browseTarget(kind))
    app = CompendiumBrowser.open(TABS[kind].browser, { filter: button?.dataset.browseFilter ?? '', opener: button })
  }
  for (let tries = 40; tries && !app.element?.querySelector('.browser-row, .browser-empty'); tries--) await wait(50)
  return app
}

/** Finds the entry in the browser, with it off the sheet so Add has something to do. */
export async function findEntry(context: TutorialContext, kind: AddKind) {
  for (const item of added(context, kind)) await item.delete()
  const app = await browserFor(context, kind)
  const pick = pickOf(context, kind)
  if (!pick || app.state.search === pick.name) return
  app.state.search = pick.name
  await app.render()
}

/** The entry is on the sheet: from the Add just pressed, or put there now for someone who skipped it. */
export async function haveEntry(context: TutorialContext, kind: AddKind) {
  const pick = pickOf(context, kind)
  if (!pick) return
  for (let tries = context.pressed ? 40 : 1; tries && !added(context, kind).length; tries--) await wait(50)
  if (added(context, kind).length) return
  const source: any = await fromUuid(pick.uuid)
  if (source) await makePractice('Item', game.items.fromCompendium(source), { parent: context.actor })
}

export const addedRow = (context: TutorialContext, kind: AddKind) => {
  const item = added(context, kind)[0]
  return item ? `.tab.${TABS[kind].sheet} .crawl-row[data-item-id="${item.id}"]` : ''
}
export const addButton = (context: TutorialContext, kind: AddKind) => {
  const pick = pickOf(context, kind)
  return pick ? `.browser-row[data-uuid="${pick.uuid}"] [data-add]` : ''
}

/** While the tutorial runs, marks what its Add puts on the crawler. Returns what stops it. */
export function markAdded(context: TutorialContext) {
  const hook = Hooks.on('preCreateItem', (item: any) => {
    if (item.parent !== context.actor) return
    const source = item._stats?.compendiumSource
    if (!source || !Object.values(context.picks ?? {}).some((pick: any) => pick?.uuid === source)) return
    item.updateSource({ flags: practiceFlags() })
  })
  return () => Hooks.off('preCreateItem', hook)
}
