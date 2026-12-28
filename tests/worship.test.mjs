import assert from 'node:assert/strict'
import test from 'node:test'
import { advancementCap } from '../src/rules/advancementCaps.ts'
import { BOONS, DIVINE_DEBUFFS, benefitTier, boonChanges, boonStat, commitOffense, divineDebuffChanges, forgive, freshWorship, fromDie, halvingLoss, makeOffering, missOffering, owesOffering, payPenance, settleDay, titheOn, tithePercent } from '../src/rules/worship.ts'

const at = (tier, more = {}) => ({ ...freshWorship(), tier, ...more })

test('tithe: 5, 10 and 20% by ranking, rounded down; doubled by a first penance and quadrupled by a second', () => {
  assert.deepEqual([0, 1, 2, 3].map((tier) => tithePercent(at(tier))), [0, 5, 10, 20])
  assert.equal(titheOn(119, at(1)), 5)
  assert.equal(titheOn(100, at(2, { shunned: true, offenses: 1 })), 20)
  assert.equal(titheOn(100, at(2, { shunned: true, offenses: 2 })), 40)
  assert.equal(titheOn(100, at(3, { fallen: true })), 0)
})

test('an offering counts once a day, and every fifth in a row earns a Boon', () => {
  let state = at(1)
  const boons = []
  for (let day = 1; day <= 10; day++) {
    const made = makeOffering(state, day)
    state = made.state
    if (made.boon) boons.push(day)
  }
  assert.deepEqual(boons, [5, 10])
  assert.equal(makeOffering(state, 10).made, false)
  assert.equal(makeOffering(at(0), 1).made, false)
})

test('missed days: benefits, then a Divine Debuff, then a fall; an offering brings the benefits back', () => {
  let missed = missOffering(at(2, { streak: 4 }))
  assert.deepEqual([missed.result, missed.state.streak, benefitTier(missed.state)], ['benefits', 0, 0])
  assert.equal(benefitTier(makeOffering(missed.state, 9).state), 2)
  missed = missOffering(missed.state)
  assert.equal(missed.result, 'debuff')
  missed = missOffering(missed.state)
  assert.deepEqual([missed.result, missed.state.fallen], ['fallen', true])
})

test('the GM can answer for a day after the next one’s offering was made', () => {
  const late = settleDay(at(1, { offeredDay: 5, streak: 3 }), 4, false)
  assert.deepEqual([late.result, late.state.streak, late.state.missed, late.state.offeredDay], ['late', 1, 0, 5])
  const made = settleDay(at(1, { offeredDay: 5, streak: 3 }), 4, true)
  assert.deepEqual([made.result, made.state.streak, made.state.offeredDay], ['offered', 4, 5])
})

test('who owes an offering: worshipers whose god asks for one and who made none that day', () => {
  assert.equal(owesOffering(at(1), false, 3), true)
  assert.equal(owesOffering(at(1, { offeredDay: 3 }), false, 3), false)
  assert.equal(owesOffering(at(1), true, 3), false)
  assert.equal(owesOffering(at(0), false, 3), false)
})

test('offenses shun, penance restores but the count stands, and the third is a smite', () => {
  const first = commitOffense(at(1))
  assert.equal(benefitTier(first.state), 0)
  const second = commitOffense(payPenance(first.state))
  assert.deepEqual([second.result, second.state.offenses], ['shunned', 2])
  assert.equal(commitOffense(payPenance(second.state)).result, 'smite')
  assert.deepEqual(forgive(second.state), at(1))
})

test('halving rounds what is left down', () => {
  assert.equal(15 + halvingLoss(15), 7)
  assert.equal(8 + halvingLoss(8), 4)
  const who = { stats: { str: 10, dex: 15 }, skills: [{ name: 'Dodge', rank: 3 }, { name: 'Pugilism', rank: 7 }], move: 20 }
  assert.deepEqual(divineDebuffChanges('stat', who).map((c) => [c.key, c.value]), [['system.attributes.dex.bonus', -8]])
  assert.deepEqual(divineDebuffChanges('skill', who).map((c) => [c.key, c.value]), [['Pugilism', -4]])
  assert.equal(divineDebuffChanges('cooldown', who), null)
})

test('Boons and debuffs follow a d8, and a Boon’s rules name what was picked', () => {
  assert.equal(fromDie(BOONS, 8), 'forgiven')
  assert.equal(fromDie(DIVINE_DEBUFFS, 1), 'stat')
  assert.equal(boonStat(3, 'CHA'), 'DEX')
  assert.equal(boonStat(7, 'CHA'), 'CHA')
  assert.equal(boonChanges('statAdvantage', { stat: 'STR', skills: ['Pugilism', 'Tools (Saw, Drill)'] })[0].key, 'checkMode:STR,Pugilism')
  assert.equal(boonChanges('signatureSkill', { skill: 'Taunt', rank: 2 })[0].value, 3)
  assert.equal(boonChanges('signatureSkill', { skill: 'Taunt', rank: 9 }), null)
  assert.equal(boonChanges('signatureSkill', { skill: 'Fireball', spell: true })[0].key, 'inherentSpell')
})

test('a Zealot’s signature Skill can reach Rank 16, and Rank 20 rules still win', () => {
  const gift = { properties: { effects: [{ type: 'rankCap', target: 'Taunt', value: '16' }] } }
  assert.equal(advancementCap('Taunt', 3, [gift]), 16)
  assert.equal(advancementCap('Dodge', 3, [gift]), 15)
  assert.equal(advancementCap('Taunt', 3, [gift, { properties: { effects: [{ type: 'rankCap', target: '*', value: '20' }] } }]), 20)
})
