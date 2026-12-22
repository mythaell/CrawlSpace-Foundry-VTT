import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rankNames } from '../src/rules/rank-names.ts'
import { floorAmount } from '../src/rules/hit-limits.ts'
import { failedDebuffAt, failedDebuffs } from '../src/rules/debuffs.ts'
import { convertRow } from '../src/import/convert.ts'
import { ruleEffects } from '../src/import/homebrew-format.ts'

test('Rank rules: names split at commas, except a known name with a comma', () => {
  assert.deepEqual(rankNames('Stealth, Ambush'), ['stealth', 'ambush'])
  assert.deepEqual(rankNames('Halt, Foul Beast!', ['Halt, Foul Beast!']), ['halt, foul beast!'])
  assert.deepEqual(rankNames('Fireball,halt,Foul Beast!, Stealth', ['Halt, Foul Beast!', 'Stealth']), ['fireball', 'halt, foul beast!', 'stealth'])
  assert.deepEqual(rankNames('Languages (Elf, Orc), Repair'), ['languages (elf, orc)', 'repair'])
  assert.deepEqual(rankNames(''), [])
})

test('floor amounts', () => {
  for (const [value, want] of [['F', 3], ['+F', 3], ['@F', 3], ['2*F', 6], ['F+1', 4], ['5', 5], [-2, -2], ['', 0], ['lots', 0]]) assert.equal(floorAmount(value, 3), want, String(value))
})

test('a debuff can need a Major or Critical Fail', () => {
  assert.equal(failedDebuffAt('Paralyzed', null), 'Paralyzed')
  assert.equal(failedDebuffAt('Paralyzed (Major Fail)', null), '')
  assert.equal(failedDebuffAt('Paralyzed (Major Fail)', 'major'), 'Paralyzed')
  assert.equal(failedDebuffAt('Paralyzed (Major Fail or worse)', 'critical'), 'Paralyzed')
  assert.equal(failedDebuffAt('Stunned and Major Injury (Critical Fail)', 'major'), 'Stunned')
  assert.deepEqual(failedDebuffs(failedDebuffAt('Stunned, Major Injury (Critical)', 'critical')).ids, ['stunned', 'major-injury'])
  assert.equal(failedDebuffAt('Poisoned (Rank 5)', null), 'Poisoned (Rank 5)')
})

test('rules: health bonus by floor, no extra damage from failed Evades', () => {
  const [effect] = ruleEffects('Test', 'x', [{ rules: [{ rule: 'healthBonus', target: '10', value: 'F' }, { rule: 'evadeFailGuard' }] }])
  assert.equal(effect.system.changes[0].key, '10')
  assert.equal(effect.system.changes[0].value, 'F')
  assert.equal(effect.system.changes[1].key, 'evadeFailGuard')
})

test("a trap's damage types come across", () => {
  const trap = convertRow({ id: 1, content_type: 'trap', name: 'T', data: { type: 'T', damage: '2d6', damageTypes: ['Piercing'], notes: '' } }, 'game')
  assert.deepEqual(trap.data.system.damage.types, ['Piercing'])
})

test('a quest\'s long scenes keep their paragraphs; short entries stay a list', () => {
  const html = convertRow({ id: 1, content_type: 'quest', name: 'Q', data: { questStages: [{ name: 'Scene 1', description: 'First.\n\nSecond <b>.' }], mobs: [{ name: 'Rat', notes: 'Small.' }] } }, 'game').data.pages[0].text.content
  assert.match(html, /<h3>Quest Stages<\/h3><h4>Scene 1<\/h4><p>First\.<\/p><p>Second &lt;b&gt;\.<\/p>/)
  assert.match(html, /<h3>Mobs<\/h3><ul><li>Rat — Small\.<\/li><\/ul>/)
})
