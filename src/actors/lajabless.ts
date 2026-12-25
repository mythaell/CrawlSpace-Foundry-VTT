/**
 * Swapping a Lajabless between day and night: the button beside the race on the crawler sheet, and the hotbar macro
 * dragged from it. Only one form is ever on, however it was turned on (the token's status list included).
 */
import { LAJABLESS_STATUS, LAJABLESS_STATUS_IDS, isLajabless, lajablessForm, nextLajablessForm } from '../rules/lajabless'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Lajabless.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Lajabless.${key}`))

export const LAJABLESS_MACRO_IMG = 'icons/magic/time/day-night-sun-moon.webp'

const actorIsLajabless = (actor: any) =>
  actor?.type === 'crawler' && isLajabless(actor.system?.details?.race, ...actor.items.filter((item: any) => item.type === 'race').map((item: any) => item.name))

/** The sheet button's icon and tooltip, or null for any other race. */
export function lajablessButton(actor: any) {
  if (!actorIsLajabless(actor)) return null
  const form = lajablessForm(actor.statuses)
  return {
    icon: form === 'day' ? 'fa-sun' : form === 'night' ? 'fa-moon' : 'fa-circle-half-stroke',
    form: form ?? 'none',
    tooltip: t(form === 'day' ? 'DayHint' : form === 'night' ? 'NightHint' : 'NoneHint'),
  }
}

/** What dragging the button carries; crawlspace.ts makes a macro of it on the hotbar. */
export const lajablessDragData = (actor: any) => ({ type: 'CrawlLajabless', actorUuid: actor.uuid, name: t('Macro', { name: actor.name }), img: LAJABLESS_MACRO_IMG })

const formEffects = (actor: any) => actor.effects.filter((effect: any) => LAJABLESS_STATUS_IDS.some((id) => effect.statuses?.has(id)))

const swapping = new Set<string>()

/** Swap an actor (or the one with this UUID) to its other form. */
export async function swapLajabless(actorOrUuid: any) {
  const actor: any = typeof actorOrUuid === 'string' ? await fromUuid(actorOrUuid) : actorOrUuid
  if (!actor?.isOwner) return ui.notifications.warn(t('NotYours'))
  if (!actorIsLajabless(actor)) return ui.notifications.warn(t('NotLajabless', { name: actor.name }))
  // A double click swaps once.
  if (swapping.has(actor.uuid)) return
  swapping.add(actor.uuid)
  try {
    const next = nextLajablessForm(lajablessForm(actor.statuses))
    const old = formEffects(actor).map((effect: any) => effect.id)
    if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old)
    await actor.toggleStatusEffect(LAJABLESS_STATUS[next], { active: true })
  } finally {
    swapping.delete(actor.uuid)
  }
}

export function registerLajabless() {
  // Turned on another way (the token's status list): the other form goes.
  Hooks.on('createActiveEffect', (effect: any, _options: any, userId: string) => {
    const actor = effect.parent
    if (userId !== game.user.id || actor?.documentName !== 'Actor') return
    const own = LAJABLESS_STATUS_IDS.find((id) => effect.statuses?.has(id))
    if (!own) return
    const others = formEffects(actor).filter((other: any) => other.id !== effect.id && !other.statuses.has(own))
    if (others.length) void actor.deleteEmbeddedDocuments('ActiveEffect', others.map((other: any) => other.id))
  })
}
