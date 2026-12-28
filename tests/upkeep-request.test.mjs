import { test } from 'node:test'
import assert from 'node:assert/strict'
import { approvalGroups, skipAlreadyMade, stillWaiting, takesTime } from '../src/rules/upkeep-request.ts'

const ask = (uuids, upkeep = 'short', extra = {}) => ({ uuids, upkeep, hours: 1, ...extra })

test('rests, hourly recovery and grinding take time; advancement, loot boxes and levels do not', () => {
  assert.deepEqual(['short', 'long', 'full', 'hourly', 'grinding', 'session', 'floor', 'lootBoxes', 'level'].filter(takesTime), ['short', 'long', 'full', 'hourly', 'grinding'])
})

test('the whole party is offered only when it adds someone', () => {
  assert.deepEqual(approvalGroups(['carl'], ['carl', 'donut']), [{ party: false, uuids: ['carl'] }, { party: true, uuids: ['carl', 'donut'] }])
  assert.deepEqual(approvalGroups(['carl', 'donut'], ['donut', 'carl']), [{ party: false, uuids: ['carl', 'donut'] }])
  // A Solo crawler has no party.
  assert.deepEqual(approvalGroups(['carl'], []), [{ party: false, uuids: ['carl'] }])
})

test('an approval settles waiting requests for the same activity, and only those', () => {
  const approved = ask(['carl'])
  assert.deepEqual(stillWaiting(ask(['donut']), approved, ['carl', 'donut']), [])
  assert.deepEqual(stillWaiting(ask(['donut', 'katia']), approved, ['carl', 'donut']), ['katia'])
  assert.deepEqual(stillWaiting(ask(['donut']), approved, ['carl']), ['donut'])
  assert.deepEqual(stillWaiting(ask(['donut'], 'long'), approved, ['carl', 'donut']), ['donut'])
  // Different numbers of hours are different requests; so are two level-ups.
  assert.deepEqual(stillWaiting(ask(['donut'], 'hourly', { hours: 3 }), ask(['carl'], 'hourly'), ['donut']), ['donut'])
  assert.deepEqual(stillWaiting(ask(['carl'], 'level'), ask(['carl'], 'level'), ['carl']), ['carl'])
})

test('a second request knows the clock already moved for the same rest', () => {
  const first = ask(['carl'], 'short', { answered: 'approved', done: ['carl'], skippedTo: 7200 })
  assert.equal(skipAlreadyMade(ask(['donut']), [first], 7200), first)
  assert.equal(skipAlreadyMade(ask(['donut']), [first], 7200 + 3600), undefined)
  assert.equal(skipAlreadyMade(ask(['donut'], 'long'), [first], 7200), undefined)
  // The same crawler resting again is a new rest, and an approval without a skip moved nothing.
  assert.equal(skipAlreadyMade(ask(['carl']), [first], 7200), undefined)
  assert.equal(skipAlreadyMade(ask(['donut']), [{ ...first, skippedTo: null }], 7200), undefined)
})
