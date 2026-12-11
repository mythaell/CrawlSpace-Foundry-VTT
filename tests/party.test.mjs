import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickParty } from '../src/rules/party.ts'

const crawler = (name, hasPlayerOwner, inParty) => ({ name, hasPlayerOwner, flags: inParty === undefined ? {} : { crawlspace: { inParty } } })
const names = (list) => list.map((actor) => actor.name)

test('once the GM adds crawlers to the party, only those are in it', () => {
  const party = pickParty([crawler('Carl', true, true), crawler('Donut', true), crawler('Mordecai', false, true), crawler('Katia', false)])
  assert.deepEqual(names(party), ['Carl', 'Mordecai'])
})

test('until anyone is added, the party is the player-owned crawlers, or every crawler when none is', () => {
  assert.deepEqual(names(pickParty([crawler('Carl', true), crawler('Katia', false)])), ['Carl'])
  assert.deepEqual(names(pickParty([crawler('Carl', false), crawler('Katia', false)])), ['Carl', 'Katia'])
})

test('a crawler the GM removed stays out, even while the party is still guessed', () => {
  assert.deepEqual(names(pickParty([crawler('Carl', true), crawler('Donut', true, false)])), ['Carl'])
  assert.deepEqual(names(pickParty([crawler('Carl', false), crawler('Katia', false, false)])), ['Carl'])
})

test('a mob marked as a crawler counts as a crawler', async () => {
  const { isCrawler } = await import('../src/rules/party.ts')
  assert.equal(isCrawler({ type: 'crawler' }), true)
  assert.equal(isCrawler({ type: 'mob', system: { crawler: true } }), true)
  assert.equal(isCrawler({ type: 'mob', system: { crawler: false } }), false)
  assert.equal(isCrawler({ type: 'companion', system: { crawler: true } }), false)
  assert.equal(isCrawler(null), false)
})

test("a crawler mob joins the players' party only when the GM adds it, never by guess", () => {
  const mob = (name, inParty) => ({ ...crawler(name, false, inParty), type: 'mob', system: { crawler: true } })
  assert.deepEqual(names(pickParty([crawler('Carl', false), mob('Mordecai')])), ['Carl'])
  assert.deepEqual(names(pickParty([crawler('Carl', true), mob('Mordecai', true)])), ['Mordecai'])
  assert.deepEqual(names(pickParty([crawler('Carl', true, true), mob('Mordecai', true)])), ['Carl', 'Mordecai'])
})

test('a crawler belongs to the players\' party, an other party, or none', async () => {
  const { partyKeyOf, PLAYERS } = await import('../src/rules/party.ts')
  const parties = [{ id: 'red', name: 'Red' }]
  const players = new Set(['carl'])
  assert.equal(partyKeyOf({ id: 'carl', flags: { crawlspace: { partyId: 'red' } } }, players, parties), PLAYERS)
  assert.equal(partyKeyOf({ id: 'lucia', flags: { crawlspace: { partyId: 'red' } } }, players, parties), 'red')
  assert.equal(partyKeyOf({ id: 'gone', flags: { crawlspace: { partyId: 'deleted' } } }, players, parties), '')
  assert.equal(partyKeyOf({ id: 'solo' }, players, parties), '')
})

test('each user sees one party: the GM\'s pick, the watched party, or their own crawler\'s', async () => {
  const { userPartyKey, viewerKeyOf } = await import('../src/rules/party.ts')
  const parties = [{ id: 'red', name: 'Red' }]
  assert.equal(userPartyKey({ isGM: true, gmChoice: 'red', ownedKeys: [], parties }), 'red')
  assert.equal(userPartyKey({ isGM: true, gmChoice: 'deleted', ownedKeys: [], parties }), 'players')
  assert.equal(userPartyKey({ isGM: true, ownedKeys: [], parties }), 'players')
  assert.equal(userPartyKey({ isGM: false, viewerKey: 'red', ownedKeys: ['players'], parties }), 'red')
  assert.equal(userPartyKey({ isGM: false, characterKey: 'red', ownedKeys: ['players', 'red'], parties }), 'red')
  assert.equal(userPartyKey({ isGM: false, characterKey: '', ownedKeys: ['', 'players'], parties }), 'players')
  // A player whose crawlers are in no party sees no party at all.
  assert.equal(userPartyKey({ isGM: false, ownedKeys: ['', ''], parties }), '')
  assert.equal(viewerKeyOf({ isGM: false, flags: { crawlspace: { viewerParty: 'red' } } }, parties), 'red')
  assert.equal(viewerKeyOf({ isGM: false, flags: { crawlspace: { viewerParty: 'deleted' } } }, parties), '')
  assert.equal(viewerKeyOf({ isGM: true, flags: { crawlspace: { viewerParty: 'red' } } }, parties), '')
})

test('a viewer sees through the watched party\'s visible, sighted tokens only', async () => {
  const { viewerSeesThrough } = await import('../src/rules/party.ts')
  const base = { isGM: false, viewerKey: 'players', tokenVision: true, hasSight: true, sameLevel: true, hidden: false, inWatchedParty: true, controlsSighted: false }
  assert.equal(viewerSeesThrough(base), true)
  assert.equal(viewerSeesThrough({ ...base, viewerKey: '' }), false)
  assert.equal(viewerSeesThrough({ ...base, isGM: true }), false)
  assert.equal(viewerSeesThrough({ ...base, inWatchedParty: false }), false)
  assert.equal(viewerSeesThrough({ ...base, hidden: true }), false)
  assert.equal(viewerSeesThrough({ ...base, hasSight: false }), false)
  assert.equal(viewerSeesThrough({ ...base, sameLevel: false }), false)
  assert.equal(viewerSeesThrough({ ...base, tokenVision: false }), false)
  assert.equal(viewerSeesThrough({ ...base, controlsSighted: true }), false)
})
