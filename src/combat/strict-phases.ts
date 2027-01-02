/**
 * Strict combat phases (setting: Off, Warn, Lock). Out of its phase, answering an attack, using an Action or an
 * Interrupt, and rolling mob damage are asked about first (Warn) or refused (Lock); the GM is always asked, never
 * refused. The Crawler Reaction Phase also waits while an attack is unanswered or a near miss can still be saved: it
 * doesn't move on by itself, and the GM is asked before moving on by hand. Tutorials' practice fights are left alone.
 */
import { COMBAT_PHASES } from '../config'
import { gateAnswer, wrongPhase, type GatedKind } from '../rules/party-status'
import { practiceOwner } from '../tutorials/practice'
import { combatantSide } from './combat'
import { combatantFor } from './economy'
import { pendingReactions } from './party-status'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.StrictPhases.${key}`, data) : game.i18n.localize(`CRAWLSPACE.StrictPhases.${key}`))
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const REACTION = COMBAT_PHASES.findIndex((phase) => phase.id === 'crawlerReaction')
const labelOf = (id: string) => COMBAT_PHASES.find((phase) => phase.id === id)?.label ?? id

/** 'off', 'warn' or 'lock' for this fight. */
export const strictMode = (combat: any): string => (combat?.started && !practiceOwner(combat) ? String(game.settings.get('crawlspace', 'strictPhases') ?? 'off') : 'off')

const ask = async (content: string): Promise<boolean> =>
  !!(await foundry.applications.api.DialogV2.confirm({ window: { title: t('Title') }, classes: ['crawlspace'], content, rejectClose: false, yes: { label: t('Anyway') }, no: { label: t('Wait'), default: true } }))

/** May this go ahead now? Asks or refuses when it is out of its phase. */
export async function phaseGate(kind: GatedKind, combat: any): Promise<boolean> {
  const mode = strictMode(combat)
  if (mode === 'off') return true
  const belongs = wrongPhase(kind, combat.phase.id)
  if (!belongs) return true
  const data = { phase: combat.phase.label, belongs: labelOf(belongs) }
  if (gateAnswer(mode, game.user.isGM) === 'refuse') {
    ui.notifications.warn(t(`Refuse.${kind}`, data))
    return false
  }
  return ask(`<p>${esc(t(`Ask.${kind}`, data))}</p>`)
}

/** An Action or Interrupt by someone on the crawlers' side of the fight under way (anyone else may go ahead). */
export async function actorPhaseGate(actor: any, kind: 'action' | 'interrupt'): Promise<boolean> {
  const combatant = combatantFor(actor)
  return !combatant || combatantSide(combatant) !== 'crawler' ? true : phaseGate(kind, game.combat)
}

type Pending = { unanswered: string[]; near: string[] }
const pendingHtml = (pending: Pending) =>
  (['unanswered', 'near'] as const)
    .filter((key) => pending[key].length)
    .map((key) => `<p>${esc(t(`Pending.${key}`, { names: game.i18n.getListFormatter().format(pending[key]) }))}</p>`)
    .join('')

/** What holds the Crawler Reaction Phase open, or null when it may end. */
export function reactionHold(combat: any): Pending | null {
  if (strictMode(combat) === 'off' || combat.crawl.phase !== REACTION) return null
  const pending = pendingReactions(combat)
  return pending.unanswered.length || pending.near.length ? pending : null
}

/** GM: rolling mob damage before the Mob Actions Resolution phase, whether or not everyone has answered. */
export async function damageGate(combat: any): Promise<boolean> {
  if (strictMode(combat) === 'off' || combat.crawl.phase > REACTION) return true
  const pending = pendingReactions(combat)
  return ask(`<p>${esc(t('Ask.damage', { phase: combat.phase.label }))}</p>${pendingHtml(pending)}`)
}

/** GM: "Move on?", one window at a time. It closes by itself when the phase changes. */
let open: { app: any; combatId: string; phase: number } | null = null
let asked = ''
export async function askMoveOn(combat: any, hold: Pending, next: string, automatic = false): Promise<boolean> {
  const key = JSON.stringify([combat.id, combat.round, hold])
  // Everyone finishing asks once; Wait leaves it to the GM until something changes.
  if (automatic && asked === key) return false
  asked = key
  if (open) {
    if (automatic) return false
    await open.app.close()
  }
  const DialogV2 = foundry.applications.api.DialogV2
  return new Promise<boolean>((resolve) => {
    let answer = false
    const app = new DialogV2({
      window: { title: t('MoveOn.Title') },
      classes: ['crawlspace'],
      content: `<p>${esc(t('MoveOn.Ask', { next }))}</p>${pendingHtml(hold)}`,
      buttons: [
        { action: 'yes', label: t('MoveOn.Yes'), icon: 'fa-solid fa-forward', callback: () => (answer = true) },
        { action: 'no', label: t('Wait'), icon: 'fa-solid fa-hourglass-half', default: true },
      ],
    })
    const mine = { app, combatId: combat.id, phase: combat.crawl.phase }
    open = mine
    app.addEventListener('close', () => {
      if (open === mine) open = null
      resolve(answer)
    }, { once: true })
    void app.render({ force: true })
  })
}

export function registerStrictPhases() {
  game.settings.register('crawlspace', 'strictPhases', {
    name: 'CRAWLSPACE.Settings.StrictPhases.Name',
    hint: 'CRAWLSPACE.Settings.StrictPhases.Hint',
    scope: 'world',
    config: true,
    type: String,
    choices: { off: 'CRAWLSPACE.Settings.StrictPhases.off', warn: 'CRAWLSPACE.Settings.StrictPhases.warn', lock: 'CRAWLSPACE.Settings.StrictPhases.lock' },
    default: 'off',
  })
  const stale = (combat: any) => open && open.combatId === combat.id && (!game.combats.has(combat.id) || combat.crawl.phase !== open.phase) && void open.app.close()
  Hooks.on('updateCombat', stale)
  Hooks.on('deleteCombat', stale)
}
