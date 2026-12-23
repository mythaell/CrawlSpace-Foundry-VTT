import { test } from 'node:test'
import assert from 'node:assert/strict'
import { consumableNames, manaRestorePoints, manaRestoreText, restoredMana } from '../src/rules/mana-restore.ts'
import { actorLevel, compareLevels, nextActorSort } from '../src/rules/actor-sort.ts'

test('mana restored reads percentages, points and Full, and leaves dice to be rolled', () => {
  assert.equal(manaRestorePoints('100%', 21), 21)
  assert.equal(manaRestorePoints('50%', 21), 10)
  assert.equal(manaRestorePoints('10', 21), 10)
  assert.equal(manaRestorePoints('10 mana', 21), 10)
  assert.equal(manaRestorePoints('Full', 21), 21)
  assert.equal(manaRestorePoints('', 21), 0)
  assert.equal(manaRestorePoints('2d6', 21), null)
})

test('a Mana Potion with no amount fills mana; other names stay blank', () => {
  assert.equal(manaRestoreText('Mana Potions', ''), '100%')
  assert.equal(manaRestoreText('Mana Potion (Full restore)', ''), '100%')
  assert.equal(manaRestoreText('Standard Mana Potion', ''), '100%')
  assert.equal(manaRestoreText('Mana Potion', '5'), '5')
  assert.equal(manaRestoreText('Good Mana Refill Potion', ''), '')
})

test('restoring stops at max and never lowers mana above it', () => {
  assert.equal(restoredMana(3, 20, 50), 20)
  assert.equal(restoredMana(3, 20, 10), 13)
  assert.equal(restoredMana(25, 20, 10), 25)
})

test('a loot item is matched to a consumable by name, singular and without its note', () => {
  assert.deepEqual(consumableNames('Mana Potions'), ['mana potions', 'mana potion'])
  assert.deepEqual(consumableNames('Healing Potions (weak)'), ['healing potions (weak)', 'healing potions', 'healing potion (weak)', 'healing potion'])
  assert.deepEqual(consumableNames('Rope'), ['rope'])
  assert.deepEqual(consumableNames('Standard Mana Potion'), ['standard mana potion', 'mana potion'])
  assert.ok(!consumableNames('Gold Standard Healing Potion').includes('healing potion'))
})

test('actors sort by level, lowest first, those without one last', () => {
  const mob = (name, level) => ({ name, system: { level } })
  const list = [mob('Zed', 1), mob('Shopkeeper'), mob('Bee', 10), mob('Ant', 10), { name: 'Crawler', system: { details: { level: 3 } } }]
  assert.deepEqual(list.sort(compareLevels).map((actor) => actor.name), ['Zed', 'Crawler', 'Ant', 'Bee', 'Shopkeeper'])
  assert.equal(actorLevel(mob('x', 0)), 0)
  assert.equal(actorLevel(null), null)
})

test('the sort button goes name, manual, level; players have no level', () => {
  assert.deepEqual(['name', 'manual', 'level'].map((mode) => nextActorSort(mode, true)), ['manual', 'level', 'name'])
  assert.equal(nextActorSort('manual', false), 'name')
})
