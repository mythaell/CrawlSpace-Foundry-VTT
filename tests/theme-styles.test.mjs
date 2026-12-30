import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { BUILT_IN, THEME_IDS, resolveTheme, themeExtras } from '../src/rules/theme.ts'

const css = fs.readFileSync(new URL('../styles/crawlspace.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))

/** Every declaration, with the selector it sits under. */
const declarations = []
{
  const stack = []
  let text = ''
  let line = 1
  const push = () => {
    const [, prop, value] = /^\s*([\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(text) ?? []
    if (prop && stack.length) declarations.push({ line, selector: stack.at(-1), prop, value })
    text = ''
  }
  for (const char of css) {
    if (char === '\n') line++
    if (char === '{') {
      stack.push(text.trim().replace(/\s+/g, ' '))
      text = ''
    } else if (char === ';') push()
    else if (char === '}') {
      push()
      stack.pop()
    } else text += char
  }
}

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i

// Colors that stay the same in every theme, and why.
const PALETTE = /^body, \.crawl-theme-scope$/
const FIXED = [
  [PALETTE, 'the palette itself'],
  [/#crawl-boss|^50%$|^from$/, 'boss scenes are drawn on their own dark red'],
  [/\.mark-|\.frame-mark b/, 'kill marks: the color is the rank'],
  [/\.tier-|\.loot-box$|browser-badge\./, 'loot tiers and rarity'],
  [/progress-track|health-pressed|health-shield-wrapper|mana-bar-fill|\.frame-health|\.frame-mana|frame-effect/, 'health, mana, shield and effects'],
  [/crawl-economy/, 'action economy'],
  [/crawl-calibration|token-maker|headshot-preview|#crawl-tutorial .*(shade|ring)|#crawl-tutorial\.pressing/, 'tools and highlights that must stand out over any picture'],
  [/crawl-stack|slot-key|slot-cooldown|cooldown-sweep|ltb-pct/, 'numbers and shading over an icon or bar'],
  [/flavor-tip\.crawler|crawl-crit|crawl-fumble|lajabless|monks-little/, 'its color is its meaning, or another module’s'],
]

test('the stylesheet takes its colors from the theme', () => {
  const loose = declarations.filter(({ selector, value }) => COLOR.test(value.replace(/url\([^)]*\)/g, '')) && !FIXED.some(([fixed]) => fixed.test(selector)))
  assert.deepEqual(loose.map(({ line, selector, prop, value }) => `${line}: ${selector} { ${prop}: ${value} }`), [], 'use a --crawl-theme-* color')
})

test('every theme color used is defined, and none is left over', () => {
  const defined = new Set(declarations.filter(({ selector, prop }) => PALETTE.test(selector) && prop.startsWith('--crawl-theme-')).map(({ prop }) => prop))
  const templates = fs.readFileSync(new URL('../templates/actor/paper-doll.hbs', import.meta.url), 'utf8')
  const used = new Set((css + templates).match(/(?<=var\()--crawl-theme-[\w-]+/g))
  assert.deepEqual([...used].filter((name) => !defined.has(name)), [])
  // What a theme can set stays even while the stylesheet has no use for it.
  const settable = new Set(Object.keys(resolveTheme(BUILT_IN)).map(property))
  assert.deepEqual([...defined].filter((name) => !used.has(name) && !settable.has(name)), [])
})

test('every preset has its colors, sets only names the stylesheet has, and types no color in', () => {
  const themes = fs.readFileSync(new URL('../styles/themes.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const blocks = [...themes.matchAll(/^:is\(body, \.crawl-theme-scope\)\[data-crawl-theme='([\w-]+)'\]\s*\{([^}]*)\}/gm)]
  assert.deepEqual(blocks.map(([, id]) => id).sort(), THEME_IDS.filter((id) => id !== 'crawlspace').sort())
  const lang = JSON.parse(fs.readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8')).CRAWLSPACE.Theme.Name
  for (const id of THEME_IDS) assert.ok(lang[id], id)
  const defined = new Set(declarations.filter(({ selector }) => PALETTE.test(selector)).map(({ prop }) => prop))
  for (const [, id, text] of blocks) {
    assert.equal(COLOR.test(text), false, id)
    for (const [, name] of text.matchAll(/^\s*([\w-]+):/gm)) assert.ok(defined.has(name), `${id}: ${name}`)
  }
})

test('the old names are gone', () => assert.deepEqual(css.match(/--(?:dcc|hud|btn)-[\w-]+/g) ?? [], []))

test("the stylesheet's palette is Built-in", () => {
  const body = Object.fromEntries(declarations.filter(({ selector }) => PALETTE.test(selector)).map(({ prop, value }) => [prop, value]))
  for (const [name, hex] of Object.entries(resolveTheme(BUILT_IN))) assert.equal(body[property(name)], hex, name)
})

function property(name) {
  return `--crawl-theme-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`
}

test('the extra names a theme of someone\'s own sets are ones the stylesheet has', () => {
  const defined = new Set(declarations.filter(({ selector }) => PALETTE.test(selector)).map(({ prop }) => prop))
  const light = { ...BUILT_IN, background: '#ffffff', secondary: '#400000', field: '#222222' }
  for (const colors of [BUILT_IN, light]) for (const name of Object.keys(themeExtras(colors))) assert.ok(defined.has(`--crawl-theme-${name}`), name)
})

test('every color has a name and a hint in the Color Theme window', () => {
  const { Color, ColorHint } = JSON.parse(fs.readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8')).CRAWLSPACE.Theme
  for (const name of Object.keys(resolveTheme(BUILT_IN))) assert.ok(Color[name] && ColorHint[name], name)
})

test("Foundry's own windows take every color name from the theme", () => {
  const themes = fs.readFileSync(new URL('../styles/themes.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const defined = new Set(declarations.filter(({ selector }) => PALETTE.test(selector)).map(({ prop }) => prop))
  assert.deepEqual([...new Set(themes.match(/(?<=var\()--crawl-theme-[\w-]+/g))].filter((name) => !defined.has(name)), [])
  assert.match(themes, /\.application:not\(\.crawlspace, \.sidebar-popout\) \{\s*--background: var\(--crawl-theme-surface\)/)
})
