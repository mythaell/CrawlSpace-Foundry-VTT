/**
 * Mob abilities the system works out by themselves: a mob (or boss, or minion) whose stat block lists an ability of
 * this name gets these rules, as if from an effect. Any rule an effect can carry works here; a GM can give any other
 * creature the same behavior with an effect holding these rules. Pure module.
 */
export type AbilityRule = { type: string; target?: string; value?: string; damageScope?: string; when?: string; scope?: string; unless?: string }

export const MOB_ABILITY_RULES: Record<string, AbilityRule[]> = {
  // Goblin: melee hits take at most 1 health slot unless Amazing or better; +1 damage while below full health.
  spunk: [
    { type: 'slotCap', target: '', value: '1', scope: 'melee', unless: 'amazing' },
    { type: 'damageBonus', target: '', value: '1', damageScope: 'all', when: 'hurt' },
  ],
}

/** The rules a mob's listed abilities give it, each named after its ability. */
export function abilityRules(abilities: { name?: string }[] | undefined): (AbilityRule & { source: string })[] {
  return (abilities ?? []).flatMap((ability) => (MOB_ABILITY_RULES[String(ability?.name ?? '').trim().toLowerCase()] ?? []).map((rule) => ({ ...rule, source: String(ability.name).trim() })))
}
