import { test } from 'node:test'
import assert from 'node:assert/strict'
import { abilityRules } from '../src/rules/mob-ability-rules.ts'
import { slotCapFor } from '../src/rules/hit-limits.ts'

test('a Goblin with Spunk gets its slot cap and its hurt damage bonus', () => {
  const rules = abilityRules([{ name: 'Spunk', description: '...' }, { name: 'Something else' }])
  assert.deepEqual(rules.map((rule) => rule.type), ['slotCap', 'damageBonus'])
  assert.ok(rules.every((rule) => rule.source === 'Spunk'))
  assert.equal(rules[1].when, 'hurt')
  assert.equal(slotCapFor(rules.filter((rule) => rule.type === 'slotCap'), { sources: ['Melee'], tier: 'normal' }), 1)
})
test('unknown abilities give nothing', () => assert.deepEqual(abilityRules([{ name: 'Pack Tactics' }]), []))
