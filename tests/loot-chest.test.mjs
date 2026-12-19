import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chestItemTakeable, chestItemVisible, chestLeaves } from '../src/rules/loot-chest.ts'

const jesse = 'Actor.jesse'
const carl = 'Actor.carl'
test('items are for everyone unless they name crawlers', () => {
  assert.ok(chestItemVisible({}, jesse))
  assert.ok(chestItemVisible({ visibleTo: [jesse] }, jesse))
  assert.ok(!chestItemVisible({ visibleTo: [jesse] }, carl))
  assert.ok(chestItemVisible({ visibleTo: [jesse] }, carl, true))
})
test('a locked chest or locked item can not be taken (except by the GM)', () => {
  assert.ok(chestItemTakeable({}, jesse, false))
  assert.ok(!chestItemTakeable({}, jesse, true))
  assert.ok(!chestItemTakeable({ locked: true }, jesse, false))
  assert.ok(!chestItemTakeable({ visibleTo: [carl] }, jesse, false))
  assert.ok(chestItemTakeable({ locked: true }, jesse, true, true))
})
test('a persistent item stays', () => {
  assert.equal(chestLeaves({ persistent: true }, 3), 0)
  assert.equal(chestLeaves({}, 3), 3)
})
