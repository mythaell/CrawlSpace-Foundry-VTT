/**
 * Move to folder (GM): at the foot of the Actors and Items sidebars, a window listing everything there that isn't in a
 * folder. Search or filter it, tick what to move, and pick a folder or name a new one.
 */
import { actorLevel, compareLevels } from '../rules/actor-sort'

const t = (key: string, data?: Record<string, unknown>) => game.i18n.format(`CRAWLSPACE.BulkFolder.${key}`, data ?? {})
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const NEW = 'new'

async function openBulkFolder(collection: any) {
  const kind: 'Actor' | 'Item' = collection.documentName
  const typeName = (type: string) => game.i18n.localize(CONFIG[kind].typeLabels?.[type] ?? `TYPES.${kind}.${type}`)
  const loose = collection.filter((doc: any) => !doc.folder)
  if (!loose.length) return ui.notifications.info(t(`None${kind}`))
  loose.sort((a: any, b: any) => typeName(a.type).localeCompare(typeName(b.type)) || (kind === 'Actor' ? compareLevels(a, b) : a.name.localeCompare(b.name)))
  const types = [...new Set<string>(loose.map((doc: any) => doc.type))]
  const rows = loose.map((doc: any) => {
    const level = kind === 'Actor' ? actorLevel(doc) : null
    const note = [typeName(doc.type), level === null ? '' : t('Level', { level })].filter(Boolean).join(' · ')
    return `<label class="crawl-bulk-row" data-type="${esc(doc.type)}" data-name="${esc(doc.name.toLowerCase())}">
      <input type="checkbox" name="pick" value="${doc.id}"><img src="${esc(doc.img)}" alt="" loading="lazy"><span class="name">${esc(doc.name)}</span><small>${esc(note)}</small></label>`
  })
  const folders = collection._formatFolderSelectOptions()
  const content = `
    <div class="crawl-bulk-filters">
      <input type="search" data-bulk="search" placeholder="${esc(t('Search'))}" aria-label="${esc(t('Search'))}">
      <select data-bulk="type" aria-label="${esc(t('Type'))}"><option value="">${esc(t('AllTypes'))}</option>${types.map((type) => `<option value="${esc(type)}">${esc(typeName(type))}</option>`).join('')}</select>
    </div>
    <label class="crawl-bulk-all"><input type="checkbox" data-bulk="all"><span>${esc(t('SelectShown'))}</span><output data-bulk="count"></output></label>
    <div class="crawl-bulk-list">${rows.join('')}</div>
    <div class="form-group"><label>${esc(t('Folder'))}</label><select name="folder">${folders.map((folder: any) => `<option value="${folder.id}">${esc(folder.name)}</option>`).join('')}<option value="${NEW}">${esc(t('NewFolder'))}</option></select></div>
    <div class="form-group" data-bulk="new"><label>${esc(t('NewName'))}</label><input type="text" name="newName" placeholder="${esc(t('NewName'))}"></div>`

  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: t(`Title${kind}`), icon: 'fa-solid fa-folder-tree', resizable: true },
    classes: ['crawl-bulk-folder'],
    position: { width: 460 },
    content,
    rejectClose: false,
    render: (_event: Event, dialog: any) => listen(dialog.element),
    buttons: [
      {
        action: 'move',
        label: t('Move'),
        icon: 'fa-solid fa-folder-open',
        default: true,
        callback: (_event: Event, button: any) => {
          const form = button.form as HTMLFormElement
          const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value
          return { ids: [...form.querySelectorAll<HTMLInputElement>('input[name="pick"]:checked')].map((box) => box.value), folder: value('folder'), name: value('newName').trim() }
        },
      },
      { action: 'cancel', label: game.i18n.localize('Cancel'), icon: 'fa-solid fa-xmark', callback: () => null },
    ],
  })
  if (!picked || typeof picked !== 'object') return
  // Anything deleted or filed while the window was open is left alone.
  const ids = picked.ids.filter((id: string) => collection.get(id) && !collection.get(id).folder)
  if (!ids.length) return ui.notifications.warn(t('NothingPicked'))
  const folder = picked.folder === NEW ? await Folder.implementation.create({ name: picked.name || Folder.implementation.defaultName({ type: kind }), type: kind }) : game.folders.get(picked.folder)
  if (!folder) return ui.notifications.warn(t('NoFolder'))
  await collection.documentClass.updateDocuments(ids.map((_id: string) => ({ _id, folder: folder.id })))
  ui.notifications.info(t('Done', { count: ids.length, folder: folder.name }))
}

/** The window's filters, Select all shown, Shift+click ranges and the count. */
function listen(root: HTMLElement) {
  const get = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-bulk="${name}"]`)!
  const search = get<HTMLInputElement>('search')
  const type = get<HTMLSelectElement>('type')
  const all = get<HTMLInputElement>('all')
  const folder = root.querySelector<HTMLSelectElement>('select[name="folder"]')!
  const rows = [...root.querySelectorAll<HTMLElement>('.crawl-bulk-row')]
  const box = (row: HTMLElement) => row.querySelector<HTMLInputElement>('input')!
  const shown = () => rows.filter((row) => !row.hidden)
  let last: HTMLElement | null = null
  const refresh = () => {
    const visible = shown()
    const ticked = visible.filter((row) => box(row).checked).length
    all.checked = !!visible.length && ticked === visible.length
    all.indeterminate = ticked > 0 && ticked < visible.length
    get('count').textContent = t('Count', { count: rows.filter((row) => box(row).checked).length, total: rows.length })
    get('new').hidden = folder.value !== NEW
  }
  // A row filtered out is unticked, so only what can be seen is moved.
  const filter = () => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    for (const row of rows) {
      row.hidden = (!!type.value && row.dataset.type !== type.value) || !words.every((word) => row.dataset.name!.includes(word))
      if (row.hidden) box(row).checked = false
    }
    last = null
    refresh()
  }
  search.addEventListener('input', filter)
  type.addEventListener('change', filter)
  folder.addEventListener('change', refresh)
  all.addEventListener('change', () => {
    for (const row of shown()) box(row).checked = all.checked
    refresh()
  })
  for (const row of rows)
    box(row).addEventListener('click', (event) => {
      const visible = shown()
      if (event.shiftKey && last) {
        const [from, to] = [visible.indexOf(last), visible.indexOf(row)].sort((a, b) => a - b)
        for (const between of visible.slice(from, to + 1)) box(between).checked = box(row).checked
      }
      last = row
      refresh()
    })
  // Enter in the search box filters; it doesn't move anything.
  search.addEventListener('keydown', (event) => event.key === 'Enter' && event.preventDefault())
  refresh()
}

export function registerBulkFolder() {
  for (const kind of ['Actor', 'Item'])
    Hooks.on(`render${kind}Directory`, (app: any, html: HTMLElement) => {
      if (!game.user.isGM || html.querySelector('[data-crawl-bulk-folder]')) return
      const footer = html.querySelector('.directory-footer') ?? html
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.crawlBulkFolder = ''
      button.innerHTML = `<i class="fa-solid fa-folder-tree"></i> ${esc(t('Open'))}`
      button.dataset.tooltip = t('Hint')
      button.addEventListener('click', () => openBulkFolder(app.collection))
      footer.append(button)
    })
}
