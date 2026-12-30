/**
 * Color themes: the few colors a theme is made of, the shades worked out from them, and the readability checks.
 * The stylesheet's palette (top of styles/crawlspace.css) is
 * BUILT_IN resolved, one custom property per name. Pure module.
 */

export type Rgb = readonly [number, number, number]

/** The colors always shown when making a theme, then the status colors kept under Advanced. */
export const MAIN_COLORS = ['background', 'panel', 'primary', 'secondary', 'border', 'text', 'muted', 'field'] as const
export const STATUS_COLORS = ['good', 'bad', 'warning', 'gold', 'rare'] as const
/** Worked out from the others unless a theme sets them. */
export const AUTO_COLORS = [
  'panel',
  'backgroundLight',
  'backgroundDark',
  'panelDark',
  'shadow',
  'primaryHover',
  'primaryActive',
  'primaryText',
  'secondaryText',
  'accent',
  'fieldText',
  'goodFill',
  'badFill',
  'warningFill',
  'goldFill',
  'rareFill',
  'tag',
] as const

export type AutoColor = (typeof AUTO_COLORS)[number]
export type PickedColor = Exclude<(typeof MAIN_COLORS)[number] | (typeof STATUS_COLORS)[number], AutoColor>
export type ColorName = PickedColor | AutoColor
export type ThemeColors = Record<PickedColor, string> & Partial<Record<AutoColor, string>>
/** `from` is the preset it started from, for Reset; `glow` the light around windows and buttons. */
export type Theme = { id: string; name: string; from: ThemeId; glow: boolean; colors: ThemeColors }

export const PICKED_COLORS: readonly PickedColor[] = [...MAIN_COLORS, ...STATUS_COLORS].filter((name): name is PickedColor => name !== 'panel')

/** The blue look, as the simplified palette. */
export const BUILT_IN: ThemeColors = {
  background: '#1f5fa2',
  primary: '#164976',
  secondary: '#8cfff6',
  border: '#83dfff',
  text: '#f9feff',
  muted: '#c0dfef',
  field: '#d9e6f2',
  good: '#4fe08a',
  bad: '#ff8a80',
  warning: '#ffb74d',
  gold: '#e5c158',
  rare: '#c27cf0',
  accent: '#d4472c',
  goodFill: '#2b8548',
  badFill: '#b3261e',
  goldFill: '#5e460a',
  rareFill: '#542878',
  tag: '#5e1a10',
}

export const THEME_NAME_LIMIT = 60

/** The themes to choose from: the blue look, then the ones in styles/themes.css. */
export const THEME_IDS = ['crawlspace', 'foundry-light', 'foundry-dark'] as const
export type ThemeId = (typeof THEME_IDS)[number]

/** How many themes of their own a user can keep. */
export const THEME_LIMIT = 20
/** The GM's choice when it is a theme of their own: the world keeps a copy, for players to see. */
export const WORLD_THEME = 'world'

/** A preset by its id, or a theme of someone's own. */
export type Look = ThemeId | Theme

const presetId = (id: unknown) => THEME_IDS.find((entry) => entry === id)

/** The theme everyone sees who has not picked their own. */
export const gmTheme = (gm: unknown, world: Theme | null): Look => (gm === WORLD_THEME && world ? world : (presetId(gm) ?? 'crawlspace'))

/** The theme a user sees: their own pick, else the GM's, else the blue look (a pick can name a theme that is gone). */
export const chosenTheme = (own: unknown, gm: unknown, themes: readonly Theme[] = [], world: Theme | null = null): Look =>
  presetId(own) ?? themes.find((theme) => theme.id === own) ?? gmTheme(gm, world)

// ---------- Color maths ----------

/** A hex code as typed (3 or 6 digits, with or without #) as `#rrggbb`, or null when it isn't one. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const digits = value.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(digits)) return `#${[...digits].map((digit) => digit + digit).join('')}`
  return /^[0-9a-f]{6}$/.test(digits) ? `#${digits}` : null
}

export function toRgb(hex: string): Rgb {
  const clean = normalizeHex(hex)
  if (!clean) throw new Error(`Not a hex color: ${hex}`)
  return [1, 3, 5].map((at) => parseInt(clean.slice(at, at + 2), 16)) as unknown as Rgb
}

export const toHex = (rgb: Rgb) => `#${rgb.map((part) => Math.min(255, Math.max(0, Math.round(part))).toString(16).padStart(2, '0')).join('')}`

/** `share` of the way from one color to the other. */
export function mix(from: string, to: string, share: number) {
  const target = toRgb(to)
  return toHex(toRgb(from).map((part, index) => part * (1 - share) + target[index] * share) as unknown as Rgb)
}

/** What shows when `color` at `alpha` (0 to 1) lies over a solid color. */
export const over = (color: string, alpha: number, under: string) => mix(under, color, alpha)

/** The same hue, brighter (above 1) or darker (below 1). */
export const shade = (color: string, by: number) => toHex(toRgb(color).map((part) => part * by) as unknown as Rgb)

/** Relative luminance and contrast ratio (1 to 21), as WCAG defines them. */
export function luminance(color: string) {
  const [red, green, blue] = toRgb(color).map((part) => {
    const value = part / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

export function contrast(one: string, two: string) {
  const [low, high] = [luminance(one), luminance(two)].sort((a, b) => a - b)
  return (high + 0.05) / (low + 0.05)
}

/** The lowest contrast of a color against several backgrounds. */
export const worstContrast = (color: string, backgrounds: readonly string[]) => Math.min(...backgrounds.map((background) => contrast(color, background)))

/** Dark or light text, whichever reads better on every one of these backgrounds. */
export const textOn = (...backgrounds: string[]) => (worstContrast('#111820', backgrounds) >= worstContrast('#ffffff', backgrounds) ? '#111820' : '#ffffff')

/**
 * The color moved toward white or black by the smallest step that reaches `target` on every background. Null when
 * neither can (backgrounds too far apart).
 */
export function fixContrast(color: string, backgrounds: readonly string[], target: number): string | null {
  const start = toHex(toRgb(color))
  for (let step = 0; step <= 100; step++) {
    const passing = ['#ffffff', '#000000'].map((end) => mix(start, end, step / 100)).filter((moved) => worstContrast(moved, backgrounds) >= target)
    if (passing.length) return passing.sort((a, b) => worstContrast(b, backgrounds) - worstContrast(a, backgrounds))[0]
  }
  return null
}

// ---------- A whole theme ----------

/** Every color of a theme: its own, and the rest worked out from them. */
export function resolveTheme(colors: ThemeColors): Record<ColorName, string> {
  const light = isLight(colors)
  const brightPrimary = luminance(colors.primary) > 0.35
  // A chip's fill: the status color darkened until its text reads on it.
  const fill = (color: string, text = '#ffffff') => {
    for (let by = 100; by > 0; by -= 2) if (contrast(text, shade(color, by / 100)) >= 4.5) return shade(color, by / 100)
    return '#000000'
  }
  // Gold and rare chips carry the theme's own text, so on a light theme they are pale instead.
  const chip = (color: string) => (light ? mix(colors.background, color, 0.25) : fill(color, colors.text))
  const primaryHover = colors.primaryHover ?? shade(colors.primary, brightPrimary ? 0.92 : 1.45)
  const primaryActive = colors.primaryActive ?? shade(colors.primary, brightPrimary ? 0.84 : 1.7)
  return {
    // Half as bright, but a nearly black window needs its boxes lighter to show at all.
    panel: luminance(colors.background) < 0.02 ? mix(colors.background, '#ffffff', 0.1) : shade(colors.background, light ? 0.9 : 0.5),
    backgroundLight: shade(colors.background, light ? 1.04 : 1.28),
    backgroundDark: shade(colors.background, light ? 0.94 : 0.7),
    panelDark: shade(colors.background, light ? 0.8 : 0.28),
    shadow: shade(colors.background, 0.17),
    primaryText: textOn(colors.primary, primaryHover, primaryActive),
    secondaryText: textOn(colors.secondary),
    // The highlight outside the CrawlSpace windows: hotbar, messenger alerts, the encounter tuner.
    accent: colors.secondary,
    fieldText: textOn(colors.field),
    goodFill: fill(colors.good),
    badFill: fill(colors.bad),
    warningFill: fill(colors.warning),
    goldFill: chip(colors.gold),
    rareFill: chip(colors.rare),
    // Trait tags: white text on it.
    tag: fill(colors.primary),
    ...colors,
    primaryHover,
    primaryActive,
  }
}

/** Whether text all but disappears in this theme, so not even the window for changing it could be read. */
export const isUnreadable = (look: Look) => typeof look !== 'string' && contrast(resolveTheme(look.colors).text, resolveTheme(look.colors).background) < 2

export const isLight = (colors: ThemeColors) => luminance(colors.background) > 0.35

/** What the stylesheet needs beyond a theme's own names (its custom properties' names, without the prefix). */
export function themeExtras(colors: ThemeColors): Record<string, string> {
  const all = resolveTheme(colors)
  const extras: Record<string, string> = { 'on-accent': textOn(all.accent) }
  const half = mix(all.fieldText, all.field, 0.5)
  if (contrast(half, all.field) < LINE_TARGET) extras.placeholder = fixContrast(half, [all.field], TEXT_TARGET) ?? all.fieldText
  // A box as dark as its window would not show.
  if (luminance(all.field) < 0.35 || isLight(colors)) Object.assign(extras, { checkbox: all.muted, 'checkbox-mark': textOn(all.muted) })
  if (luminance(all.secondaryText) > 0.35) extras['secondary-hover'] = shade(all.secondary, 0.85)
  // Dark text with a dark shadow behind it only looks smudged.
  if (isLight(colors) && !colors.shadow) extras.shadow = 'transparent'
  return extras
}

/** Text needs 4.5 to 1; lines and focus rings need 3. */
export const TEXT_TARGET = 4.5
export const LINE_TARGET = 3

/** `worst` is the one of `on` it is hardest to read against. */
export type ThemeIssue = { color: ColorName; worst: ColorName | 'white'; on: (ColorName | 'white')[]; ratio: number; target: number; fix: string | null }

/** The pairs of a theme that are hard to read, each with a color that would be readable (when there is one). */
export function themeIssues(colors: ThemeColors): ThemeIssue[] {
  const all = resolveTheme(colors)
  const surfaces: ColorName[] = ['background', 'backgroundLight', 'backgroundDark', 'panel']
  const pairs: { color: ColorName; on: (ColorName | 'white')[]; target: number }[] = [
    { color: 'text', on: surfaces, target: TEXT_TARGET },
    { color: 'muted', on: surfaces, target: TEXT_TARGET },
    ...STATUS_COLORS.map((color) => ({ color, on: ['panel'] as ColorName[], target: TEXT_TARGET })),
    { color: 'primaryText', on: ['primary', 'primaryHover', 'primaryActive'], target: TEXT_TARGET },
    { color: 'fieldText', on: ['field'], target: TEXT_TARGET },
    { color: 'secondaryText', on: ['secondary'], target: TEXT_TARGET },
    // Their chips always carry white text.
    ...(['tag', 'goodFill', 'badFill'] as const).map((color) => ({ color, on: ['white' as const], target: TEXT_TARGET })),
    { color: 'secondary', on: surfaces, target: LINE_TARGET },
    { color: 'border', on: ['background', 'panel'], target: LINE_TARGET },
  ]
  return pairs.flatMap(({ color, on, target }) => {
    const backgrounds = on.map((name) => (name === 'white' ? '#ffffff' : all[name]))
    const ratio = worstContrast(all[color], backgrounds)
    return ratio >= target ? [] : [{ color, worst: on[backgrounds.indexOf(backgrounds.find((background) => contrast(all[color], background) === ratio)!)], on, ratio, target, fix: fixContrast(all[color], backgrounds, target) }]
  })
}

/** A stored or imported theme with only known names and valid hex codes; missing picked colors come from Built-in. Null when it isn't a theme. */
export function cleanTheme(source: unknown, id: string): Theme | null {
  const { name, colors, glow, from } = (source ?? {}) as Record<string, unknown>
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return null
  const given = colors as Record<string, unknown>
  // Colors on Auto stay so: only the picked ones are filled in.
  const kept = Object.fromEntries(PICKED_COLORS.map((key) => [key, BUILT_IN[key]])) as ThemeColors
  let found = 0
  for (const key of [...PICKED_COLORS, ...AUTO_COLORS]) {
    const hex = Object.hasOwn(given, key) ? normalizeHex(given[key]) : null
    if (!hex) continue
    kept[key] = hex
    found++
  }
  if (!found) return null
  return { id, name: (typeof name === 'string' ? name.trim().slice(0, THEME_NAME_LIMIT) : '') || 'Theme', from: presetId(from) ?? 'crawlspace', glow: glow !== false, colors: kept }
}

/** A user's stored themes, without broken or doubled ones. */
export function cleanThemes(source: unknown): Theme[] {
  const kept = new Map<string, Theme>()
  for (const entry of Array.isArray(source) ? source : []) {
    const id = typeof entry?.id === 'string' ? entry.id : ''
    const theme = /^\w{8,32}$/.test(id) ? cleanTheme(entry, id) : null
    if (theme && !kept.has(id)) kept.set(id, theme)
  }
  return [...kept.values()].slice(0, THEME_LIMIT)
}

/** `name`, or with a number after it when another theme has it. */
export function freeName(name: string, taken: readonly string[]) {
  const base = name.trim().slice(0, THEME_NAME_LIMIT - 4) || 'Theme'
  for (let number = 1; ; number++) {
    const next = number === 1 ? base : `${base} ${number}`
    if (!taken.includes(next)) return next
  }
}

const FILE_TYPE = 'crawlspace-theme'

/** A theme as the text of a file to share. */
export const exportTheme = ({ name, from, glow, colors }: Theme) => JSON.stringify({ type: FILE_TYPE, version: 1, name, from, glow, colors }, null, 2)

/** The theme in a shared file, or null when it isn't one. */
export function importTheme(text: string, id: string): Theme | null {
  try {
    const source = JSON.parse(text)
    return source?.type === FILE_TYPE ? cleanTheme(source, id) : null
  } catch {
    return null
  }
}
