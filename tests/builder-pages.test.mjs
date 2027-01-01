import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'

const dir = mkdtempSync(join(tmpdir(), 'crawl-pages-'))
const outfile = join(dir, 'pages.mjs')
buildSync({
  stdin: { contents: "export * from './src/rules/builder-pages'\nexport { newBuilderDraft, buildCrawler } from './src/crawlspace-shared/shared/characterBuilder'\n", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent',
})
const { PAGES, pageIssue, customIssue, customRows, assignStat, cleanExtras, newBuilderDraft, buildCrawler } = await import(pathToFileURL(outfile).href)
rmSync(dir, { recursive: true, force: true })

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8')).CRAWLSPACE.Builder
const stages = ['childhood', 'adolescence', 'career', 'hobby']
const rows = [
  { id: 1, source: 'game', content_type: 'skill', name: 'Longsword', data: {} },
  { id: 2, source: 'game', content_type: 'weapon', name: 'Longsword', data: {} },
  ...stages.map((stage, index) => ({ id: 10 + index, source: 'game', content_type: `background_${stage}`, name: `Bg ${stage}`, data: { species: 'human', skills: [`S${index}a`, `S${index}b`, 'Shared'] } })),
]
const full = () => ({
  ...newBuilderDraft(), rollMessages: [], custom: {}, customOn: [], extras: [], noWeapon: false, name: 'Pat', crawlerNumber: '7', combat: 'Longsword',
  backgrounds: Object.fromEntries(stages.map((stage, index) => [stage, { name: `Bg ${stage}`, skills: [`S${index}a`, `S${index}b`] }])),
})
const issues = (draft) => PAGES.filter((page) => pageIssue(draft, rows, page.id)).map((page) => page.id)

test('a new draft needs a name, backgrounds and combat; the story and gear never need anything', () => {
  assert.deepEqual(issues({ ...full(), ...newBuilderDraft() }), ['crawler', ...stages, 'combat'])
  assert.deepEqual(issues(full()), [])
})

test('a skill picked for two stages is flagged on both', () => {
  const draft = full()
  draft.backgrounds.childhood.skills = ['S0a', 'Shared']
  draft.backgrounds.career.skills = ['S2a', 'Shared']
  assert.deepEqual(issues(draft), ['childhood', 'career'])
  assert.equal(pageIssue(draft, rows, 'career').key, 'Issue.Twice')
})

test('a custom background needs a new name and three different skills, then builds like any other', () => {
  const draft = full()
  draft.customOn = ['childhood']
  const key = (custom) => customIssue({ ...draft, custom: { childhood: custom } }, 'childhood', rows)?.key
  assert.equal(key(undefined), 'Issue.CustomName')
  assert.equal(key({ name: ' bg CHILDHOOD ', skills: ['a', 'b', 'c'] }), 'Issue.CustomTaken')
  assert.equal(key({ name: 'Bg career', skills: ['a', 'b', 'c'] }), undefined)
  assert.equal(key({ name: 'Spelunker', skills: ['a', 'b', ''] }), 'Issue.CustomSkills')
  assert.equal(key({ name: 'Spelunker', skills: ['a', 'b', 'A'] }), 'Issue.CustomSame')
  draft.custom.childhood = { name: 'Spelunker', skills: ['Caving', 'Ropes', 'Maps'] }
  draft.backgrounds.childhood = { name: 'Spelunker', skills: ['Caving', 'Maps'] }
  assert.deepEqual(issues(draft), [])
  const sheet = buildCrawler(draft, [...rows, ...customRows(draft)])
  assert.equal(sheet.background.childhood, 'Spelunker')
  assert.ok(sheet.skills.some((skill) => skill.name === 'Caving' && skill.unenhancedRank === '1'))
})

test('the combat weapon is always in the gear, unless it is left out', () => {
  const names = (options) => buildCrawler(full(), rows, options).inventory.map((item) => item.name)
  assert.deepEqual(names(), ['Longsword'])
  assert.deepEqual(names({ noWeapon: true }), [])
})

test('picking a stat number swaps it with the stat that had it', () => {
  assert.deepEqual(assignStat(['2', '3', '4', '5', '6'], 0, '6'), ['6', '3', '4', '5', '2'])
  assert.deepEqual(assignStat(['2', '3', '4', '5', '6'], 1, '3'), ['2', '3', '4', '5', '6'])
})

test('added items are cleaned up', () => {
  assert.deepEqual(cleanExtras([{ name: ' Rope ', quantity: '2.7' }, { name: '' }, { name: 'X', quantity: -4, uuid: 'Item.x' }, null]), [{ name: 'Rope', quantity: 2 }, { name: 'X', quantity: 1, uuid: 'Item.x' }])
  assert.deepEqual(cleanExtras('no'), [])
  assert.equal(cleanExtras(Array.from({ length: 80 }, () => ({ name: 'a' }))).length, 50)
})

test("every text the builder's window asks for exists", () => {
  const at = (key) => key.split('.').reduce((value, part) => value?.[part], lang)
  const source = ['src/apps/builder.ts', 'src/rules/builder-pages.ts', 'templates/apps/builder.hbs', 'templates/apps/builder-item.hbs'].map((path) => readFileSync(path, 'utf8')).join('\n')
  const keys = [...source.matchAll(/\bt\('([\w.]+)'/g), ...source.matchAll(/key: '(Issue\.\w+)'/g), ...source.matchAll(/CRAWLSPACE\.Builder\.([\w.]*\w)['"]/g)].map((match) => match[1])
  assert.ok(keys.length > 60)
  for (const key of keys) assert.equal(typeof at(key), 'string', key)
})
