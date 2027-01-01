import test from 'node:test'
import assert from 'node:assert/strict'
import { crawlType, evadeCheckBonus, isMobCrawler, playsAsCrawler, rescaledLoss, slotThresholds } from '../src/rules/mob-crawler.ts'
import { missingKit } from '../src/rules/starting-kit.ts'

test('who plays by crawlers\' rules', () => {
  const mobCrawler = { type: 'mob', system: { crawler: true } }
  assert.ok(isMobCrawler(mobCrawler) && playsAsCrawler(mobCrawler))
  assert.ok(playsAsCrawler({ type: 'crawler', system: {} }) && !isMobCrawler({ type: 'crawler', system: {} }))
  assert.ok(!playsAsCrawler({ type: 'mob', system: { crawler: false } }))
  // Raised as a minion, it fights as one.
  assert.ok(!playsAsCrawler({ type: 'mob', system: { crawler: true, minion: { temporary: true } } }))
  assert.equal(crawlType({ type: 'companion', system: {} }), 'companion')
  assert.equal(crawlType(null), 'mob')
})

test('a Health Bar keeps its share when it changes length', () => {
  assert.equal(rescaledLoss(0, 4, 10), 0)
  assert.equal(rescaledLoss(2, 4, 10), 5)
  assert.equal(rescaledLoss(1, 3, 10), 3)
  assert.equal(rescaledLoss(4, 4, 10), 10)
  assert.equal(rescaledLoss(5, 10, 3), 1)
  assert.equal(rescaledLoss(5, 0, 10), 0)
})

test('Evade is the check bonus behind its Difficulty', () => {
  assert.equal(evadeCheckBonus(16, 2), 4)
  assert.equal(evadeCheckBonus(10, 3), -3)
})

test('slots hold their size plus their own bonus, first to go first', () => {
  assert.deepEqual(slotThresholds(3, 4, { 3: 2 }), [6, 4, 4])
  assert.deepEqual(slotThresholds(0, 4), [])
})

test('only the starting skills it lacks', () => {
  const names = (items) => missingKit(items).map((entry) => entry.name)
  assert.deepEqual(names([]), ['Unarmed Combat', 'Heal'])
  assert.deepEqual(names([{ type: 'spell', name: 'heal' }]), ['Unarmed Combat'])
  assert.deepEqual(names([{ type: 'skill', name: 'Pugilism', system: { isUnarmed: true } }]), ['Heal'])
  assert.deepEqual(names([{ type: 'skill', name: 'Unarmed' }, { type: 'spell', name: 'Heal' }]), [])
})
