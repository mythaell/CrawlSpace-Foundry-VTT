import test from 'node:test'
import assert from 'node:assert/strict'
import { addToOwnStat, ownStat, statScores } from '../src/rules/base-stats.ts'

test('a base stat box saves only the actor\'s own points', () => {
  assert.equal(ownStat(12, 12, 10), 10) // untouched: 10 of its own + 2 from the race
  assert.equal(ownStat(13, 12, 10), 11)
  assert.equal(ownStat(1, 12, 10), 0)
  assert.equal(ownStat(7, 5, 5), 7) // no rules
  assert.equal(ownStat(8, 4, 6), 10) // a rule that lowers the base
})

test('a factor covers the unenhanced score and gear alike', () => {
  // A Lajabless with 10 STR: halved by day, +5 then doubled by night, without and with a +2 STR belt.
  assert.deepEqual(statScores(10, 0, 0.5), { value: 5, total: 5 })
  assert.deepEqual(statScores(10, 2, 0.5), { value: 5, total: 6 })
  assert.deepEqual(statScores(15, 0, 2), { value: 30, total: 30 })
  assert.deepEqual(statScores(15, 2, 2), { value: 30, total: 34 })
  assert.deepEqual(statScores(5, 0, 0.5), { value: 2, total: 2 })
  assert.deepEqual(statScores(null, 3, 2), { value: null, total: null })
})

test('a score typed over a halved or doubled one saves the points behind it', () => {
  const night = { base: 15, factor: 2 }
  assert.equal(ownStat(30, 30, 10, night), 10) // untouched
  assert.equal(ownStat(36, 30, 10, night), 13) // (13 + 5) x 2
  assert.equal(ownStat(6, 5, 10, { base: 10, factor: 0.5 }), 12)
  assert.equal(ownStat(7, 7, 15, { base: 15, factor: 0.5 }), 15) // untouched, rounded down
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
