/** What tutorials share: opening any window once, moving it to a page, sample chat cards, and playing a practice fight. */
import type { TutorialContext } from '../rules/tutorials'
import { isPractice, makePractice } from './practice'

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Waits up to `ms` for something to be there. */
export async function until<T>(test: () => T, ms = 4000): Promise<T> {
  const end = Date.now() + ms
  let found = test()
  while (!found && Date.now() < end) {
    await wait(50)
    found = test()
  }
  return found
}

/**
 * The open window whose element is, or holds, `selector`; `open` opens it when there is none. `open` isn't waited for:
 * a dialog's own promise only settles once it is closed.
 */
export async function appWith(selector: string, open: () => unknown): Promise<any> {
  const find = () =>
    [...foundry.applications.instances.values()].find((app: any) => app.rendered && app.hasFrame && (app.element?.matches(selector) || app.element?.querySelector(selector))) as any
  const there = find()
  if (there) return there
  // Settled with no window soon after: that feature is turned off in the settings.
  let settled = 0
  const opening = Promise.resolve(open()).catch((error) => console.error('CrawlSpace | tutorial window', error))
  void opening.finally(() => (settled = Date.now()))
  return (await until(() => find() ?? (settled && Date.now() - settled > 600 ? 'off' : null)).then((app: any) => (app === 'off' ? null : app))) ?? null
}

/** Foundry's settings window on a package's tab: 'system', or a module's id. */
export async function settingsWindow(tab: string) {
  const app = await appWith('#settings-config', () => game.settings.sheet.render({ force: true }))
  app?.element.querySelector(`nav [data-tab="${tab}"]:not(.active)`)?.click()
  return app
}

/** Presses a tool of the CarlRPG toolbar group, as its button does. */
export const pressTool = (name: string, control = 'crawlspace') => ui.controls.controls[control]?.tools[name]?.onChange?.(new Event('change'), true)
let controlBefore: string | null = null
/** Shows a group of scene controls, as clicking its button does. The runner goes back to the user's own at the end. */
export async function showControls(control: string) {
  const now = ui.controls.control?.name
  if (now === control) return
  controlBefore ??= now ?? null
  await ui.controls.activate({ control })
}
export async function restoreControls() {
  const control = controlBefore
  controlBefore = null
  if (control && ui.controls.controls[control]) await ui.controls.activate({ control })
}

/**
 * A right-click or three-dot menu, open, with the lines a step may point at marked (`{ mark: label key }`), so
 * `#context-menu [data-crawl-tutorial="mark"]` finds them. `open` opens it for someone who skipped that press.
 */
export async function menuWith(context: TutorialContext, open: () => unknown, marks: Record<string, string>) {
  const lines = () => [...document.querySelectorAll<HTMLElement>('#context-menu .context-item')]
  const mark = () =>
    Object.entries(marks).every(([name, label]) => {
      const line = lines().find((entry) => entry.textContent?.trim() === game.i18n.localize(label))
      if (line) line.dataset.crawlTutorial = name
      return !!line
    })
  if (context.pressed) await until(mark, 1000)
  // A list drawn anew closes its menu, so make sure it stays open.
  for (let tries = 0; tries < 4; tries++) {
    if (!mark()) await open()
    await until(mark, 1500)
    await wait(350)
    if (mark()) return
  }
}
export const rightClick = (element: HTMLElement | null) => {
  const box = element?.getBoundingClientRect()
  if (box) element!.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }))
}

// ---------- The Action HUD ----------

const hudApp = () => foundry.applications.instances.get('crawl-action-hud') as any
let hudWasOff = false
/** Shows the Action HUD, for someone who has it turned off too. The runner turns it off again at the end. */
export async function showHud() {
  if (!game.settings.get('crawlspace', 'actionHud')) {
    hudWasOff = true
    await game.settings.set('crawlspace', 'actionHud', true)
  }
  await until(() => hudApp()?.rendered, 2000)
}
export async function restoreHud() {
  if (!hudWasOff) return
  hudWasOff = false
  await game.settings.set('crawlspace', 'actionHud', false)
}
/** Opens one of its tables ('attacks', 'action', 'interrupt'), or closes them with ''. */
export async function hudPanel(panel: string) {
  await showHud()
  const hud = hudApp()
  if (!hud || hud.panel === panel) return
  hud.panel = panel
  await hud.render()
}

// ---------- Rolls and their cards ----------

const ROLL = '.roll-check'
const openRoll = () => [...foundry.applications.instances.values()].find((app: any) => app.rendered && app.element?.querySelector(ROLL)) as any
/** The roll window: the one a press just opened, or a new one from pressing `button` for someone who skipped that. */
export const rollWindow = (context: TutorialContext, button: () => HTMLElement | null) =>
  appWith(ROLL, async () => {
    if (context.pressed && (await until(openRoll, 1500))) return
    button()?.click()
  })
/** Rolls the open window's roll, if the user didn't. */
const pressRoll = () => openRoll()?.element.querySelector('button[data-action="roll"]')?.click()
/** Puts away a roll left open by going back. */
export async function closeRolls() {
  for (let app = openRoll(), tries = 5; app && tries; app = openRoll(), tries--) await app.close({ animate: false })
}

/** The newest card of a kind in this practice room, such as the attack or damage of a certain weapon. */
export const lastCard = (kind: string, label = '') =>
  [...game.messages].reverse().find((message: any) => isPractice(message) && message.flags.crawlspace.kind === kind && (!label || message.flags.crawlspace.label === label || game.actors.get(message.speaker?.actor)?.items.get(message.flags.crawlspace.itemId)?.name === label)) as any
export const cardAt = (message: any) => `#chat [data-message-id="${message?.id ?? 'none'}"]`

/**
 * Makes sure a roll's card is in chat: the one the user just rolled, else rolled now. `button` starts the roll, for
 * someone who skipped ahead.
 */
export async function rolledCard(context: TutorialContext, find: () => any, button: () => HTMLElement | null) {
  if (context.pressed) await until(find, 5000)
  if (!find()) {
    if (!openRoll()) button()?.click()
    await until(() => openRoll() || find(), 2500)
    pressRoll()
    await until(find, 5000)
  }
  await showChat(find())
}
/** The Chat tab, with this card drawn. */
export async function showChat(message: any) {
  ui.sidebar.expand()
  ui.sidebar.changeTab('chat', 'primary')
  if (message) await until(() => document.querySelector(cardAt(message)))
}

/** A document made once for the tutorial, such as a mob whose sheet it shows. */
export async function practiceOnce(context: TutorialContext, key: string, documentName: string, data: () => Record<string, any>) {
  context.made ??= {}
  // Kept as a promise, so two steps shown quickly after each other don't make two.
  return (context.made[key] ??= makePractice(documentName, data()))
}

const PHASES = { declaration: 0, reaction: 1, resolution: 2, crawler: 3 }
const declared = (context: TutorialContext) => context.combat.crawl.declarations as any[]
export const cardSelector = (context: TutorialContext) => `#chat [data-message-id="${declared(context)[0]?.messageId ?? 'none'}"]`
const cardButton = (context: TutorialContext, action: string) => document.querySelector<HTMLElement>(`${cardSelector(context)} [data-crawl-action="${action}"]`)

/** The fight as each part of the tutorial needs it, whether or not the steps before were pressed. */
export const FIGHT_SETUPS: Record<string, (context: TutorialContext) => unknown> = {
  /** Under way, without the question about a Surprise Round. */
  begun: async ({ combat }) => {
    if (combat.started) return
    await combat.update({ 'flags.crawlspace.phase': PHASES.declaration, 'flags.crawlspace.done': [], 'flags.crawlspace.declarations': [], round: 1, turn: 0 })
  },
  /** The mobs selected and the crawler targeted, as the GM does before declaring. */
  aimed: async (context) => {
    await FIGHT_SETUPS.begun(context)
    const placed = context.tokens.map((token: any) => canvas.tokens.get(token.id))
    placed[1]?.control({ releaseOthers: true })
    placed[2]?.control({ releaseOthers: false })
    if (!placed[0]?.isTargeted) placed[0]?.setTarget(true, { releaseOthers: true })
  },
  declared: async (context) => {
    await FIGHT_SETUPS.begun(context)
    await until(() => declared(context).length > 0, context.pressed ? 4000 : 0)
    if (!declared(context).length) {
      const [crawler, ...mobs] = context.tokens.slice(0, 3).map((token: any) => context.combat.combatants.find((entry: any) => entry.tokenId === token.id))
      await context.combat.declareAttacks(mobs.map((mob: any) => ({ mobCombatantId: mob.id, attackId: mob.actor.system.attacks[0].id })), [crawler.id])
    }
    ui.sidebar.changeTab('chat', 'primary')
    await until(() => document.querySelector(cardSelector(context)))
    if (game.settings.get('crawlspace', 'partyStatus') !== false) await until(() => document.querySelector(`${cardSelector(context)} .crawl-party-status`), 1500)
  },
  /** Every attack answered by standing there and taking it. */
  answered: async (context) => {
    await FIGHT_SETUPS.declared(context)
    for (let tries = 6; tries && declared(context).some((entry) => entry.targets.some((target: any) => !target.response)); tries--) {
      const before = JSON.stringify(declared(context))
      ;(document.querySelector<HTMLElement>(`${cardSelector(context)} [data-kind="tank"]`))?.click()
      await until(() => JSON.stringify(declared(context)) !== before, 1500)
    }
    if (context.combat.crawl.phase < PHASES.resolution) await context.combat.setPhase(PHASES.resolution)
  },
  acting: async (context) => {
    await FIGHT_SETUPS.begun(context)
    if (context.combat.crawl.phase !== PHASES.crawler) await context.combat.setPhase(PHASES.crawler)
  },
  rolled: async (context) => {
    await FIGHT_SETUPS.answered(context)
    if (!declared(context).every((entry) => entry.damage)) cardButton(context, 'declaration-damage-all')?.click()
    await until(() => document.querySelector(`${cardSelector(context)} .card-apply`))
  },
}
