/**
 * The party's status on the attack cards (setting): under a declared attack, a line for each other crawler saying how
 * many attacks were declared against them and how that is going, and one for everyone nobody attacked. The Crawler
 * Reaction Phase card, when phase cards are on, lists the whole party. A name opens that crawler's card.
 *
 * Each client writes the lines itself from the combat (rules/party-status.ts) and rewrites them as it changes, so
 * nothing is posted or saved. They show until the mobs' attacks are resolved.
 */
import { COMBAT_PHASES } from '../config'
import { partyOrder } from '../actors/companions'
import { openDeclarationCard } from '../chat/declaration-popout'
import { partyStatus, reactionPending, type Status } from '../rules/party-status'
import { cardOf, combatantSide, interveneCanSave, mayEvadeAgain } from './combat'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.PartyStatus.${key}`, data) : game.i18n.localize(`CRAWLSPACE.PartyStatus.${key}`))
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const LAST_PHASE = COMBAT_PHASES.findIndex((phase) => phase.id === 'mobResolution')

const partyStatusOn = () => game.settings.get('crawlspace', 'partyStatus') !== false

/** The attacks still holding the Crawler Reaction Phase open, by crawler name (combat/strict-phases.ts). */
export function pendingReactions(combat: any) {
  const pending = reactionPending(combat.crawl.declarations as any[], combat.round, (declaration, target) => interveneCanSave(combat, declaration, target))
  const names = (ids: string[]) => ids.map((id) => combat.combatants.get(id)).filter((entry: any) => entry && !entry.defeated).map((entry: any) => String(entry.name))
  return { unanswered: names(pending.unanswered), near: names(pending.near) }
}

/** The crawlers' side as this user may see it. Pets and minions are listed only when something attacks them. */
function party(combat: any): any[] {
  const attacked = new Set(combat.crawl.declarations.filter((entry: any) => entry.round === combat.round).flatMap((entry: any) => entry.targets.map((target: any) => target.combatantId)))
  return [...combat.turns].filter((combatant: any) => !combatant.defeated && combatantSide(combatant) === 'crawler' && (game.user.isGM || !combatant.hidden) && (attacked.has(combatant.id) || !partyOrder(combatant.actor).follower))
}

/** The section for a card; '' when it has nothing to say. `own`: the crawlers whose card it is. */
function partyHtml(combat: any, own: Set<string>) {
  const everyone = party(combat)
  const status = partyStatus(combat.crawl.declarations as any[], combat.round, everyone.map((combatant) => combatant.id), {
    savable: (declaration, target) => interveneCanSave(combat, declaration, target),
    again: (declaration, target) => mayEvadeAgain(declaration, target),
  })
  const shown = status.map((entry, index) => ({ entry, combatant: everyone[index] })).filter(({ combatant }) => !own.has(combatant.id))
  const rows = shown
    .filter(({ entry }) => entry.situation !== 'none')
    .map(({ entry, combatant }) => {
      const name = `<a data-party-card="${esc(combatant.id)}" data-tooltip="${esc(t('OpenCard', { name: combatant.name }))}">${esc(combatant.name)}</a>`
      return `<li class="party-${entry.situation}">${t(entry.attacks === 1 ? 'One' : 'Many', { count: entry.attacks, name })} <span class="party-fact">${esc(t(`Facts.${entry.situation}`))}</span></li>`
    })
  const safe = shown.filter(({ entry }: { entry: Status }) => entry.situation === 'none')
  if (safe.length) rows.push(`<li class="party-none">${t('None', { names: game.i18n.getListFormatter({ type: 'disjunction' }).format(safe.map(({ combatant }) => `<b>${esc(combatant.name)}</b>`)) })}</li>`)
  return rows.length ? `<ul>${rows.join('')}</ul>` : ''
}

/** Write (or take away) the party's lines on one card, as rendered in the log, a pop-out or a notification. */
function fill(message: any, html: HTMLElement) {
  const flags = message.flags?.crawlspace ?? {}
  const phaseCard = flags.kind === 'phase' && flags.phaseId === 'crawlerReaction'
  if (!phaseCard && flags.kind !== 'declaration') return
  const combat = game.combats.get(flags.combatId)
  const declarations: any[] = combat?.crawl?.declarations ?? []
  const ids: string[] = flags.declarationIds ?? [flags.declarationId]
  const now = phaseCard ? flags.round === combat?.round : declarations.some((entry) => ids.includes(entry.id) && entry.round === combat.round)
  const show = partyStatusOn() && !!combat?.started && now && combat.crawl.phase <= LAST_PHASE
  // Whose card it is: they are on it already.
  const own = new Set<string>(phaseCard ? [] : declarations.flatMap((entry) => entry.targets.filter((target: any) => cardOf(entry, target) === message.id).map((target: any) => target.combatantId)))
  const content = show ? partyHtml(combat, own) : ''
  let section = html.querySelector<HTMLElement>('.crawl-party-status')
  if (!content) return section?.remove()
  if (!section) {
    section = document.createElement('section')
    section.className = 'crawl-party-status'
    ;(html.querySelector('.declaration-group, .phase-card') ?? html.querySelector('.message-content') ?? html).append(section)
  }
  if (section.dataset.content === content) return
  section.dataset.content = content
  section.innerHTML = content
}

/** Every attack and phase card on screen, rewritten once per burst of changes. */
let pending = 0
function refresh() {
  if (pending) return
  pending = window.setTimeout(() => {
    pending = 0
    const roots = new Set<ParentNode>([document])
    // Windows moved out into a browser window of their own.
    for (const app of foundry.applications.instances.values() as Iterable<any>) if (app.element?.ownerDocument && app.element.ownerDocument !== document) roots.add(app.element.ownerDocument)
    for (const root of roots)
      for (const html of root.querySelectorAll<HTMLElement>('.chat-message[data-message-id]')) {
        const message = game.messages.get(html.dataset.messageId ?? '')
        if (message) fill(message, html)
      }
  }, 50)
}

/** A name clicked: the cards this round's attacks on that crawler are answered on, in their own windows. */
function openCards(combat: any, combatantId: string) {
  const ids = new Set<string>()
  for (const entry of combat?.crawl?.declarations ?? [])
    if (entry.round === combat.round) for (const target of entry.targets) if (target.combatantId === combatantId) ids.add(cardOf(entry, target) ?? '')
  const messages = [...ids].map((id) => game.messages.get(id)).filter((message: any) => message?.visible)
  if (!messages.length) return ui.notifications.warn(t('NoCard'))
  messages.forEach((message, index) => openDeclarationCard(message, index))
}

export function registerPartyStatus() {
  game.settings.register('crawlspace', 'partyStatus', {
    name: 'CRAWLSPACE.Settings.PartyStatus.Name',
    hint: 'CRAWLSPACE.Settings.PartyStatus.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange: refresh,
  })
  Hooks.on('renderChatMessageHTML', (message: any, html: HTMLElement) => {
    fill(message, html)
    if (!['declaration', 'phase'].includes(message.flags?.crawlspace?.kind)) return
    html.addEventListener('click', (event) => {
      const link = (event.target as HTMLElement).closest<HTMLElement>('[data-party-card]')
      if (!link) return
      event.preventDefault()
      event.stopPropagation()
      openCards(game.combats.get(message.flags.crawlspace.combatId), link.dataset.partyCard ?? '')
    })
  })
  for (const hook of ['updateCombat', 'deleteCombat', 'createCombatant', 'updateCombatant', 'deleteCombatant', 'crawlspaceEconomyChanged']) Hooks.on(hook, refresh)
}
