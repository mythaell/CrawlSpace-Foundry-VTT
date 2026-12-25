import test from 'node:test'
import assert from 'node:assert/strict'
import { addToOwnStat, ownStat } from '../src/rules/base-stats.ts'

test('a base stat box saves only the actor\'s own points', () => {
  assert.equal(ownStat(12, 12, 10), 10) // untouched: 10 of its own + 2 from the race
  assert.equal(ownStat(13, 12, 10), 11)
  assert.equal(ownStat(1, 12, 10), 0)
  assert.equal(ownStat(7, 5, 5), 7) // no rules
  assert.equal(ownStat(8, 4, 6), 10) // a rule that lowers the base
})

test('blank scores stay blank', () => {
  assert.equal(ownStat(null, 12, 10), null)
  assert.equal(ownStat(2, 2, null), null) // blank with a +2 rule, untouched
  assert.equal(ownStat(null, null, null), null)
  assert.equal(ownStat(6, null, null), 6)
})

test('stat points and potions add to the saved score, not the one with rules in it', () => {
  const actor = { system: { attributes: { str: { value: 12 } } }, _source: { system: { attributes: { str: { value: 10 }, int: { value: null } } } } }
  assert.equal(addToOwnStat(actor, 'str', 3), 13)
  assert.equal(addToOwnStat(actor, 'int', 1), 1)
})
