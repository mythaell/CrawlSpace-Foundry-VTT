/**
 * An effect on an item is what the item gives, not something that is running: its Duration is for the copies it puts on
 * people. Core would count it down and delete it from the item. Only a lit torch's light really burns
 * (actors/torches.ts).
 */
import { lightEffectOf } from '../actors/torches'

export function createEffectClass() {
  return class CrawlActiveEffect extends CONFIG.ActiveEffect.documentClass {
    [key: string]: any
    get isExpiryTrackable() {
      if (this.parent?.documentName === 'Item' && lightEffectOf(this.parent) !== this) return false
      return super.isExpiryTrackable
    }
  }
}
