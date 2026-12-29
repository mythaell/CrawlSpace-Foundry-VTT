/**
 * Roll links written in a description: `@Check[DEX|dc:15]`, `@Damage[2d6+STR[fire]|ap]{Burn}` and
 * `@Template[cone|30]`. Shaped like PF2e's, with CrawlSpace's own stats, skills and damage types. Pure module.
 */
import { DAMAGE_TYPES, statKeyFromCode, type StatKey } from '../config.ts'

export type CheckLink = { kind: 'check'; checks: { name: string; stat: StatKey | null }[]; dc: number | 'floor' | null; mode: 'advantage' | 'disadvantage' | null }
export type DamageLink = { kind: 'damage'; formula: string; types: string[]; armorPiercing: boolean; magic: boolean; area: boolean; healing: boolean }
export type TemplateLink = { kind: 'template'; type: 'circle' | 'cone' | 'rectangle' | 'ray'; distance: number; width: number; angle: number }
export type InlineLink = CheckLink | DamageLink | TemplateLink

/** The whole link: its kind, its insides and an optional `{label}`. Brackets inside (damage types) are allowed for. */
export const LINK_PATTERN = /@(Check|Damage|Template)\[((?:[^[\]]|\[[^\]]*\])+)\](?:\{([^}]+)\})?/g

const typeNamed = (text: string) => DAMAGE_TYPES.find((type) => type.toLowerCase() === text.trim().toLowerCase())
const typesIn = (text: string) => text.split(',').map(typeNamed).filter((type): type is (typeof DAMAGE_TYPES)[number] => !!type)

const SHAPES: Record<string, TemplateLink['type']> = {
  circle: 'circle', burst: 'circle', emanation: 'circle', cylinder: 'circle', cone: 'cone', line: 'ray', ray: 'ray', rectangle: 'rectangle', rect: 'rectangle', square: 'rectangle', cube: 'rectangle',
}

/** `a|key:value|flag` → the first part, the values by key and the bare flags. Braces (a prompt's `|`) are left whole. */
function parameters(body: string) {
  const parts: string[] = []
  let depth = 0
  let part = ''
  for (const char of body) {
    if (char === '{') depth++
    if (char === '}') depth--
    if (char === '|' && !depth) {
      parts.push(part)
      part = ''
    } else part += char
  }
  parts.push(part)
  const values: Record<string, string> = {}
  const loose: string[] = []
  for (const entry of parts) {
    const pair = /^\s*([a-z]+)\s*:\s*(.*?)\s*$/i.exec(entry)
    if (pair) values[pair[1].toLowerCase()] = pair[2]
    else if (entry.trim()) loose.push(entry.trim())
  }
  return { values, loose, flags: loose.map((entry) => entry.toLowerCase()) }
}

/** What a link does, or null when it can't be read (the text is then left as it is). */
export function parseLink(kind: string, body: string): InlineLink | null {
  const { values, loose, flags } = parameters(body)
  if (kind === 'Check') {
    const names = (values.type ?? loose[0] ?? '').split(',').map((name) => name.trim()).filter(Boolean)
    if (!names.length) return null
    const dc = String(values.dc ?? '').toLowerCase()
    const number = Math.floor(Number(dc))
    return {
      kind: 'check',
      // Only a stat's code or full name is a Stat Check: "Strike" is a skill, not STR.
      checks: names.map((name) => ({ name, stat: /^(str|int|con|dex|cha|strength|intelligence|constitution|dexterity|charisma)$/i.test(name) ? statKeyFromCode(name) : null })),
      dc: dc === 'floor' ? 'floor' : dc && Number.isFinite(number) ? number : null,
      mode: flags.includes('advantage') ? 'advantage' : flags.includes('disadvantage') ? 'disadvantage' : null,
    }
  }
  if (kind === 'Damage') {
    const formula = values.formula ?? loose[0] ?? ''
    if (!formula) return null
    const types = [...typesIn(values.types ?? values.type ?? ''), ...[...formula.matchAll(/\[([^\]]*)\]/g)].flatMap((match) => typesIn(match[1]))]
    const has = (...names: string[]) => names.some((name) => flags.slice(values.formula ? 0 : 1).includes(name))
    return { kind: 'damage', formula, types: [...new Set(types)], armorPiercing: has('ap', 'armor-piercing'), magic: has('magic'), area: has('area'), healing: has('healing') }
  }
  if (kind === 'Template') {
    const type = SHAPES[(values.type ?? loose[0] ?? '').toLowerCase()]
    const distance = Number(values.distance ?? loose[values.type ? 0 : 1])
    if (!type || !(distance > 0)) return null
    return { kind: 'template', type, distance, width: Number(values.width) > 0 ? Number(values.width) : type === 'rectangle' ? distance : 5, angle: Number(values.angle) > 0 ? Math.min(360, Number(values.angle)) : 60 }
  }
  return null
}
