/** What the GM tutorials work on, and their windows. The steps are in gm-steps.ts. */
import { openParties } from '../actors/party'
import { openAwards } from '../apps/awards'
import { BestiaryApp } from '../apps/bestiary'
import { openLeaderboard } from '../apps/leaderboard'
import { openLootBoxManager } from '../apps/loot-box-manager'
import { MessengerApp } from '../apps/messenger'
import { openPartyScreen } from '../apps/party-screen'
import { RaceApp } from '../apps/race'
import { openSkillCreator } from '../apps/skill-creator'
import { TodoApp } from '../apps/todo'
import { CrawlTime } from '../apps/time'
import { openUpkeep } from '../apps/upkeep'
import { DeclareSelectedApp } from '../combat/declare-selected'
import { AtlasMapsMenu, NeighborhoodBuilder } from '../journals/register'
import type { Tutorial, TutorialContext } from '../rules/tutorials'
import { tutorialCrawler } from './crawler-sheet'
import { appWith, cardSelector, FIGHT_SETUPS, menuWith, practiceOnce, pressTool, rightClick, settingsWindow, showControls, until } from './kit'
import { act, mobData, openStage, tokensRect } from './stage'
import { GM_STEPS } from './gm-steps'

type Runtime = Partial<Tutorial>
const t = (key: string) => game.i18n.localize(`CRAWLSPACE.Tutorial.Practice.${key}`)
const carl = () => showControls('crawlspace')

type Made = { documentName: string; data: () => Record<string, any> }
const box = () => ({ name: t('Box'), type: 'lootBox', img: 'icons/containers/chest/chest-reinforced-steel-brown.webp' })
const weapon = () => ({ name: t('Weapon'), type: 'weapon', img: 'icons/svg/sword.svg' })
const boss = () => ({ ...mobData(t('Boss')), system: { ...mobData().system, kind: 'boss' } })
/** What the GM tutorials make to show something on: the same every time, and deleted at the end. */
const MADE: Record<string, Made> = {
  crawler: { documentName: 'Actor', data: () => ({ name: t('Crawler'), type: 'crawler' }) },
  mob: { documentName: 'Actor', data: () => mobData() },
  boss: { documentName: 'Actor', data: boss },
  mobCrawler: { documentName: 'Actor', data: () => ({ ...mobData(t('Crawler')), system: { ...mobData().system, crawler: true } }) },
  npc: { documentName: 'Actor', data: () => ({ name: t('Npc'), type: 'npc' }) },
  chest: { documentName: 'Actor', data: () => ({ name: t('Chest'), type: 'lootChest', items: [weapon()] }) },
  shop: { documentName: 'Actor', data: () => ({ name: t('Npc'), type: 'npc', flags: { crawlspace: { merchant: { enabled: true } } }, items: [weapon()] }) },
  space: { documentName: 'Actor', data: () => ({ name: t('Space'), type: 'personalSpace' }) },
  box: { documentName: 'Item', data: box },
  weapon: { documentName: 'Item', data: weapon },
  set: { documentName: 'Item', data: () => ({ name: t('Set'), type: 'gearSet' }) },
}
async function make(context: TutorialContext, key: string) {
  const doc = await practiceOnce(context, key, MADE[key].documentName, MADE[key].data)
  context.docs = { ...context.docs, [key]: doc }
  return doc
}
/** Its sheet, made the first time a step shows it. */
const sheetOf = (key: string) => async (context: TutorialContext) => (await make(context, key)).sheet
/** Setups that make it, for a step that points at it in the sidebar. */
const making = (...keys: string[]) => Object.fromEntries(keys.map((key) => [key, (context: TutorialContext) => make(context, key)]))
/** Its line in the sidebar. */
const row = (context: TutorialContext, key: string) => `[data-entry-id="${context.docs?.[key]?.id ?? 'none'}"]`
const rowMenu = (key: string, marks: Record<string, string>) => async (context: TutorialContext) => {
  ui.sidebar.changeTab('actors', 'primary')
  await make(context, key)
  await menuWith(context, () => rightClick(document.querySelector(`#actors ${row(context, key)}`)), marks)
}

const toolWindow = (selector: string, tool: string) => () => appWith(selector, () => pressTool(tool))
const settings = () => settingsWindow('system')
/** The same window on whichever tab it opens to. */
const settingsAny = () => settingsWindow('')
const upkeep = () => appWith('#crawl-upkeep', () => openUpkeep())
const messenger = () => appWith('#crawl-messenger', () => MessengerApp.toggle())
const homebrew = () => appWith('#crawl-homebrew-settings', () => new (game.settings.menus.get('crawlspace.homebrewMenu')!.type as any)().render({ force: true }))

const RUNTIME: Record<string, Runtime> = {
  'gm-party': {
    setups: { ...making('crawler'), partyMenu: rowMenu('crawler', { add: 'CRAWLSPACE.Party.Add' }) },
    windows: { parties: () => appWith('#crawl-parties', openParties) },
  },
  'gm-upkeep': {
    setups: { carl },
    // Straight to the window: opened from its button, it first asks for the floor's time when there is none.
    windows: { upkeep, time: () => appWith('#crawlspace-time', () => new CrawlTime().render({ force: true })), settings },
  },
  'gm-awards': {
    setups: { carl, ...making('box') },
    context: () => ({ actor: tutorialCrawler(), row }),
    missing: ({ actor }) => (actor ? null : 'CRAWLSPACE.Tutorial.NeedCrawlerGM'),
    windows: {
      upkeep,
      settingsAny, settings,
      sheet: ({ actor }) => actor.sheet,
      awards: ({ actor }) => appWith('.award-recipients', () => openAwards([actor])),
      box: sheetOf('box'),
      loot: () => appWith('#crawl-loot-tables', () => openLootBoxManager()),
    },
  },
  'gm-looting': {
    start: (context) => openStage(context, { loot: true }),
    setups: {
      ...making('chest'),
      body: async ({ mobs }) => {
        const dead = CONFIG.specialStatusEffects.DEFEATED
        if (!mobs[0].statuses.has(dead)) await act('kill')
        await until(() => mobs[0].statuses.has(dead))
      },
    },
    spots: { body: (context) => tokensRect(context, 1, 2) },
    windows: {
      settings,
      homebrew,
      npc: (context) => (game.settings.get('crawlspace', 'itemEconomyHouseRule') ? sheetOf('npc')(context) : null),
      body: ({ mobs }) => mobs[0].sheet,
      chest: sheetOf('chest'),
      // The Shop tab only exists with the Item Economy house rule on.
      shop: (context) => (game.settings.get('crawlspace', 'itemEconomyHouseRule') ? sheetOf('shop')(context) : null),
    },
  },
  'gm-mobs': {
    setups: { carl },
    windows: {
      npc: sheetOf('npc'),
      mobCrawler: sheetOf('mobCrawler'),
      bestiary: () => appWith('#crawlspace-bestiary-directory', () => BestiaryApp.open()),
      tuner: toolWindow('.crawl-encounter-tuner', 'encounterTuner'),
    },
  },
  'gm-combat': {
    start: async (context) => {
      if (!(await openStage(context, { fight: true, friend: true }))) return false
      context.card = (inside: string) => `${cardSelector(context)} ${inside}`.trim()
    },
    setups: FIGHT_SETUPS,
    spots: { all: (context) => tokensRect(context, 0, 4) },
    windows: { declare: () => appWith('#crawl-declare-selected', () => DeclareSelectedApp.open()) },
  },
  'gm-boss': {
    // The fight is only for the health bar: beginning it for real would show everyone the entrance.
    start: async (context) => {
      if (!(await openStage(context, { fight: true }))) return false
      await context.mobs[0].update({ name: t('Boss'), 'system.kind': 'boss' })
      context.docs = { boss: context.mobs[0] }
    },
    setups: {
      carl,
      boss: () => {},
      bossFight: async (context) => {
        await FIGHT_SETUPS.begun(context)
        await until(() => document.querySelector('#crawl-boss-bar'), 1500)
      },
      bossMenu: async (context) => {
        const { sheet } = context.docs.boss
        if (!sheet.rendered) await sheet.render({ force: true })
        await menuWith(context, () => sheet.element.querySelector('[data-action="toggleControls"]')?.click(), { headshot: 'CRAWLSPACE.Headshot.Open' })
      },
    },
    windows: { boss: ({ docs }) => docs.boss.sheet, settings },
  },
  'gm-tools': {
    setups: { carl },
    windows: {
      tools: toolWindow('[data-action="falling"]', 'tableTools'),
      race: () => appWith('#crawl-race', () => RaceApp.open()),
      board: () => appWith('#crawl-leaderboard', openLeaderboard),
    },
  },
  'gm-items': {
    setups: making('weapon'),
    windows: { weapon: sheetOf('weapon'), creator: () => appWith('.crawl-skill-creator', () => openSkillCreator()) },
  },
  'gm-story': {
    setups: { carl },
    windows: {
      quests: () => appWith('#crawl-party-screen', openPartyScreen),
      messenger,
      atlasMenu: () => appWith('#crawlspace-atlas-maps', () => AtlasMapsMenu.open()),
      builder: () => appWith('.journal-steps', () => new NeighborhoodBuilder().render({ force: true })),
    },
  },
  'gm-homebrew': {
    setups: making('space', 'set'),
    windows: {
      settingsAny, settings,
      homebrew,
      space: sheetOf('space'),
      set: sheetOf('set'),
    },
  },
  'gm-scene': {
    missing: () => (canvas.scene ? null : 'CRAWLSPACE.Tutorial.NeedScene'),
    setups: {
      tokens: () => showControls('tokens'),
      notes: () => showControls('notes'),
      /** The buttons around one of the scene's own tokens, as a right-click shows them. Nothing is pressed. */
      hud: async () => {
        const token = canvas.tokens.placeables.find((entry: any) => entry.isOwner && entry.visible)
        if (token) await canvas.hud.token.bind(token)
      },
    },
    end: () => canvas.hud.token.close(),
    windows: { scene: () => canvas.scene.sheet, todo: () => appWith('#crawl-todo', () => TodoApp.open()) },
  },
  'gm-settings': {
    setups: { ...making('crawler'), ownMenu: rowMenu('crawler', { own: 'OWNERSHIP.Configure' }) },
    windows: { settingsAny, settings },
  },
}

export const GM_TUTORIALS: Tutorial[] = GM_STEPS.map((steps) => ({ context: () => ({ row }), ...steps, ...RUNTIME[steps.id] }))
