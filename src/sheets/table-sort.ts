/**
 * Column sorting on the actor sheets' item tables (skills, spells, inventory, a mob's items…): clicking a column's
 * header sorts the rows A–Z, again Z–A, again back to the table's own order (rules/table-sort.ts). That own order is
 * the items' `sort`, which dragging a row sets as Foundry does. Every header sorts except the marked-for-advancement
 * checkbox column and the controls (hotlist, add, add from the compendium). A plain section bar (a title and its
 * controls) sorts by name. Each user's sort is kept per table (a client setting), and only reorders the rows shown.
 */
import { nextSort, sortRows, type TableSort } from '../rules/table-sort'

const SETTING = 'sheetTableSorts'

type Sorts = Record<string, { column: number; desc: boolean }>
const saved = (): Sorts => ({ ...((game.settings.get('crawlspace', SETTING) as Sorts) ?? {}) })

/** A table's key: the sheet's actor type and tab, and its headers' text (inventory sections differ by their label). */
function tableKey(actorType: string, head: HTMLElement) {
  const tab = head.closest<HTMLElement>('[data-tab]')?.dataset.tab ?? ''
  const text = [...head.children].map((cell) => (cell.classList.contains('head-controls') ? '' : (cell.textContent ?? '').trim())).join('|')
  return `${actorType}:${tab}:${text}`
}

/** The table's rows (items only; the "nothing here" line stays put). */
const rowsOf = (list: HTMLElement) => [...list.children].filter((row) => (row as HTMLElement).dataset.itemId) as HTMLElement[]

/** What a cell shows: a checkbox's state, a field's value, a menu's choice, or its text. */
function cellText(cell: Element | null | undefined) {
  if (!cell) return ''
  const box = cell.querySelector<HTMLInputElement>('input[type=checkbox]')
  if (box) return box.checked ? '1' : ''
  const select = cell.querySelector<HTMLSelectElement>('select')
  if (select) return select.selectedOptions[0]?.textContent ?? select.value
  const input = cell.querySelector<HTMLInputElement>('input')
  if (input) return input.value
  return (cell.textContent ?? '').replace(/\s+/g, ' ')
}

/** The header cells that sort, with the row cell each reads: column i of the row's main line, or (plain bars) the name. */
function sortableHeads(head: HTMLElement) {
  const plain = head.classList.contains('plain-head')
  return [...head.children]
    .map((cell, column) => ({ cell: cell as HTMLElement, column }))
    .filter(({ cell }) => (plain ? cell.classList.contains('head-name') : !cell.classList.contains('head-controls') && !!cell.textContent?.trim()))
    .map((entry) => ({ ...entry, read: (row: HTMLElement) => cellText(plain ? row.querySelector('.row-name') : row.querySelector(':scope > .row-main')?.children[entry.column]) }))
}

function applySort(head: HTMLElement, list: HTMLElement, sort: TableSort) {
  const heads = sortableHeads(head)
  for (const { cell, column } of heads) {
    const active = sort?.column === column
    cell.classList.toggle('sorted', active)
    cell.setAttribute('aria-sort', active ? (sort!.desc ? 'descending' : 'ascending') : 'none')
    const icon = cell.querySelector('.sort-icon')
    if (icon) icon.className = `sort-icon fa-solid ${active ? (sort!.desc ? 'fa-sort-down' : 'fa-sort-up') : 'fa-sort'}`
  }
  const rows = rowsOf(list)
  const by = heads.find((entry) => entry.column === sort?.column)
  // Back to the own order: the rows as the sheet drew them (by `sort`).
  const ordered = by ? sortRows(rows, by.read, sort!.desc) : [...rows].sort((a, b) => Number(a.dataset.ownOrder) - Number(b.dataset.ownOrder))
  const rest = [...list.children].filter((child) => !rows.includes(child as HTMLElement))
  list.append(...ordered, ...rest)
}

/** Make a sheet's item tables sortable by their headers, and show each one as this user last sorted it. */
export function bindTableSorts(sheet: any, root: HTMLElement) {
  const actorType = sheet.actor?.type ?? ''
  for (const head of root.querySelectorAll<HTMLElement>('.table-head')) {
    const list = head.parentElement?.querySelector<HTMLElement>(':scope > ol.table-rows')
    // Lists of other things (a mob's attacks) have no item rows to sort.
    if (!list || !rowsOf(list).length) continue
    rowsOf(list).forEach((row, index) => (row.dataset.ownOrder = String(index)))
    const key = tableKey(actorType, head)
    list.dataset.sortKey = key
    for (const { cell, column } of sortableHeads(head)) {
      cell.classList.add('sortable')
      cell.tabIndex = 0
      cell.setAttribute('role', 'button')
      if (!cell.dataset.tooltip) cell.dataset.tooltip = game.i18n.localize('CRAWLSPACE.Table.SortHint')
      cell.insertAdjacentHTML('beforeend', ' <i class="sort-icon fa-solid fa-sort"></i>')
      const click = (event: Event) => {
        if ((event.target as HTMLElement).closest('a, button, input, select')) return
        event.preventDefault()
        const sorts = saved()
        const sort = nextSort(sorts[key] ?? null, column)
        if (sort) sorts[key] = sort
        else delete sorts[key]
        applySort(head, list, sort)
        void game.settings.set('crawlspace', SETTING, sorts)
      }
      cell.addEventListener('click', click)
      cell.addEventListener('keydown', (event) => (event.key === 'Enter' || event.key === ' ') && click(event))
    }
    applySort(head, list, saved()[key] ?? null)
  }
}

/**
 * Before a row is dragged within a sorted table: the order shown becomes the items' own order, and the table stops
 * sorting by its column, so the drop lands where it was dropped and stays there.
 */
export async function adoptShownOrder(actor: any, event: DragEvent) {
  const list = (event.target as HTMLElement | null)?.closest<HTMLElement>('ol.table-rows')
  const key = list?.dataset.sortKey
  const sorts = saved()
  if (!list || !key || !sorts[key]) return
  const density = CONST.SORT_INTEGER_DENSITY
  const updates = rowsOf(list)
    .map((row, index) => ({ _id: row.dataset.itemId, sort: (index + 1) * density }))
    .filter((update) => actor.items.get(update._id)?.sort !== update.sort)
  delete sorts[key]
  await game.settings.set('crawlspace', SETTING, sorts)
  if (updates.length) await actor.updateEmbeddedDocuments('Item', updates, { render: false })
}

export function registerTableSorts() {
  game.settings.register('crawlspace', SETTING, { scope: 'client', config: false, type: Object, default: {} })
}
