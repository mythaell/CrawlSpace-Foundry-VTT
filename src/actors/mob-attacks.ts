/**
 * A mob's (or a pet's, mount's or minion's) attack with its rules applied, like a crawler's: Damage Bonus rules add
 * their damage, and Attack Bonus rules raise its to-hit (data/actors.ts). Rules name the attack, or cover Melee,
 * Ranged, Weapon, Spells or All attacks.
 */
import { targetedActors, withEffectBonuses, type AttackDamage } from './attacks'
import { attackBonus } from '../effects/specials'
import { attackTags } from '../rules/attack-tags'
import { mobAttackKind, mobAttackSources } from '../rules/mob-attack-sources'

export { mobAttackKind, mobAttackSources }

/** The attack's damage with the mob's Damage Bonus rules (and Armor Piercing) added. */
export function withMobBonuses(actor: any, attack: any, damage: AttackDamage, targets: readonly any[] = targetedActors()): AttackDamage {
  if (!actor || !damage?.formula) return damage
  const { weapon, kind, ranged } = mobAttackKind(attack)
  return withEffectBonuses(actor, damage, { names: mobAttackSources(attack), itemIds: [], weapon, kind, ranged, items: [], targets })
}

/** What Attack Bonus rules that only count against some enemies add for these targets: the rest is already in its to-hit. */
export function mobFoeBonus(actor: any, attack: any, targets: readonly any[] = targetedActors()): number {
  if (!actor || attack?.toHit == null || !targets.length) return 0
  const { weapon, kind, ranged } = mobAttackKind(attack)
  const tags = attackTags({ types: attack.damageTypes, magic: attack.magic, area: !!String(attack.aoeType ?? '').trim() })
  const bonus = (aimed: readonly any[]) => attackBonus(actor, mobAttackSources(attack), weapon, kind, 0, ranged, tags, aimed)
  return bonus(targets) - bonus([])
}
