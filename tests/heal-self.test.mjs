import test from 'node:test'
import assert from 'node:assert/strict'
import { healsOnlySelf } from '../src/rules/heal-self.ts'

test('a healing spell with range Self heals only its caster', () => {
  assert.equal(healsOnlySelf({ name: 'Heal', range: 'Self' }), true)
  assert.equal(healsOnlySelf({ name: 'Homebrew Mend', range: ' self only ' }), true)
})

test('Heal and Heal Self with no range saved still heal only the caster', () => {
  assert.equal(healsOnlySelf({ name: 'Heal', range: '' }), true)
  assert.equal(healsOnlySelf({ name: 'Heal Self' }), true)
})

test('heals that reach others do not', () => {
  assert.equal(healsOnlySelf({ name: 'Heal Others', range: '30 ft' }), false)
  assert.equal(healsOnlySelf({ name: 'Heal Others', range: '' }), false)
  assert.equal(healsOnlySelf({ name: 'Mend', range: 'Self or Touch' }), false)
  // A Rank upgrade that lets a Self heal reach others.
  assert.equal(healsOnlySelf({ name: 'Heal Self', range: '30 ft' }), false)
})
