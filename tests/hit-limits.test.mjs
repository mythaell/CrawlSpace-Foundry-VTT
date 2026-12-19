import { test } from 'node:test'
import assert from 'node:assert/strict'
import { healthAllows, slotCapApplies, slotCapFor } from '../src/rules/hit-limits.ts'

test('Only when: below full health, half health', () => {
  assert.ok(healthAllows('', 5, 5))
  assert.ok(!healthAllows('hurt', 5, 5) && healthAllows('hurt', 4, 5))
  assert.ok(!healthAllows('half', 3, 5) && healthAllows('half', 2, 5))
})
test('Spunk: melee hits take one slot unless Amazing or better', () => {
  const spunk = { value: 1, scope: 'melee', unless: 'amazing' }
  assert.equal(slotCapFor([spunk], { sources: ['Weapon', 'Melee', 'Longsword'], tier: 'normal' }), 1)
  assert.equal(slotCapFor([spunk], { sources: ['Melee'], tier: 'amazing' }), null)
  assert.equal(slotCapFor([spunk], { sources: ['Melee'], tier: 'critical' }), null)
  assert.equal(slotCapFor([spunk], { sources: ['Weapon', 'Ranged', 'Bow'], tier: 'normal' }), null)
  assert.equal(slotCapFor([spunk], { sources: ['Fireball'] }), null)
})
test('scopes and the lowest cap', () => {
  assert.ok(slotCapApplies({ value: 2, scope: 'all', unless: 'never' }, { sources: [], tier: 'critical' }))
  assert.ok(slotCapApplies({ value: 2, scope: 'ranged', unless: 'critical' }, { sources: ['Ranged'], tier: 'amazing' }))
  assert.equal(slotCapFor([{ value: 3, scope: 'all' }, { value: 1, scope: 'all' }], { sources: [] }), 1)
})
