/**
 * What an attack can be picked out by besides its name: its damage types and the tags on what it is made with, so a
 * rule can cover "all fire spells" or "every silvered weapon". Pure module.
 */
const words = (value: unknown): string[] => (Array.isArray(value) ? value : String(value ?? '').split(/[,;\n]/)).map((entry) => String(entry ?? '').trim()).filter(Boolean)

/** An attack's tags: its own damage types, the tags of its weapon, spell, skill and ammunition, and Magic and Area. */
export function attackTags(damage: { types?: unknown; magic?: boolean; area?: boolean }, items: any[] = []): string[] {
  const tags = [...words(damage.types), ...items.filter(Boolean).flatMap((item) => words(item.system?.tags)), ...(damage.magic ? ['Magic'] : []), ...(damage.area ? ['Area'] : [])]
  return [...new Set(tags.map((tag) => tag.toLowerCase()))]
}

/** Whether an attack has any of the tags a rule asks for. A rule that asks for none covers every attack. */
export function tagsCover(wanted: unknown, have: readonly string[] = []) {
  const list = words(wanted).map((tag) => tag.toLowerCase())
  return !list.length || list.some((tag) => have.includes(tag))
}

/** The Rank of the skill or spell a rule names for RANK and RANK_DIE: 0 when the bearer doesn't have it, null when none is named. */
export function namedRank(items: Iterable<any> | null | undefined, name: unknown): number | null {
  const wanted = String(name ?? '').trim().toLowerCase()
  if (!wanted) return null
  let best = 0
  for (const item of items ?? []) {
    if ((item.type !== 'skill' && item.type !== 'spell') || String(item.name).trim().toLowerCase() !== wanted) continue
    best = Math.max(best, Math.floor(Number(item.system?.rank?.total) || 0))
  }
  return best
}
