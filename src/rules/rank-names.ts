/**
 * The skills or spells a Rank or Range rule names. Pure module.
 *
 * A rule's key lists names separated by commas, but a few names hold a comma themselves ("Rise, Dead Minion!").
 * `known` is what the crawler has: a known name with a comma that the key lists is kept whole. A comma inside
 * brackets never separates.
 */
export function rankNames(key: unknown, known: Iterable<string> = []): string[] {
  const text = String(key ?? '').toLowerCase()
  const parts = text.split(/,(?![^()]*\))/).map((part) => part.trim())
  if (parts.length < 2) return parts.filter(Boolean)
  const joined = new Set([...known].map(commaKey).filter((name) => name.includes(',')))
  if (!joined.size) return parts.filter(Boolean)
  const names: string[] = []
  for (let start = 0; start < parts.length; ) {
    // The longest run of parts that is one known name, else the part alone.
    let end = parts.length
    while (end > start + 1 && !joined.has(parts.slice(start, end).join(', '))) end--
    names.push(parts.slice(start, end).join(', '))
    start = end
  }
  return names.filter(Boolean)
}

/** A name as `rankNames` joins it: lower case, one space after each comma. */
const commaKey = (name: unknown) =>
  String(name ?? '')
    .toLowerCase()
    .split(',')
    .map((part) => part.trim())
    .join(', ')
