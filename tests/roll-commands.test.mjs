import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { translateFormula, splitTracker, hasPrompts } from '../src/rules/dice-formula.ts'
import { rollPlain } from '../src/rules/dice-results.ts'
import { LINK_PATTERN, parseLink } from '../src/rules/inline-links.ts'
import { commandMatches, ROLL_COMMANDS, ROLL_COMMANDS_KEY, rollCommandKeys } from '../src/rules/roll-commands.ts'

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8'))
const text = (key) => key.split('.').reduce((value, part) => value?.[part], lang)
const examples = (id) => ROLL_COMMANDS.find((section) => section.id === id).rows.flatMap((row) => row.examples)

test('every roll command has its words, and none are left over', () => {
  const keys = rollCommandKeys()
  for (const key of keys) assert.equal(typeof text(key), 'string', key)
  assert.equal(new Set(keys).size, keys.length)
  const count = (node) => (typeof node === 'string' ? 1 : Object.values(node).reduce((sum, child) => sum + count(child), 0))
  assert.equal(count(text(ROLL_COMMANDS_KEY)), keys.length)
})

test('the dice examples roll', () => {
  for (const id of ['keep', 'again', 'count', 'dice']) for (const example of examples(id)) {
    if (example.includes('{') || example.includes('F')) continue
    assert.ok(Number.isFinite(rollPlain(example)), example)
  }
})

test('the prompt, tracker and link examples are read as such', () => {
  for (const example of examples('ask')) assert.ok(hasPrompts(example), example)
  for (const example of examples('tracker')) assert.ok(splitTracker(example.replace('/r ', '')).tracker, example)
  for (const example of examples('links')) {
    const [match] = [...example.matchAll(LINK_PATTERN)]
    assert.ok(match && parseLink(match[1], match[2]), example)
  }
  assert.equal(translateFormula('3d6!>4'), '3d6x>=4')
})

test('searching commands needs every word', () => {
  assert.ok(commandMatches('drop LOW', 'Keep and drop', '4d6dl1 the lowest'))
  assert.ok(!commandMatches('drop fate', 'Keep and drop', '4d6dl1'))
  assert.ok(commandMatches('', 'anything'))
})
