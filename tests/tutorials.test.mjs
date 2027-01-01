import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chapterSeconds, chapterStart, cleanProgress, clip, finishedLast, flatSteps, isFinished, maskPath, matchesSearch, placeCard, tutorialKeys, union, visibleTutorials } from '../src/rules/tutorials.ts'
import { CRAWLER_SHEET_STEPS as SHEET } from '../src/tutorials/crawler-sheet-steps.ts'
import { PLAYER_STEPS } from '../src/tutorials/player-steps.ts'
import { CREATE_STEPS } from '../src/tutorials/create-steps.ts'
import { GM_STEPS } from '../src/tutorials/gm-steps.ts'

const ALL = [SHEET, ...PLAYER_STEPS, ...CREATE_STEPS, ...GM_STEPS]

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8'))
const text = (key) => key.split('.').reduce((value, part) => value?.[part], lang)

const DEMO = { id: 'demo', group: 'player', icon: '', key: 'X', chapters: [{ id: 'a', steps: [{ id: '1' }, { id: '2' }] }, { id: 'b', steps: [{ id: '3' }] }] }

test('no two tutorials share an id, and no two steps of a chapter do', () => {
  assert.equal(new Set(ALL.map((tutorial) => tutorial.id)).size, ALL.length)
  for (const tutorial of ALL) for (const chapter of tutorial.chapters) assert.equal(new Set(chapter.steps.map((step) => step.id)).size, chapter.steps.length, `${tutorial.id} ${chapter.id}`)
})

for (const tutorial of ALL) test(`every step of ${tutorial.id} has its words, and none are left over`, () => {
  const keys = tutorialKeys(tutorial)
  for (const key of keys) assert.equal(typeof text(key), 'string', key)
  assert.equal(new Set(keys).size, keys.length)
  const count = (node) => (typeof node === 'string' ? 1 : Object.values(node).reduce((sum, child) => sum + count(child), 0))
  assert.equal(count(text(tutorial.key)), keys.length)
})

test('each chapter takes no more than a minute and a half', () => {
  for (const tutorial of ALL) for (const chapter of tutorial.chapters) assert.ok(chapterSeconds(tutorial, chapter, text) <= 90, `${tutorial.id} ${chapter.id}: ${chapterSeconds(tutorial, chapter, text)}s`)
})

test('the crawler sheet tutorial visits every tab of the sheet', () => {
  const source = readFileSync(new URL('../src/sheets/actor-sheets.ts', import.meta.url), 'utf8')
  const tabs = source.match(/tabs: \[('character'[^\]]+)\]/)[1].match(/\w+/g)
  const visited = new Set(flatSteps(SHEET).map(({ step }) => step.tab).filter(Boolean))
  assert.deepEqual([...visited], tabs)
})

test('chapters start at their first step', () => {
  assert.equal(chapterStart(DEMO, 'b'), 2)
  assert.equal(chapterStart(DEMO, 'gone'), 0)
  assert.equal(chapterStart(DEMO), 0)
})

test('progress keeps only chapters that still exist', () => {
  assert.deepEqual(cleanProgress({ demo: { done: ['b', 'old'], at: 'old' } }, DEMO), { done: ['b'], at: null })
  assert.deepEqual(cleanProgress(null, DEMO), { done: [], at: null })
  assert.equal(isFinished({ done: ['a', 'b'], at: null }, DEMO), true)
  assert.equal(isFinished({ done: ['a'], at: 'b' }, DEMO), false)
})

test('finished tutorials go last in the same order, and a card with nothing to play is never finished', () => {
  assert.equal(isFinished({ done: [], at: null }, { ...DEMO, chapters: [], open: () => null }), false)
  const list = ['1', '2', '3', '4', '5'].map((id) => ({ ...DEMO, id }))
  assert.deepEqual(finishedLast(list, (entry) => ['1', '4'].includes(entry.id)).map((entry) => entry.id), ['2', '3', '5', '1', '4'])
})

test('players do not see GM tutorials', () => {
  const list = [DEMO, { ...DEMO, id: 'gm', group: 'gm' }, { ...DEMO, id: 'mod', group: 'some-module', gmOnly: true }]
  assert.deepEqual(visibleTutorials(list, false).map((entry) => entry.id), ['demo'])
  assert.equal(visibleTutorials(list, true).length, 3)
})

test('a player sees a tutorial about making something only with that permission, and a GM always does', () => {
  const list = [DEMO, { ...DEMO, id: 'item', group: 'create', needs: 'ITEM_CREATE' }, { ...DEMO, id: 'actor', group: 'create', needs: 'ACTOR_CREATE' }]
  const ids = (isGM, can) => visibleTutorials(list, isGM, can).map((entry) => entry.id)
  assert.deepEqual(ids(false), ['demo'])
  assert.deepEqual(ids(false, (permission) => permission === 'ITEM_CREATE'), ['demo', 'item'])
  assert.deepEqual(ids(true, () => false), ['demo', 'item', 'actor'])
  for (const tutorial of CREATE_STEPS) assert.ok(tutorial.needs, tutorial.id)
})

test('search looks at titles, summaries and chapters', () => {
  assert.equal(matchesSearch(SHEET, 'spells', text), true)
  assert.equal(matchesSearch(SHEET, 'crawler INVENTORY', text), true)
  assert.equal(matchesSearch(SHEET, 'neighborhood', text), false)
  assert.equal(matchesSearch(SHEET, '  ', text), true)
})

test('rectangles meet, join and leave a hole', () => {
  assert.deepEqual(clip({ left: 0, top: 0, width: 10, height: 10 }, { left: 5, top: 5, width: 10, height: 10 }), { left: 5, top: 5, width: 5, height: 5 })
  assert.equal(clip({ left: 0, top: 0, width: 5, height: 5 }, { left: 5, top: 0, width: 5, height: 5 }), null)
  assert.deepEqual(union([{ left: 0, top: 0, width: 5, height: 5 }, { left: 10, top: 10, width: 5, height: 5 }]), { left: 0, top: 0, width: 15, height: 15 })
  assert.equal(union([]), null)
  const area = { left: 0, top: 0, width: 100, height: 100 }
  assert.equal(maskPath(area, null).match(/M/g).length, 1)
  assert.equal(maskPath(area, { left: 10, top: 10, width: 20, height: 20 }).match(/M/g).length, 2)
})

test('the card stays on screen and off the highlighted part', () => {
  const size = { width: 340, height: 240 }
  const lit = { left: 400, top: 100, width: 1120, height: 720 }
  for (const view of [{ width: 1920, height: 1080 }, { width: 1536, height: 864 }]) {
    for (const target of [{ left: 420, top: 140, width: 180, height: 60 }, { left: 700, top: 300, width: 780, height: 90 }, { left: 1450, top: 5, width: 40, height: 40 }]) {
      const spot = { ...size, ...placeCard(size, view, target, lit) }
      assert.equal(clip(spot, target), null)
      assert.ok(spot.left >= 0 && spot.top >= 0 && spot.left + size.width <= view.width && spot.top + size.height <= view.height)
    }
  }
  // A laptop screen, with no room beside the window: over the window, but still clear of the highlighted part.
  const row = { left: 346, top: 259, width: 878, height: 41 }
  assert.equal(clip({ ...size, ...placeCard(size, { width: 1366, height: 768 }, row, { left: 123, top: 24, width: 1120, height: 720 }) }, row), null)
  // Room beside the window: the card leaves all of it in view.
  const spot = { ...size, ...placeCard(size, { width: 1920, height: 1080 }, { left: 700, top: 300, width: 780, height: 90 }, lit) }
  assert.equal(clip(spot, lit), null)
  // Nothing highlighted: the middle of the screen.
  assert.deepEqual(placeCard(size, { width: 1000, height: 800 }, null, null), { left: 330, top: 280 })
})
