/**
 * What a consumable's Mana restored field gives back. Pure module.
 */

/** "Mana Potion", "Mana Potions", "Standard Mana Potion", "Mana Potion (Full restore)": the book's, which fills mana. */
export const isManaPotionName = (name: unknown) => /^\s*(?:standard\s+)?mana potions?\s*(?:\([^)]*\))?\s*$/i.test(String(name ?? ''))

/** The field's text; left blank on a Mana Potion, it is all of it. */
export const manaRestoreText = (name: unknown, text: unknown) => String(text ?? '').trim() || (isManaPotionName(name) ? '100%' : '')

/**
 * Points restored, rounded down: "50%", "10", "10 mana", "Full". Null when it is none of these (dice, such as "2d6",
 * which the caller rolls).
 */
export function manaRestorePoints(text: unknown, max: number): number | null {
  const amount = String(text ?? '').trim()
  if (!amount) return 0
  if (/^(?:full|all|max(?:imum)?)(?:\s+(?:mana|restore))?$/i.test(amount)) return Math.max(0, max)
  const number = /^\+?(\d+(?:\.\d+)?)\s*(%)?\s*(?:mana|mp|points?)?$/i.exec(amount)
  if (!number) return null
  return Math.floor(number[2] ? (max * Number(number[1])) / 100 : Number(number[1]))
}

/** Mana after restoring: up to max, and mana already above max (a temporary boost) isn't lowered. */
export const restoredMana = (value: number, max: number, points: number) => Math.max(value, Math.min(max, value + Math.max(0, points)))

/**
 * The names a loot item could be a consumable under: as written, without a note in brackets, in the singular, and
 * without a leading "Standard" (the character builder's "Standard Mana Potion").
 */
export function consumableNames(name: unknown): string[] {
  const written = String(name ?? '').trim().toLowerCase()
  const bare = written.replace(/\s*\([^)]*\)\s*$/, '')
  const singular = (text: string) => text.replace(/\b(potion|elixir|antidote|bandage|scroll|grenade)s\b/g, '$1')
  const names = [written, bare, singular(written), singular(bare)]
  return [...new Set([...names, ...names.map((text) => text.replace(/^standard\s+/, ''))])].filter(Boolean)
}
