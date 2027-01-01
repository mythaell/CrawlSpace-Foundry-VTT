import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'

const dir = mkdtempSync(join(tmpdir(), 'crawl-edit-'))
const outfile = join(dir, 'edit.mjs')
buildSync({ stdin: { contents: "export * from './src/rules/builder-edit'\n", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' })
const { readCrawler, planChanges, pointsLeft, editIssue, linkNames, freshDraft } = await import(pathToFileURL(outfile).href)
rmSync(dir, { recursive: true, force: true })

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8')).CRAWLSPACE.Builder
const stages = ['childhood', 'adolescence', 'career', 'hobby']
const rows = [
  ...stages.flatMap((stage, index) => [
    { id: 10 + index, source: 'game', content_type: `background_${stage}`, name: `Bg ${stage}`, data: { species: 'human', skills: [`S${index}a`, `S${index}b`, `S${index}c`] } },
    { id: 20 + index, source: 'game', content_type: `background_${stage}`, name: `Beast ${stage}`, data: { species: 'animal', skills: [`B${index}a`, `B${index}b`, `B${index}c`] } },
  ]),
  { id: 30, source: 'game', content_type: 'background_career', name: 'Cook', data: { species: 'human', skills: ['Cooking', 'S2a', 'Knives'] } },
]
const combats = [
  { name: 'Hatchet', skill: 'Axes', kind: 'weapon' },
  { name: 'Longsword', skill: 'Longsword', kind: 'weapon' },
  { name: 'Pugilism', skill: 'Pugilism', effect: 'Iron Punch', kind: 'unarmed' },
  { name: 'Dirt Clod', skill: 'Dirt Clod', kind: 'spell' },
]
const combat = (name) => combats.find((entry) => entry.name === name)
const skill = (name, rank, more = {}) => ({ type: 'skill', name, rank, ...more })
const crawler = (more = {}) => ({
  name: 'Pat', number: '7', race: 'Human', size: '4', floor: 1, stats: ['2', '3', '4', '5', '6'], level: 1, allocated: 1, banked: 0, points: null, potions: [0, 0, 0, 0, 0],
  backgrounds: Object.fromEntries(stages.map((stage) => [stage, { name: `Bg ${stage}`, skills: [] }])),
  skills: [skill('Unarmed Combat', 3), skill('Longsword', 4), skill('S0a', 1), skill('S0b', 1), skill('S1a', 1), skill('S1c', 2), skill('S2a', 3), skill('S2b', 5), skill('S3a', 2), skill('S3b', 2)],
  weapons: [{ name: 'Longsword', skill: 'Longsword' }], hotlist: [], story: { pastTrauma: '', looseEnds: '', regrets: '' }, ...more,
})
const read = (more) => readCrawler(crawler(more), rows, combats)
const copy = (value) => JSON.parse(JSON.stringify(value))
const plan = (before, after, sheet = crawler()) => {
  const side = (draft) => ({ draft, combat: combat(draft.combat), weapon: combat(draft.combat)?.kind === 'weapon' ? { name: draft.combat } : null })
  return planChanges(side(before), side(after), sheet)
}

test('a crawler that never used the builder has its choices read from the sheet', () => {
  const draft = read()
  assert.equal(draft.species, 'human')
  assert.deepEqual(draft.backgrounds.adolescence, { name: 'Bg adolescence', skills: ['S1a', 'S1c'] })
  assert.equal(draft.combat, 'Longsword')
  assert.equal(draft.noWeapon, false)
  assert.deepEqual([draft.statMode, draft.stats, draft.sheetStats], ['array', ['2', '3', '4', '5', '6'], undefined])
  // Nothing about it is a change.
  assert.deepEqual(plan(draft, copy(draft)), { pages: [], skills: [], stats: [], gear: [] })
})

test('what the sheet cannot tell is left blank and never blocks a save', () => {
  const draft = read({ skills: [], weapons: [], stats: ['9', '3', '4', '5', '6'], backgrounds: Object.fromEntries(stages.map((stage) => [stage, { name: '', skills: [] }])) })
  assert.equal(draft.combat, '')
  assert.deepEqual(draft.sheetStats, ['9', '3', '4', '5', '6'])
  const after = { ...copy(draft), name: 'Sam' }
  for (const page of ['crawler', ...stages, 'combat', 'stats']) assert.equal(editIssue(draft, after, rows, undefined, page), null)
  // Filling one in names what the crawler has: a skill it holds at a higher rank keeps it.
  after.backgrounds.career = { name: 'Bg career', skills: ['S2a', 'S2b'] }
  assert.deepEqual(plan(draft, after, crawler({ skills: [skill('S2a', 5), skill('S2b', 1)] })).skills.map(({ name, from, to }) => [name, from, to]), [['S2b', 1, 3]])
})

test('three owned skills of one background: the ones marked as its own, then those at its rank, are the picks', () => {
  const extra = (list) => read({ skills: [...crawler().skills.filter((entry) => !entry.name.startsWith('S2')), ...list] }).backgrounds.career.skills
  assert.deepEqual(extra([skill('S2a', 1), skill('S2b', 3), skill('S2c', 3)]), ['S2b', 'S2c'])
  assert.deepEqual(extra([skill('S2a', 4), skill('S2b', 3), skill('S2c', 3, { stage: 'career' })]), ['S2a', 'S2c'])
})

test('animals, hand-to-hand and spells are recognised', () => {
  const beast = read({ race: 'Cat', size: '2', backgrounds: Object.fromEntries(stages.map((stage) => [stage, { name: `Beast ${stage}`, skills: [] }])), skills: [skill('Slice Attack', 3), skill('Pugilism', 3), skill('Iron Punch', 3), skill('Longsword', 3)], weapons: [] })
  assert.deepEqual([beast.species, beast.animal, beast.size, beast.combat, beast.noWeapon], ['animal', 'Cat', '2', 'Pugilism', true])
  assert.equal(read({ weapons: [], hotlist: ['Dirt Clod'], skills: [{ type: 'spell', name: 'Dirt Clod', rank: 3 }, skill('Longsword', 3)] }).combat, 'Dirt Clod')
})

test('a background this game has no entry for is kept with the skills on its item', () => {
  const draft = read({ backgrounds: { ...crawler().backgrounds, hobby: { name: 'Falconer', skills: ['S3a', 'S3b', 'Birds'] } } })
  assert.deepEqual(draft.customOn, ['hobby'])
  assert.deepEqual(draft.custom.hobby, { name: 'Falconer', skills: ['S3a', 'S3b', 'Birds'] })
  assert.deepEqual(draft.backgrounds.hobby.skills, ['S3a', 'S3b'])
})

test('a crawler made with the builder opens as it was built, with what the sheet changed since', () => {
  const saved = { ...freshDraft(), name: 'Old', crawlerNumber: '1', combat: 'Hatchet', clothing: 'Robe', extras: [{ name: 'Rope', quantity: 2 }], stats: ['6', '5', '4', '3', '2'], backgrounds: Object.fromEntries(stages.map((stage, index) => [stage, { name: `Bg ${stage}`, skills: [`S${index}b`, `S${index}c`] }])) }
  const draft = read({ saved, stats: ['12', '5', '4', '3', '2'], floor: 4 })
  assert.deepEqual([draft.name, draft.crawlerNumber, draft.combat, draft.clothing, draft.extras.length], ['Pat', '7', 'Hatchet', 'Robe', 1])
  assert.deepEqual(draft.backgrounds.hobby.skills, ['S3b', 'S3c'])
  assert.deepEqual([draft.stats, draft.sheetStats], [['6', '5', '4', '3', '2'], undefined])
  const changed = read({ saved, backgrounds: { ...crawler().backgrounds, career: { name: 'Cook', skills: [] } }, skills: [skill('Cooking', 3), skill('S2a', 3)] })
  assert.deepEqual(changed.backgrounds.career, { name: 'Cook', skills: ['Cooking', 'S2a'] })
})

test('stat points: placed, moved, banked, and found again', () => {
  const saved = { ...freshDraft(), stats: ['6', '5', '4', '3', '2'] }
  // Six points placed before they were kept track of account for the whole difference.
  const sheet = crawler({ saved, floor: 4, level: 4, allocated: 3, stats: ['10', '7', '4', '3', '2'] })
  const before = readCrawler(sheet, rows, combats)
  assert.deepEqual([before.points, before.other], [['4', '2', '0', '0', '0'], ['0', '0', '0', '0', '0']])
  assert.deepEqual(pointsLeft(before, before, sheet), { waiting: 3, unknown: 0, left: 3 })
  const after = { ...copy(before), points: ['3', '2', '0', '0', '2'] }
  assert.equal(pointsLeft(before, after, sheet).left, 2)
  assert.deepEqual(plan(before, after, sheet).stats, [{ index: 0, from: 10, to: 9 }, { index: 4, from: 2, to: 4 }])
  assert.equal(editIssue(before, { ...after, points: ['9', '9', '0', '0', '0'] }, rows, undefined, 'points', -9).key, 'Issue.TooManyPoints')
  assert.equal(editIssue(before, { ...after, points: ['-1', '9', '0', '0', '0'] }, rows, undefined, 'points', 1).key, 'Issue.WholePoints')
  // Potions and scores typed on the sheet are told apart from points.
  const mixed = readCrawler({ ...sheet, points: [4, 2, 0, 0, 0], potions: [0, 0, 1, 0, 0], stats: ['10', '7', '5', '3', '9'] }, rows, combats)
  assert.deepEqual(mixed.other, ['0', '0', '0', '0', '7'])
})

test('points placed before they were kept track of can be sorted out without changing the sheet', () => {
  const sheet = crawler({ floor: 4, level: 3, allocated: 3, stats: ['9', '3', '4', '5', '6'] })
  const before = readCrawler(sheet, rows, combats)
  assert.deepEqual([before.sheetStats, before.points], [['9', '3', '4', '5', '6'], ['0', '0', '0', '0', '0']])
  assert.equal(pointsLeft(before, before, sheet).unknown, 6)
  const after = { ...copy(before), sheetStats: ['3', '3', '4', '5', '6'], points: ['6', '0', '0', '0', '0'] }
  assert.equal(pointsLeft(before, after, sheet).left, 0)
  assert.deepEqual(plan(before, after, sheet).stats, [])
  // Points can't come from nowhere.
  assert.equal(pointsLeft(before, { ...copy(before), points: ['1', '0', '0', '0', '0'] }, sheet).left, -1)
})

test('changing a background moves only the ranks it gave; ranks earned in play stay', () => {
  const before = read()
  const after = copy(before)
  after.backgrounds.career = { name: 'Cook', skills: ['Cooking', 'S2a'] }
  const lines = ({ skills }) => skills.map(({ name, from, to }) => [name, from, to])
  assert.deepEqual(lines(plan(before, after)), [['S2b', 5, 2], ['Cooking', null, 3]])
  // And back again: exactly what it was.
  const now = crawler({ skills: [...crawler().skills.filter((entry) => entry.name !== 'S2b'), skill('S2b', 2), skill('Cooking', 3)] })
  assert.deepEqual(lines(plan(after, before, now)), [['Cooking', 3, null], ['S2b', 2, 5]])
  // A race still giving ranks in it keeps the skill, at none of its own.
  const given = crawler({ skills: [skill('Cooking', 3, { granted: true })] })
  assert.deepEqual(lines(plan(after, before, given)).find(([name]) => name === 'Cooking'), ['Cooking', 3, 0])
})

test('stats change by the difference, and a new combat choice swaps its skills and items', () => {
  const before = { ...read(), sheetStats: undefined }
  const after = { ...copy(before), stats: ['3', '2', '4', '5', '6'], combat: 'Pugilism' }
  const result = plan(before, after, crawler({ stats: ['10', '3', '4', '5', '6'] }))
  assert.deepEqual(result.stats, [{ index: 0, from: 10, to: 11 }, { index: 1, from: 3, to: 2 }])
  assert.deepEqual(result.skills.map(({ name, to }) => [name, to]), [['Longsword', 1], ['Pugilism', 3], ['Iron Punch', 3]])
  assert.deepEqual(result.gear.map(({ add, name }) => [add, name]), [[false, 'Longsword'], [true, 'Bronze Weapon Box']])
  assert.deepEqual(result.pages, ['combat', 'stats'])
})

test('only changed pages are checked, and the messages are all there', () => {
  const before = read({ stats: ['9', '3', '4', '5', '6'] })
  const issue = (change, page) => { const after = { ...copy(before), ...change }; return editIssue(before, after, rows, combat(after.combat), page) }
  assert.equal(issue({ name: ' ' }, 'crawler').key, 'Issue.Name')
  assert.equal(issue({ combat: 'Dirt Clod' }, 'stats').key, 'Issue.SpellInt')
  assert.equal(issue({ sheetStats: ['9', '3.5', '4', '5', '6'] }, 'stats').key, 'Issue.WholeStats')
  assert.equal(issue({ backgrounds: { ...before.backgrounds, career: { name: 'Bg career', skills: ['S2a'] } } }, 'career').key, 'Issue.TwoSkills')
  for (const key of ['WholeStats', 'SpellInt']) assert.ok(lang.Issue[key])
})

test('skills and spells named in a benefit become links', () => {
  const names = new Map([['Rapier', 'a'], ['Climb', 'b'], ['Iron Punch', 'c'], ['Punch', 'd'], ['Stealth', 'e']])
  const linked = (text) => [...linkNames(text, names).matchAll(/data-uuid="(\w)"/g)].map((match) => match[1]).join('')
  assert.equal(linked('Rapier or Longsword Skill can be raised to Rank 20'), 'a')
  assert.equal(linked('Climb most walls'), '')
  assert.equal(linked('Climb Skill gets +1. Use Iron Punch with stealth, or Stealth.'), 'bce')
  assert.equal(linkNames('<b>5 & up', names), '&#60;b&#62;5 &#38; up')
})
