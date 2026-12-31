import assert from 'node:assert/strict'
import test from 'node:test'
import { isMobAreaAttack, mobAreaLabel, mobAttackAreas } from '../src/rules/mob-areas.ts'

const shapes = (attack) => mobAttackAreas(attack).map(({ type, distance, width, label }) => [type, distance, width, ...(label ? [label] : [])])

test('each Area choice places its shape', () => {
  assert.deepEqual(shapes({ aoeType: 'Blast', areaFeet: '10' }), [['circle', 10, 5]])
  assert.deepEqual(shapes({ aoeType: 'Burst', areaFeet: '15' }), [['circle', 15, 5]])
  assert.deepEqual(shapes({ aoeType: 'Cone', areaFeet: '30' }), [['cone', 30, 5]])
  assert.deepEqual(shapes({ aoeType: 'Line', areaFeet: '60' }), [['ray', 60, 5]])
})

test('a Splash is the same shape reaching further', () => {
  assert.deepEqual(shapes({ aoeType: 'Blast', areaFeet: '10', splashFeet: '5' }), [['circle', 10, 5], ['circle', 15, 5, 'Splash']])
  assert.deepEqual(shapes({ aoeType: 'Cone', areaFeet: '30', splashFeet: '5' }), [['cone', 30, 5], ['cone', 35, 5, 'Splash']])
  assert.deepEqual(shapes({ splashFeet: '5' }), [['circle', 5, 5, 'Splash']])
  // Written in the attack's text, unless its own field says none.
  assert.deepEqual(shapes({ aoeType: 'Blast', areaFeet: '10', notes: '+5ft Splash' }), [['circle', 10, 5], ['circle', 15, 5, 'Splash']])
  assert.deepEqual(shapes({ aoeType: 'Blast', areaFeet: '10', splashFeet: '0', notes: '+5ft Splash' }), [['circle', 10, 5]])
})

test('typed areas are read whatever their wording', () => {
  assert.deepEqual(shapes({ aoeType: '30 ft cone' }), [['cone', 30, 5]])
  assert.deepEqual(shapes({ areaFeet: '10ft radius' }), [['circle', 10, 5]])
  assert.deepEqual(shapes({ aoeType: 'line', areaFeet: '20 ft' }), [['ray', 20, 5]])
  assert.deepEqual(shapes({ aoeType: '10ft Blast +5ft Splash' }), [['circle', 10, 5], ['circle', 15, 5, 'Splash']])
  assert.deepEqual(shapes({ aoeType: 'Square', areaFeet: '20 x 10', splashFeet: '5' }), [['rectangle', 20, 10], ['rectangle', 30, 20, 'Splash']])
  assert.deepEqual(shapes({ areaFeet: '10' }), [['circle', 10, 5]])
})

test('no area, or no size, places nothing', () => {
  assert.deepEqual(shapes({ aoeType: '', areaFeet: '' }), [])
  assert.deepEqual(shapes({ notes: 'Its +5ft Splash is gone' }), [])
  assert.deepEqual(shapes({ aoeType: 'Cone' }), [])
  assert.equal(isMobAreaAttack({ aoeType: 'Cone' }), true)
  assert.equal(isMobAreaAttack({ areaFeet: '0', splashFeet: '0' }), false)
  assert.equal(isMobAreaAttack(undefined), false)
})

test('the short label', () => {
  assert.equal(mobAreaLabel({ aoeType: 'Blast', areaFeet: '10' }), 'Blast 10ft')
  assert.equal(mobAreaLabel({ aoeType: 'Blast', areaFeet: '10', splashFeet: '5' }), 'Blast 10ft + 5ft Splash')
  assert.equal(mobAreaLabel({ aoeType: '10ft Blast +5ft Splash' }), '10ft Blast +5ft Splash')
  assert.equal(mobAreaLabel({}), '')
})
