/**
 * How each crawler is doing against this round's declared attacks, as the attack cards tell the rest of the party
 * (combat/party-status.ts). Pure module.
 *   - near: a failed Evade an ally's Intervene die could still turn into a success.
 *   - open: an attack still waits for its answer (or for another go after a failed free Evade).
 *   - tanked: everything is answered, and an attack they chose to take hasn't rolled its damage, so it can still be
 *     Caught or Taunted.
 *   - hit: something got through and nothing will change it.
 *   - clear: every attack was avoided.
 *   - none: nothing was declared against them.
 */
export const SITUATIONS = ['near', 'open', 'tanked', 'hit', 'clear', 'none'] as const
export type Situation = (typeof SITUATIONS)[number]

type Response = { kind?: string; hit?: boolean; half?: boolean; total?: number; natural?: number }
type Target = { combatantId: string; response?: Response | null; redirected?: { how?: string } | null }
export type StatusDeclaration = { round: number; damageRolled?: boolean; targets: Target[] }
export type Status = { id: string; attacks: number; situation: Situation }

/** What the page knows about one attack on one crawler: may an Intervene save it, may they Evade again. */
export type AttackChecks<T extends StatusDeclaration> = {
  savable?: (declaration: T, target: T['targets'][number]) => boolean
  again?: (declaration: T, target: T['targets'][number]) => boolean
}

/** Each crawler's attacks this round and how they stand, in the order given. */
export function partyStatus<T extends StatusDeclaration>(declarations: T[], round: number, crawlerIds: string[], checks: AttackChecks<T> = {}): Status[] {
  return crawlerIds.map((id) => {
    const attacks = declarations
      .filter((entry) => entry.round === round)
      .flatMap((entry) => entry.targets.filter((target) => target.combatantId === id).map((target) => ({ entry, target })))
    if (!attacks.length) return { id, attacks: 0, situation: 'none' }
    const waiting = attacks.filter(({ entry }) => !entry.damageRolled)
    const some = (test: (attack: (typeof attacks)[number]) => boolean) => waiting.some(test)
    let situation: Situation = 'clear'
    if (some(({ entry, target }) => !!target.response && !!checks.savable?.(entry, target))) situation = 'near'
    else if (some(({ entry, target }) => !target.response || !!checks.again?.(entry, target))) situation = 'open'
    else if (some(({ target }) => target.response?.kind === 'tank' && target.redirected?.how !== 'catch')) situation = 'tanked'
    else if (attacks.some(({ target }) => !target.response || target.response.hit)) situation = 'hit'
    return { id, attacks: attacks.length, situation }
  })
}

/** What keeps the Crawler Reaction Phase open under strict phases: who hasn't answered, and who can still be saved. */
export function reactionPending<T extends StatusDeclaration>(declarations: T[], round: number, savable: NonNullable<AttackChecks<T>['savable']> = () => false) {
  const unanswered = new Set<string>()
  const near = new Set<string>()
  for (const entry of declarations) {
    if (entry.round !== round || entry.damageRolled) continue
    for (const target of entry.targets) {
      if (!target.response) unanswered.add(target.combatantId)
      else if (savable(entry, target)) near.add(target.combatantId)
    }
  }
  return { unanswered: [...unanswered], near: [...near] }
}

/* ------------------------------------------------------------------ */
/*  Strict combat phases                                               */
/* ------------------------------------------------------------------ */

/** What a crawler can do in which phases. Interrupts also help with Checks in the Crawler Action Phase. */
const PHASES_FOR = {
  answer: ['crawlerReaction'],
  action: ['crawlerAction'],
  interrupt: ['crawlerReaction', 'crawlerAction'],
} as const
export type GatedKind = keyof typeof PHASES_FOR

/** The phase this belongs in when it isn't open now, or null when it may go ahead. */
export const wrongPhase = (kind: GatedKind, phaseId: string): string | null => ((PHASES_FOR[kind] as readonly string[]).includes(phaseId) ? null : PHASES_FOR[kind][0])

/** Out of phase: asked first (Warn, and always the GM), or refused (a player under Lock). */
export const gateAnswer = (mode: string, isGM: boolean): 'allow' | 'ask' | 'refuse' => (mode === 'lock' ? (isGM ? 'ask' : 'refuse') : mode === 'warn' ? 'ask' : 'allow')
