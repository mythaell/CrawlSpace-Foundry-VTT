/**
 * What an effect's header shows on its item (templates/effects/effect-header.hbs): where it applies, and each setting
 * changed from normal, so nothing set in the effect's own window is out of sight.
 */
import { ZONE_AFFECTS, zoneAffects } from '../rules/area-zones.ts'

const t = (key: string, data?: Record<string, unknown>): string => (data ? game.i18n.format(`CRAWLSPACE.Effect.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Effect.${key}`))

/** `effect` is an effect or data like one's; `item` needs only its type and name. */
export function effectHeader(effect: any, item: { type?: string; name?: string }) {
  const { conditionType, durationText, stacks, maxStacks, requiredRank, untilRank } = effect.system ?? {}
  const inArea = zoneAffects(effect, item.name)
  const tag = (id: string, shown: unknown, label: string) => (shown ? [{ id, label }] : [])
  return {
    id: effect.id,
    name: effect.name,
    img: effect.img,
    disabled: effect.disabled,
    transfer: effect.transfer,
    // "In area": the effect goes on the item's placed area, for the tokens inside it of this kind.
    inArea,
    areaChoices: ZONE_AFFECTS.map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Aura.Targets.${value}`), selected: value === inArea })),
    applies: t(effect.transfer ? (item.type === 'spell' ? 'OnCast' : 'OnSelf') : inArea ? 'InArea' : 'OnTarget'),
    tags: [
      ...tag('kind', conditionType, conditionType === 'debuff' ? t('Debuff') : t('Buff')),
      ...tag('duration', durationText, durationText),
      ...tag('stacks', Number(stacks) > 1, t('StacksTag', { stacks })),
      ...tag('maxStacks', maxStacks, t('MaxStacksTag', { stacks: maxStacks })),
      ...tag('requiredRank', requiredRank, t('AtRank', { rank: requiredRank })),
      ...tag('untilRank', untilRank, t('BelowRank', { rank: untilRank })),
    ],
  }
}
