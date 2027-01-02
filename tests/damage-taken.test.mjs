import test from 'node:test'
import assert from 'node:assert/strict'
import { doubleTaken, percentTaken, takenApplies } from '../src/rules/damage-taken.ts'
import { extraDamageTaken } from '../src/effects/specials.ts'
import { applySlotDamage } from '../src/rules/core.ts'
import { ruleById } from '../src/effects/rules.ts'

const orc = { type: 'mob', system: { kind: 'boss', type: 'Humanoid', race: 'Orc', size: '4' }, items: [] }
const wolf = { type: 'mob', system: { kind: 'mob', type: 'Beast', size: '4' }, items: [] }

test('a rule covers hits from the enemies it names', () => {
  assert.ok(takenApplies({ against: { race: 'orc' } }, { attacker: orc }))
  assert.ok(!takenApplies({ against: { race: 'orc' } }, { attacker: wolf }))
  // Nobody known to have dealt it: only a rule for anyone counts.
  assert.ok(!takenApplies({ against: { kind: 'boss' } }, {}))
  assert.ok(takenApplies({}, {}))
  // Certain enemies, none described yet.
  assert.ok(!takenApplies({ against: {} }, { attacker: orc }))
})

test('reach and damage types narrow it', () => {
  assert.ok(takenApplies({ scope: 'melee' }, { sources: ['Melee', 'Bite'] }))
  assert.ok(!takenApplies({ scope: 'melee' }, { sources: ['Ranged'] }))
  assert.ok(takenApplies({ damageTypes: ['Ice'] }, { types: ['ice', 'Piercing'] }))
  assert.ok(!takenApplies({ damageTypes: ['Ice'] }, { types: ['Fire'] }))
  assert.ok(!takenApplies({ damageTypes: ['Ice'] }, { types: [] }))
})

test('a percentage rounds down, counts only its types, and stacks', () => {
  assert.equal(percentTaken({ value: '20' }, 14), 2)
  assert.equal(percentTaken({ value: '20%', stacks: 2 }, 14), 5)
  assert.equal(percentTaken({ value: '50', damageTypes: ['Ice'] }, 21, ['Ice', 'Piercing']), 5)
  assert.equal(percentTaken({ value: 'lots' }, 14), 0)
})

test('double comes after DR, once, even on top of a vulnerability', () => {
  const hit = (responses, damageTypes = ['Piercing']) => applySlotDamage(13, [], 0, 3, [100], { damageTypes, responses }).damageReachingHealth
  assert.equal(hit(doubleTaken({})), 20)
  assert.equal(hit(doubleTaken({}), []), 20)
  assert.equal(hit([{ damageType: 'Piercing', response: 'Vulnerability' }, ...doubleTaken({})]), 20)
  assert.equal(hit(doubleTaken({ damageTypes: ['Ice'] }), ['Ice', 'Piercing']), 15)
})

test('everything an actor carries against one hit', () => {
  const special = (values, rest = {}) => ({ type: 'damageTaken', source: 'Ink', ...JSON.parse(ruleById('damageTaken').write({ scope: 'all', against: 'some', ...values }).value), ...rest })
  const actor = {
    system: {
      health: { value: 50, max: 100 },
      details: { floor: 4 },
      specials: [
        special({ how: 'add', value: '+1d6+F', foeRace: 'Orc' }, { stacks: 2 }),
        special({ how: 'percent', value: '50', foeKind: 'boss', health: 'half' }),
        special({ how: 'double', foeType: 'Beast' }),
      ],
    },
  }
  assert.deepEqual(extraDamageTaken(actor, { amount: 9, attacker: orc }), { added: [{ source: 'Ink', formula: '2*(1d6+4)' }, { source: 'Ink', formula: '4' }], doubled: [] })
  assert.deepEqual(extraDamageTaken(actor, { amount: 9, attacker: wolf }).doubled[0].responses, [{ damageType: 'All', response: 'Vulnerability' }])
  actor.system.health.value = 100
  assert.equal(extraDamageTaken(actor, { amount: 9, attacker: orc }).added.length, 1)
})
