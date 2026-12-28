/** Race/class cap exceptions unlock on Floor 7; gear cannot grant them. */
import { advancementCap } from '../rules/advancementCaps'

export function rankCap(actor: any, name: string) {
  const abilities = (actor?.items?.contents ?? []).filter((item: any) => ['race', 'class', 'deity'].includes(item.type) || (item.type === 'ability' && ['racial', 'class'].includes(item.system.category)))
  return advancementCap(name, actor?.system?.details?.floor ?? 1, abilities.map((item: any) => ({
    // A god's text may speak of Rank 20 for one use a day; only its rules raise a cap.
    name: item.type === 'deity' ? '' : `${item.name} ${item.system.description ?? ''}`,
    properties: { effects: (actor.system.specials ?? []).filter((entry: any) => entry.itemId === item.id && entry.type === 'rankCap') },
  })))
}
