/**
 * A mob attack's area (its Area, size and Splash fields) as the shapes its card places. Pure module.
 *
 * As in CrawlSpace: a Blast or Burst is a circle, a Cone a cone and a Line a 5 ft wide line, and a Splash is the same
 * shape reaching that much further. The fields are text, so other wordings ("30 ft cone", "10ft radius") are read too.
 */
import type { AbilityTemplateArea } from '../crawlspace-shared/shared/abilityTemplates'

/** The Area choices in the attack's settings. */
export const MOB_AREA_SHAPES = ['Blast', 'Burst', 'Cone', 'Line'] as const

const SHAPES: [RegExp, AbilityTemplateArea['type']][] = [
  [/\bcone\b/i, 'cone'],
  [/\b(line|ray|beam)\b/i, 'ray'],
  [/\b(square|cube|rectangle|wall)\b/i, 'rectangle'],
  [/\b(blast|burst|circle|radius|sphere|cylinder|emanation|aura|explosion)\b/i, 'circle'],
]

const text = (value: unknown) => String(value ?? '').trim()
const SPLASH = /\+?\s*(\d+(?:\.\d+)?)\s*-?\s*(?:ft|feet|foot|')?\.?\s*splash|splash\s*:?\s*\+?(\d+(?:\.\d+)?)/i

/** How far the Splash reaches past the area: its own field (0 for none), else "+5ft Splash" in the attack's text. */
function splashFeet(attack: any) {
  const own = text(attack?.splashFeet)
  if (own) return Math.max(0, parseFloat(own) || 0)
  for (const field of [attack?.aoeType, attack?.areaFeet, attack?.notes]) {
    const match = SPLASH.exec(text(field))
    if (match) return Number(match[1] ?? match[2]) || 0
  }
  return 0
}

/** Does this attack hit an area? Its fields say so, even when they don't give a shape that can be placed. */
export const isMobAreaAttack = (attack: any) => !!(text(attack?.aoeType) || (text(attack?.areaFeet) && text(attack?.areaFeet) !== '0') || parseFloat(text(attack?.splashFeet)) > 0)

/** The shapes to place, the Splash last; none without a size to go by. */
export function mobAttackAreas(attack: any): AbilityTemplateArea[] {
  if (!isMobAreaAttack(attack)) return []
  // The Splash is read apart, so its number isn't taken for the area's own.
  const said = [attack.areaFeet, attack.aoeType].map((field) => text(field).replace(SPLASH, ' '))
  const type = SHAPES.find(([pattern]) => said.some((field) => pattern.test(field)))?.[1] ?? 'circle'
  const sizes = said.map((field) => (field.match(/\d+(?:\.\d+)?/g) ?? []).map(Number)).find((found) => found.length) ?? []
  const distance = sizes[0] ?? 0
  // A rectangle can give both its sides ("20 x 10"); one number is a square.
  const width = type === 'rectangle' ? sizes[1] || distance : 5
  const splash = splashFeet(attack)
  const areas: AbilityTemplateArea[] = []
  if (distance > 0) areas.push({ type, distance, width, angle: 60 })
  // A square's Splash goes round it on every side; the other shapes grow from where they start.
  if (splash > 0) {
    const grow = type === 'rectangle' ? splash * 2 : splash
    areas.push({ type, distance: distance + grow, width: type === 'rectangle' ? width + grow : 5, angle: 60, label: 'Splash' })
  }
  return areas
}

/** The area in short, for tags and the button: "Blast 10ft + 5ft Splash". */
export function mobAreaLabel(attack: any) {
  if (!isMobAreaAttack(attack)) return ''
  const feet = text(attack.areaFeet)
  const area = [text(attack.aoeType), /^\d+(\.\d+)?$/.test(feet) ? (feet === '0' ? '' : `${feet}ft`) : feet].filter(Boolean).join(' ')
  const splash = splashFeet(attack)
  return [area, ...(splash > 0 && !/splash/i.test(area) ? [`${splash}ft Splash`] : [])].filter(Boolean).join(' + ')
}
