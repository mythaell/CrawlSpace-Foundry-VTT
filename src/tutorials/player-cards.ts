/**
 * The Attack Cards tutorial: a mob's attack card in its own window, answering one attack and several, helping a friend
 * with theirs, and what is left once damage is rolled. The GM's client deals each card (stage.ts `cards`), so every step
 * finds the one it is about, whether the user pressed the steps before or skipped them.
 */
import { openDeclarationCard } from '../chat/declaration-popout'
import type { TutorialContext } from '../rules/tutorials'
import { closeRolls, rollWindow, showChat, until } from './kit'
import { act, stageToken } from './stage'

/** 'mine' is the card of the user's own crawler, 'friend' the other crawler's. */
type Whose = 'mine' | 'friend'
/** What is dealt: one attack, two on one card, one each, a friend's near miss, or two with their damage rolled. */
export type Deal = 'one' | 'both' | 'party' | 'near' | 'rolled'

const declared = (context: TutorialContext) => (context.combat?.crawl.declarations ?? []) as any[]
const messageOf = (context: TutorialContext, whose: Whose) => game.messages.get(context.cards?.[whose])
const answers = (context: TutorialContext) => declared(context).map((entry) => entry.targets[0]?.response)
const windowOf = (message: any) => Object.values(message?.apps ?? {}).find((app: any) => app instanceof CONFIG.ChatMessage.popoutClass) as any

/** Everything of a deal has arrived: its attacks, their card, and what the GM's client already did with them. */
function complete(context: TutorialContext, deal: Deal, before: Set<string>) {
  const now = declared(context)
  return (
    now.length === (deal === 'one' ? 1 : 2) &&
    now.every((entry) => !before.has(entry.id) && game.messages.has(entry.messageId)) &&
    (deal !== 'near' || !!now[1].targets[0]?.response) &&
    (deal !== 'rolled' || now.every((entry) => entry.damageRolled))
  )
}

/** The cards a step is about, dealt again when they aren't there or are `used` up. */
async function dealt(context: TutorialContext, deal: Deal, used = false) {
  await closeRolls()
  if (context.deal === deal && declared(context).length && !used) return
  const before = new Set<string>(declared(context).map((entry) => entry.id))
  for (const id of Object.values(context.cards ?? {}) as string[]) await windowOf(game.messages.get(id))?.close({ animate: false })
  context.deal = deal
  await act('cards', deal)
  await until(() => complete(context, deal, before), 12000)
  const [first, second] = declared(context)
  context.cards = { mine: first?.messageId, friend: second?.messageId }
}

/** A card's own window: the one a player's settings open, or the press on a name did, else opened here. */
async function cardWindow(context: TutorialContext, whose: Whose) {
  const message = messageOf(context, whose)
  if (!message) return null
  const opening = context.pressed || game.settings.get('crawlspace', game.user.isGM ? 'attackPopoutGm' : 'attackPopout')
  const app = (await until(() => windowOf(message), opening ? 1000 : 0)) ?? openDeclarationCard(message)
  await until(() => app.rendered)
  return app
}

const button = (context: TutorialContext, whose: Whose, selector: string) => windowOf(messageOf(context, whose))?.element?.querySelector(selector) as HTMLElement | null
/** A card's window, redrawn with the part an optional step is about: that step is left out when it isn't there yet. */
async function drawn(context: TutorialContext, whose: Whose, selector: string) {
  await cardWindow(context, whose)
  await until(() => button(context, whose, selector), 1500)
}
/** Waits for what a press did, or presses the button for someone who skipped it. */
async function pressed(context: TutorialContext, whose: Whose, selector: string, done: () => boolean) {
  if (context.pressed) await until(done)
  if (done()) return
  await drawn(context, whose, selector)
  button(context, whose, selector)?.click()
  await until(done, 5000)
}

const evade = (context: TutorialContext) => () => button(context, 'mine', '[data-kind="evade"]')
const answered = (context: TutorialContext) => answers(context).length > 0 && answers(context).every(Boolean)
const caught = (context: TutorialContext) => declared(context)[1]?.targets[0]?.redirected?.how === 'catch'
const saved = (context: TutorialContext) => !!answers(context)[1]?.intervened?.length

const partyLines = () => game.settings.get('crawlspace', 'partyStatus') !== false
/** One attack each, with the user's crawler selected: whoever is selected is the one who helps. */
async function party(context: TutorialContext, deal: 'party' | 'near', used: boolean) {
  await dealt(context, deal, used)
  stageToken(context, 0)?.control({ releaseOthers: true })
  if (partyLines()) await drawn(context, 'mine', deal === 'near' && !saved(context) ? '.party-near [data-party-card]' : '[data-party-card]')
}

export const CARD_SETUPS: Record<string, (context: TutorialContext) => unknown> = {
  one: (context) => dealt(context, 'one', answered(context)),
  /** The same card in the Chat tab. */
  log: async (context) => {
    await CARD_SETUPS.one(context)
    await showChat(messageOf(context, 'mine'))
  },
  evading: async (context) => {
    if (context.pressed) return
    await CARD_SETUPS.one(context)
    await cardWindow(context, 'mine')
  },
  evaded: async (context) => {
    if (context.deal !== 'one') await dealt(context, 'one')
    if (context.pressed) await until(() => answered(context), 5000)
    if (!answered(context)) {
      await cardWindow(context, 'mine')
      const app = await rollWindow(context, evade(context))
      app?.element.querySelector('button[data-action="roll"]')?.click()
      await until(() => answered(context), 5000)
    }
    await drawn(context, 'mine', '.outcome')
  },
  both: (context) => dealt(context, 'both', answers(context).some(Boolean)),
  tanked: async (context) => {
    await dealt(context, 'both')
    await pressed(context, 'mine', '.declaration-answer-all [data-kind="tank"]', () => answered(context))
  },
  party: (context) => party(context, 'party', caught(context)),
  caught: async (context) => {
    await party(context, 'party', false)
    await pressed(context, 'friend', '[data-crawl-action="catch-hit"]', () => caught(context))
  },
  near: (context) => party(context, 'near', saved(context)),
  saved: async (context) => {
    await party(context, 'near', false)
    await pressed(context, 'friend', '[data-crawl-action="intervene-defense"]', () => saved(context))
  },
  rolled: async (context) => {
    await dealt(context, 'rolled')
    await drawn(context, 'mine', '.declaration-damage-badge')
  },
}

export const CARD_WINDOWS: Record<string, (context: TutorialContext) => any> = {
  mine: (context) => cardWindow(context, 'mine'),
  friend: (context) => cardWindow(context, 'friend'),
  roll: (context) => rollWindow(context, evade(context)),
}
export const cardInChat = (context: TutorialContext) => `#chat [data-message-id="${context.cards?.mine ?? 'none'}"]`
