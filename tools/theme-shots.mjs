/**
 * Pictures of every CrawlSpace window, to compare the look before and after a styling change.
 *
 *   node tools/theme-shots.mjs before            saves build/theme-shots/before/*.png
 *   node tools/theme-shots.mjs after             the same into after/
 *   node tools/theme-shots.mjs compare           before against after: build/theme-shots/report.html
 *   node tools/theme-shots.mjs compare one two   any two sets
 *
 * It copies the built system (run `npm run build` first) into a temporary data folder, starts its own Foundry there with
 * a small made-up world, and drives a headless Chrome. No other Foundry or world is touched, and it stops what it started.
 * Env: FOUNDRY_APP (folder with main.mjs), FOUNDRY_USER (folder whose Config has license.json), CHROME,
 * THEME_SHOTS_PORT (30003).
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { BUILT_IN, cleanTheme, resolveTheme } from '../src/rules/theme.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'build', 'theme-shots')
const APP = process.env.FOUNDRY_APP ?? 'C:/Program Files/Foundry Virtual Tabletop/resources/app'
const USER = process.env.FOUNDRY_USER ?? path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'FoundryVTT')
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = Number(process.env.THEME_SHOTS_PORT ?? 30003)
const WORLD = 'theme-shots'
// Colors to try on, over Built-in: THEME_SHOTS_COLORS='{"background":"#6a3d8f"}'
const TRY = process.env.THEME_SHOTS_COLORS ? resolveTheme({ ...BUILT_IN, ...JSON.parse(process.env.THEME_SHOTS_COLORS) }) : {}
const TRY_CSS = Object.entries(TRY).map(([name, hex]) => `--crawl-theme-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}: ${hex} !important;`).join(' ')
// A preset to take them in, as the world's default: THEME_SHOTS_THEME=foundry-dark
const THEME = process.env.THEME_SHOTS_THEME ?? ''
// Or a theme of someone's own: THEME_SHOTS_CUSTOM='{"glow":false,"colors":{"background":"#f0ead8"}}' (the rest is Built-in's)
const CUSTOM = process.env.THEME_SHOTS_CUSTOM ? cleanTheme(JSON.parse(process.env.THEME_SHOTS_CUSTOM), 'world') : null
// Foundry's own light or dark windows, for a mix with ours: THEME_SHOTS_FOUNDRY=light
const FOUNDRY_LOOK = process.env.THEME_SHOTS_FOUNDRY ?? ''
// THEME_SHOTS_PLAYER=1 takes them as a player who owns the crawler. What only a GM can open is then "not taken".
const AS_PLAYER = !!process.env.THEME_SHOTS_PLAYER
// THEME_SHOTS_ONLY='^dialog' takes only the windows whose names match.
const ONLY = process.env.THEME_SHOTS_ONLY ? new RegExp(process.env.THEME_SHOTS_ONLY) : null
// THEME_SHOTS_SCRIPT=file.mjs runs that file's default export in the test world instead of taking the pictures.
const SCRIPT = process.env.THEME_SHOTS_SCRIPT ?? ''
// THEME_SHOTS_MODULES='C:/a module;C:/another' copies those (built) modules into the test world and turns them on.
const MODULES = (process.env.THEME_SHOTS_MODULES ?? '').split(';').filter(Boolean).map((from) => ({ from, id: JSON.parse(fs.readFileSync(path.join(from, 'module.json'), 'utf8')).id }))
/** How many windows take pictures at once. */
const WINDOWS = 3
const SIZE = { width: 1700, height: 1200 }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what, ms = 60000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const found = await Promise.resolve().then(check).catch(() => null)
    if (found) return found
    await sleep(200)
  }
  throw new Error(`Timed out waiting for ${what}`)
}

// ---------- Chrome ----------

async function openChrome(folder) {
  const profile = path.join(folder, 'chrome')
  const child = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${SIZE.width},${SIZE.height}`, 'about:blank'], { stdio: 'ignore' })
  const port = await until(() => fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0], 'Chrome', 20000)
  const list = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((entry) => entry.type === 'page')
  const errors = []
  const first = await openTab(await until(async () => (await list())[0], 'a Chrome tab', 20000), errors)
  // Each in a window of its own, so none of them is a background tab that stops drawing.
  const another = async () => {
    const { targetId } = await first.send('Target.createTarget', { url: 'about:blank', newWindow: true })
    return openTab(await until(async () => (await list()).find((entry) => entry.id === targetId), 'another Chrome window', 20000), errors)
  }
  return { ...first, errors, another, close: () => first.send('Browser.close').catch(() => child.kill()) }
}

/** The longest any one step in the page may take. */
const STEP_LIMIT = 20000

async function openTab(target, errors) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)))
  let last = 0
  const waiting = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
    const call = waiting.get(message.id)
    if (!call) return
    waiting.delete(message.id)
    message.error ? call.reject(new Error(message.error.message)) : call.resolve(message.result)
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++last
      const timer = setTimeout(() => (waiting.delete(id), reject(new Error(`no answer in ${STEP_LIMIT / 1000} seconds`))), STEP_LIMIT)
      const done = (settle) => (value) => (clearTimeout(timer), settle(value))
      waiting.set(id, { resolve: done(resolve), reject: done(reject) })
      socket.send(JSON.stringify({ id, method, params }))
    })
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await send('Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: false })
  return { send, run }
}

// ---------- Foundry ----------

function makeDataFolder(folder) {
  for (const part of ['Config', 'Logs', 'Data/modules', `Data/worlds/${WORLD}`, 'Data/systems/crawlspace']) fs.mkdirSync(path.join(folder, part), { recursive: true })
  fs.copyFileSync(path.join(USER, 'Config', 'license.json'), path.join(folder, 'Config', 'license.json'))
  fs.writeFileSync(path.join(folder, 'Config', 'options.json'), JSON.stringify({ dataPath: folder, port: PORT, upnp: false, telemetry: false, language: 'en.core' }))
  const system = path.join(folder, 'Data', 'systems', 'crawlspace')
  // A copy, so a build or another server running meanwhile can't change the pictures or lock the packs.
  for (const part of ['dist', 'styles', 'templates', 'lang', 'assets', 'packs']) fs.cpSync(path.join(ROOT, part), path.join(system, part), { recursive: true, filter: (from) => !/(^|[\\/])LOCK$|\.map$/.test(from) })
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'system.json'), 'utf8'))
  fs.writeFileSync(path.join(system, 'system.json'), JSON.stringify(manifest))
  for (const { from, id } of MODULES)
    for (const part of ['module.json', 'dist', 'styles', 'lang', 'props', 'sounds', 'templates']) if (fs.existsSync(path.join(from, part))) fs.cpSync(path.join(from, part), path.join(folder, 'Data', 'modules', id, part), { recursive: true })
  const { version: coreVersion } = { version: `14.${JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).release.build}` }
  fs.writeFileSync(
    path.join(folder, 'Data', 'worlds', WORLD, 'world.json'),
    JSON.stringify({ id: WORLD, title: 'Theme Shots', system: 'crawlspace', coreVersion, compatibility: { minimum: '14', verified: coreVersion }, systemVersion: manifest.version, version: '1.0.0' }),
  )
}

const portFree = () =>
  new Promise((resolve) => {
    const socket = net.connect(PORT, '127.0.0.1')
    socket.on('connect', () => (socket.destroy(), resolve(false)))
    socket.on('error', () => resolve(true))
  })

// ---------- In the page ----------

/** Runs in the page: the made-up world. */
async function seed(theme, look, custom, modules) {
  if (modules.length) await game.settings.set('core', 'moduleConfiguration', Object.fromEntries(modules.map((id) => [id, true])))
  if (custom) {
    await game.settings.set('crawlspace', 'themeWorld', custom)
    theme = 'world'
  }
  if (look) await game.settings.set('core', 'uiConfig', { ...game.settings.get('core', 'uiConfig'), colorScheme: { applications: look, interface: look } })
  if (theme) await game.settings.set('crawlspace', 'themeDefault', theme)
  CONFIG.Dice.randomUniform = () => 0.5
  // The card game lives on its own branch until it is released.
  if (game.settings.settings.has('crawlspace.cardDeckMode')) await game.settings.set('crawlspace', 'cardDeckMode', 'each')
  const icon = (name) => `icons/svg/${name}.svg`
  const skill = (name, system = {}) => ({ name, type: 'skill', img: icon('book'), system: { stat: 'STR', rank: { value: 3 }, ...system } })
  const items = [
    skill('Sword Practice', { checkType: 'Attack', isAttack: true, damage: { formula: '1d8 + STR', types: ['Slashing'] } }),
    skill('Alchemy', { stat: 'INT' }),
    { name: 'Plain Sword', type: 'weapon', img: icon('sword'), system: { weaponType: 'melee', skill: 'Sword Practice', equipped: true, hand: 'main', description: '<p>A plain sword.</p>' } },
    { name: 'Plain Shield', type: 'equipment', img: icon('shield'), system: { slot: 'arms', isShield: true, armorDr: 2, equipped: true, hand: 'off' } },
    { name: 'Spark', type: 'spell', img: icon('lightning'), system: { stat: 'INT', checkType: 'Attack', isAttack: true, mana: '2', range: '60 ft', rank: { value: 3 }, damage: { formula: '1d8', types: ['Electric'] }, description: '<p>A spark.</p>' } },
    { name: 'Red Potion', type: 'consumable', img: icon('tankard'), system: { consumableType: 'potion', quantity: 3, healing: { formula: '4' } } },
    { name: 'Arrows', type: 'ammunition', img: icon('target'), system: { quantity: 20 } },
    { name: 'Shiny Stone', type: 'loot', img: icon('item-bag') },
    { name: 'Herb', type: 'material', img: icon('oak'), system: { quantity: 6 } },
    { name: 'Alchemy Table', type: 'craftingTable', img: icon('item-bag'), system: { category: 'alchemy', tier: 1 } },
    { name: 'Gold Box', type: 'lootBox', img: icon('chest') },
    { name: 'Quick Feet', type: 'ability', img: icon('wing'), system: { description: '<p>You are quick.</p>' } },
    { name: 'First Steps', type: 'achievement', img: icon('book'), system: { description: '<p>You took a step.</p>' } },
  ]
  // Fixed ids where a sheet shows them.
  const crawler = await Actor.create({
    _id: 'themeshotscrawl1',
    name: 'Crawler A',
    type: 'crawler',
    img: icon('mystery-man'),
    system: { attributes: { str: { value: 6 }, dex: { value: 6 }, con: { value: 6 }, int: { value: 8 }, cha: { value: 4 } }, details: { level: 3, floor: 1 } },
    items,
    prototypeToken: { actorLink: true, disposition: 1 },
  }, { keepId: true })
  const mobData = { type: 'mob', img: icon('skull'), system: { kind: 'mob', level: 2, floor: 1, attacks: [{ id: foundry.utils.randomID(), name: 'Bite', publishedToHit: '14', damage: '1d6 + 1', damageTypes: ['Slashing'] }] }, prototypeToken: { disposition: -1 } }
  const mob = await Actor.create({ ...mobData, name: 'Mob A' })
  await Actor.create({ ...mobData, name: 'Boss A', system: { ...mobData.system, kind: 'boss' } })
  await Actor.create({ name: 'Pet A', type: 'companion', img: icon('pawprint'), system: { kind: 'pet', master: crawler.uuid } })
  await Actor.create({ name: 'Person A', type: 'npc', img: icon('mystery-man') })
  // The build shortens class names, so the merchant sheet is found by its label.
  const label = game.i18n.localize('CRAWLSPACE.Sheet.Merchant')
  const merchant = Object.entries(CONFIG.Actor.sheetClasses.npc).find(([, entry]) => entry.label === label || entry.label === 'CRAWLSPACE.Sheet.Merchant')?.[0]
  await Actor.create({ name: 'Shop A', type: 'npc', img: icon('mystery-man'), items: items.slice(2, 8), flags: { core: { sheetClass: merchant } } })
  await Actor.create({ name: 'Space A', type: 'personalSpace', img: icon('house') })
  await Actor.create({ name: 'Chest A', type: 'lootChest', img: icon('chest'), items: items.slice(5, 9) })
  await Item.createDocuments(Object.keys(game.system.documentTypes.Item).map((type) => ({ name: `Sample ${type}`, type, img: icon('item-bag'), system: { description: '<p>Sample text.</p>' } })))
  await JournalEntry.create({ name: 'Journal A', pages: ['neighborhood', 'borough', 'city'].map((type) => ({ name: `Sample ${type}`, type })) })
  await crawler.createEmbeddedDocuments('ActiveEffect', [{ _id: 'themeshotseffec1', name: 'Sample effect', img: icon('aura') }], { keepId: true })
  await crawler.addDebuff?.('burned')
  const slot = (name) => crawler.items.getName(name).id
  await crawler.update({ 'system.hotlist.items': [slot('Spark'), slot('Red Potion')], 'system.health.value': 70 })
  const scene = await Scene.create({ name: 'Room', width: 1200, height: 900, padding: 0, tokenVision: false, fog: { mode: 0 }, backgroundColor: '#20262e', grid: { type: 1, size: 100, distance: 5, units: 'ft' } })
  const tokens = await scene.createEmbeddedDocuments('Token', [(await crawler.getTokenDocument({ x: 400, y: 400 })).toObject(), (await mob.getTokenDocument({ x: 600, y: 400 })).toObject()])
  await scene.activate()
  const combat = await Combat.create({ scene: scene.id, active: true })
  await combat.createEmbeddedDocuments('Combatant', tokens.map((token) => ({ tokenId: token.id, sceneId: scene.id, actorId: token.actorId, initiative: 10 })))
  // Not startCombat: it asks about surprise first.
  await combat.update({ round: 1, turn: 0 })
  // Foundry's welcome messages out, a few cards of our own in. None of them may wait for an answer.
  await ChatMessage.deleteDocuments(game.messages.map((message) => message.id))
  const quick = (work) => Promise.race([Promise.resolve(work).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1500))])
  await quick(crawler.items.getName('Sword Practice').use({ fast: true, noAction: true }))
  await quick(crawler.items.getName('Spark').use({ fast: true, noAction: true }))
  await quick(crawler.items.getName('Red Potion').use({ fast: true, noAction: true }))
  await quick(mob.applyDamage?.(5, { types: ['Slashing'] }))
  await ChatMessage.create({ content: '<p>A plain message with <a class="content-link"><i class="fa-solid fa-suitcase"></i> a link</a>.</p>' })
  await crawler.update({ 'ownership.default': 3 })
  return (await User.create({ name: 'Player A', role: 1 })).id
}

/** Runs in the page: text that is hard to read, plain and with everything hovered, each as { text, where, ratio, hover }. */
function watchContrast() {
  const parse = (color) => {
    const parts = color.match(/-?[\d.]+(?:e-?\d+)?%?/g)?.map((part) => (part.endsWith('%') ? parseFloat(part) / 100 : Number(part))) ?? [0, 0, 0, 0]
    const scale = color.startsWith('color(') ? 255 : 1
    return [parts[0] * scale, parts[1] * scale, parts[2] * scale, parts[3] ?? 1]
  }
  const over = (top, under) => top.slice(0, 3).map((part, index) => part * top[3] + under[index] * (1 - top[3]))
  const light = (color) => {
    const [red, green, blue] = color.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue
  }
  const ratio = (one, two) => {
    const [low, high] = [light(one), light(two)].sort((a, b) => a - b)
    return (high + 0.05) / (low + 0.05)
  }
  const COLORS = /rgba?\([^)]*\)|color\([^)]*\)/g
  // What can lie behind an element: one color, or one per stop where a gradient does. Null behind a picture.
  const behind = (element) => {
    let layers = [[58, 64, 72]]
    const chain = []
    for (let at = element; at; at = at.parentElement) chain.unshift(at)
    for (const at of chain) {
      if (at === document.body || at === document.documentElement) continue
      const style = getComputedStyle(at)
      const color = parse(style.backgroundColor)
      layers = layers.map((under) => over(color, under))
      // Foundry's parchment: its darkest and lightest shade.
      if (style.backgroundImage.includes('parchment')) layers = [[205, 203, 192], [224, 222, 212]]
      else if (style.backgroundImage.includes('url(')) return null
      const stops = style.backgroundImage.match(COLORS)
      if (stops) {
        const mixed = stops.flatMap((stop) => layers.map((under) => over(parse(stop), under))).sort((a, b) => light(a) - light(b))
        layers = [mixed[0], mixed.at(-1)]
      }
    }
    return layers
  }
  // Every :hover rule again for a class, in the layer it came from.
  const hovered = []
  const collect = (rules, layers) => {
    for (const rule of rules) {
      if (rule.styleSheet) collect(rule.styleSheet.cssRules, rule.layerName == null ? layers : [...layers, rule.layerName])
      else if (rule.constructor.name === 'CSSLayerBlockRule') collect(rule.cssRules, [...layers, rule.name])
      else if (rule.selectorText?.includes(':hover')) hovered.push(`${layers.map((name) => `@layer ${name} {`).join('')}${rule.cssText.replaceAll(':hover', '.theme-hover')}${'}'.repeat(layers.length)}`)
      else if (rule.cssRules?.length && !rule.selectorText) collect(rule.cssRules, layers)
    }
  }
  for (const sheet of document.styleSheets) try { collect(sheet.cssRules, []) } catch {}
  const style = document.createElement('style')
  style.textContent = hovered.join('\n')
  document.head.append(style)
  // Only while measuring: a rule for hovered and other elements together would restyle the others.
  style.disabled = true

  const measure = (root, hover) => {
    const found = []
    for (const element of [root, ...root.querySelectorAll('*')]) {
      const field = element.matches('input:not([type=checkbox], [type=radio], [type=range], [type=color]), textarea, select')
      const text = field ? element.value || element.placeholder : [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data.trim()).join(' ').trim()
      if (!text || !element.getClientRects().length || element.closest('svg, option, script, style')) continue
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const layers = behind(element)
      // An open list: its lines sit on the field's own color.
      const option = element.matches('select') && element.options[0]
      if (option && layers) {
        const look = getComputedStyle(option)
        const worst = Math.min(...layers.map((under) => over(parse(look.backgroundColor), under)).map((under) => ratio(over(parse(look.color), under), under)))
        if (worst < 4.5) found.push({ text: option.text.slice(0, 24), where: `open list in ${element.closest('.application')?.classList[1] ?? 'the page'} ${look.color} on ${look.backgroundColor}`, ratio: Math.round(worst * 10) / 10, hover })
      }
      if (!layers) continue
      const color = parse(getComputedStyle(element, field && !element.value ? '::placeholder' : undefined).color)
      const worst = Math.min(...layers.map((under) => ratio(over(color, under), under)))
      const size = parseFloat(getComputedStyle(element).fontSize)
      const name = (at) => at.tagName.toLowerCase() + [...at.classList].filter((entry) => entry !== 'theme-hover').slice(0, 2).map((entry) => `.${entry}`).join('')
      if (worst < (size >= 24 ? 3 : 4.5)) found.push({ text: text.slice(0, 24), where: `${name(element.parentElement ?? element)} > ${name(element)}`, ratio: Math.round(worst * 10) / 10, hover })
    }
    return found
  }
  return (root) => {
    const plain = measure(root, false)
    const targets = [...root.querySelectorAll('a, button, li, tr, label, input, select, textarea, [data-action], [class*=row], [class*=item], [class*=slot]')]
    for (const element of targets) element.classList.add('theme-hover')
    style.disabled = false
    const known = new Set(plain.map((entry) => entry.where + entry.text))
    const hover = measure(root, true).filter((entry) => !known.has(entry.where + entry.text))
    for (const element of targets) element.classList.remove('theme-hover')
    style.disabled = true
    return [...plain, ...hover]
  }
}

/** Runs in the page: how to open each window. A list entry is [name, open, options]. */
function prepare(watchContrast) {
  const style = document.createElement('style')
  style.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; } body { __TRY__ } body.theme-shots { background: #3a4048 !important; } body.theme-shots :is(#interface, #board, #crawl-frames, #hud, #crawl-boss-bar) { opacity: 0 !important; } .message-timestamp { visibility: hidden !important; } #pause { display: none !important; } #notifications, .tour { display: none !important; }'
  document.head.append(style)
  // The same rolls each time.
  CONFIG.Dice.randomUniform = () => 0.5
  const api = game.crawlspace
  const actor = (name) => game.actors.getName(name)
  const crawler = actor('Crawler A')
  const sheet = (document, tab) => async () => {
    await document.sheet.render({ force: true })
    if (tab) document.sheet.changeTab(tab, 'primary', { force: true })
  }
  const shots = {}
  const tabsOf = (document) => [...new Set([...(document.sheet.element?.querySelectorAll('nav [data-tab][data-group="primary"], nav [data-action="tab"][data-tab]') ?? [])].map((link) => link.dataset.tab))]
  const app = window.__themeShots = { shots, tabsOf, opened: [], contrast: [], measure: watchContrast() }

  for (const name of ['Mob A', 'Boss A', 'Pet A', 'Person A', 'Shop A', 'Space A', 'Chest A']) shots[`sheet ${name}`] = sheet(actor(name))
  for (const item of game.items) shots[`item ${item.type}`] = sheet(item)
  shots['effect'] = sheet(crawler.effects.contents[0])
  shots['journal'] = sheet(game.journal.getName('Journal A'))
  for (const page of game.journal.getName('Journal A').pages) shots[`journal edit ${page.type}`] = sheet(page)
  for (const [name, tool] of Object.entries(Object.values(ui.controls.controls).find((control) => control.tools?.partyScreen)?.tools ?? {})) if (!tool.toggle && name !== 'bossBattle') shots[`tool ${name}`] = () => tool.onChange()
  Object.assign(shots, {
    messenger: () => document.querySelector('.crawl-messenger-toggle button')?.click(),
    parties: () => api.openParties(),
    builder: () => api.openBuilder(),
    awards: () => api.openAwards([crawler]),
    grinding: () => api.openGrinding([crawler]),
    bestiary: () => api.openBestiary(),
    'token maker': () => api.openTokenMaker(crawler),
    'headshot maker': () => api.openHeadshotMaker(crawler),
    'neighborhood builder': () => api.openNeighborhoodBuilder(),
    'compendium browser': () => api.openCompendiumBrowser(),
    'loot box manager': () => api.openLootTables(),
    'skill creator': () => api.skillCreator.open(),
    ...(api.cards ? { 'card decks': () => api.cards.open(crawler) } : {}),
    leaderboard: () => api.leaderboard.open(),
    tutorials: () => api.tutorials.open(),
    'declare attacks': () => api.declareSelected(),
    settings: () => game.settings.sheet.render({ force: true, tab: 'system' }).then((window) => window.changeTab('system', 'categories')),
    'color theme': () => new (game.settings.menus.get('crawlspace.themeMenu').type)().render({ force: true }),
    'homebrew settings': () => new (game.settings.menus.get('crawlspace.homebrewMenu').type)().render({ force: true }),
  })
  for (const action of ['openPaperDoll', 'openKills', 'popOutHotlist', 'configureHotlist', 'editTraits', 'grindingHours']) {
    shots[`crawler ${action}`] = async () => {
      await crawler.sheet.render({ force: true })
      app.ignore = crawler.sheet
      const button = crawler.sheet.element.querySelector(`[data-action="${action}"]`)
      if (!button) throw new Error('no such button on the sheet')
      button.click()
    }
  }

  // The small question windows, each opened from where it belongs.
  const from = (open, selector) => async () => {
    app.wanted = () => false
    const window = await open()
    await new Promise((resolve) => setTimeout(resolve, 400))
    app.ignore = window
    const button = window.element.querySelector(selector)
    if (!button) throw new Error(`no ${selector} there`)
    const known = new Set(foundry.applications.instances.values())
    app.wanted = (entry) => !known.has(entry)
    button.click()
  }
  const sheetOf = (name) => () => actor(name).sheet.render({ force: true })
  const tableTool = (choice) => async () => {
    app.wanted = () => false
    Object.values(ui.controls.controls).find((control) => control.tools?.partyScreen).tools.tableTools.onChange()
    await new Promise((resolve) => setTimeout(resolve, 400))
    const tools = [...foundry.applications.instances.values()].at(-1)
    app.wanted = (entry) => entry !== tools
    tools.element.querySelector(`[data-action="${choice}"]`).click()
  }
  Object.assign(shots, {
    'dialog roll': () => crawler.items.getName('Alchemy').use({ noAction: true }),
    'dialog attack roll': () => crawler.items.getName('Sword Practice').use({ noAction: true }),
    'dialog dice prompt': () => ui.chat.processMessage('/roll 1d20 + ?{How many|1|2} + ?{Bonus|3}'),
    'dialog shield': from(sheetOf('Crawler A'), '[data-action="shieldPrompt"], [data-action="shield"]'),
    'dialog reset stats': from(sheetOf('Crawler A'), '[data-action="resetGameStats"]'),
    'dialog chest viewers': from(sheetOf('Chest A'), '[data-action="viewers"], [data-action="chooseViewers"]'),
    'dialog chest give': from(sheetOf('Chest A'), '[data-action="give"], [data-action="giveItem"]'),
    'dialog group check': tableTool('check'),
    'dialog travel': tableTool('travel'),
    'dialog table export': from(() => api.openLootTables(), '[data-action="exportTables"]'),
    'dialog clear chat': () => game.messages.flush(),
  })

  app.open = async (name) => {
    const before = new Set(foundry.applications.instances.values())
    app.ignore = null
    app.wanted = () => true
    document.body.classList.add('theme-shots')
    let failed = null
    // Not awaited: a dialog's promise only ends when it is answered.
    Promise.resolve().then(shots[name]).catch((error) => (failed = error))
    const find = () => [...foundry.applications.instances.values()].filter((entry) => !before.has(entry) && entry !== app.ignore && app.wanted(entry) && entry.element?.isConnected && entry.element.offsetWidth)
    for (let turn = 0; turn < 60 && !find().length && !failed; turn++) await new Promise((resolve) => setTimeout(resolve, 100))
    if (failed) throw failed
    const found = find()
    if (!found.length) throw new Error('nothing opened')
    if (app.ignore?.element) app.ignore.element.style.visibility = 'hidden'
    app.opened = found
    const main = found.findLast((entry) => entry.hasFrame) ?? found.at(-1)
    if (main.setPosition && main.hasFrame) main.setPosition({ left: 130, top: 20, ...(main.options.window?.resizable ? { height: Math.min(1100, Math.max(700, main.element.offsetHeight)) } : {}) })
    // Measured on closing, after its picture: hovering everything can nudge a button by half a pixel.
    app.main = main.element
    await app.settle(main.element, false)
    return app.rect(main.element)
  }
  app.settle = async (element, measured = true) => {
    document.activeElement?.blur?.()
    await Promise.all([...element.querySelectorAll('img')].map((image) => image.complete || new Promise((done) => ((image.onload = image.onerror = done), setTimeout(done, 1500)))))
    await document.fonts.ready
    await new Promise((resolve) => setTimeout(resolve, 250))
    if (measured) app.contrast.push(...app.measure(element))
  }
  app.rect = (element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x, y, width, height }
  }
  app.closeAll = async () => {
    if (app.main?.isConnected) app.contrast.push(...app.measure(app.main))
    app.main = null
    const keep = (entry) => !entry.hasFrame || entry.element?.closest('#interface')
    for (const entry of [...foundry.applications.instances.values()]) if (app.opened.includes(entry) || !keep(entry)) await entry.close({ animate: false, submitted: true }).catch(() => {})
    app.opened = []
  }
  return Object.keys(shots)
}

const HUD = { sidebar: '#sidebar', frames: '#crawl-frames', controls: '#scene-controls', hotbar: '#hotbar' }

async function takeAll(label) {
  if (!(await portFree())) throw new Error(`Port ${PORT} is in use; set THEME_SHOTS_PORT to a free one`)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'crawlspace-theme-'))
  const target = path.join(OUT, label)
  let server, chrome
  try {
    makeDataFolder(folder)
    const log = fs.openSync(path.join(folder, 'server.log'), 'w')
    server = spawn(process.execPath, ['main.mjs', `--port=${PORT}`, '--noupnp', `--world=${WORLD}`, `--dataPath=${folder}`], { cwd: APP, stdio: ['ignore', log, log] })
    chrome = await openChrome(folder)
    const base = `http://localhost:${PORT}`
    await until(async () => (await fetch(`${base}/join`)).url.endsWith('/join'), 'Foundry to start the world')
    await chrome.send('Page.navigate', { url: `${base}/join` })
    const joined = await until(
      () =>
        chrome.run(`(async () => {
          const user = globalThis.game?.users?.find?.((entry) => entry.name === 'Gamemaster')?._id ?? document.querySelector('select[name=userId] option[value]:not([value=""])')?.value
          if (!user) return null
          const answer = await fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'join', userId: user, password: '' }) })
          return answer.ok || 'refused ' + answer.status
        })()`),
      'the join page',
      15000,
    )
    if (joined !== true) throw new Error(`Could not join the world: ${joined}`)
    await chrome.send('Page.navigate', { url: `${base}/game` })
    // Foundry can't serve the game for a moment after it starts (it is still finding its own address): load again.
    const ready = async (chrome) => {
      for (let turn = 0; turn < 6; turn++) {
        const loaded = await until(() => chrome.run('!!globalThis.game?.ready && !!game.crawlspace && (!game.scenes.active || canvas.ready)'), 'the game', 5000).catch(() => null)
        if (loaded) return
        await chrome.send('Page.navigate', { url: `${base}/game` })
      }
      throw new Error(`The game did not load: ${await chrome.run('location.href + " " + document.body.innerText.slice(0, 200)')} ${chrome.errors[0] ?? ''}`)
    }
    await ready(chrome)
    const player = await chrome.run(`(${seed})(${JSON.stringify(THEME)}, ${JSON.stringify(FOUNDRY_LOOK)}, ${JSON.stringify(CUSTOM)}, ${JSON.stringify(MODULES.map(({ id }) => id))})`)
    if (AS_PLAYER) await chrome.run(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'join', userId: '${player}', password: '' }) }).then((answer) => answer.ok)`)
    const pages = [chrome, ...(await Promise.all(Array.from({ length: WINDOWS - 1 }, () => chrome.another())))]
    await Promise.all(
      pages.map(async (page) => {
        await page.send('Page.navigate', { url: `${base}/game` })
        await sleep(1000)
        await ready(page)
        await sleep(1500)
      }),
    )
    const [names] = await Promise.all(pages.map((page) => page.run(`(${String(prepare).replace('__TRY__', () => TRY_CSS)})(${watchContrast})`)))

    fs.rmSync(target, { recursive: true, force: true })
    fs.mkdirSync(target, { recursive: true })
    const missed = []
    let taken = 0
    const save = async (page, name, { x, y, width, height }) => {
      const pad = 14
      const left = Math.max(0, x - pad)
      const top = Math.max(0, y - pad)
      const clip = { x: left, y: top, width: Math.min(SIZE.width, x + width + pad) - left, height: Math.min(SIZE.height, y + height + pad) - top, scale: 1 }
      const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip })
      fs.writeFileSync(path.join(target, `${name.replace(/[^\w]+/g, '-').toLowerCase()}.png`), Buffer.from(data, 'base64'))
      taken++
    }
    const attempt = async (name, take) => {
      try {
        await take()
      } catch (error) {
        missed.push(`${name}: ${String(error.message).split('\n')[0]}`)
      }
    }

    if (SCRIPT) return await (await import(pathToFileURL(path.resolve(SCRIPT)).href)).default({ pages, save, sleep, player, base, ready, errors: chrome.errors })
    // The parts always on screen, and each sidebar tab.
    if (!ONLY) for (const [name, selector] of Object.entries(HUD))
      await attempt(`hud ${name}`, async () => {
        const rect = await chrome.run(`(() => { const element = document.querySelector('${selector}'); return element?.offsetWidth ? __themeShots.rect(element) : null })()`)
        if (!rect) throw new Error('not on screen')
        await save(chrome, `hud ${name}`, rect)
      })
    if (!ONLY) for (const tab of ['chat', 'combat', 'scenes', 'actors', 'items', 'journal', 'tables', 'cards', 'macros', 'playlists', 'compendium', 'settings'])
      await attempt(`sidebar ${tab}`, async () => {
        const rect = await chrome.run(`(async () => { ui.sidebar.expand?.(); ui.sidebar.changeTab('${tab}', 'primary'); const element = document.querySelector('#sidebar'); await __themeShots.settle(element); return __themeShots.rect(element) })()`)
        await save(chrome, `sidebar ${tab}`, rect)
      })
    // The crawler's sheet, a picture per tab.
    await chrome.run(`document.body.classList.add('theme-shots')`)
    const tabs = await chrome.run(`(async () => { const actor = game.actors.getName('Crawler A'); await actor.sheet.render({ force: true }); await new Promise((done) => setTimeout(done, 500)); return __themeShots.tabsOf(actor) })()`)
    if (!ONLY) for (const tab of tabs)
      await attempt(`crawler tab ${tab}`, async () => {
        const rect = await chrome.run(`(async () => { const { sheet } = game.actors.getName('Crawler A'); sheet.setPosition({ left: 130, top: 20, height: 1100 }); sheet.element.querySelector('nav [data-tab="${tab}"]').click(); await __themeShots.settle(sheet.element); return __themeShots.rect(sheet.element) })()`)
        await save(chrome, `crawler tab ${tab}`, rect)
      })
    await chrome.run('__themeShots.closeAll()')
    const queue = names.filter((name) => !ONLY || ONLY.test(name))
    await Promise.all(
      pages.map(async (page) => {
        for (let name = queue.shift(); name; name = queue.shift())
          await attempt(name, async () => {
            try {
              await save(page, name, await page.run(`__themeShots.open(${JSON.stringify(name)})`))
            } finally {
              await page.run('__themeShots.closeAll()')
            }
          })
      }),
    )
    if (ONLY) return console.log(`${taken} pictures in ${path.relative(ROOT, target)}${missed.map((entry) => `\n  not taken: ${entry}`).join('')}`)
    // The grid tool is a panel, not a window, and stays open: last.
    await attempt('calibrate grid', async () => {
      const rect = await chrome.run(`(async () => { document.body.classList.remove('theme-shots'); game.crawlspace.calibrateGrid(); await new Promise((done) => setTimeout(done, 600)); return __themeShots.rect(document.querySelector('.crawl-calibration')) })()`)
      await save(chrome, 'calibrate grid', rect)
    })
    // A mob's card over its token, and a tutorial's card.
    const floating = (name, selector, open) =>
      attempt(name, async () => {
        const rect = await chrome.run(`(async () => {
          document.body.classList.remove('theme-shots')
          document.querySelector('.crawl-calibration')?.remove()
          ${open}
          await new Promise((done) => setTimeout(done, 1200))
          const element = document.querySelector('${selector}')
          await __themeShots.settle(element)
          return __themeShots.rect(element)
        })()`)
        await save(chrome, name, rect)
      })
    await floating('token card', '#crawl-flavor-tip', "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' })); Hooks.callAll('hoverToken', canvas.tokens.placeables.find((token) => token.actor?.type === 'mob'), true)")
    await floating('tutorial card', '#crawl-tutorial .card', "window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' })); void game.crawlspace.tutorials.start('screen')")
    await chrome.run("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelector('#crawl-tutorial')?.remove()")
    await floating('tooltip', '#tooltip', "game.tooltip.activate(document.querySelector('#crawl-frames'), { text: 'A plain tooltip', direction: 'DOWN' })")
    if (!AS_PLAYER) {
      await floating('boss scene', '#crawl-boss-battle', "game.tooltip.deactivate(); canvas.tokens.releaseAll(); game.crawlspace.startBossBattle()")
      await chrome.run("document.querySelector('#crawl-boss-battle')?.click()")
    }
    // Changing the theme changes this page and a window already popped out; a player's own pick wins over the GM's.
    await attempt('switching themes', async () => {
      const seen = await chrome.run(`(async () => {
        const wait = (ms) => new Promise((done) => setTimeout(done, ms))
        const seen = [document.body.dataset.crawlTheme ?? 'none']
        const { sheet } = game.actors.getName('Crawler A')
        await sheet.render({ force: true })
        await sheet.detachWindow()
        await wait(1500)
        const other = [...foundry.applications.detached.windows.values()][0]?.window.document
        for (const pick of ['foundry-dark', 'crawlspace', 'default']) {
          await game.settings.set('crawlspace', 'theme', pick)
          await wait(300)
          seen.push(pick + ': page ' + (document.body.dataset.crawlTheme ?? 'none') + ', popped out ' + (other ? (other.body.dataset.crawlTheme ?? 'none') + ' ' + other.defaultView.getComputedStyle(other.querySelector('.application')).backgroundColor : 'not open'))
        }
        seen.push('settings shown: ' + ['theme', 'themeDefault'].filter((key) => { const config = game.settings.settings.get('crawlspace.' + key); return config.scope === 'user' || game.user.can('SETTINGS_MODIFY') }))
        return seen
      })()`)
      console.log(`Switching themes:\n  ${seen.join('\n  ')}`)
    })
    // Hard-to-read text, each place once, worst first.
    const places = new Map()
    for (const entry of (await Promise.all(pages.map((page) => page.run('__themeShots.contrast')))).flat()) {
      const key = `${entry.where}${entry.hover ? ' (hover)' : ''}`
      if (!(places.get(key)?.ratio <= entry.ratio)) places.set(key, entry)
    }
    const hard = [...places].sort((a, b) => a[1].ratio - b[1].ratio)
    fs.writeFileSync(path.join(target, 'contrast.txt'), hard.map(([key, { ratio, text }]) => `${ratio.toFixed(1)}  ${key}  "${text}"`).join('\n'))
    console.log(`${hard.length} places with hard-to-read text: ${path.relative(ROOT, path.join(target, 'contrast.txt'))}`)
    console.log(`${taken} pictures in ${path.relative(ROOT, target)}`)
    if (missed.length) console.log(`Not taken (${missed.length}):\n  ${missed.join('\n  ')}`)
    if (chrome.errors.length) console.log(`Errors in the page (${chrome.errors.length}):\n  ${[...new Set(chrome.errors.map((error) => error.split('\n')[0]))].slice(0, 10).join('\n  ')}`)
  } catch (error) {
    const log = path.join(folder, 'server.log')
    if (fs.existsSync(log)) console.error(fs.readFileSync(log, 'utf8').split('\n').slice(-15).join('\n'))
    throw error
  } finally {
    await chrome?.close()
    server?.kill()
    await sleep(1000)
    // Only the temporary folder made above.
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
  }
}

// ---------- Comparing ----------

/** Runs in the page: the share of pixels that differ, those easy to see, and the largest difference in one channel. */
async function comparePair(one, two) {
  const read = async (source) => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, image.width, image.height)
  }
  const [a, b] = [await read(one), await read(two)]
  if (a.width !== b.width || a.height !== b.height) return { resized: `${a.width}×${a.height} to ${b.width}×${b.height}` }
  let changed = 0
  let visible = 0
  let most = 0
  for (let at = 0; at < a.data.length; at += 4) {
    const gap = Math.max(Math.abs(a.data[at] - b.data[at]), Math.abs(a.data[at + 1] - b.data[at + 1]), Math.abs(a.data[at + 2] - b.data[at + 2]))
    if (gap) changed++
    if (gap > 24) visible++
    if (gap > most) most = gap
  }
  const share = (count) => Math.round((count / (a.data.length / 4)) * 10000) / 100
  return { changed: share(changed), visible: share(visible), most }
}

async function compare(one = 'before', two = 'after') {
  const list = (label) => fs.readdirSync(path.join(OUT, label)).filter((file) => file.endsWith('.png'))
  const [first, second] = [list(one), list(two)]
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'crawlspace-theme-'))
  const chrome = await openChrome(folder)
  try {
    const source = (label, file) => `data:image/png;base64,${fs.readFileSync(path.join(OUT, label, file)).toString('base64')}`
    const rows = []
    for (const file of first.filter((name) => second.includes(name))) rows.push({ file, ...(await chrome.run(`(${comparePair})(${JSON.stringify(source(one, file))}, ${JSON.stringify(source(two, file))})`)) })
    rows.sort((a, b) => Number(!!b.resized) - Number(!!a.resized) || b.visible - a.visible || b.changed - a.changed)
    const words = (row) => (row.resized ? `size changed: ${row.resized}` : row.changed ? `${row.changed}% of pixels changed, ${row.visible}% easy to see, largest step ${row.most} of 255` : 'identical')
    fs.writeFileSync(
      path.join(OUT, 'report.html'),
      `<!doctype html><meta charset="utf-8"><title>Theme shots</title><style>body{font:14px sans-serif;background:#222;color:#eee}img{max-width:49%;vertical-align:top}</style><h1>${one} and ${two}</h1>${rows.map((row) => `<h2>${row.file.replace('.png', '')}</h2><p>${words(row)}</p><img src="${one}/${row.file}"> <img src="${two}/${row.file}">`).join('\n')}`,
    )
    const same = rows.filter((row) => !row.resized && !row.changed).length
    console.log(`${rows.length} compared, ${same} identical. Report: ${path.relative(ROOT, path.join(OUT, 'report.html'))}`)
    for (const row of rows.filter((entry) => entry.resized || entry.changed).slice(0, 30)) console.log(`  ${row.file}: ${words(row)}`)
    const alone = [...first.filter((name) => !second.includes(name)), ...second.filter((name) => !first.includes(name))]
    if (alone.length) console.log(`Only in one set: ${alone.join(', ')}`)
  } finally {
    await chrome.close()
    await sleep(500)
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
  }
}

const [command, ...rest] = process.argv.slice(2)
if (command === 'compare') await compare(...rest)
else if (/^[\w-]+$/.test(command ?? '')) await takeAll(command)
else {
  console.error('Usage: node tools/theme-shots.mjs <set name> | compare [set] [set]')
  process.exitCode = 1
}
