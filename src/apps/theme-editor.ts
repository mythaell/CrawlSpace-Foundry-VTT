/**
 * Color Theme: the window for picking a color theme and making your own (settings/theme.ts keeps and applies them).
 * The window itself follows the theme on screen, unless nobody could read it: then it takes the blue look, so the
 * theme can still be put right. The sample beside the colors, and "Try it on my screen", show the theme picked here. Nothing is kept until Save.
 */
import {
  AUTO_COLORS,
  BUILT_IN,
  MAIN_COLORS,
  PICKED_COLORS,
  STATUS_COLORS,
  THEME_IDS,
  THEME_LIMIT,
  THEME_NAME_LIMIT,
  WORLD_THEME,
  exportTheme,
  freeName,
  importTheme,
  isUnreadable,
  normalizeHex,
  resolveTheme,
  themeIssues,
  toHex,
  type AutoColor,
  type ColorName,
  type Look,
  type Theme,
  type ThemeColors,
  type ThemeId,
} from '../rules/theme'
import { activeLook, applyTheme, colorOn, dress, lookIsLight, ownThemes, shownLook, tryTheme, worldLook, worldTheme } from '../settings/theme'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

const t = (key: string, data?: Record<string, unknown>) => game.i18n.format(`CRAWLSPACE.Theme.${key}`, data ?? {})
const esc = (text: string) => foundry.utils.escapeHTML(text)
const isAuto = (name: ColorName): name is AutoColor => (AUTO_COLORS as readonly string[]).includes(name)
const colorLabel = (name: string) => t(`Color.${name}`)
const lookName = (look: Look) => (typeof look === 'string' ? t(`Name.${look}`) : look.name)
/** Under Advanced: the status colors, then everything worked out from the others that isn't shown above. */
const ADVANCED: readonly ColorName[] = [...STATUS_COLORS, ...AUTO_COLORS.filter((name) => name !== 'panel')]
/** The row standing for whatever the GM has chosen. */
const GM_ROW = 'default'

/** A preset's own colors, for a copy to start from. What a theme works out by itself is left to it. */
function presetColors(id: ThemeId): ThemeColors {
  if (id === 'crawlspace') return { ...BUILT_IN }
  const probe = document.createElement('div')
  probe.className = 'crawl-theme-scope'
  probe.hidden = true
  dress(probe, id)
  document.body.append(probe)
  const colors = { ...BUILT_IN }
  for (const name of AUTO_COLORS) delete colors[name]
  for (const name of PICKED_COLORS) {
    colors[name] = toHex(colorOn(probe, `var(--crawl-theme-${name})`))
  }
  probe.remove()
  // Its windows show Foundry's parchment picture; this is that picture's color.
  if (id === 'foundry-light') colors.background = '#dad8cd'
  return colors
}

/** A scope with no theme of its own has the built-in colors. */
const standApart = (element: HTMLElement) => element.classList.toggle('crawl-theme-scope', isUnreadable(shownLook()))
Hooks.on('crawlspaceTheme', () => {
  const { element } = foundry.applications.instances.get('crawl-theme-editor') ?? {}
  if (element) standApart(element)
})

export class ColorThemeWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS: any = {
    id: 'crawl-theme-editor',
    classes: ['crawlspace', 'crawl-theme-editor'],
    position: { width: 980, height: 760 },
    window: { title: 'CRAWLSPACE.Theme.Menu.Name', icon: 'fa-solid fa-palette', resizable: true },
    actions: {
      pick: ColorThemeWindow.#onPick,
      copy: ColorThemeWindow.#onCopy,
      importFile: ColorThemeWindow.#onImport,
      exportFile: ColorThemeWindow.#onExport,
      remove: ColorThemeWindow.#onRemove,
      save: ColorThemeWindow.#onSave,
      use: ColorThemeWindow.#onUse,
      useForAll: ColorThemeWindow.#onUseForAll,
      resetTheme: ColorThemeWindow.#onResetTheme,
      resetColor: ColorThemeWindow.#onResetColor,
      fix: ColorThemeWindow.#onFix,
      fixAll: ColorThemeWindow.#onFixAll,
      match: ColorThemeWindow.#onMatch,
    },
  }

  static PARTS = { main: { template: 'systems/crawlspace/templates/apps/theme-editor.hbs', scrollable: ['.theme-list', '.theme-colors'] } }

  /** The row picked in the list: the GM's, a preset's id, or one of the user's own. */
  selected: string = GM_ROW
  /** The user's own theme being changed, as it is now. */
  draft: Theme | null = null
  /** The same theme as last saved. */
  #saved = ''
  /** In the tutorial: a theme made here lives only in this window, and nothing is kept or asked about. */
  practice = false
  #trying = false
  #advanced = false

  constructor(options: any = {}) {
    super(options)
    const own = game.settings.get('crawlspace', 'theme')
    this.#select(ownThemes().some((theme) => theme.id === own) || THEME_IDS.includes(own) ? own : GM_ROW)
  }

  get dirty() {
    return !!this.draft && JSON.stringify(this.draft) !== this.#saved
  }

  /** The theme on show. */
  get look(): Look {
    return this.draft ?? (this.selected === GM_ROW ? worldLook() : (this.selected as ThemeId))
  }

  #select(id: string) {
    this.draft = ownThemes().find((theme) => theme.id === id) ?? null
    this.selected = id
    this.#saved = JSON.stringify(this.draft)
  }

  // ---------- Showing ----------

  async _prepareContext() {
    const own = game.settings.get('crawlspace', 'theme')
    const themes = this.practice && this.draft ? [...ownThemes(), this.draft] : ownThemes()
    const using = themes.some((theme) => theme.id === own) || THEME_IDS.includes(own) ? own : GM_ROW
    const forAll = game.settings.get('crawlspace', 'themeDefault')
    const world = worldTheme()
    // The world's copy keeps no link to the GM's own theme but its name.
    const isForAll = (id: string, name: string) => (forAll === WORLD_THEME ? world?.name === name && !THEME_IDS.includes(id as ThemeId) : forAll === id)
    const row = (id: string, name: string, note = '') => ({ id, name, note, selected: id === this.selected, using: id === using, forAll: game.user.isGM && id !== GM_ROW && isForAll(id, name) })
    const color = (name: ColorName) => ({ name, label: colorLabel(name), hint: t(`ColorHint.${name}`), auto: isAuto(name) })
    const light = lookIsLight(activeLook())
    const { colorScheme } = game.settings.get('core', 'uiConfig')
    return {
      gmRow: row(GM_ROW, t('UseDefault'), lookName(worldLook())),
      presets: THEME_IDS.map((id) => row(id, t(`Name.${id}`))),
      own: themes.map((theme) => row(theme.id, theme.name)),
      full: !this.practice && themes.length >= THEME_LIMIT,
      limit: THEME_LIMIT,
      draft: this.draft,
      nameLimit: THEME_NAME_LIMIT,
      name: lookName(this.look),
      main: MAIN_COLORS.map(color),
      advanced: ADVANCED.map(color),
      advancedOpen: this.#advanced,
      trying: this.#trying,
      using: this.selected === using,
      canUseForAll: game.user.isGM && this.selected !== GM_ROW,
      matched: colorScheme.applications === (light ? 'light' : 'dark') && colorScheme.interface === (light ? 'light' : 'dark'),
      matchHint: t('MatchHint', { look: t(light ? 'Light' : 'Dark') }),
    }
  }

  async _onRender(context: any, options: any) {
    await super._onRender(context, options)
    const root = this.element as HTMLElement
    root.querySelector('.theme-try input')?.addEventListener('change', (event) => {
      this.#trying = (event.currentTarget as HTMLInputElement).checked
      this.#show()
    })
    root.querySelector('details')?.addEventListener('toggle', (event) => (this.#advanced = (event.currentTarget as HTMLDetailsElement).open))
    root.querySelector('input[name="name"]')?.addEventListener('input', (event) => {
      this.draft!.name = (event.currentTarget as HTMLInputElement).value
      this.#show()
    })
    root.querySelector('input[name="glow"]')?.addEventListener('change', (event) => {
      this.draft!.glow = (event.currentTarget as HTMLInputElement).checked
      this.#show()
    })
    for (const picker of root.querySelectorAll<any>('color-picker')) {
      // While typing or dragging, and once more when done; the picker itself takes codes only with their #.
      picker.addEventListener('input', (event: Event) => this.#pickColor(picker, (event.target as HTMLInputElement).value))
      picker.addEventListener('change', () => this.#pickColor(picker, picker.value, true))
    }
    this.#show()
  }

  /** On the frame, before it is placed. */
  async _renderFrame(options: any) {
    const frame = await super._renderFrame(options)
    standApart(frame)
    return frame
  }

  #pickColor(picker: HTMLElement, typed: string, done = false) {
    const hex = normalizeHex(typed)
    const row = picker.closest<HTMLElement>('.theme-color')!
    row.classList.toggle('bad-code', !hex)
    if (!hex || !this.draft) return
    const name = row.dataset.color as ColorName
    // An untouched color on Auto stays there.
    if (resolveTheme(this.draft.colors)[name] !== hex) this.draft.colors[name] = hex
    this.#show(done ? null : picker)
  }

  /** Brings the sample, the color fields, the warnings and the page up to date; `busy` is the field being typed in. */
  #show(busy: HTMLElement | null = null) {
    const root = this.element as HTMLElement
    const sample = root.querySelector<HTMLElement>('.crawl-theme-sample')
    if (sample) dress(sample, this.look)
    if (this.#trying) tryTheme(foundry.utils.deepClone(this.look))
    else tryTheme(null)
    if (!this.draft) return
    const all = resolveTheme(this.draft.colors)
    const issues = new Map(themeIssues(this.draft.colors).map((issue) => [issue.color, issue]))
    for (const row of root.querySelectorAll<HTMLElement>('.theme-color')) {
      const name = row.dataset.color as ColorName
      const picker = row.querySelector<any>('color-picker')
      if (picker !== busy && !row.classList.contains('bad-code') && picker.value !== all[name]) picker.value = all[name]
      row.classList.toggle('on-auto', isAuto(name) && !this.draft.colors[name])
      const issue = issues.get(name)
      const warning = row.querySelector<HTMLElement>('.theme-warning')!
      warning.hidden = !issue
      if (!issue) continue
      // Rounded down, so a near miss never reads as a pass.
      const ratio = (Math.floor(issue.ratio * 10) / 10).toFixed(1)
      warning.querySelector('span')!.textContent = t(issue.worst === 'white' ? 'HardUnderWhite' : 'HardToRead', { on: colorLabel(issue.worst), ratio, target: issue.target }) + (issue.fix ? '' : ` ${t('NoFix')}`)
      warning.querySelector<HTMLElement>('button')!.hidden = !issue.fix
    }
    const hiddenIssues = ADVANCED.filter((name) => issues.has(name)).length
    const count = root.querySelector<HTMLElement>('.advanced-issues')!
    count.hidden = !hiddenIssues
    count.textContent = String(hiddenIssues)
    root.querySelector<HTMLElement>('[data-action="fixAll"]')!.hidden = ![...issues.values()].some((issue) => issue.fix)
    root.querySelector<HTMLButtonElement>('[data-action="save"]')!.disabled = !this.dirty
  }

  // ---------- Keeping ----------

  async #store(themes: Theme[]) {
    await game.settings.set('crawlspace', 'themes', themes)
  }

  async #save() {
    if (!this.draft || this.practice) return
    const themes = ownThemes()
    const others = themes.filter((theme) => theme.id !== this.draft!.id)
    const before = themes.find((theme) => theme.id === this.draft!.id)?.name
    this.draft.name = freeName(this.draft.name, others.map((theme) => theme.name))
    await this.#store(themes.map((theme) => (theme.id === this.draft!.id ? this.draft! : theme)))
    this.#saved = JSON.stringify(this.draft)
    // The world has its own copy of the theme the GM gave everyone.
    if (game.user.isGM && game.settings.get('crawlspace', 'themeDefault') === WORLD_THEME && worldTheme()?.name === before) await game.settings.set('crawlspace', 'themeWorld', this.draft)
  }

  /** Adds a theme to the user's own and opens it. */
  async #add(theme: Theme) {
    if (this.practice) {
      this.draft = theme
      this.selected = theme.id
      return void (await this.render())
    }
    const themes = ownThemes()
    if (themes.length >= THEME_LIMIT) return ui.notifications.warn(t('Full', { limit: THEME_LIMIT }))
    theme.name = freeName(theme.name, themes.map((entry) => entry.name))
    await this.#store([...themes, theme])
    this.#select(theme.id)
    await this.render()
  }

  /** Asks about unsaved changes. False when the user would rather stay. */
  async #leave() {
    if (this.practice || !this.dirty) return true
    const answer = await foundry.applications.api.DialogV2.wait({
      window: { title: t('Unsaved') },
      content: `<p>${esc(t('UnsavedText', { name: this.draft!.name }))}</p>`,
      buttons: [
        { action: 'save', label: t('Save'), icon: 'fa-solid fa-floppy-disk', default: true },
        { action: 'discard', label: t('Discard'), icon: 'fa-solid fa-trash' },
        { action: 'stay', label: t('KeepEditing'), icon: 'fa-solid fa-pen' },
      ],
      rejectClose: false,
    })
    if (answer === 'save') await this.#save()
    return answer === 'save' || answer === 'discard'
  }

  async close(options: any = {}) {
    if (this.rendered && !options.submitted && !(await this.#leave())) return this
    tryTheme(null)
    return super.close(options)
  }

  // ---------- Buttons ----------

  static async #onPick(this: ColorThemeWindow, _event: Event, target: HTMLElement) {
    const id = target.dataset.id!
    if (id === this.selected || !(await this.#leave())) return
    this.#select(id)
    await this.render()
  }

  static async #onCopy(this: ColorThemeWindow) {
    const look = foundry.utils.deepClone(this.look) as Look
    if (!(await this.#leave())) return
    const id = foundry.utils.randomID()
    const name = t('CopyOf', { name: lookName(look) })
    await this.#add(typeof look === 'string' ? { id, name, from: look, glow: look === 'crawlspace', colors: presetColors(look) } : { ...look, id, name })
  }

  static #onImport(this: ColorThemeWindow) {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.addEventListener('change', async () => {
      const file = input.files?.[0]
      if (!file) return
      const theme = importTheme(await foundry.utils.readTextFromFile(file), foundry.utils.randomID())
      if (!theme) return ui.notifications.error(t('NotATheme', { file: file.name }))
      if (await this.#leave()) await this.#add(theme)
    })
    input.click()
  }

  static #onExport(this: ColorThemeWindow) {
    if (!this.draft) return
    foundry.utils.saveDataToFile(exportTheme(this.draft), 'application/json', `crawlspace-theme-${(this.draft.name as any).slugify({ strict: true }) || 'custom'}.json`)
  }

  static async #onRemove(this: ColorThemeWindow) {
    const { draft } = this
    if (!draft) return
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t('Remove') }, content: `<p>${esc(t('RemoveText', { name: draft.name }))}</p>`, rejectClose: false })
    if (!yes) return
    if (game.settings.get('crawlspace', 'theme') === draft.id) await game.settings.set('crawlspace', 'theme', GM_ROW)
    await this.#store(ownThemes().filter((theme) => theme.id !== draft.id))
    this.#select(GM_ROW)
    await this.render()
  }

  static async #onSave(this: ColorThemeWindow) {
    await this.#save()
    await this.render()
  }

  static async #onUse(this: ColorThemeWindow) {
    if (this.dirty) await this.#save()
    await game.settings.set('crawlspace', 'theme', this.selected)
    await this.render()
  }

  static async #onUseForAll(this: ColorThemeWindow) {
    if (!game.user.isGM) return
    if (this.dirty) await this.#save()
    if (this.draft) await game.settings.set('crawlspace', 'themeWorld', this.draft)
    await game.settings.set('crawlspace', 'themeDefault', this.draft ? WORLD_THEME : this.selected)
    ui.notifications.info(t('ForAllDone', { name: lookName(this.look) }))
    await this.render()
  }

  static #onResetTheme(this: ColorThemeWindow) {
    if (!this.draft) return
    this.draft.colors = presetColors(this.draft.from)
    this.draft.glow = this.draft.from === 'crawlspace'
    void this.render()
  }

  static #onResetColor(this: ColorThemeWindow, _event: Event, target: HTMLElement) {
    const row = target.closest<HTMLElement>('.theme-color')!
    const name = row.dataset.color as ColorName
    row.classList.remove('bad-code')
    if (isAuto(name)) delete this.draft!.colors[name]
    else this.draft!.colors[name] = presetColors(this.draft!.from)[name]
    this.#show()
  }

  static #onFix(this: ColorThemeWindow, _event: Event, target: HTMLElement) {
    this.#fix([target.closest<HTMLElement>('.theme-color')!.dataset.color as ColorName])
  }

  static #onFixAll(this: ColorThemeWindow) {
    this.#fix()
  }

  #fix(only?: ColorName[]) {
    for (const { color, fix } of themeIssues(this.draft!.colors)) if (fix && (!only || only.includes(color))) this.draft!.colors[color] = fix
    this.#show()
  }

  static async #onMatch(this: ColorThemeWindow) {
    const look = lookIsLight(activeLook()) ? 'light' : 'dark'
    await game.settings.set('core', 'uiConfig', { ...game.settings.get('core', 'uiConfig'), colorScheme: { applications: look, interface: look } })
    applyTheme()
    ui.notifications.info(t('Matched', { look: t(look === 'light' ? 'Light' : 'Dark') }))
    await this.render()
  }
}
