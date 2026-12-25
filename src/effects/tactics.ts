/**
 * Tactics at the table (rules/tactics.ts). Rolling the skill asks for a discipline and keeps it on the check's card.
 * The active GM's client reads the card's result and puts the bonus on the party, since players can't change each
 * other's crawlers. A result that changes later (an AI Favor reroll, an ally's Intervene) changes the bonus with it.
 */
import { membersOfParty, partyKeyFor } from '../actors/party'
import { cleanDisciplines, DISCIPLINES, isTactics, TACTICS, tacticsAdvantage, tacticsAllDisciplines, tacticsBetterPlays, tacticsBonus, tacticsChanges, type Discipline } from '../rules/tactics'
import type { Modifier } from '../dice/rolls'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Tactics.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Tactics.${key}`))
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const IMG = 'icons/sundries/gaming/chess-knight-white.webp'
const ICONS: Record<Discipline, string> = { attack: 'fa-solid fa-crosshairs', damage: 'fa-solid fa-burst', evade: 'fa-solid fa-person-running' }

const baseOf = (actor: any) => (actor?.isToken ? (actor.baseActor ?? actor) : actor)
const disciplineNames = (disciplines: readonly Discipline[]) => disciplines.map((entry) => t(`Discipline.${entry}`)).join(', ')

/** The combat this actor is in, begun or still being set up: '' when none. */
function combatIdFor(actor: any): string {
  const base = baseOf(actor)
  return game.combat?.combatants.some((combatant: any) => combatant.actorId === base?.id) ? game.combat.id : ''
}

const usedIn = (actor: any) => String(baseOf(actor)?.flags?.crawlspace?.tacticsCombat ?? '')

/** The Tactics card details kept on the check, plus Rank 5's Advantage option. Null when the choice is cancelled. */
export async function prepareTactics(actor: any, skill: any): Promise<{ modifiers: Modifier[]; flags: Record<string, unknown> } | null> {
  const rank = Math.floor(Number(skill.system.rank?.total) || 0)
  const combat = combatIdFor(actor)
  // Once per combat: a warning, as every limit is, so the GM keeps the last word.
  if (combat && usedIn(actor) === combat) ui.notifications.warn(t('UsedThisCombat', { name: actor.name }))
  let disciplines: Discipline[] = [...DISCIPLINES]
  if (!tacticsAllDisciplines(rank)) {
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: TACTICS },
      content: `<p>${esc(t('Choose'))}</p>`,
      rejectClose: false,
      buttons: DISCIPLINES.map((entry, index) => ({ action: entry, label: t(`Discipline.${entry}`), icon: ICONS[entry], default: index === 0 })),
    })
    disciplines = cleanDisciplines([choice])
    if (!disciplines.length) return null
  }
  return {
    modifiers: tacticsAdvantage(rank) ? [{ label: t('Observed'), value: 0, enabled: false, rollMode: 'advantage', detail: t('ObservedDetail') }] : [],
    flags: { tactics: { actor: baseOf(actor).uuid, combat, disciplines } },
  }
}

/** The check was made: this combat's use is spent (and opens Rank 10's Call a Play). */
export async function noteTacticsUse(actor: any) {
  const combat = combatIdFor(actor)
  const base = baseOf(actor)
  if (combat && base?.isOwner) await base.setFlag('crawlspace', 'tacticsCombat', combat)
  if (!game.users.activeGM) ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NeedGM'))
}

/** Rank 10: Tactics was used in the combat this actor is in, so its Called Plays roll d10s. */
export function tacticsPlays(actor: any): boolean {
  const combat = combatIdFor(actor)
  const skill = actor?.items?.find((item: any) => item.type === 'skill' && isTactics(item.name))
  return !!combat && usedIn(actor) === combat && tacticsBetterPlays(Number(skill?.system.rank?.total) || 0)
}

/** Active GM: make the party's bonus match the card's result. Another use by the same crawler replaces the last. */
async function applyTactics(message: any) {
  const flags = message.flags?.crawlspace ?? {}
  const data = flags.tactics
  const giver: any = await fromUuid(String(data?.actor ?? ''))
  if (giver?.documentName !== 'Actor' || !message.author || !(message.author.isGM || giver.testUserPermission(message.author, 'OWNER'))) return
  // The fight is over: a late change to its card gives nothing.
  if (data.combat && !game.combats.has(data.combat)) return
  const bonus = tacticsBonus(flags.outcome)
  const disciplines = cleanDisciplines(data.disciplines)
  const party = membersOfParty(partyKeyFor(giver))
  const members = party.includes(giver) ? party : [giver, ...party]
  for (const actor of members) {
    // A failed check leaves an earlier bonus from another card alone.
    const old = actor.effects.filter((effect: any) => effect.flags?.crawlspace?.tactics?.by === giver.uuid && (bonus || effect.flags.crawlspace.tactics.message === message.id))
    if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map((effect: any) => effect.id))
    if (!bonus || !disciplines.length) continue
    await actor.createEmbeddedDocuments('ActiveEffect', [
      {
        name: `${TACTICS}: ${disciplineNames(disciplines)} +${bonus}`,
        img: IMG,
        description: `<p>${esc(t('EffectText', { name: giver.name, bonus, disciplines: disciplineNames(disciplines) }))}</p>`,
        system: { conditionType: 'buff', durationText: 'Until the end of combat', changes: tacticsChanges(disciplines, bonus) },
        flags: { crawlspace: { tactics: { by: giver.uuid, message: message.id, combat: data.combat ?? '' } } },
      },
    ])
  }
  await message.update({ 'flags.crawlspace.tacticsGiven': { bonus, names: bonus ? members.map((actor: any) => actor.name) : [] } })
}

/** Active GM: a finished combat takes its bonuses with it, from party members who weren't in the fight too. */
async function clearTactics(combat: any) {
  for (const actor of game.actors) {
    const ids = actor.effects
      .filter((effect: any) => {
        const from = effect.flags?.crawlspace?.tactics
        return from && (!from.combat || from.combat === combat.id)
      })
      .map((effect: any) => effect.id)
    if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids)
  }
}

export function registerTactics() {
  // One at a time, so a quick reroll can't leave two copies.
  let queue: Promise<unknown> = Promise.resolve()
  const run = (task: () => Promise<unknown>) => {
    queue = queue.then(task).catch((error) => console.error('CrawlSpace | Tactics', error))
  }
  Hooks.on('createChatMessage', (message: any) => {
    if (game.user.isActiveGM && message.flags?.crawlspace?.tactics) run(() => applyTactics(message))
  })
  Hooks.on('updateChatMessage', (message: any, changes: any) => {
    if (game.user.isActiveGM && message.flags?.crawlspace?.tactics && foundry.utils.hasProperty(changes, 'flags.crawlspace.outcome')) run(() => applyTactics(message))
  })
  Hooks.on('deleteCombat', (combat: any) => {
    if (game.user.isActiveGM && combat.started) run(() => clearTactics(combat))
  })
  // The card says what was chosen, and who got the bonus.
  Hooks.on('renderChatMessageHTML', (message: any, html: HTMLElement) => {
    const { tactics, tacticsGiven: given, outcome } = message.flags?.crawlspace ?? {}
    if (!tactics || html.querySelector('.tactics-note')) return
    const disciplines = disciplineNames(cleanDisciplines(tactics.disciplines))
    const text = given?.bonus
      ? t('Given', { bonus: given.bonus, disciplines, names: (given.names ?? []).join(', ') })
      : !outcome
        ? t('NoResult', { disciplines })
        : tacticsBonus(outcome)
          ? t('Chosen', { disciplines })
          : t('Failed', { disciplines })
    const note = document.createElement('p')
    note.className = 'tactics-note hint'
    note.innerHTML = `<i class="fa-solid fa-chess-knight"></i> ${esc(text)}`
    html.querySelector('.message-content')?.append(note)
  })
}
