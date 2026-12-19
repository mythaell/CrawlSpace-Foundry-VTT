/** The loot chest actor (actors/loot-chest.ts): only an inventory, its gold, and whether it is locked. */
const f = () => foundry.data.fields

export class LootChestData extends foundry.abstract.TypeDataModel {
  [key: string]: any
  static defineSchema() {
    const fields = f()
    return {
      /** Locked: players can't loot it until the GM unlocks it (the token HUD's lock, or the sheet's). */
      locked: new fields.BooleanField({ initial: false }),
      /** Gold in the chest, looted like a body's. */
      gold: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      description: new fields.HTMLField({ required: true, blank: true }),
    }
  }
}
