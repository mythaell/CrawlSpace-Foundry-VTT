import assert from 'node:assert/strict'
import test from 'node:test'
import { auditionStep, emptyDeal, gigEarnings, interviewPopularity, patronAgrees, playToSponsors, signingBlock } from '../src/rules/celebrity.ts'

test('an interview changes Popularity by its result; a Near Miss changes nothing', () => {
  assert.deepEqual(['Crit miss', 'Major miss', 'Miss', 'Hit', 'Amazing hit', 'Critical hit'].map((o) => interviewPopularity(o)), [-2, -2, -1, 1, 2, 2])
  assert.equal(interviewPopularity('Miss', true), 0)
})

test('three Sponsors at most, one a floor unless one dropped them', () => {
  const deals = [{ name: 'A', floor: 4 }, { name: '', floor: null }]
  assert.equal(signingBlock(deals, 4), 'floor')
  assert.equal(signingBlock(deals, 4, true), '')
  assert.equal(signingBlock(deals, 5), '')
  assert.equal(signingBlock([1, 2, 3].map((floor) => ({ name: 'S', floor })), 6, true), 'full')
})

test('playing to a Sponsor: one box a floor, a tier lower after a poor show', () => {
  const box = playToSponsors('Amazing hit', false, emptyDeal(), 4, true)
  assert.deepEqual(box.result, { result: 'box', tier: 'Platinum' })
  assert.equal(playToSponsors('Hit', false, box.deal, 4).result.result, 'spent')
  const poor = playToSponsors('Miss', false, emptyDeal(), 4)
  assert.equal(poor.result.result, 'downgrade')
  const lower = playToSponsors('Critical hit', false, poor.deal, 4)
  assert.deepEqual([lower.result.tier, lower.deal.downgrade], ['Silver', 0])
  assert.equal(playToSponsors('Miss', true, emptyDeal(), 4).result.result, 'none')
  const major = playToSponsors('Major miss', false, emptyDeal(), 4)
  assert.equal(playToSponsors('Hit', false, major.deal, 4).result.result, 'blocked')
  assert.equal(playToSponsors('Hit', false, major.deal, 5).result.result, 'box')
  assert.equal(playToSponsors('Crit miss', false, emptyDeal(), 4).result.result, 'dropped')
  assert.equal(playToSponsors('Hit', false, null, 4).result.result, 'interest')
})

test('an audition moves the patron’s attitude, clamped, with an event only from either end', () => {
  assert.deepEqual(auditionStep('reluctant', 'Major miss'), { attitude: 'opposed', event: '', over: false })
  assert.deepEqual(auditionStep('opposed', 'Miss'), { attitude: 'opposed', event: 'humiliation', over: true })
  assert.deepEqual(auditionStep('willing', 'Critical hit'), { attitude: 'enthusiastic', event: '', over: false })
  assert.equal(auditionStep('enthusiastic', 'Hit').event, 'benefit')
  assert.equal(auditionStep('willing', 'Miss', true).attitude, 'reluctant')
  assert.deepEqual(auditionStep('opposed', 'Miss', true), { attitude: 'opposed', event: '', over: false })
  assert.equal(auditionStep('willing', 'Miss', false, true).attitude, 'willing')
  assert.equal(auditionStep('enthusiastic', 'Crit miss', false, true).attitude, 'willing')
  assert.equal(patronAgrees('opposed'), false)
})

test('a performance pays Rank × (10 + floor + modifier), a fifth to the patron, rounded down', () => {
  assert.deepEqual(gigEarnings('Hit', 7, 4, 1), { total: 105, patron: 21, crawler: 84 })
  assert.equal(gigEarnings('Amazing hit', 7, 4, 1).total, 210)
  assert.equal(gigEarnings('Critical hit', 7, 4, 1).total, 315)
  assert.equal(gigEarnings('Miss', 7, 4, 1).total, 52)
})
