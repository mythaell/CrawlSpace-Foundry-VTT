import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gateAnswer, partyStatus, reactionPending, SITUATIONS, wrongPhase } from '../src/rules/party-status.ts'

const attack = (targets, extra = {}) => ({ round: 2, targets: targets.map(([combatantId, response, more]) => ({ combatantId, response, ...more })), ...extra })
const of = (declarations, checks) => partyStatus(declarations, 2, ['a'], checks)[0].situation
const evaded = { kind: 'evade', hit: false }
const failed = { kind: 'evade', hit: true }
const tank = { kind: 'tank', hit: true }

test('counts this round only, one line per crawler, in the order given', () => {
  const status = partyStatus([attack([['a'], ['b']]), attack([['a']]), attack([['c']], { round: 1 })], 2, ['b', 'a', 'c'])
  assert.deepEqual(status, [
    { id: 'b', attacks: 1, situation: 'open' },
    { id: 'a', attacks: 2, situation: 'open' },
    { id: 'c', attacks: 0, situation: 'none' },
  ])
})

test('each situation', () => {
  assert.equal(of([attack([['a', evaded]])]), 'clear')
  assert.equal(of([attack([['a', evaded]]), attack([['a', failed]])]), 'hit')
  assert.equal(of([attack([['a', failed]])], { savable: () => true }), 'near')
  assert.equal(of([attack([['a', failed]])], { again: () => true }), 'open')
  assert.equal(of([attack([['a', tank]])]), 'tanked')
})

test('a near miss shows even while other attacks wait', () => {
  assert.equal(of([attack([['a']]), attack([['a', failed]])], { savable: () => true }), 'near')
})

test('once damage is rolled nothing can change it', () => {
  const rolled = { damageRolled: true }
  assert.equal(of([attack([['a', failed]], rolled)], { savable: () => true, again: () => true }), 'hit')
  assert.equal(of([attack([['a', tank]], rolled)]), 'hit')
  assert.equal(of([attack([['a']], rolled)]), 'hit')
})

test('a caught attack stays with the catcher: it is a hit, not one to take off them', () => {
  assert.equal(of([attack([['a', tank, { redirected: { how: 'catch' } }]])]), 'hit')
  assert.equal(of([attack([['a', tank, { redirected: { how: 'taunt' } }]])]), 'tanked')
})

test('what holds the reaction phase open', () => {
  const pending = reactionPending([attack([['a'], ['b', failed]]), attack([['c', failed]], { damageRolled: true }), attack([['d']], { round: 1 })], 2, () => true)
  assert.deepEqual(pending, { unanswered: ['a'], near: ['b'] })
})

test('a fact for every situation but none', () => {
  const { Facts } = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8')).CRAWLSPACE.PartyStatus
  for (const situation of SITUATIONS) if (situation !== 'none') assert.ok(Facts[situation], situation)
})

test('strict phases: what belongs where, and who is asked or refused', () => {
  assert.equal(wrongPhase('answer', 'mobDeclaration'), 'crawlerReaction')
  assert.equal(wrongPhase('answer', 'crawlerReaction'), null)
  assert.equal(wrongPhase('action', 'crawlerReaction'), 'crawlerAction')
  assert.equal(wrongPhase('interrupt', 'crawlerAction'), null)
  assert.equal(wrongPhase('interrupt', 'mobResolution'), 'crawlerReaction')
  assert.equal(gateAnswer('off', false), 'allow')
  assert.equal(gateAnswer('warn', false), 'ask')
  assert.equal(gateAnswer('lock', false), 'refuse')
  assert.equal(gateAnswer('lock', true), 'ask')
})
