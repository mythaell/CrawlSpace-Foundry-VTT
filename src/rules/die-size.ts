/**
 * Die Size rule effects (change type `crawlspace.dieSize`). Each one names what it changes in its key: a list such
 * as `Intervene, Call a Play`, `Damage`, `Healing`, `Help`, a skill, spell or weapon's name (its damage or healing),
 * `This item` (the damage or healing of the item the rule is on, and only that copy of it), or `All`. Its value either moves the dice up or down the d2 → d4 → d6 → d8 → d10 → d12 → d20 ladder (`+1`, `-2`)
 * or sets them to one size (`d8`). Every dice term in the roll changes, so `2d6kh` → `2d8kh`.
 * Several effects on one roll: the largest set size wins, then the steps add up.
 */
import { mapDice } from './dice-formula.ts'

export const DIE_LADDER = [2, 4, 6, 8, 10, 12, 20]

/** The roll names the CRB table aids use as targets. */
export const DIE_TARGETS = ['This item', 'All', 'Damage', 'Healing', 'Intervene', 'Call a Play', 'Help'] as const

/** The roll name an item's own rolls carry, and what `This item` on a rule from that item becomes. */
export const itemRollName = (id: string) => `item:${id}`

/** A rule's targets with `This item` pointing at the item it is on (none when it isn't on an item). */
export function ownTargets(target: string, itemId: string | null | undefined) {
  return String(target || 'All')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) => (part.toLowerCase() === 'this item' ? (itemId ? [itemRollName(itemId)] : []) : [part]))
    .join(', ')
}

export type DieSizeEntry = { target: string; value: string; source?: string }
export type DieChange = { set: number | null; step: number; sources: string[] }

/** `d8` sets the size, `+1` / `-1` steps it; anything else changes nothing. */
export function parseDieChange(value: unknown): { set?: number; step?: number } | null {
  const text = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
  const set = /^1?d(\d+)$/.exec(text)
  if (set) {
    const sides = Number(set[1])
    return sides >= 2 ? { set: sides } : null
  }
  if (/^[+-]?\d+$/.test(text)) {
    const step = Math.trunc(Number(text))
    return step ? { step } : null
  }
  return null
}

const targetsOf = (target: string) =>
  String(target || 'All')
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)

/** The net change of the entries that apply to a roll with these names (`All` applies to every roll). */
export function dieChangeFor(entries: DieSizeEntry[] | undefined, names: string[]): DieChange {
  const lowered = names.map((name) => String(name ?? '').trim().toLowerCase()).filter(Boolean)
  const change: DieChange = { set: null, step: 0, sources: [] }
  for (const entry of entries ?? []) {
    const targets = targetsOf(entry.target)
    if (!targets.length || !(targets.includes('all') || lowered.some((name) => targets.includes(name)))) continue
    const parsed = parseDieChange(entry.value)
    if (!parsed) continue
    if (parsed.set) change.set = Math.max(change.set ?? 0, parsed.set)
    if (parsed.step) change.step += parsed.step
    if (entry.source && !change.sources.includes(entry.source)) change.sources.push(entry.source)
  }
  return change
}

export const changesDice = (change: DieChange) => change.set !== null || change.step !== 0

/** One die after the change. A die off the ladder (d3, d100) steps to the next size on it, or stays where none is. */
export function resizeDie(sides: number, change: Pick<DieChange, 'set' | 'step'>): number {
  let size = change.set ?? sides
  const steps = Math.trunc(change.step || 0)
  if (!steps) return size
  let index = DIE_LADDER.indexOf(size)
  if (index === -1) {
    if (steps > 0) {
      index = DIE_LADDER.findIndex((ladder) => ladder > size)
      if (index === -1) return size
      return DIE_LADDER[Math.min(DIE_LADDER.length - 1, index + steps - 1)]
    }
    index = DIE_LADDER.reduce((found, ladder, position) => (ladder < size ? position : found), -1)
    if (index === -1) return size
    return DIE_LADDER[Math.max(0, index + steps + 1)]
  }
  size = DIE_LADDER[Math.max(0, Math.min(DIE_LADDER.length - 1, index + steps))]
  return size
}

/** Every dice term in a formula after the change (`2d6kh+STR` → `2d8kh+STR`); words and tokens are left alone. */
export function resizeFormula(formula: string, change: Pick<DieChange, 'set' | 'step'>): string {
  if (!formula || (change.set === null && !change.step)) return formula
  return mapDice(String(formula), ({ count, d, faces, modifiers }) => {
    const sides = Number(faces === '%' ? 100 : faces)
    return `${count}${d}${sides ? resizeDie(sides, change) : faces}${modifiers}`
  })
}

/** A formula an actor rolls, resized by its Die Size effects that apply to these roll names. */
export function actorDieFormula(actor: any, formula: string, names: string[]): string {
  return resizeFormula(formula, dieChangeFor(actor?.system?.dieSizes, names))
}
