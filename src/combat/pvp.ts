/**
 * PvP mode (optional CRB rule), switched on from the CarlRPG controls. Each round every crawler in the fight rolls
 * initiative (d20 + DEX), shown on the encounter tracker, and crawlers act in that order in the crawlers' phases.
 * With no mobs in the fight, rounds skip the mob and reaction phases and start at the Crawler Action Phase. Each
 * crawler has one Action a round plus Evade (combat/economy.ts), and Evades against the attacker's total
 * (effects/table-aids.ts pvpTarget).
 */
import { playsAsCrawler } from '../rules/mob-crawler'
import { COMBAT_PHASES } from '../config'
import { combatantSide } from './combat'
import { pvpOrder } from '../rules/crb-rules'
import { pvpMode } from '../effects/table-aids'

const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Aid.Pvp.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Aid.Pvp.${key}`))

export { pvpMode }

/** The phases a PvP round with no mobs skips. */
export const PVP_SKIPS = ['mobDeclaration', 'crawlerReaction', 'mobResolution']
export const CRAWLER_ACTION_PHASE = COMBAT_PHASES.findIndex((phase) => phase.id === 'crawlerAction')

const liveMobs = (combat: any) => combat.combatants.some((combatant: any) => !combatant.defeated && combatantSide(combatant) === 'mob')

/** In PvP mode with no mobs left in the fight, rounds go straight to the Crawler Action Phase. */
export const pvpSkipsMobPhases = (combat: any) => pvpMode() && !!combat && !liveMobs(combat)

/** The first phase of a round: the Crawler Action Phase in a mob-free PvP fight, else Mob Action Declaration. */
export const roundStartPhase = (combat: any) => (pvpSkipsMobPhases(combat) ? CRAWLER_ACTION_PHASE : 0)

/** Crawlers (not their followers) who roll PvP initiative. */
const pvpCrawlers = (combat: any) => combat.combatants.filter((combatant: any) => !combatant.defeated && playsAsCrawler(combatant.actor))

/** GM: every crawler in the fight rolls initiative (d20 + DEX) for this round, and one card shows the order. */
export async function rollPvpInitiative(combat: any) {
  if (!game.user.isGM || !combat?.started || !pvpMode()) return
  const crawlers = pvpCrawlers(combat)
  if (!crawlers.length) return
  const rolled: { id: string; name: string; total: number; formula: string }[] = []
  for (const combatant of crawlers) {
    const dex = Math.floor(Number(combatant.actor.system.statMod?.('dex') ?? combatant.actor.system.attributes?.dex?.mod) || 0)
    const roll = await Roll.create(`1d20 + ${dex}`).evaluate()
    rolled.push({ id: combatant.id, name: combatant.name, total: Math.floor(Number(roll.total) || 0), formula: `${roll.result}` })
  }
  await combat.updateEmbeddedDocuments('Combatant', rolled.map((entry) => ({ _id: entry.id, initiative: entry.total })))
  const order = pvpOrder(rolled)
  await ChatMessage.create({
    speaker: { alias: game.i18n.localize('CRAWLSPACE.Combat.SystemAI') },
    content: `<div class="crawl-card pvp-initiative"><h4 class="card-title"><i class="fa-solid fa-people-arrows"></i> ${esc(t('InitiativeTitle', { round: combat.round }))}</h4><ol>${order
      .map((entry) => `<li>${esc(entry.name)}: <b>${entry.total}</b>${entry.tied ? ` <small class="hint">${esc(t('Tied'))}</small>` : ''}</li>`)
      .join('')}</ol><p class="hint">${esc(t('InitiativeHint'))}</p></div>`,
  })
}

/** GM: take the initiative off every combatant (PvP mode switched off). */
export async function clearPvpInitiative(combat: any) {
  if (!game.user.isGM || !combat) return
  const updates = combat.combatants.filter((combatant: any) => combatant.initiative != null).map((combatant: any) => ({ _id: combatant.id, initiative: null }))
  if (updates.length) await combat.updateEmbeddedDocuments('Combatant', updates)
}

/** GM: the CarlRPG controls' PvP toggle. Mid-fight, switching it on rolls this round's initiative at once. */
export async function setPvpMode(on: boolean) {
  if (!game.user.isGM) return
  await game.settings.set('crawlspace', 'pvpMode', !!on)
  ui.notifications.info(t(on ? 'On' : 'Off'))
  const combat = game.combat
  if (combat?.started) {
    if (on) {
      await rollPvpInitiative(combat)
      if (pvpSkipsMobPhases(combat) && Number(combat.flags?.crawlspace?.phase ?? 0) < CRAWLER_ACTION_PHASE) await combat.setPhase(CRAWLER_ACTION_PHASE)
    } else await clearPvpInitiative(combat)
  }
  ui.controls?.render()
  ui.combat?.render()
}

/**
 * The crawler whose turn it is in a crawlers' phase of a PvP round: the highest initiative not yet done (ties act
 * together). Null outside PvP or when nobody rolled.
 */
export function pvpActingIds(combat: any): string[] {
  if (!pvpMode() || !combat?.started) return []
  const waiting = pvpCrawlers(combat)
    .filter((combatant: any) => combatant.initiative != null && !combat.isDone?.(combatant.id))
    .map((combatant: any) => ({ id: combatant.id, total: Number(combatant.initiative) }))
  if (!waiting.length) return []
  const top = Math.max(...waiting.map((entry: any) => entry.total))
  return waiting.filter((entry: any) => entry.total === top).map((entry: any) => entry.id)
}
