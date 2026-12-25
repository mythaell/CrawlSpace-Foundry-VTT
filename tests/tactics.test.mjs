import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanDisciplines, isTactics, playFormula, tacticsAdvantage, tacticsAllDisciplines, tacticsBetterPlays, tacticsBonus, tacticsChanges } from '../src/rules/tactics.ts'

test('the bonus is +1 on a Success and +1 more for each higher degree', () => {
  assert.deepEqual(['Hit', 'Amazing hit', 'Critical hit'].map(tacticsBonus), [1, 2, 3])
  for (const outcome of ['Miss', 'Major miss', 'Crit miss', null, undefined]) assert.equal(tacticsBonus(outcome), 0)
})

test('the skill is found by name only', () => {
  assert.equal(isTactics(' tactics '), true)
  assert.equal(isTactics('Pack Tactics'), false)
})

test('upgrades open at Ranks 5, 10 and 15', () => {
  assert.deepEqual([4, 5].map(tacticsAdvantage), [false, true])
  assert.deepEqual([9, 10].map(tacticsBetterPlays), [false, true])
  assert.deepEqual([14, 15].map(tacticsAllDisciplines), [false, true])
})

test('only known disciplines are kept', () => {
  assert.deepEqual(cleanDisciplines(['evade', 'attack', 'evade', 'luck']), ['attack', 'evade'])
  assert.deepEqual(cleanDisciplines('attack'), [])
})

test('attack and damage each cover everything of their kind', () => {
  const [attack, damage] = tacticsChanges(['attack', 'damage'], 2)
  assert.equal(attack.key, 'attackBonus')
  assert.equal(damage.key, 'damageBonus')
  for (const change of [attack, damage]) {
    assert.equal(change.type, 'crawlspace.special')
    assert.equal(JSON.parse(change.value).value, '2')
    assert.equal(JSON.parse(change.value).damageScope, 'all')
  }
})

test('evade adds to the Evade bonus, and all three can go together', () => {
  const [evade] = tacticsChanges(['evade'], 1)
  assert.equal(evade.key, 'system.evade.bonus')
  assert.equal(Number(evade.value), 1)
  assert.equal(evade.type, 'add')
  assert.equal(tacticsChanges(['attack', 'damage', 'evade'], 1).length, 3)
})

test('Call a Play rolls 2d10 with Rank 10, and a d8 item does not shrink it', () => {
  assert.equal(playFormula([], false), '2d6kh')
  assert.equal(playFormula([], true), '2d10kh')
  const belt = [{ target: 'Call a Play', value: 'd8' }]
  assert.equal(playFormula(belt, false), '2d8kh')
  assert.equal(playFormula(belt, true), '2d10kh')
  assert.equal(playFormula([{ target: 'Call a Play', value: '+1' }], true), '2d12kh')
})
