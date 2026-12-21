import test from 'node:test'
import assert from 'node:assert/strict'
import { foeLevelMet, MARKED_EVENTS, markOriginUuids, matchTriggers, nextStacks, stackLimit, TRIGGERS, unwrapTriggered, wrapTriggered } from '../src/effects/trigger-events.ts'
import { endsWithCombat, endTriggers, SPECIAL_DURATIONS } from '../src/effects/end-triggers.ts'
import { missingAlwaysOn } from '../src/effects/always-on-rules.ts'

const applyBonus = { key: 'applyCondition', type: 'crawlspace.special', value: JSON.stringify({ condition: 'Kill bonus', stacks: 1, target: 'self', upTo: 'RANK' }) }

test('a foe of at least half your level: rounded down, and an unknown level never holds the rule back', () => {
  assert.equal(foeLevelMet('halfLevel', 9, 4), true) // half of 9 is 4
  assert.equal(foeLevelMet('halfLevel', 9, 3), false)
  assert.equal(foeLevelMet('halfLevel', 1, 0), true)
  assert.equal(foeLevelMet('level', 9, 8), false)
  assert.equal(foeLevelMet('level', 9, 9), true)
  assert.equal(foeLevelMet('', 30, 1), true)
  assert.equal(foeLevelMet('halfLevel', null, 1), true)
  assert.equal(foeLevelMet('halfLevel', 20, undefined), true)
})

test('the foe setting survives wrapping, and only known settings are kept', () => {
  const wrapped = wrapTriggered(applyBonus, 'kill', 'before', { with: 'Soul Spell', foe: 'halfLevel' })
  const read = unwrapTriggered(wrapped)
  assert.equal(read.when, 'kill')
  assert.equal(read.with, 'Soul Spell')
  assert.equal(read.foe, 'halfLevel')
  assert.equal(unwrapTriggered(wrapTriggered(applyBonus, 'kill', 'before', { foe: 'giant' })).foe, '')
  assert.equal(JSON.parse(wrapTriggered(applyBonus, 'kill').value).foe, undefined)
})

test('a kill rule fires for kills with its spell on a foe of high enough level', () => {
  const entry = { ...unwrapTriggered(wrapTriggered(applyBonus, 'kill', 'before', { with: 'Soul Spell', foe: 'halfLevel' })), source: 'Kill bonus', effectId: 'e', itemId: 'i', itemName: 'Soul Spell', itemType: 'spell', index: 0 }
  const fire = (sources, own, other) => matchTriggers([entry], ['kill'], { timing: 'before', afterPhase: false, sources, levels: { own, other } }).length
  assert.equal(fire(['Soul Spell'], 10, 5), 1)
  assert.equal(fire(['Soul Spell'], 10, 4), 0) // too low a foe
  assert.equal(fire(['Fireball'], 10, 10), 0) // another spell's kill
  assert.equal(fire(['Soul Spell'], 10, null), 1) // no level known
  // Without a foe setting the levels don't matter (old rules keep working).
  const plain = { ...entry, foe: '' }
  assert.equal(matchTriggers([plain], ['kill'], { timing: 'before', afterPhase: false, sources: ['Soul Spell'], levels: { own: 20, other: 1 } }).length, 1)
})

test('stack up to: blank, a number or the Rank, rounded down', () => {
  assert.equal(stackLimit('', 7), 0)
  assert.equal(stackLimit(undefined, 7), 0)
  assert.equal(stackLimit('RANK', 7), 7)
  assert.equal(stackLimit('rank', 7.9), 7)
  assert.equal(stackLimit('3', 7), 3)
  assert.equal(stackLimit('2.6', 7), 2)
  assert.equal(stackLimit('RANK', 0), 0)
})

test('each application adds stacks, never past the limit', () => {
  assert.equal(nextStacks(0, 1, 5), 1)
  assert.equal(nextStacks(4, 1, 5), 5)
  assert.equal(nextStacks(5, 1, 5), 5)
  assert.equal(nextStacks(0, 3, 2), 2)
  assert.equal(nextStacks(2, 2, 0), 4) // no limit
})

test('owned copies get the always on effects they lack, once', () => {
  const source = [
    { _id: 'a', name: 'Kill bonus (Ranks 5–9)', flags: { crawlspace: { alwaysOn: true } } },
    { _id: 'b', name: 'Kill bonus (Ranks 10–14)', flags: { crawlspace: { alwaysOn: true } } },
  ]
  const missing = missingAlwaysOn(source, [{ name: 'kill bonus (ranks 5–9)' }])
  assert.deepEqual(missing.map((effect) => effect.name), ['Kill bonus (Ranks 10–14)'])
  assert.equal(missing[0]._id, undefined)
  // One given before and since deleted stays deleted.
  assert.deepEqual(missingAlwaysOn(source, [], ['Kill bonus (Ranks 5–9)']).map((effect) => effect.name), ['Kill bonus (Ranks 10–14)'])
  assert.deepEqual(missingAlwaysOn(source, source), [])
})

test('Marks: the distinct items a creature\'s conditions came from', () => {
  assert.deepEqual(
    markOriginUuids([
      { origin: 'Actor.caster.Item.corpseCandle' },
      { origin: 'Actor.caster.Item.corpseCandle' },
      { origin: 'Scene.s.Token.t.Actor.a.Item.other' },
      { origin: 'Actor.caster.ActiveEffect.dropped' },
      { origin: null },
      {},
    ]),
    ['Actor.caster.Item.corpseCandle', 'Scene.s.Token.t.Actor.a.Item.other'],
  )
})

test('Marked triggers answer only for the item that made the mark', () => {
  assert.ok(TRIGGERS.includes('markedDies') && TRIGGERS.includes('markedSurvives'))
  assert.deepEqual(MARKED_EVENTS, ['markedDies', 'markedSurvives'])
  const rule = (when, itemName) => ({ when, timing: 'before', change: { key: 'reward', type: 'crawlspace.triggered', value: '{}' }, source: itemName, effectId: 'e', itemId: 'i', itemName, itemType: 'spell', index: 0 })
  const dies = rule('markedDies', 'Corpse Candle')
  const survives = rule('markedSurvives', 'Corpse Candle')
  const context = (name) => ({ timing: 'before', afterPhase: false, sources: [name] })
  assert.equal(matchTriggers([dies, survives], ['markedDies'], context('Corpse Candle')).length, 1)
  assert.equal(matchTriggers([dies, survives], ['markedSurvives'], context('Corpse Candle'))[0], survives)
  assert.equal(matchTriggers([dies], ['markedDies'], context('Hex')).length, 0)
  assert.equal(matchTriggers([dies], ['kill'], context('Corpse Candle')).length, 0)
})

test('Until the start of your next Crawler Action Phase', () => {
  assert.ok(SPECIAL_DURATIONS.includes('Until the start of your next Crawler Action Phase'))
  assert.deepEqual(endTriggers('Until the start of your next Crawler Action Phase'), ['crawlerAction'])
  assert.deepEqual(endTriggers('until the start of the next crawler action phase'), ['crawlerAction'])
  assert.deepEqual(endTriggers('Until the end of combat'), ['combatEnd'])
})

test('Combat ending clears a mark still waiting for the next Crawler Action Phase', () => {
  assert.equal(endsWithCombat('Until the start of your next Crawler Action Phase'), true)
  assert.equal(endsWithCombat('Until the end of combat'), true)
  assert.equal(endsWithCombat('Until the end of combat or 10 minutes'), true)
  assert.equal(endsWithCombat('Until the end of a short rest'), false)
  assert.equal(endsWithCombat('5 minutes'), false)
  assert.equal(endsWithCombat(undefined), false)
})
