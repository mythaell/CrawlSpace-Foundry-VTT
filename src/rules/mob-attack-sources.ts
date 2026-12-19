/** How rules see a mob's attack (actors/mob-attacks.ts, data/actors.ts). Pure module. */

/** What rules can name a mob attack by: its name, and Weapon with Melee or Ranged (Spells for a magic one). */
export const mobAttackSources = (attack: any): string[] => [
  String(attack?.name ?? ''),
  ...(attack?.magic ? ['Spells'] : ['Weapon', attack?.ranged ? 'Ranged' : 'Melee']),
]

/** A weapon attack unless magic; ranged or not. */
export const mobAttackKind = (attack: any): { weapon: boolean; kind: 'spell' | undefined; ranged: boolean } => ({
  weapon: !attack?.magic,
  kind: attack?.magic ? 'spell' : undefined,
  ranged: !!attack?.ranged,
})
