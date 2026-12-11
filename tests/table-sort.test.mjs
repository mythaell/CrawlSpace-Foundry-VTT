import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareCells, nextSort, sortRows } from '../src/rules/table-sort.ts'

test('a header click sorts A–Z, then Z–A, then back to the table\'s own order', () => {
  let sort = nextSort(null, 2)
  assert.deepEqual(sort, { column: 2, desc: false })
  sort = nextSort(sort, 2)
  assert.deepEqual(sort, { column: 2, desc: true })
  assert.equal(nextSort(sort, 2), null)
  // Another column starts at A–Z.
  assert.deepEqual(nextSort({ column: 2, desc: true }, 3), { column: 3, desc: false })
})

test('cells sort as numbers when both are numbers, else as text', () => {
  assert.ok(compareCells('9', '10') < 0)
  assert.ok(compareCells('Rank 2', 'Rank 10') < 0)
  assert.ok(compareCells('apple', 'Banana') < 0)
  assert.equal(compareCells('épée', 'Epee'), 0)
  assert.ok(compareCells('9', '10', true) > 0)
})

test('empty cells go last both ways, and ties keep their order', () => {
  const rows = [{ n: 'b', v: '' }, { n: 'a', v: '2' }, { n: 'c', v: '1' }, { n: 'd', v: '2' }]
  assert.deepEqual(sortRows(rows, (row) => row.v).map((row) => row.n), ['c', 'a', 'd', 'b'])
  assert.deepEqual(sortRows(rows, (row) => row.v, true).map((row) => row.n), ['a', 'd', 'c', 'b'])
})
