import test from 'node:test'
import assert from 'node:assert/strict'
import { LAJABLESS_CHANGES, isLajabless, lajablessForm, nextLajablessForm } from '../src/rules/lajabless.ts'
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

test('Mana costs halve (rounded down) and double, cast options included', () => {
  assert.equal(scaledMana(5, 0.5), 2)
  assert.equal(scaledMana(5, 2), 10)
  assert.equal(scaledMana(5), 5)
  const options = [{ label: 'Big', mana: '9' }, { label: 'Same', damage: '+1' }]
  assert.deepEqual(castChoices({ mana: '5', rank: 1, options, costFactor: 0.5 }).map((choice) => choice.mana), [2, 2, 4])
  assert.deepEqual(castChoices({ mana: '5', rank: 1, options, costFactor: 2 }).map((choice) => choice.mana), [10, 10, 18])
})
