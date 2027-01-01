/** Race/class cap exceptions become available on floor 7. Gear and temporary buffs cannot raise caps. */
export function advancementCap(
  name: string,
  floor: string | number,
  abilities: {
    value?: string
    name?: string
    properties?: { effects?: { type?: string; target?: string; value?: string }[] }
  }[] = [],
) {
  const normalized = name.trim().toLowerCase()
  // The plain Heal spell stays at Rank 1 (Heal Others, Heal Self and Heal Critters advance as usual).
  if (normalized === 'heal') return 1
  // Ranks past 15 can be earned on any floor where an ability allows them (their benefits wait for the Sixth
  // Floor: rankBenefitCap in rules/crb-rules.ts). `floor` is kept for callers.
  void floor
  if (abilities.some(allowsTwenty)) return 20
  // A cap between the two: a Zealot's signature Skill can reach Rank 16.
  const caps = abilities.flatMap((ability) => ability.properties?.effects ?? []).filter((effect) => effect.type === 'rankCap' && names(effect.target))
  return Math.max(15, ...caps.map((effect) => Math.min(20, Math.floor(Number(effect.value)) || 0)))

  function names(target?: string) {
    // The field's list offers All.
    return ['*', 'all'].includes((target ?? '').trim().toLowerCase()) || (target ?? '').split(/[,;\n]/).some((entry) => entry.trim().toLowerCase() === normalized)
  }
  function allowsTwenty(ability: (typeof abilities)[number]) {
    if (
      ability.properties?.effects?.some(
        (effect) =>
          effect.type === 'rankCap' && Number(effect.value) === 20 && names(effect.target),
      )
    )
      return true
    const text = `${ability.value ?? ability.name ?? ''}`.toLowerCase()
    return (
      /rank\s*20|rank\s*(?:cap|limit)\s*(?:of|:)?\s*20/.test(text) &&
      !/(?:cannot|can't|may not)\s+(?:reach|advance to)\s+rank\s*20/.test(text) &&
      (/all\s+(?:skills|spells)/.test(text) || (normalized.length > 0 && text.includes(normalized)))
    )
  }
}
