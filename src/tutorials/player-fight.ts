/**
 * The two Fighting tutorials: a player's real turn, and answering a real attack, in the practice room (stage.ts). Each
 * setup brings the fight to where its step needs it, whether the user pressed the steps before or skipped them.
 */
import type { TutorialContext } from '../rules/tutorials'
import { cardAt, closeRolls, hudPanel, lastCard, rolledCard, rollWindow, showChat, showHud, until } from './kit'
import { act, stageToken, tokensRect } from './stage'

const t = (key: string) => game.i18n.localize(`CRAWLSPACE.Tutorial.Practice.${key}`)
const query = (selector: string) => document.querySelector<HTMLElement>(selector)
const HUD = '#crawl-action-hud'

// ---------- Selecting and targeting ----------

const inTurn = async ({ combat }: TutorialContext) => {
  if (combat?.started && combat.crawl.phase === 3) return
  await act('crawlerTurn')
  await until(() => combat?.started && combat.crawl.phase === 3)
}
/** The crawler's token selected. */
export async function selected(context: TutorialContext) {
  await until(() => stageToken(context, 0)?.controlled, context.pressed ? 1000 : 0)
  if (!stageToken(context, 0)?.controlled) stageToken(context, 0)?.control({ releaseOthers: true })
}
export const dropTargets = () => {
  for (const token of [...game.user.targets]) token.setTarget(false, { releaseOthers: false })
}
/** Another token of the room targeted, as pointing at it and pressing the key does. */
export async function targetToken(context: TutorialContext, index = 1) {
  const token = stageToken(context, index)
  await until(() => token?.isTargeted, context.pressed ? 1000 : 0)
  if (token && !token.isTargeted) token.setTarget(true, { releaseOthers: true })
}

// ---------- An attack, from the Action HUD to the damage ----------

const row = (context: TutorialContext) => context.crawler.items.find((item: any) => item.type === 'weapon')?.id
export const swordButton = (context: TutorialContext) => `${HUD} [data-attack-id="item:${row(context)}"] [data-action="attackRoll"]`
export const spellSlot = `${HUD} .hotbar-slot[data-slot="0"]`
export const potionSlot = `${HUD} .hotbar-slot[data-slot="1"]`

type Attack = 'Weapon' | 'Spell'
const attackCard = (which: Attack) => lastCard('attack', t(which))
const damageCard = (which: Attack) => lastCard('damage', t(which))
const starter = (context: TutorialContext, which: Attack) => () => query(which === 'Weapon' ? swordButton(context) : spellSlot)

async function aimed(context: TutorialContext) {
  await inTurn(context)
  await selected(context)
  await targetToken(context)
  await showHud()
}
async function ready(context: TutorialContext, which: Attack) {
  await aimed(context)
  await hudPanel(which === 'Weapon' ? 'attacks' : '')
}
async function attacked(context: TutorialContext, which: Attack) {
  const { pressed } = context
  if (!attackCard(which) && !pressed) await ready(context, which)
  await rolledCard(context, () => attackCard(which), starter(context, which))
}
async function damaged(context: TutorialContext, which: Attack) {
  if (!damageCard(which)) {
    if (context.pressed) await until(() => damageCard(which), 4000)
    else await attacked(context, which)
    if (!damageCard(which)) query(`${cardAt(attackCard(which))} [data-crawl-action="damage-tier"][data-tier="normal"]`)?.click()
    await until(() => damageCard(which), 4000)
  }
  await showChat(damageCard(which))
}
const healthCard = () => lastCard('healthChange')

export const TURN_SETUPS: Record<string, (context: TutorialContext) => unknown> = {
  turn: inTurn,
  /** Nothing selected or targeted yet. */
  loose: async (context) => {
    await inTurn(context)
    dropTargets()
    canvas.tokens?.releaseAll()
  },
  selected: async (context) => {
    await inTurn(context)
    dropTargets()
    await selected(context)
  },
  aimed: async (context) => {
    await closeRolls()
    await aimed(context)
    await hudPanel('')
  },
  attacks: async (context) => {
    await closeRolls()
    await ready(context, 'Weapon')
  },
  rollSword: (context) => void (context.rolling = 'Weapon'),
  attacked: (context) => attacked(context, 'Weapon'),
  damaged: (context) => damaged(context, 'Weapon'),
  hurtMob: async (context) => {
    if (!healthCard()) {
      await damaged(context, 'Weapon')
      await act('hurtMob')
      await until(healthCard)
    }
    await showChat(healthCard())
  },
  castReady: async (context) => {
    await closeRolls()
    await ready(context, 'Spell')
  },
  rollSpell: (context) => void (context.rolling = 'Spell'),
  cast: (context) => attacked(context, 'Spell'),
  /** A round with movement left, and the crawler selected. */
  moving: async (context) => {
    await closeRolls()
    if (!context.moving) {
      context.moving = true
      await act('crawlerTurn')
      await until(() => !Object.values(context.combat.flags?.crawlspace?.economy ?? {}).some((entry: any) => entry.used?.length))
    }
    dropTargets()
    await selected(context)
    await hudPanel('')
  },
}
export const turnRoll = (context: TutorialContext) => rollWindow(context, starter(context, context.rolling ?? 'Weapon'))
export const TURN_TARGETS = {
  sword: swordButton,
  spell: () => spellSlot,
  attackCard: () => `${cardAt(attackCard('Weapon'))} .attack-targets`,
  damageButton: () => `${cardAt(attackCard('Weapon'))} [data-crawl-action="damage-tier"][data-tier="normal"]`,
  applyRow: () => `${cardAt(damageCard('Weapon'))} .apply-row`,
  health: () => cardAt(healthCard()),
  spellCard: () => cardAt(attackCard('Spell')),
}

// ---------- Answering an attack ----------

const declared = (context: TutorialContext) => context.combat?.crawl.declarations?.[0]
const answer = (context: TutorialContext) => declared(context)?.targets?.[0]?.response
export const attackOn = (context: TutorialContext, inside = '') => `#chat [data-message-id="${declared(context)?.messageId ?? 'none'}"] ${inside}`.trim()
const defend = (context: TutorialContext, kind: string) => () => query(attackOn(context, `[data-kind="${kind}"]`))

/** A bite from one of the rats that nobody has answered: the first for Evade, the second for Tank. */
async function bitten(context: TutorialContext, which: number) {
  await closeRolls()
  if (context.bite !== which || !declared(context)) {
    context.bite = which
    const before = declared(context)?.id
    await act('bite', which)
    await until(() => declared(context)?.messageId && declared(context).id !== before, 8000)
  }
  await showChat(game.messages.get(declared(context)?.messageId))
}
async function answered(context: TutorialContext, which: number, kind: string) {
  if (context.bite !== which) await bitten(context, which)
  if (context.pressed) await until(() => answer(context), kind === 'tank' ? 3000 : 5000)
  if (!answer(context)) {
    if (kind === 'tank') defend(context, kind)()?.click()
    else {
      const app = await rollWindow(context, defend(context, kind))
      app?.element.querySelector('button[data-action="roll"]')?.click()
    }
    await until(() => answer(context), 5000)
  }
  await showChat(game.messages.get(declared(context)?.messageId))
}
const healed = () => lastCard('healing')
const setHealth = async ({ crawler }: TutorialContext, value: number) => {
  if (crawler.system.health.value === value) return
  await act('hurtCrawler', value)
  await until(() => crawler.system.health.value === value)
}

export const DEFEND_SETUPS: Record<string, (context: TutorialContext) => unknown> = {
  bitten: (context) => bitten(context, 0),
  evading: (context) => context.bite !== 0 && bitten(context, 0),
  evaded: (context) => answered(context, 0, 'evade'),
  bittenAgain: (context) => bitten(context, 1),
  tanked: (context) => answered(context, 1, 'tank'),
  hurt: (context) => setHealth(context, 60),
  dying: (context) => setHealth(context, 0),
  /** Hurt, selected, and the potion ready on the hotlist. */
  thirsty: async (context) => {
    if (!healed()) await setHealth(context, 30)
    await selected(context)
    await showHud()
    await hudPanel('')
  },
  drunk: async (context) => {
    if (context.pressed) await until(healed, 4000)
    if (!healed()) {
      await DEFEND_SETUPS.thirsty(context)
      query(potionSlot)?.click()
      await until(healed, 4000)
    }
    await selected(context)
    await showChat(healed())
  },
  healed: async (context) => {
    const { crawler } = context
    if (context.pressed) await until(() => crawler.system.health.value > 30)
    if (crawler.system.health.value <= 30) {
      await DEFEND_SETUPS.drunk(context)
      query(`${cardAt(healed())} [data-crawl-action="apply-heal"]`)?.click()
      await until(() => crawler.system.health.value > 30)
    }
  },
  burned: async ({ crawler }) => {
    if (!crawler.effects.some((effect: any) => effect.statuses?.has('burned'))) await act('burn')
    await until(() => crawler.effects.some((effect: any) => effect.statuses?.has('burned')))
  },
}
export const evadeRoll = (context: TutorialContext) => rollWindow(context, defend(context, 'evade'))
export const DEFEND_TARGETS = {
  potion: () => potionSlot,
  healButton: () => `${cardAt(healed())} [data-crawl-action="apply-heal"]`,
}
export const FIGHT_SPOTS = {
  room: (context: TutorialContext) => tokensRect(context),
  me: (context: TutorialContext) => tokensRect(context, 0, 1),
  rat: (context: TutorialContext) => tokensRect(context, 1, 2),
  around: (context: TutorialContext) => tokensRect(context, 0, 1, 2),
}
