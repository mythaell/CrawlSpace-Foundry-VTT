import test from 'node:test'
import assert from 'node:assert/strict'
import { LAJABLESS_CHANGES, isLajabless, lajablessForm, movedToBase, nextLajablessForm } from '../src/rules/lajabless.ts'
import { missingNamedChanges } from '../src/rules/debuffs.ts'
import { BUFFS } from '../src/rules/buffs.ts'
import { castChoices, scaledMana } from '../src/rules/cast-options.ts'

test('the race is found by name, in the sheet field or on the race item', () => {
  assert.equal(isLajabless('Lajabless'), true)
  assert.equal(isLajabless('', 'lajabless (homebrew)'), true)
  assert.equal(isLajabless('Human', undefined, null), false)
})

test('swapping starts with day, then alternates', () => {
  assert.equal(lajablessForm(['dying']), null)
  assert.equal(nextLajablessForm(null), 'day')
  assert.equal(nextLajablessForm(lajablessForm(['lajabless-day'])), 'night')
  assert.equal(nextLajablessForm(lajablessForm(['lajabless-night'])), 'day')
})

test('both built-in conditions carry their rules', () => {
  for (const [form, name] of [['day', 'Lajabless: Day'], ['night', 'Lajabless: Night']]) {
    assert.ok(BUFFS.some((buff) => buff.id === `lajabless-${form}` && buff.name === name))
    assert.deepEqual(missingNamedChanges(name), LAJABLESS_CHANGES[form])
    assert.deepEqual(missingNamedChanges(name, LAJABLESS_CHANGES[form]), [])
  }
})

test('the +5 is on the unenhanced score, and forms from before that are moved over once', () => {
  assert.equal(LAJABLESS_CHANGES.day[0].key, 'system.attributes.int.value')
  assert.equal(LAJABLESS_CHANGES.night[0].key, 'system.attributes.str.value')
  for (const [form, name, stat] of [['day', 'Lajabless: Day', 'int'], ['night', 'Lajabless: Night', 'str']]) {
    const old = LAJABLESS_CHANGES[form].map((entry, index) => (index ? entry : { ...entry, key: `system.attributes.${stat}.bonus` }))
    const moved = movedToBase(name, old)
    assert.deepEqual(moved, LAJABLESS_CHANGES[form])
    assert.deepEqual(missingNamedChanges(name, moved), [])
    assert.equal(movedToBase(name, moved), null)
  }
  assert.equal(movedToBase('Strong', [{ key: 'system.attributes.str.bonus', type: 'add', value: '5' }]), null)
})

test('Mana costs halve (rounded down) and double, cast options included', () => {
  assert.equal(scaledMana(5, 0.5), 2)
  assert.equal(scaledMana(5, 2), 10)
  assert.equal(scaledMana(5), 5)
  const options = [{ label: 'Big', mana: '9' }, { label: 'Same', damage: '+1' }]
  assert.deepEqual(castChoices({ mana: '5', rank: 1, options, costFactor: 0.5 }).map((choice) => choice.mana), [2, 2, 4])
  assert.deepEqual(castChoices({ mana: '5', rank: 1, options, costFactor: 2 }).map((choice) => choice.mana), [10, 10, 18])
})
