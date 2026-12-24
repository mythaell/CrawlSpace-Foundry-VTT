/**
 * Whether a healing spell or skill only ever heals whoever uses it: one whose range is Self (Heal, Heal Self), or the
 * Heal and Heal Self spells on an older sheet that has no range saved. Pure module.
 */
export function healsOnlySelf(item: { name?: string; range?: string }) {
  const range = String(item.range ?? '').trim()
  if (range) return /^self( only)?\.?$/i.test(range)
  return /^heal( self)?$/i.test(String(item.name ?? '').trim())
}
