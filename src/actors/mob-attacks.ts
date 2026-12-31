/**
 * A mob's (or a pet's, mount's or minion's) attack with its rules applied, like a crawler's: Damage Bonus rules add
 * their damage, and Attack Bonus rules raise its to-hit (data/actors.ts). Rules name the attack, or cover Melee,
 * Ranged, Weapon, Spells or All attacks.
 */
import { withEffectBonuses, type AttackDamage } from './attacks'
import { mobAttackKind, mobAttackSources } from '../rules/mob-attack-sources'

export { mobAttackKind, mobAttackSources }

/** The attack's damage with the mob's Damage Bonus rules (and Armor Piercing) added. */
export function withMobBonuses(actor: any, attack: any, damage: AttackDamage): AttackDamage {
  if (!actor || !damage?.formula) return damage
  const { weapon, kind, ranged } = mobAttackKind(attack)
  return withEffectBonuses(actor, damage, { names: mobAttackSources(attack), itemIds: [], weapon, kind, ranged, items: [] })
}
