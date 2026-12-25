/**
 * The Lajabless race's two forms (pure, so tests can import it). Each form is a built-in condition (rules/buffs.ts)
 * whose rules are LAJABLESS_CHANGES, filled in like every named buff's (rules/debuffs.ts NAMED_CHANGES). The +5 is a
 * racial bonus, so it goes on the unenhanced score. Strength is halved or doubled after everything that adds to it,
 * the unenhanced score and gear's bonuses alike (data/actors.ts prepareAttributes); Mana costs round down like the rest of the system.
 */
export type LajablessForm = 'day' | 'night'

export const LAJABLESS_STATUS: Record<LajablessForm, string> = { day: 'lajabless-day', night: 'lajabless-night' }
export const LAJABLESS_STATUS_IDS = Object.values(LAJABLESS_STATUS)

type Change = { key: string; type: string; value: string; phase: 'initial' }
const change = (key: string, type: string, value: string): Change => ({ key, type, value, phase: 'initial' })

export const LAJABLESS_CHANGES: Record<LajablessForm, Change[]> = {
  day: [change('system.attributes.int.value', 'add', '5'), change('system.attributes.str.factor', 'multiply', '0.5'), change('system.spellCost.factor', 'multiply', '0.5')],
  night: [change('system.attributes.str.value', 'add', '5'), change('system.attributes.str.factor', 'multiply', '2'), change('system.spellCost.factor', 'multiply', '2')],
}

/**
 * A form's rules with 0.9.9.59's enhanced +5 moved to the unenhanced score, or null when there is nothing to move.
 * Without this, a form turned on back then would be given the new +5 on top of its old one.
 */
export function movedToBase<T extends { key: string; type: string; value: unknown }>(name: unknown, changes: readonly T[]): T[] | null {
  const form = /^\s*lajabless: (day|night)\b/i.exec(String(name ?? ''))?.[1].toLowerCase()
  if (!form) return null
  const base = LAJABLESS_CHANGES[form as LajablessForm][0].key
  const old = base.replace(/value$/, 'bonus')
  const at = changes.findIndex((entry) => entry.key === old && entry.type === 'add' && Number(entry.value) === 5)
  if (at < 0) return null
  const has = changes.some((entry) => entry.key === base && entry.type === 'add')
  return changes.flatMap((entry, index) => (index !== at ? [entry] : has ? [] : [{ ...entry, key: base }]))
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
