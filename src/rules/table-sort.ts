/**
 * Sorting a sheet table by a column (sheets/table-sort.ts), kept free of Foundry so it can be tested. A header
 * click sorts A–Z, the next Z–A, the next goes back to the table's own order (the items' `sort`, which dragging
 * rows sets).
 */
export type TableSort = { column: number; desc: boolean } | null

/** The sort after clicking a column's header. */
export function nextSort(current: TableSort, column: number): TableSort {
  if (!current || current.column !== column) return { column, desc: false }
  return current.desc ? null : { column, desc: true }
}

const NUMBER = /^[+-]?\d+(\.\d+)?$/

/**
 * Compare two cells' text: numbers by value, other text A–Z ignoring case and accents (numbers inside text in
 * order, "Rank 2" before "Rank 10"). Empty cells go last whichever way the column sorts.
 */
export function compareCells(a: string, b: string, desc = false) {
  const left = String(a ?? '').trim()
  const right = String(b ?? '').trim()
  if (!left || !right) return left ? -1 : right ? 1 : 0
  const order = NUMBER.test(left) && NUMBER.test(right) ? Number(left) - Number(right) : left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })
  return desc ? -order : order
}

/** Rows in a column's order, ties kept in their own order. */
export function sortRows<T>(rows: T[], valueOf: (row: T) => string, desc = false): T[] {
  return rows
    .map((row, index) => ({ row, index, value: valueOf(row) }))
    .sort((a, b) => compareCells(a.value, b.value, desc) || a.index - b.index)
    .map((entry) => entry.row)
}
