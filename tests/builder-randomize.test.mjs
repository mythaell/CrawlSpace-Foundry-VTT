import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'

// The shared builder uses extensionless imports, so bundle it (with the homebrew seeds as a catalog) for Node.
const dir = mkdtempSync(join(tmpdir(), 'crawl-randomize-'))
const outfile = join(dir, 'builder.mjs')
buildSync({
  stdin: { contents: "export * from './characterBuilder'\nexport { builderSeeds } from './characterBuilderCatalog'\n", resolveDir: join(process.cwd(), 'src/crawlspace-shared/shared'), loader: 'ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile,
  logLevel: 'silent',
})
const { randomBuilderDraft, validateBuilderStep, buildCrawler, builderCombatOptions, newBuilderDraft, builderSeeds } = await import(pathToFileURL(outfile).href)
rmSync(dir, { recursive: true, force: true })

const rows = builderSeeds.map((seed, index) => ({ id: index + 1, source: 'homebrew', ...seed }))
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296
}
const valid = (draft, entries) => [0, 1, 2].map((step) => validateBuilderStep(draft, entries, step)).find(Boolean) ?? ''

test('the homebrew catalog offers both spell and non-spell starts', () => {
  const kinds = new Set(builderCombatOptions(rows).map((item) => item.kind))
  assert.ok(kinds.has('spell') && kinds.has('weapon'))
})

test('many seeded random crawlers all validate and build; every spell start has INT 4+', () => {
  let spells = 0
  for (let seed = 1; seed <= 400; seed++) {
    const draft = randomBuilderDraft(rows, newBuilderDraft(), { random: seeded(seed) })
    assert.equal(valid(draft, rows), '', `seed ${seed}`)
    buildCrawler(draft, rows)
    const combat = builderCombatOptions(rows).find((item) => item.name === draft.combat)
    if (combat.kind === 'spell') {
      spells++
      assert.ok(Number(draft.stats[1]) >= 4, `seed ${seed}: INT ${draft.stats[1]}`)
    }
    assert.equal(draft.statMode, 'array')
    assert.deepEqual([...draft.stats].sort(), ['2', '3', '4', '5', '6'])
    assert.ok(draft.story.pastTrauma && draft.story.looseEnds && draft.story.regrets)
  }
  assert.ok(spells > 0, 'some runs start with a spell')
})

test('animal crawlers validate too', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const draft = randomBuilderDraft(rows, { ...newBuilderDraft(), species: 'animal' }, { random: seeded(seed) })
    assert.equal(valid(draft, rows), '', `seed ${seed}`)
    assert.ok(['2', '3', '4'].includes(draft.size))
    assert.ok(draft.animal)
  }
})

test('typed name and number stay; a complete roll with INT below 4 never gets a spell', () => {
  const base = { ...newBuilderDraft(), name: 'Pat', crawlerNumber: '1234567', statMode: 'roll', stats: ['6', '3', '5', '2', '4'], rolledStats: ['6', '3', '5', '2', '4'] }
  for (let seed = 1; seed <= 100; seed++) {
    const draft = randomBuilderDraft(rows, base, { random: seeded(seed) })
    assert.equal(draft.name, 'Pat')
    assert.equal(draft.crawlerNumber, '1234567')
    assert.equal(draft.statMode, 'roll')
    assert.deepEqual(draft.stats, base.stats)
    assert.notEqual(builderCombatOptions(rows).find((item) => item.name === draft.combat).kind, 'spell')
    assert.equal(valid(draft, rows), '')
  }
})

test('an incomplete roll falls back to the standard array', () => {
  const base = { ...newBuilderDraft(), statMode: 'roll', stats: ['6', '', '', '', ''], rolledStats: ['6', '', '', '', ''] }
  const draft = randomBuilderDraft(rows, base, { random: seeded(7) })
  assert.equal(draft.statMode, 'array')
  assert.equal(valid(draft, rows), '')
})

test('a catalog without backgrounds throws instead of returning an invalid draft', () => {
  assert.throws(() => randomBuilderDraft(rows.filter((row) => !row.content_type.startsWith('background_')), newBuilderDraft(), { random: seeded(1) }))
})
