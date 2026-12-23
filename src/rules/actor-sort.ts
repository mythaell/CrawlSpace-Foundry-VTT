/**
 * How the Actors sidebar is ordered. Foundry has two ways, by name and by hand (drag and drop); the GM also gets by
 * level, lowest first. Pure module.
 */
export type ActorSort = 'name' | 'manual' | 'level'

/** The sort button goes round these. */
export const nextActorSort = (mode: ActorSort, levels: boolean): ActorSort => (mode === 'name' ? 'manual' : mode === 'manual' && levels ? 'level' : 'name')

type Leveled = { name?: string; type?: string; system?: any }

/** An actor's level; null for one without (an NPC, a loot chest). */
export function actorLevel(actor: Leveled | null | undefined): number | null {
  const level = actor?.system?.level ?? actor?.system?.details?.level
  return level === undefined || level === null || level === '' || !Number.isFinite(Number(level)) ? null : Number(level)
}

/** Lowest level first, those without one last, the same level by name. */
export function compareLevels(a: Leveled, b: Leveled) {
  const x = actorLevel(a) ?? Infinity
  const y = actorLevel(b) ?? Infinity
  return (x === y ? 0 : x - y) || String(a?.name ?? '').localeCompare(String(b?.name ?? ''))
}
