import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  THEME_IDS,
  THEME_LIMIT,
  chosenTheme,
  cleanThemes,
  exportTheme,
  freeName,
  importTheme,
  isLight,
  isUnreadable,
  themeExtras,
  AUTO_COLORS,
  BUILT_IN,
  PICKED_COLORS,
  THEME_NAME_LIMIT,
  cleanTheme,
  contrast,
  fixContrast,
  mix,
  normalizeHex,
  over,
  resolveTheme,
  shade,
  textOn,
  themeIssues,
  toHex,
  toRgb,
  worstContrast,
} from '../src/rules/theme.ts'

test('hex codes are read with or without #, in 3 or 6 digits; anything else is refused', () => {
  assert.equal(normalizeHex(' #ABC '), '#aabbcc')
  assert.equal(normalizeHex('1F5FA2'), '#1f5fa2')
  for (const bad of ['', '#12', '#12345', '#1234567', 'red', '#ggg', 'url(x)', null, 5]) assert.equal(normalizeHex(bad), null, String(bad))
  assert.deepEqual(toRgb('#1f5fa2'), [31, 95, 162])
  assert.equal(toHex([300, -4, 15.6]), '#ff0010')
  assert.throws(() => toRgb('blue'))
})

test('contrast matches the published values', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21)
  assert.equal(contrast('#777777', '#777777'), 1)
  assert.ok(Math.abs(contrast('#767676', '#ffffff') - 4.54) < 0.01)
  assert.equal(contrast('#123456', '#fedcba'), contrast('#fedcba', '#123456'))
})

test('mixing, laying one color over another, and shading', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080')
  assert.equal(over('#ff0000', 0, '#123456'), '#123456')
  assert.equal(over('#ff0000', 1, '#123456'), '#ff0000')
  assert.equal(shade('#204060', 0.5), '#102030')
  assert.equal(shade('#ffffff', 2), '#ffffff')
})

test('text is light on dark and dark on light', () => {
  assert.equal(textOn('#164976'), '#ffffff')
  assert.equal(textOn('#d9e6f2'), '#111820')
})

test('Fix leaves a readable color alone, moves an unreadable one just enough, and says when it cannot', () => {
  assert.equal(fixContrast('#ffffff', ['#000000'], 4.5), '#ffffff')
  const fixed = fixContrast('#ffd24a', ['#dad9cd'], 4.5)
  assert.ok(contrast(fixed, '#dad9cd') >= 4.5)
  assert.ok(contrast(fixed, '#dad9cd') < 5, 'no further than needed')
  assert.equal(fixContrast('#808080', ['#000000', '#ffffff'], 7), null)
})

test('a theme works out what it does not set, and keeps what it does', () => {
  const all = resolveTheme(BUILT_IN)
  for (const name of [...PICKED_COLORS, ...AUTO_COLORS]) assert.match(all[name], /^#[0-9a-f]{6}$/, name)
  assert.equal(resolveTheme({ ...BUILT_IN, panel: '#123456' }).panel, '#123456')
  for (const fill of ['goodFill', 'badFill', 'warningFill', 'goldFill', 'rareFill']) assert.ok(contrast('#ffffff', all[fill]) >= 4.5, fill)
})

test('the shades follow the one Background pick', () => {
  const blue = resolveTheme(BUILT_IN)
  const purple = resolveTheme({ ...BUILT_IN, background: '#6a3d8f' })
  for (const name of ['panel', 'backgroundLight', 'backgroundDark', 'panelDark', 'shadow']) assert.notEqual(purple[name], blue[name], name)
  assert.equal(purple.primary, blue.primary)
})

test("Built-in's worked-out shades stay close to today's blues", () => {
  const today = { backgroundLight: '#277dcd', backgroundDark: '#194171', panel: '#0d3055', panelDark: '#0a1c30', primaryHover: '#246ca7', primaryActive: '#2a7dc4' }
  const all = resolveTheme(BUILT_IN)
  for (const [name, hex] of Object.entries(today)) {
    const [now, then] = [toRgb(all[name]), toRgb(hex)]
    now.forEach((part, index) => assert.ok(Math.abs(part - then[index]) <= 8, `${name}: ${all[name]} against ${hex}`))
  }
})

test('unreadable picks are reported with a fix that works', () => {
  const issues = themeIssues({ ...BUILT_IN, background: '#ffffff', panel: '#ffffff', text: '#ffffff' })
  const text = issues.find((issue) => issue.color === 'text')
  assert.equal(text.ratio, 1)
  const all = resolveTheme({ ...BUILT_IN, background: '#ffffff', panel: '#ffffff' })
  assert.ok(worstContrast(text.fix, text.on.map((name) => all[name])) >= text.target)
  const readable = { ...BUILT_IN, background: '#101820', primary: '#103050', text: '#ffffff', muted: '#d0d8e0', rare: '#e0b0ff' }
  assert.deepEqual(themeIssues(readable), [])
})

test('an imported theme keeps only known names and valid codes', () => {
  const theme = cleanTheme({ name: '  Lava  ', colors: { background: 'A00', text: 'url(evil)', panel: '#222', made: '#111111', __proto__: { muted: '#000' } } }, 'one')
  assert.equal(theme.name, 'Lava')
  assert.equal(theme.colors.background, '#aa0000')
  assert.equal(theme.colors.text, BUILT_IN.text)
  assert.equal(theme.colors.muted, BUILT_IN.muted)
  assert.equal(theme.colors.panel, '#222222')
  assert.equal('made' in theme.colors, false)
  assert.equal(cleanTheme({ name: 'x'.repeat(200), colors: { text: '#fff' } }, 'two').name.length, THEME_NAME_LIMIT)
  for (const bad of [null, 'x', {}, { colors: [] }, { colors: { nope: '#fff' } }]) assert.equal(cleanTheme(bad, 'three'), null)
})

test("a player's own theme wins over the GM's; a missing or unknown one falls back", () => {
  assert.equal(chosenTheme('default', 'foundry-dark'), 'foundry-dark')
  assert.equal(chosenTheme('crawlspace', 'foundry-dark'), 'crawlspace')
  assert.equal(chosenTheme('foundry-dark', 'crawlspace'), 'foundry-dark')
  assert.equal(chosenTheme('gone', 'also gone'), 'crawlspace')
  assert.equal(chosenTheme(undefined, undefined), THEME_IDS[0])
})

const own = (id, more = {}) => ({ id, name: 'Lava', from: 'crawlspace', glow: true, colors: { ...BUILT_IN, background: '#401010' }, ...more })

test('a theme of your own can be picked, and the GM\'s own reaches players through the world\'s copy', () => {
  const mine = own('aaaaaaaaaaaaaaaa')
  const world = own('world', { name: 'Table' })
  assert.equal(chosenTheme(mine.id, 'crawlspace', [mine]), mine)
  assert.equal(chosenTheme(mine.id, 'foundry-dark', []), 'foundry-dark', 'deleted')
  assert.equal(chosenTheme('default', 'world', [], world), world)
  assert.equal(chosenTheme('foundry-light', 'world', [], world), 'foundry-light')
  assert.equal(chosenTheme('default', 'world', [], null), 'crawlspace')
})

test('stored themes: broken and doubled ones are dropped, and there is a limit', () => {
  const list = [own('aaaaaaaaaaaaaaaa'), own('aaaaaaaaaaaaaaaa', { name: 'Twin' }), own('no'), own('foundry-dark'), null, { id: 'bbbbbbbbbbbbbbbb' }]
  assert.deepEqual(cleanThemes(list).map((theme) => theme.name), ['Lava'])
  assert.deepEqual(cleanThemes('nonsense'), [])
  assert.equal(cleanThemes(Array.from({ length: 40 }, (_, at) => own(`theme${String(at).padStart(5, '0')}`))).length, THEME_LIMIT)
})

test('a shared file brings the same theme back; other files are refused', () => {
  const theme = own('aaaaaaaaaaaaaaaa', { from: 'foundry-dark', glow: false })
  assert.deepEqual(importTheme(exportTheme(theme), theme.id), theme)
  for (const bad of ['', '{', 'null', '[]', '{"colors":{"text":"#fff"}}', '{"type":"crawlspace-theme"}']) assert.equal(importTheme(bad, 'x'), null, bad)
})

test('names are kept apart', () => {
  assert.equal(freeName(' Lava ', []), 'Lava')
  assert.equal(freeName('Lava', ['Lava', 'Lava 2']), 'Lava 3')
  assert.ok(freeName('x'.repeat(99), ['x'.repeat(56)]).length <= THEME_NAME_LIMIT)
})

test('light, dark and nearly black backgrounds each get boxes, chips and placeholders that show', () => {
  for (const [background, text] of [['#f4f0e6', '#111111'], ['#0b0a13', '#efe6d8'], ['#1f5fa2', '#ffffff']]) {
    const colors = { ...Object.fromEntries(PICKED_COLORS.map((name) => [name, BUILT_IN[name]])), background, text, field: background }
    const all = resolveTheme(colors)
    const extras = themeExtras(colors)
    assert.ok(contrast(all.panel, background) > 1.1, `panel on ${background}`)
    assert.ok(contrast(text, all.goldFill) >= 4.5 && contrast(text, all.rareFill) >= 4.5, `chips on ${background}`)
    if (extras.placeholder) assert.ok(contrast(extras.placeholder, all.field) >= 4.5, `placeholder on ${background}`)
    assert.equal(extras.shadow, isLight(colors) ? 'transparent' : undefined)
  }
  // An exact copy of the blue look needs nothing more.
  assert.deepEqual(Object.keys(themeExtras(BUILT_IN)), ['on-accent'])
})

test('a color left on Auto is still on Auto after saving', () => {
  const picked = Object.fromEntries(PICKED_COLORS.map((name) => [name, '#123456']))
  assert.deepEqual(cleanTheme({ name: 'Auto', colors: picked }, 'one').colors, picked)
})

test('only a theme whose text all but disappears counts as unreadable', () => {
  const theme = (colors) => ({ id: 'a', name: 'A', from: 'crawlspace', glow: true, colors: { ...BUILT_IN, ...colors } })
  for (const id of THEME_IDS) assert.equal(isUnreadable(id), false, id)
  assert.equal(isUnreadable(theme({})), false)
  assert.equal(isUnreadable(theme({ background: '#28773f' })), false)
  assert.equal(isUnreadable(theme({ background: '#f0f0f0', text: '#ffffff' })), true)
})
