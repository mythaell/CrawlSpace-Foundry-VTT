/**
 * The color theme settings: the GM picks the world's theme, and each player can pick another for themselves, or make
 * their own (apps/theme-editor.ts). The choice goes on the page's body (styles/themes.css), which Foundry copies to
 * every window popped out to another screen.
 */
import { ColorThemeWindow } from '../apps/theme-editor'
import { THEME_IDS, WORLD_THEME, chosenTheme, cleanTheme, cleanThemes, gmTheme, isLight, resolveTheme, themeExtras, type Look, type Theme } from '../rules/theme'

const PREFIX = '--crawl-theme-'
const read = (key: string) => game.settings.get('crawlspace', key)

export const ownThemes = () => cleanThemes(read('themes'))
export const worldTheme = () => cleanTheme(read('themeWorld'), WORLD_THEME)
export const worldLook = () => gmTheme(read('themeDefault'), worldTheme())
export const activeLook = () => chosenTheme(read('theme'), read('themeDefault'), ownThemes(), worldTheme())
export const lookIsLight = (look: Look) => (typeof look === 'string' ? look === 'foundry-light' : isLight(look.colors))

/** Puts a theme on an element: the page's body, or the sample in the Color Theme window. */
export function dress(element: HTMLElement, look: Look) {
  for (const name of [...element.style]) if (name.startsWith(PREFIX)) element.style.removeProperty(name)
  const own = typeof look === 'string' ? null : look
  if (look === 'crawlspace') delete element.dataset.crawlTheme
  else element.dataset.crawlTheme = own ? 'custom' : (look as string)
  element.toggleAttribute('data-crawl-light', lookIsLight(look))
  element.toggleAttribute('data-crawl-flat', !!own && !own.glow)
  if (!own) return
  for (const [name, hex] of Object.entries(resolveTheme(own.colors))) element.style.setProperty(PREFIX + name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`), hex)
  for (const [name, value] of Object.entries(themeExtras(own.colors))) element.style.setProperty(PREFIX + name, value)
}

/** The red, green and blue (0 to 255) of a CSS color, with the theme an element on the page is in. */
export function colorOn(element: HTMLElement, value: string) {
  element.style.color = value
  const color = getComputedStyle(element).color
  // A mixed color reads as "color(srgb 0.5 0.5 0.5)", a plain one as "rgb(128, 128, 128)".
  const scale = color.startsWith('color(') ? 255 : 1
  return color.match(/-?[\d.]+(?:e-?\d+)?/g)!.slice(0, 3).map((part) => Number(part) * scale) as [number, number, number]
}

let trying: Look | null = null
/** The theme on this screen now, chosen or only tried on. */
export const shownLook = () => trying ?? activeLook()

/** Shows a theme on this screen without choosing it; null goes back to the chosen one. */
export function tryTheme(look: Look | null) {
  trying = look
  applyTheme()
}

/** Puts the chosen theme on the page and on every popped-out window already open. */
export function applyTheme() {
  const look = shownLook()
  const windows = foundry.applications.detached?.windows?.values() ?? []
  for (const page of [document, ...[...windows].map((entry: any) => entry.window.document as Document)]) dress(page.body, look)
  Hooks.callAll('crawlspaceTheme')
}

/** The two lists in the settings follow the themes there are, also while the settings window is open. */
function refreshChoices() {
  const world = worldTheme()
  const presets = Object.fromEntries(THEME_IDS.map((id) => [id, `CRAWLSPACE.Theme.Name.${id}`]))
  const lists = {
    theme: { default: 'CRAWLSPACE.Theme.UseDefault', ...presets, ...Object.fromEntries(ownThemes().map((theme: Theme) => [theme.id, theme.name])) },
    themeDefault: { ...presets, ...(world ? { [WORLD_THEME]: world.name } : {}) },
  }
  for (const [key, choices] of Object.entries(lists)) {
    game.settings.settings.get(`crawlspace.${key}`).choices = choices
    const select = document.querySelector<HTMLSelectElement>(`#settings-config select[name="crawlspace.${key}"]`)
    if (!select) continue
    select.replaceChildren(...Object.entries(choices).map(([value, label]) => new Option(game.i18n.localize(label), value)))
    select.value = Object.hasOwn(choices, read(key)) ? read(key) : Object.keys(choices)[0]
  }
}

function onChange() {
  refreshChoices()
  applyTheme()
}

export function registerThemeSettings() {
  const register = (key: string, data: object) => game.settings.register('crawlspace', key, { onChange, ...data })
  // A user's own settings are kept with their account, so they follow them to another computer.
  register('theme', { name: 'CRAWLSPACE.Theme.Mine', hint: 'CRAWLSPACE.Theme.MineHint', scope: 'user', config: true, type: String, choices: {}, default: 'default' })
  register('themes', { scope: 'user', config: false, type: Array, default: [] })
  register('themeDefault', { name: 'CRAWLSPACE.Theme.Default', hint: 'CRAWLSPACE.Theme.DefaultHint', scope: 'world', config: true, type: String, choices: {}, default: 'crawlspace' })
  register('themeWorld', { scope: 'world', config: false, type: Object, default: {} })
  game.settings.registerMenu('crawlspace', 'themeMenu', {
    name: 'CRAWLSPACE.Theme.Menu.Name',
    label: 'CRAWLSPACE.Theme.Menu.Label',
    hint: 'CRAWLSPACE.Theme.Menu.Hint',
    icon: 'fa-solid fa-palette',
    type: ColorThemeWindow,
    restricted: false,
  })
  // Before the interface is drawn, so it never shows in the wrong colors first.
  Hooks.once('setup', onChange)
}
