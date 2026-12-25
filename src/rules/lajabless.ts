/**
 * The Lajabless race's two forms (pure, so tests can import it). Each form is a built-in condition (rules/buffs.ts)
 * whose rules are LAJABLESS_CHANGES, filled in like every named buff's (rules/debuffs.ts NAMED_CHANGES). Strength is
 * halved or doubled after everything that adds to it; Mana costs round down like the rest of the system.
 */
export type LajablessForm = 'day' | 'night'

export const LAJABLESS_STATUS: Record<LajablessForm, string> = { day: 'lajabless-day', night: 'lajabless-night' }
export const LAJABLESS_STATUS_IDS = Object.values(LAJABLESS_STATUS)

type Change = { key: string; type: string; value: string; phase: 'initial' }
const change = (key: string, type: string, value: string): Change => ({ key, type, value, phase: 'initial' })

export const LAJABLESS_CHANGES: Record<LajablessForm, Change[]> = {
  day: [change('system.attributes.int.bonus', 'add', '5'), change('system.attributes.str.factor', 'multiply', '0.5'), change('system.spellCost.factor', 'multiply', '0.5')],
  night: [change('system.attributes.str.bonus', 'add', '5'), change('system.attributes.str.factor', 'multiply', '2'), change('system.spellCost.factor', 'multiply', '2')],
}

/** Is any of these race names Lajabless? The sheet's race field is free text, so "Lajabless (Elite)" counts. */
export const isLajabless = (...names: unknown[]) => names.some((name) => /\blajabless\b/i.test(String(name ?? '')))

/** The form the active statuses show, or null before one is picked. */
export function lajablessForm(statuses: Iterable<string>): LajablessForm | null {
  const active = new Set(statuses)
  return active.has(LAJABLESS_STATUS.day) ? 'day' : active.has(LAJABLESS_STATUS.night) ? 'night' : null
}

/** What a swap turns on: the other form, or day when neither is on yet. */
export const nextLajablessForm = (form: LajablessForm | null): LajablessForm => (form === 'day' ? 'night' : 'day')
