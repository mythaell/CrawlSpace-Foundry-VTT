/** What the player tutorials work on, and their windows. The steps are in player-steps.ts. */
import { addActionRow } from '../apps/actions-config'
import { CharacterBuilder } from '../apps/builder'
import { CompendiumBrowser } from '../apps/compendium-browser'
import { CraftingApp } from '../apps/crafting'
import { HeadshotMakerApp } from '../apps/headshot-maker'
import { LootWindow } from '../apps/looting'
import { MessengerApp } from '../apps/messenger'
import { PaperDollApp } from '../apps/paper-doll-app'
import { openPartyScreen } from '../apps/party-screen'
import { ColorThemeWindow } from '../apps/theme-editor'
import { TokenMakerApp } from '../apps/token-maker'
import { openUpkeep } from '../apps/upkeep'
import { showTokenCard } from '../canvas/flavor-tooltip'
import { directThreadId } from '../rules/messenger'
import type { Tutorial, TutorialContext } from '../rules/tutorials'
import { browserFor, browseTarget } from './add-from-browser'
import { tutorialCrawler } from './crawler-sheet'
import { appWith, cardAt, closeRolls, hudPanel, lastCard, menuWith, rollWindow, rolledCard, settingsWindow, showChat, showControls, until } from './kit'
import { CARD_SETUPS, CARD_WINDOWS, cardInChat } from './player-cards'
import { DEFEND_SETUPS, DEFEND_TARGETS, dropTargets, FIGHT_SPOTS, selected, targetToken, TURN_SETUPS, TURN_TARGETS, turnRoll } from './player-fight'
import { PLAYER_STEPS } from './player-steps'
import { isPractice, makePractice } from './practice'
import { act, canStage, openStage, stageToken, tokensRect, type StageOptions } from './stage'

type Runtime = Partial<Tutorial>
const t = (key: string) => game.i18n.localize(`CRAWLSPACE.Tutorial.Practice.${key}`)
const query = (selector: string) => document.querySelector<HTMLElement>(selector)
const carl = () => showControls('crawlspace')
const appId = (prefix: string, actor: any) => `${prefix}-${actor.uuid.replace(/\./g, '-')}`

/** What most of them start with: a practice copy of the user's crawler in a room of its own (stage.ts). */
const staged = (options: StageOptions = {}): Runtime => ({
  context: () => ({
    base: tutorialCrawler(),
    entry: ({ actor }: TutorialContext) => `#actors [data-entry-id="${actor?.id}"]`,
  }),
  missing: () => (canStage() ? null : 'CRAWLSPACE.Tutorial.NeedGM'),
  start: (context) => openStage(context, options, context.base),
})
const sheet = ({ actor }: TutorialContext) => actor.sheet
/** The practice crawler's sheet on one tab, for a step whose lit window is another one. */
const sheetOn = (tab: string) => async ({ actor }: TutorialContext) => {
  if (!actor.sheet.rendered) await actor.sheet.render({ force: true })
  if (actor.sheet.tabGroups.primary !== tab) actor.sheet.changeTab(tab, 'primary')
  return actor.sheet
}
const itemNamed = (actor: any, name: string) => actor.items.find((item: any) => item.name === t(name))
const itemRow = (actor: any, name: string) => `.tab.inventory [data-item-id="${itemNamed(actor, name)?.id ?? 'none'}"]`

// ---------- Finding your way ----------

const screen: Runtime = {
  ...staged({ rats: true, badge: true }),
  // Still worth a look without a GM: only the steps about tokens are left out.
  missing: undefined,
  start: (context) => (canStage() ? openStage(context, { rats: true, badge: true }, context.base) : undefined),
  end: () => showTokenCard(null),
  spots: FIGHT_SPOTS,
  setups: {
    carl: async () => {
      showTokenCard(null)
      await carl()
    },
    hud: async (context) => {
      if (context.staged) await selected(context)
      await hudPanel('')
    },
    hudAttacks: async (context) => {
      if (context.staged) await selected(context)
      if (context.pressed) await until(() => query('#crawl-action-hud .action-hud-panel'), 1000)
      await hudPanel('attacks')
    },
    loose: () => showTokenCard(null),
    card: async (context) => {
      await hudPanel('')
      showTokenCard(stageToken(context, 1) ?? null)
    },
  },
}

// ---------- Build a crawler ----------

/** A builder of the tutorial's own, so a crawler someone is halfway through building is left alone. */
async function builderAt(context: TutorialContext, page: string) {
  const app = (context.builder ??= new (CharacterBuilder as any)({ id: 'crawl-tutorial-builder' }))
  if (!app.rendered) await app.render({ force: true })
  if (app.page !== page) await app.goTo(page)
}
const builder: Runtime = {
  windows: { builder: ({ builder }) => builder },
  setups: {
    ...Object.fromEntries(['crawler', 'childhood', 'combat', 'stats', 'pastTrauma', 'gear', 'race'].map((page) => [page, (context: TutorialContext) => builderAt(context, page)])),
    // Something picked, so there are details to talk about.
    picked: async (context) => {
      await builderAt(context, 'childhood')
      if (!context.builder.draft.backgrounds.childhood.name) CharacterBuilder.DEFAULT_OPTIONS.actions.roll.call(context.builder)
      await context.builder.render()
    },
    fighting: async (context) => {
      await builderAt(context, 'combat')
      context.builder.draft.combat ||= context.builder.combats[0]?.name ?? ''
      await context.builder.render()
    },
    raceShown: async (context) => {
      await builderAt(context, 'race')
      if (context.builder.element.querySelector('.builder-detail h3')) return
      context.builder.element.querySelector('.builder-option')?.click()
      await context.builder.render()
    },
    random: async (context) => {
      const empty = !context.builder?.draft.name
      await builderAt(context, 'recap')
      if (!empty) return
      CharacterBuilder.DEFAULT_OPTIONS.actions.randomize.call(context.builder)
      await context.builder.render()
    },
  },
}

// ---------- Fighting ----------

const combat: Runtime = {
  ...staged({ fight: true }),
  context: () => ({ ...staged().context!(), on: TURN_TARGETS }),
  windows: { sheet, roll: turnRoll },
  setups: TURN_SETUPS,
  spots: FIGHT_SPOTS,
}
const attackCards: Runtime = {
  ...staged({ fight: true, friend: true }),
  context: () => ({ ...staged().context!(), cardInChat }),
  windows: CARD_WINDOWS,
  setups: CARD_SETUPS,
}
const defend: Runtime = {
  ...staged({ fight: true }),
  context: () => ({ ...staged().context!(), on: DEFEND_TARGETS }),
  windows: { sheet },
  setups: DEFEND_SETUPS,
  spots: FIGHT_SPOTS,
}

// ---------- Followers ----------

const canMake = () => game.user.can('ACTOR_CREATE')
/** The pet the paw button makes. */
const madePet = ({ actor, pet }: TutorialContext) => game.actors.find((entry: any) => entry.system?.master === actor.uuid && entry.system.kind === 'pet' && entry !== pet)
const linked = ({ actor, pet }: TutorialContext) => pet.system.master === actor.uuid
async function follows(context: TutorialContext, yes: boolean) {
  if (context.pressed) await until(() => linked(context) === yes, 2500)
  if (linked(context) === yes) return
  await act(yes ? 'link' : 'unlink')
  await until(() => linked(context) === yes)
}
const riding = (context: TutorialContext) => context.tokens[0]?.flags?.crawlspace?.riding
const followers: Runtime = {
  ...staged({ pet: true, mount: true }),
  context: () => ({
    ...staged().context!(),
    make: () => (canMake() ? '.sidebar-companions [data-action="addCompanion"][data-kind="pet"]' : ''),
    /** Foundry lets only those who can create tokens drag an actor. */
    drop: (drags: boolean) => (game.user.can('TOKEN_CREATE') === drags ? '.sidebar-companions' : ''),
    stray: ({ pet }: TutorialContext) => `#actors [data-entry-id="${pet.id}"]`,
    row: ({ pet }: TutorialContext, inside = '') => `.companion-row[data-uuid="${pet.uuid}"] ${inside}`.trim(),
  }),
  windows: {
    sheet,
    made: async (context) => {
      if (!canMake()) return null
      if (context.pressed) await until(() => madePet(context)?.sheet?.rendered, 5000)
      return madePet(context)?.sheet ?? null
    },
    pet: ({ pet }) => pet.sheet,
  },
  setups: {
    stray: (context) => follows(context, false),
    linked: (context) => follows(context, true),
    unlinked: (context) => follows(context, false),
    onFoot: async (context) => {
      await selected(context)
    },
    mounted: async (context) => {
      await until(() => riding(context), context.pressed ? 3000 : 0)
      if (riding(context)) return
      await selected(context)
      canvas.tokens.hover = stageToken(context, 1)
      await game.keybindings.actions.get('crawlspace.toggleMount')?.onDown?.({})
      await until(() => riding(context), 3000)
    },
  },
  spots: { me: FIGHT_SPOTS.me, mount: (context) => tokensRect(context, 1, 2), both: (context) => tokensRect(context, 0, 2) },
}

// ---------- The party screen ----------

/** The party screen with a crawler's details open, or all of them closed. */
const partyWith = (open: boolean) => async (context: TutorialContext) => {
  const app = await appWith('#crawl-party-screen', openPartyScreen)
  const shown = () => app?.element.querySelector('.party-member.expanded')
  if (open && context.pressed) await until(shown, 1500)
  if (!app || !!shown() === open) return app
  app.element.querySelector(`.party-member${open ? '' : '.expanded'} [data-action="toggleMember"]`)?.click()
  await until(() => !!shown() === open, 1500)
  return app
}
const party: Runtime = { setups: { carl }, windows: { party: () => appWith('#crawl-party-screen', openPartyScreen), closed: partyWith(false), opened: partyWith(true) } }

// ---------- Crafting ----------

const craftApp = ({ actor }: TutorialContext) => foundry.applications.instances.get(appId('crawl-crafting', actor)) as any
const recipeKey = ({ recipe }: TutorialContext) => `${recipe.uuid}#practice`
/** The crafting window on a page, with the recipe picked or the bench filled as the step needs. */
async function craftAt(context: TutorialContext, tab: 'recipes' | 'experiment', change: Record<string, unknown> = {}) {
  if (context.pressed) await until(() => craftApp(context)?.rendered, 1000)
  await closeRolls()
  await CraftingApp.open(context.actor, { tab })
  const app = craftApp(context)
  if (!Object.entries(change).some(([key, value]) => app[key] !== value)) return
  Object.assign(app, change)
  await app.render()
}
const benchItem = (actor: any, name: string, quantity: number) => {
  const item = itemNamed(actor, name)
  return item && { kind: 'item', name: item.name, img: item.img, uuid: item.uuid, id: item.id, quantity, max: Number(item.system.quantity) || 1, source: '', tags: [] }
}
const fillBench = async (context: TutorialContext, wish: boolean) => {
  const app = craftApp(context)
  if (context.pressed) await until(() => app?.bench.length, 1500)
  const bench = app?.bench.length ? app.bench : [benchItem(context.actor, 'Herb', 2)].filter(Boolean)
  const water = benchItem(context.actor, 'Water', 1)
  await craftAt(context, 'experiment', {
    bench: wish && water && !bench.some((entry: any) => entry.id === water.id) ? [...bench, water] : bench,
    ...(wish && !app?.desired.name ? { desired: { name: t('Tonic'), type: 'consumable', img: '', uuid: '', description: '' } } : {}),
  })
}
const craftButton = (context: TutorialContext) => () => craftApp(context)?.element.querySelector('[data-action="craft"]') as HTMLElement | null
const craftCard = () => lastCard('craftResult')
const crafting: Runtime = {
  ...staged({ craft: true }),
  context: () => ({
    ...staged().context!(),
    recipeRow: (context: TutorialContext) => `[data-recipe-row][data-key="${recipeKey(context)}"]`,
    herb: ({ actor }: TutorialContext) => itemRow(actor, 'Herb'),
    salve: ({ actor }: TutorialContext) => itemRow(actor, 'Salve'),
    card: () => cardAt(craftCard()),
  }),
  setups: {
    carl: async (context) => {
      await selected(context)
      await carl()
    },
    selected,
    list: (context) => craftAt(context, 'recipes', { category: '', filter: 'all', search: '', selected: '' }),
    known: (context) => craftAt(context, 'recipes', { search: '', selected: '' }),
    picked: (context) => craftAt(context, 'recipes', { selected: recipeKey(context) }),
    crafted: (context) => rolledCard(context, craftCard, craftButton(context)),
    // A failed roll still has something to show.
    have: async ({ actor, recipe }) => {
      if (itemNamed(actor, 'Salve')) return
      const { _id, flags: _flags, ownership: _ownership, ...data } = recipe.toObject()
      await makePractice('Item', data, { parent: actor })
    },
    bench: (context) => craftAt(context, 'experiment', { bench: [], desired: { name: '', type: 'loot', img: '', uuid: '', description: '' } }),
    onBench: (context) => fillBench(context, false),
    wish: (context) => fillBench(context, true),
    answer: async (context) => {
      context.answer ??= await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: context.actor }),
        content: `<div class="crawl-card craft-card craft-success"><h4 class="card-title"><i class="fa-solid fa-flask-vial"></i> ${game.i18n.format('CRAWLSPACE.Craft.ExperimentResult', { actor: foundry.utils.escapeHTML(context.actor.name) })}</h4><div class="craft-card-output"><img src="icons/consumables/potions/vial-cork-green.webp" alt=""><span>${t('Tonic')}</span></div><p>${t('TonicCard')}</p></div>`,
        flags: { crawlspace: { kind: 'experimentResult' } },
      })
      await showChat(context.answer)
    },
  },
  windows: {
    crafting: craftApp,
    roll: (context) => rollWindow(context, craftButton(context)),
    sheet,
    bag: sheetOn('inventory'),
  },
}
crafting.context = ((base) => () => ({ ...base(), answerCard: ({ answer }: TutorialContext) => cardAt(answer) }))(crafting.context!)

// ---------- The Chat Log ----------

const fistsRow = ({ actor }: TutorialContext) => (actor.system.sheetActions ?? []).find((entry: any) => entry.behavior === 'bumpFists')
const FISTS = 'Compendium.crawlspace.actions.Item.C0Senshf27TRRPey'
/** The browser with Bump Fists found, and not on the sheet yet. */
async function findFists(context: TutorialContext) {
  if (fistsRow(context)) await context.actor.update({ 'system.sheetActions': context.actor._source.system.sheetActions.filter((entry: any) => entry.behavior !== 'bumpFists') })
  const app = await browserFor(context, 'action')
  if (app.state.search === 'Bump Fists') return
  app.state.search = 'Bump Fists'
  await app.render()
}
async function haveFists(context: TutorialContext) {
  if (context.pressed) await until(() => fistsRow(context), 2500)
  if (!fistsRow(context)) await addActionRow(context.actor, await fromUuid(FISTS), 'action')
}
const bumped = () => [...game.messages].reverse().find((message: any) => isPractice(message) && message.content?.includes('crawl-fist-bump')) as any
const useFists = (context: TutorialContext) => `.tab.actions [data-action-row="${fistsRow(context)?.id ?? 'none'}"] [data-action="useAction"]`
/** The Chat Log, as the practice crawler. */
async function messengerAs(context: TutorialContext, chat = false) {
  const app = await appWith('#crawl-messenger', () => MessengerApp.open())
  if (!app) return null
  const id = directThreadId(context.actor.id, context.npc.id)
  if (app.as === context.actor.id && (!chat || app.active === id)) return app
  app.as = context.actor.id
  if (chat) {
    app.draft = { id, members: [context.actor.id, context.npc.id].sort(), name: '' }
    app.active = id
  }
  await app.render()
  return app
}
const PICK = '.messenger-pick'
const messenger: Runtime = {
  ...staged({ npc: true }),
  context: () => ({
    ...staged().context!(),
    browse: browseTarget('action'),
    row: (context: TutorialContext) => `.tab.actions [data-action-row="${fistsRow(context)?.id ?? 'none'}"]`,
    add: `.browser-row[data-uuid="${FISTS}"] [data-add]`,
    fists: useFists,
    card: () => cardAt(bumped()),
  }),
  windows: {
    sheet,
    browser: (context) => browserFor(context, 'action'),
    messenger: (context) => messengerAs(context),
    chat: (context) => messengerAs(context, true),
    pick: async (context) => {
      await messengerAs(context)
      return appWith(PICK, async () => {
        if (context.pressed && (await until(() => query(PICK), 1500))) return
        query('#crawl-messenger .messenger-new')?.click()
      })
    },
  },
  setups: {
    find: findFists,
    have: haveFists,
    loose: () => {
      dropTargets()
      canvas.tokens?.releaseAll()
    },
    selected: async (context) => {
      dropTargets()
      await selected(context)
    },
    aimed: async (context) => {
      await haveFists(context)
      await selected(context)
      await targetToken(context, 1)
    },
    bumped: async (context) => {
      if (context.pressed) await until(bumped, 5000)
      if (!bumped()) {
        await messenger.setups!.aimed(context)
        await sheetOn('actions')(context)
        await until(() => query(useFists(context)))
        query(useFists(context))?.click()
        await until(bumped, 5000)
      }
      await showChat(bumped())
    },
    closePick: async () => {
      const dialog = [...foundry.applications.instances.values()].find((app: any) => app.element?.querySelector(PICK)) as any
      await dialog?.close({ animate: false })
    },
  },
  spots: { me: FIGHT_SPOTS.me, npc: (context) => tokensRect(context, 1, 2) },
}

// ---------- Gear, loot and rest ----------

const gear: Runtime = {
  ...staged({ loot: true }),
  setups: {
    carl,
    body: async ({ mobs }) => {
      if (!mobs[0].statuses.has(CONFIG.specialStatusEffects.DEFEATED)) await act('kill')
      await until(() => mobs[0].statuses.has(CONFIG.specialStatusEffects.DEFEATED))
    },
    took: async ({ actor }) => {
      const has = () => actor.items.some((item: any) => item.name === t('Loot'))
      await until(has, 2500)
      if (!has()) await makePractice('Item', { name: t('Loot'), type: 'loot', img: 'icons/commodities/treasure/token-gold-gem-purple.webp' }, { parent: actor })
    },
  },
  context: () => ({
    ...staged().context!(),
    loot: ({ actor }: TutorialContext) => itemRow(actor, 'Loot'),
    potion: ({ actor }: TutorialContext) => itemRow(actor, 'Potion'),
  }),
  windows: {
    sheet,
    doll: ({ actor }) => appWith(`#${appId('crawl-doll', actor)}`, () => PaperDollApp.open(actor)),
    upkeep: () => appWith('#crawl-upkeep', () => openUpkeep()),
    // Looting as the practice crawler, never as the user's own.
    loot: async ({ mobs, actor }) => {
      const id = appId('crawl-loot', mobs[0])
      const app = (foundry.applications.instances.get(id) as any) ?? new (LootWindow as any)(mobs[0], { id })
      if (app.rendered && app.looterId === actor.id) return app
      app.looterId = actor.id
      await app.render({ force: true })
      return app
    },
  },
  spots: { body: (context) => tokensRect(context, 1, 2) },
}

// ---------- Tokens and headshots ----------

/** The sheet's three-dot menu, open, with the wanted line marked so it can be highlighted. */
async function sheetMenu(context: TutorialContext) {
  const { sheet } = context.actor
  if (!sheet.rendered) await sheet.render({ force: true })
  await menuWith(context, () => sheet.element.querySelector('[data-action="toggleControls"]')?.click(), { token: 'CRAWLSPACE.TokenMaker.Open', headshot: 'CRAWLSPACE.Headshot.Open' })
}
const FACE = 'icons/environment/people/commoner.webp'
const looks: Runtime = {
  ...staged(),
  start: async (context) => {
    if (!(await openStage(context, {}, context.base))) return false
    // A portrait that can't be read leaves nothing to crop.
    const { img } = context.actor
    const readable = !img.endsWith('.svg') && (await fetch(foundry.utils.getRoute(img), { method: 'HEAD' }).then((reply) => reply.ok, () => false))
    if (!readable) await context.actor.update({ img: FACE })
    return true
  },
  setups: { menu: sheetMenu },
  windows: {
    sheet,
    token: ({ actor }) => appWith(`#${appId('crawl-token-maker', actor)}`, () => TokenMakerApp.open(actor)),
    headshot: ({ actor }) => appWith(`#${appId('crawl-headshot', actor)}`, () => HeadshotMakerApp.open(actor)),
  },
}

// ---------- Color themes ----------

const themeOpen = () => foundry.applications.instances.get('crawl-theme-editor') as any
/** The Color Theme window, however it was opened, in practice: a theme made in it is never kept. */
async function themeWindow() {
  const app = await appWith('.crawl-theme-editor', () => new (ColorThemeWindow as any)().render({ force: true }))
  if (app) app.practice = true
  return app
}
/** The window with a theme of the tutorial's own to change. */
async function madeTheme(context: TutorialContext) {
  const app = await themeWindow()
  if (context.pressed) await until(() => app.draft, 1500)
  if (!app.draft) app.element.querySelector('[data-action="copy"]').click()
  await until(() => app.draft && app.element.querySelector('.theme-head'))
  return app
}
const colors: Runtime = {
  missing: () => (themeOpen()?.dirty ? 'CRAWLSPACE.Tutorial.NeedThemeSaved' : null),
  // One of the user's own, left open: the tutorial opens its own from the settings.
  start: () => themeOpen()?.close({ animate: false }),
  windows: { settingsAny: () => settingsWindow(''), settings: () => settingsWindow('system'), theme: themeWindow },
  setups: {
    preset: async () => {
      const app = await themeWindow()
      if (!app.draft && app.selected !== 'default') return
      Object.assign(app, { draft: null, selected: 'foundry-dark' })
      await app.render()
    },
    made: madeTheme,
    /** Small text the color of the window behind it, for the warning to show. */
    faint: async (context) => {
      const app = await madeTheme(context)
      // On the whole screen, the tutorial's own small text would fade too.
      const trying = app.element.querySelector('.theme-try input')
      if (trying?.checked) trying.click()
      app.draft.colors.muted = app.draft.colors.background
      await app.render()
    },
  },
}

const compendium: Runtime = { windows: { browser: () => appWith('#crawl-compendium-browser', () => CompendiumBrowser.open()) } }

const RUNTIME: Record<string, Runtime> = { screen, builder, combat, 'attack-cards': attackCards, defend, followers, 'party-screen': party, crafting, 'chat-log': messenger, gear, looks, colors, compendium }

export const PLAYER_TUTORIALS: Tutorial[] = PLAYER_STEPS.map((steps) => ({ ...steps, ...RUNTIME[steps.id] }))
