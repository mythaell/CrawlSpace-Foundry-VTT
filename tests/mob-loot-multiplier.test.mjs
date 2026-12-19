import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lootMultiplier, mobDeathLoot } from '../src/rules/mob-loot.ts'

const fixedRandom = () => 0.5
test('1 leaves the rolled rewards as they are', () => {
  const plain = mobDeathLoot({ floor: 5, gold: null, rolled: false }, fixedRandom)
  assert.deepEqual(mobDeathLoot({ floor: 5, gold: null, rolled: false, multiplier: 1, multiplies: 'both' }, fixedRandom), plain)
})
test('the multiplier covers gold, junk or both, rounding down', () => {
  const plain = mobDeathLoot({ floor: 5, gold: null, rolled: false }, fixedRandom)
  const gold = mobDeathLoot({ floor: 5, gold: null, rolled: false, multiplier: 10, multiplies: 'gold' }, fixedRandom)
  assert.equal(gold.gold, plain.gold * 10)
  assert.equal(gold.junk, plain.junk)
  const junk = mobDeathLoot({ floor: 5, gold: null, rolled: false, multiplier: 2.5, multiplies: 'junk' }, fixedRandom)
  assert.equal(junk.gold, plain.gold)
  assert.equal(junk.junk, Math.floor(plain.junk * 2.5))
})
test('set gold is not multiplied; a bad multiplier counts as 1', () => {
  assert.equal(mobDeathLoot({ floor: 5, gold: 40, rolled: false, multiplier: 10, multiplies: 'both' }, fixedRandom).gold, 40)
  assert.deepEqual(lootMultiplier('', 'both'), { gold: 1, junk: 1 })
  assert.deepEqual(lootMultiplier(-3, 'gold'), { gold: 1, junk: 1 })
})
