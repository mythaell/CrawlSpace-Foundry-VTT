/**
 * Plays a tutorial (rules/tutorials.ts): dims the screen, lights the window and the part a step is about, and shows a
 * card beside it. Foundry's own tours block every click, so this has its own overlay with a real hole in it: on a step
 * to press, the click reaches the real button. Everything else is blocked, so nothing is rolled, spent or changed.
 *
 * A step says what it needs (a sidebar tab, a window, that window's tab), and that is set up each time the step shows.
 * So the arrow keys work both ways, and a chapter can start anywhere. Windows a step doesn't use are only hidden, and
 * come back when the tutorial ends.
 */
import { chapterStart, clip, flatSteps, holePath, maskPath, maySee, pad, placeCard, union, type FlatStep, type Rect, type Tutorial, type TutorialContext } from '../rules/tutorials'
import { restoreControls, restoreHud } from './kit'
import { closeStage } from './stage'
import { clearPractice } from './practice'
import { progressOf, saveProgress, tutorialById } from './registry'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Tutorial.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Tutorial.${key}`))
const HIDDEN = 'crawl-tutorial-hidden'
const PADDING = 6
/** The floating minimaps: CrawlSpace's own and the Atlas module's. */
const MINIMAPS = '#crawl-minimap, #crawlspace-atlas-minimap'
/** What floats over the scene, and can be dragged onto a button a step points at. */
const FLOATING = `${MINIMAPS}, #crawl-action-hud, #crawl-frames, #crawlspace-timers, #crawl-boss-bar`

let running: TutorialRunner | null = null
let starting = false

export const activeTutorial = () => running?.tutorial.id ?? null
export const stopTutorial = () => running?.stop()

/** Starts a tutorial at a chapter (the first one by default). `onEnd` hears whether it was played to the end. */
export async function startTutorial(id: string, chapterId?: string | null, onEnd?: (finished: boolean) => void) {
  const tutorial = tutorialById(id)
  if (!tutorial || !maySee(tutorial, game.user.isGM, (permission) => game.user.can(permission))) return
  if (tutorial.open) return void tutorial.open()
  if (foundry.nue.Tour.tourInProgress) return void ui.notifications.warn(t('TourRunning'))
  const context = tutorial.context?.() ?? {}
  const missing = tutorial.missing?.(context)
  if (missing) return void ui.notifications.warn(game.i18n.localize(missing))
  if (starting) return
  starting = true
  try {
    await running?.stop()
    const before = framedApps()
    if ((await tutorial.start?.(context)) === false) {
      ui.notifications.warn(t('NoRoom'))
      return void (await cleanUp(tutorial, context))
    }
    running = new TutorialRunner(tutorial, context, before, onEnd)
  } catch (error) {
    console.error(`CrawlSpace | tutorial ${tutorial.id}`, error)
    ui.notifications.error(t('Broken'))
    await cleanUp(tutorial, context)
    return
  } finally {
    starting = false
  }
  await running.go(chapterStart(tutorial, chapterId))
}

/** Puts back what the tutorial changed, and deletes its practice documents. */
async function cleanUp(tutorial: Tutorial, context: TutorialContext) {
  try {
    await tutorial.end?.(context)
  } catch (error) {
    console.error(`CrawlSpace | tutorial ${tutorial.id}`, error)
  }
  await restoreControls()
  await restoreHud()
  if (context.staged) await closeStage(context)
  await clearPractice()
}

/** Every window that can be in the way. The Action HUD has a frame too, but it is part of the screen, like the minimap. */
const isWindow = (app: any) => !!app.hasFrame && app.id !== 'crawl-action-hud' && app.element?.ownerDocument === document
const framedApps = (): any[] => [...foundry.applications.instances.values()].filter(isWindow)

/** A keybinding's key as its cap reads, such as T for core.target. */
export function keyName(binding: string) {
  const [namespace, action] = binding.split('.')
  const key = game.keybindings.get(namespace, action)?.[0]?.key
  return key ? foundry.helpers.interaction.KeyboardManager.getKeycodeDisplayString(key) : '?'
}
const isKey = (event: KeyboardEvent, binding: string) => {
  const [namespace, action] = binding.split('.')
  return !event.repeat && (game.keybindings.get(namespace, action) ?? []).some((entry: any) => entry.key === event.code)
}

const rectOf = (element: Element): Rect => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left, top, width, height }
}

/** The part of an element that shows: cut to every scrolling or clipping box around it. */
function shownRect(element: Element): Rect | null {
  let rect: Rect | null = rectOf(element)
  if (!rect.width || !rect.height) return null
  for (let box = element.parentElement; rect && box && box !== document.body; box = box.parentElement) {
    if (getComputedStyle(box).overflow !== 'visible') rect = clip(rect, rectOf(box))
  }
  return rect
}

const hasSize = (element: Element) => element.getClientRects().length > 0

/** Scrolls only the element's own scrolling box; scrollIntoView could also shift Foundry's page. */
function bringIntoView(elements: Element[]) {
  let box = elements[0].parentElement
  while (box && box !== document.body && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
  if (!box || box === document.body) return
  const view = rectOf(box)
  const rect = union(elements.map(rectOf))!
  const room = view.height - rect.height
  if (rect.top >= view.top + PADDING && rect.top + rect.height <= view.top + view.height - PADDING) return
  box.scrollTop += rect.top - view.top - Math.max(PADDING * 2, room / 2)
}

/** A directory entry inside closed folders, or filtered out by a search, is brought back into the list. */
function revealEntry(element: HTMLElement) {
  for (let folder = element.closest<HTMLElement>('.folder:not(.expanded)'); folder; folder = folder.parentElement?.closest<HTMLElement>('.folder:not(.expanded)') ?? null) {
    folder.classList.add('expanded')
    if (folder.dataset.uuid) game.folders._expanded[folder.dataset.uuid] = true
  }
  if (hasSize(element)) return
  const search = element.closest('.sidebar-tab')?.querySelector<HTMLInputElement>('input[type=search]')
  if (!search?.value) return
  search.value = ''
  search.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Two windows next to each other, for dragging from one to the other. The sidebar keeps its room when there is enough. */
function sideBySide(left: any, right: any) {
  const [a, b] = [left, right].map((app) => app.element.getBoundingClientRect())
  if (a.right <= b.left) return
  const room = window.innerWidth
  // The one on the left gives up width when there isn't room for both.
  const width = Math.floor(Math.min(a.width, Math.max(420, room - b.width - 10)))
  const start = Math.max(0, Math.floor((room - width - b.width - 10) / 2))
  left.setPosition({ left: start, top: 40, width })
  right.setPosition({ left: Math.min(Math.max(0, room - Math.floor(b.width)), start + width + 10), top: 40 })
  left.bringToFront()
  right.bringToFront()
}

class TutorialRunner {
  readonly steps: FlatStep[]
  #index = -1
  /** Goes up with every move, so a slow one that was overtaken stops. */
  #move = 0
  #ended = false
  /** While a step is being set up, clicks are the tutorial's own. */
  #preparing = false
  readonly #before: Set<any>
  #app: any = null
  #targets: HTMLElement[] = []
  /** A drag step's second window, and what is dragged out of it. */
  #beside: any = null
  #from: HTMLElement[] = []
  #cleaned: Promise<void> | null = null
  #shown: { lit: Rect | null; target: Rect | null } = { lit: null, target: null }
  #placedFor = ''
  #frame = 0
  #drawnAt = 0
  /** Where the highlighted part of the canvas is now, for clicks on it. */
  #spot: Rect | null = null
  #hook = 0
  readonly #root = document.createElement('div')
  readonly #abort = new AbortController()

  constructor(
    readonly tutorial: Tutorial,
    readonly context: TutorialContext,
    before: any[],
    readonly onEnd?: (finished: boolean) => void,
  ) {
    this.#before = new Set(before)
    this.steps = flatSteps(tutorial)
    this.#root.id = 'crawl-tutorial'
    this.#root.innerHTML = `
      <svg aria-hidden="true"><path class="shade" fill-rule="evenodd"/><path class="shade-window" fill-rule="evenodd"/><path class="blocker" fill-rule="evenodd"/></svg>
      <div class="ring"></div>
      <div class="ring from" hidden></div>
      <section class="card" role="dialog" aria-live="polite" aria-labelledby="crawl-tutorial-title"></section>`
    document.body.append(this.#root)
    const options = { capture: true, signal: this.#abort.signal }
    window.addEventListener('keydown', (event) => this.#onKey(event), options)
    document.addEventListener('click', (event) => this.#onClick(event), options)
    // Highlighted rows can be dragged and have right-click menus; neither is part of a step.
    for (const type of ['dragstart', 'contextmenu'] as const)
      document.addEventListener(type, (event) => {
        // A setup opening a menu for someone who skipped the right-click.
        if (type === 'contextmenu' && this.#preparing) return
        if (type === 'contextmenu' && this.#step?.step.right && this.#targets.some((element) => element.contains(event.target as Node))) {
          this.context.pressed = true
          setTimeout(() => !this.#ended && void this.next())
          return
        }
        if (type === 'dragstart' && !this.#preparing && this.#from.some((element) => element.contains(event.target as Node))) return
        event.preventDefault()
        event.stopImmediatePropagation()
      }, options)
    // The drop goes on to the real window first, like a press.
    document.addEventListener('drop', (event) => {
      if (!this.#from.length || this.#preparing || !this.#targets.some((element) => element.contains(event.target as Node))) return
      this.context.pressed = true
      setTimeout(() => !this.#ended && void this.next())
    }, options)
    // A window that opens while a step shows (a roll's, or an attack card's) stays out of the way until its own step.
    this.#hook = Hooks.on('renderApplicationV2', (app: any) => {
      if (!this.#ended && !this.#preparing && app !== this.#app && isWindow(app)) app.element.classList.add(HIDDEN)
    })
    this.#frame = requestAnimationFrame(() => this.#draw())
  }

  get #step() {
    return this.steps[this.#index]
  }

  /** Shows a step. `direction` is the way to keep going past optional steps with nothing to show. */
  async go(index: number, direction: 1 | -1 = 1): Promise<void> {
    const move = ++this.#move
    const overtaken = () => this.#ended || move !== this.#move
    if (this.#step?.step.use) this.#clearFilters()
    try {
      for (; ; index += direction) {
        if (index < 0) index = 0
        if (index >= this.steps.length) return await this.#finish()
        const entry = this.steps[index]
        this.#preparing = true
        const ready = await this.#prepare(entry, overtaken)
        if (overtaken()) return
        if (!ready) {
          // Going back past the first step has nowhere to land, so turn around.
          if (index === 0) direction = 1
          continue
        }
        const from = this.#step
        this.#index = index
        this.#preparing = false
        this.context.pressed = false
        this.#show()
        if (direction === 1 && from && from.chapterIndex < entry.chapterIndex) void this.#markDone(from, entry)
        return
      }
    } catch (error) {
      console.error(`CrawlSpace | tutorial ${this.tutorial.id}`, error)
      if (overtaken()) return
      ui.notifications.error(t('Broken'))
      await this.stop()
    }
  }

  next = () => this.go(Math.max(0, this.#index) + 1)
  back = () => (this.#index > 0 ? this.go(this.#index - 1, -1) : Promise.resolve())

  /** A search or filter tried on a step would hide the rows later steps point at. */
  #clearFilters() {
    for (const element of this.#targets) {
      const search = element.querySelector<HTMLInputElement>('[data-filter-search]')
      if (search?.value) {
        search.value = ''
        search.dispatchEvent(new Event('input', { bubbles: true }))
      }
      for (const all of element.querySelectorAll<HTMLElement>('[data-action="setFilter"][data-filter-value=""]')) all.click()
    }
  }

  /** Sets up what a step needs. False when an optional step has nothing to show. */
  async #prepare({ step }: FlatStep, overtaken: () => boolean) {
    game.tooltip.deactivate()
    // Back in view, for this step to find what it points at.
    for (const float of document.querySelectorAll(FLOATING)) float.classList.remove(HIDDEN)
    // A menu left open by the step before.
    if (!String(step.target ?? '').startsWith('#context-menu')) await ui.context?.close({ animate: false })
    if (step.sidebar) {
      ui.sidebar.expand()
      ui.sidebar.changeTab(step.sidebar, 'primary')
    }
    if (step.setup) await this.tutorial.setups?.[step.setup]?.(this.context)
    if (overtaken()) return true
    const app = step.window ? await this.tutorial.windows?.[step.window]?.(this.context) : null
    if (overtaken()) return true
    if (step.window && !app && step.optional) return false
    if (app) {
      if (!app.rendered) await app.render({ force: true })
      if (app.window?.windowId) await app.attachWindow()
      if (app.minimized) await app.maximize()
      if (overtaken()) return true
      // CrawlSpace's sheets call their tab group 'primary'; Foundry's own windows use other names.
      const group = step.tab && (app.element.querySelector(`.tab[data-tab="${step.tab}"]`)?.dataset.group ?? 'primary')
      if (group && app.tabGroups?.[group] !== step.tab) app.changeTab(step.tab, group)
      app.element.classList.remove(HIDDEN)
      app.bringToFront()
    }
    const beside = app && step.beside ? await this.tutorial.windows?.[step.beside]?.(this.context) : null
    if (overtaken()) return true
    if (beside) {
      if (!beside.rendered) await beside.render({ force: true })
      if (beside.minimized) await beside.maximize()
      sideBySide(beside, app)
      if (overtaken()) return true
    }
    for (const other of framedApps()) other.element.classList.toggle(HIDDEN, other !== app && other !== beside)

    const targets = step.target ? await this.#find(step, app, overtaken) : []
    if (overtaken()) return true
    if (step.optional && (step.target ? !targets.length : step.spot ? !this.tutorial.spots?.[step.spot]?.(this.context) : !app)) return false
    // A minimap can sit over the sidebar's tabs and would take the click.
    const inWay = !!app || !!step.sidebar || targets.some((element) => element.closest('#sidebar'))
    for (const map of document.querySelectorAll(MINIMAPS)) map.classList.toggle(HIDDEN, inWay)
    // The same goes for anything else dragged over what this step points at.
    const spot = step.spot ? this.tutorial.spots?.[step.spot]?.(this.context) : null
    const lit = [...targets.map((element) => element.getBoundingClientRect()), ...(spot ? [spot] : [])]
    for (const float of document.querySelectorAll<HTMLElement>(FLOATING)) {
      if (inWay && float.matches(MINIMAPS)) continue
      const box = float.getBoundingClientRect()
      const covers = lit.some((rect) => rect.left < box.right && rect.left + rect.width > box.left && rect.top < box.bottom && rect.top + rect.height > box.top)
      float.classList.toggle(HIDDEN, covers && !targets.some((element) => float.contains(element) || element.contains(float)))
    }
    this.#app = app
    this.#targets = targets
    this.#beside = beside
    this.#from = step.from ? this.#query({ ...step, target: step.from, span: false }, beside) : []
    if (this.#from.length) bringIntoView(this.#from)
    if (targets.length) bringIntoView(targets)
    return true
  }

  #query(step: FlatStep['step'], app: any): HTMLElement[] {
    const selector = typeof step.target === 'function' ? step.target(this.context) : step.target
    if (!selector) return []
    // A window's three-dot menu opens on the page, not in the window.
    const scope: ParentNode = selector.startsWith('#context-menu') ? document : (app?.element ?? document)
    const all = [...scope.querySelectorAll<HTMLElement>(selector)]
    if (!app) all.forEach(revealEntry)
    const visible = all.filter(hasSize)
    return step.span ? visible : visible.slice(0, 1)
  }

  /** The step's target; one that must be there gets a moment to be drawn. */
  async #find(step: FlatStep['step'], app: any, overtaken: () => boolean) {
    for (let tries = step.optional ? 1 : 60; ; ) {
      const found = this.#query(step, app)
      if (found.length || --tries <= 0 || overtaken()) return found
      await new Promise((resolve) => setTimeout(resolve, 75))
    }
  }

  /**
   * Foundry's menus are popovers, which the browser draws over the whole page whatever its z-index. A step about one makes
   * the tutorial a popover too, opened after the menu and so in front of it.
   */
  #raise(over: boolean) {
    if (this.#root.matches(':popover-open')) this.#root.hidePopover()
    if (!over) return this.#root.removeAttribute('popover')
    this.#root.setAttribute('popover', 'manual')
    this.#root.showPopover()
  }

  #show() {
    const { chapter, step, chapterIndex, stepIndex } = this.#step
    const { tutorial } = this
    const key = `${tutorial.key}.${chapter.id}`
    const text = (path: string) => game.i18n.format(path, Object.fromEntries(Object.entries(this.context.data ?? {}).map(([name, value]) => [name, foundry.utils.escapeHTML(String(value))])))
    const last = this.#index === this.steps.length - 1
    const prompt = step.key ? t('KeyPrompt', { key: keyName(step.key) }) : step.press ? t('PressPrompt') : step.right ? t('RightPrompt') : step.from ? t('DragPrompt') : step.use ? t('UsePrompt') : ''
    const card = this.#root.querySelector<HTMLElement>('.card')!
    card.innerHTML = `
      <header><span class="where">${text(`${tutorial.key}.Title`)} · ${text(`${key}.Title`)}</span><button type="button" class="exit" data-do="exit" aria-label="${t('Exit')}"><i class="fa-solid fa-xmark"></i></button></header>
      <h3 id="crawl-tutorial-title">${text(`${key}.${step.id}.Title`)}</h3>
      <p>${text(`${key}.${step.id}.Text`)}</p>
      ${prompt ? `<p class="prompt"><i class="fa-solid ${step.key ? 'fa-keyboard' : step.from ? 'fa-hand' : step.press || step.right ? 'fa-hand-pointer' : 'fa-arrow-pointer'}"></i> ${prompt}</p>` : ''}
      <div class="bar" aria-hidden="true"><i style="width: ${Math.floor(((stepIndex + 1) / chapter.steps.length) * 100)}%"></i></div>
      <footer>
        <span class="count">${t('Count', { chapter: chapterIndex + 1, chapters: tutorial.chapters.length })}</span>
        <button type="button" data-do="back" ${this.#index ? '' : 'disabled'}><i class="fa-solid fa-arrow-left"></i> ${t('Back')}</button>
        <button type="button" class="next" data-do="next">${last ? t('Finish') : t('Next')} <i class="fa-solid ${last ? 'fa-check' : 'fa-arrow-right'}"></i></button>
      </footer>`
    this.#root.classList.toggle('pressing', !!(step.press || step.right || step.key || step.from))
    this.#root.dataset.step = `${chapter.id}.${step.id}`
    this.#raise(this.#targets.some((element) => element.closest('[popover]')))
    this.#placedFor = ''
    card.querySelector<HTMLElement>('.next')!.focus({ preventScroll: true })
    this.#draw(true)
  }

  /** Follows the window and the highlighted part every frame: sheets redraw, and the sidebar slides open. */
  #draw(once = false) {
    if (this.#ended) return
    if (!once) this.#frame = requestAnimationFrame(() => this.#draw())
    const step = this.#step?.step
    if (!step) return
    const view = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
    const lit = this.#app?.element?.isConnected ? rectOf(this.#app.element) : null
    if (step.target && !this.#targets.some((element) => element.isConnected && hasSize(element))) this.#targets = this.#query(step, this.#app)
    const found = union(this.#targets.map(shownRect).filter((rect): rect is Rect => !!rect))
    const spotted = step.spot ? this.tutorial.spots?.[step.spot]?.(this.context) : null
    const target = (spotted || found) && clip(pad((spotted || found)!, PADDING), view)

    // By time, not by frame, so the highlight arrives as fast on a slow computer.
    const now = performance.now()
    const share = 1 - Math.exp(-(now - this.#drawnAt) / 60)
    this.#drawnAt = now
    const still = document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches
    const ease = (from: Rect | null, to: Rect | null): Rect | null => {
      if (!to || !from || still) return to
      const toward = (a: number, b: number) => (Math.abs(b - a) < 0.5 ? b : a + (b - a) * share)
      return { left: toward(from.left, to.left), top: toward(from.top, to.top), width: toward(from.width, to.width), height: toward(from.height, to.height) }
    }
    this.#shown = { lit, target: ease(this.#shown.target, target) }
    const spot = this.#shown.target
    this.#spot = spotted ? target : null

    const path = (name: string, d: string) => this.#root.querySelector(`.${name}`)!.setAttribute('d', d)
    if (step.from && !this.#from.some((element) => element.isConnected && hasSize(element))) this.#from = this.#query({ ...step, target: step.from, span: false }, this.#beside)
    const dragged = union(this.#from.map(shownRect).filter((rect): rect is Rect => !!rect))
    // On a small screen the main window lies over part of the second one. Lit twice, that part would go dark.
    const over = this.#beside && this.#app?.element?.isConnected ? rectOf(this.#app.element) : null
    const uncovered = (rect: Rect | null) => (rect && over && rect.left < over.left ? { ...rect, width: Math.min(rect.width, over.left - rect.left) } : rect)
    const from = uncovered(dragged && clip(pad(dragged, PADDING), view))
    const second = this.#beside?.element?.isConnected ? uncovered(rectOf(this.#beside.element)) : null
    path('shade', maskPath(view, lit ?? spot, lit ? 14 : 8) + holePath(second ?? from, second ? 14 : 8))
    path('shade-window', (lit && spot ? maskPath(lit, spot, 8, 14) : '') + (second && from ? maskPath(second, from, 8, 14) : ''))
    // The hole that lets clicks through never lags behind the thing under it.
    path('blocker', maskPath(view, step.press || step.right || step.use || step.key || step.from ? target : null) + holePath(from))
    const circle = (selector: string, rect: Rect | null) => {
      const ring = this.#root.querySelector<HTMLElement>(selector)!
      ring.hidden = !rect
      if (rect) Object.assign(ring.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` })
    }
    circle('.ring:not(.from)', spot)
    circle('.ring.from', from)

    const card = this.#root.querySelector<HTMLElement>('.card')!
    const size = { width: card.offsetWidth, height: card.offsetHeight }
    const placedFor = JSON.stringify([target, lit, from, size, view].map((rect) => rect && Object.values(rect).map(Math.floor)))
    if (placedFor === this.#placedFor) return
    this.#placedFor = placedFor
    const { left, top } = placeCard(size, view, target && from ? union([target, from]) : target, lit)
    Object.assign(card.style, { left: `${Math.floor(left)}px`, top: `${Math.floor(top)}px` })
  }

  #onClick(event: MouseEvent) {
    const target = event.target as HTMLElement
    const button = target.closest<HTMLElement>('#crawl-tutorial [data-do]')
    if (button) {
      event.stopImmediatePropagation()
      if (button.dataset.do === 'next') void this.next()
      else if (button.dataset.do === 'back') void this.back()
      else void this.stop()
      return
    }
    // The press goes on to the real button first; the next step then finishes whatever it started.
    const { step } = this.#step ?? {}
    // Looked up again when it isn't there: a toolbar may have drawn its buttons anew since the last frame.
    const onSpot = () => {
      const spot = this.#spot
      return !!spot && target.closest('#board') !== null && event.clientX >= spot.left && event.clientX <= spot.left + spot.width && event.clientY >= spot.top && event.clientY <= spot.top + spot.height
    }
    const pressed = () => onSpot() || [this.#targets, this.#query(step!, this.#app)].some((found) => found.some((element) => element.contains(target)))
    if (!this.#preparing && step?.press && pressed()) {
      this.context.pressed = true
      setTimeout(() => !this.#ended && void this.next())
    }
  }

  /** Every key belongs to the tutorial, except typing in a highlighted field and the browser's own shortcuts. */
  #onKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    const typing = target.matches?.('input, textarea, select') && this.#targets.some((element) => element.contains(target))
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopImmediatePropagation()
      return void this.stop()
    }
    // Shift is held to read a token's card, and changes nothing by itself.
    if (event.key === 'Shift') return
    // The step's own key goes on to Foundry, as long as the highlighted token is the one pointed at.
    const { step } = this.#step ?? {}
    if (step?.key && !this.#preparing && !typing && isKey(event, step.key)) {
      if (!canvas.tokens?.hover) return void event.stopImmediatePropagation()
      this.context.pressed = true
      setTimeout(() => !this.#ended && void this.next())
      return
    }
    event.stopImmediatePropagation()
    if (typing && (target as HTMLInputElement).value) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      if (!event.repeat) void (event.key === 'ArrowRight' ? this.next() : this.back())
    } else if (event.key === 'Tab') {
      // Tab stays on the card's buttons.
      event.preventDefault()
      const buttons = [...this.#root.querySelectorAll<HTMLElement>('.card button:not(:disabled)')]
      const at = buttons.indexOf(document.activeElement as HTMLElement)
      buttons[(at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus()
    }
  }

  async #markDone(from: FlatStep, to: FlatStep) {
    const { done } = progressOf(this.tutorial)
    await saveProgress(this.tutorial, { done: [...new Set([...done, from.chapter.id])], at: to.chapter.id })
  }

  async #finish() {
    const from = this.#step
    await this.#close()
    const { done } = progressOf(this.tutorial)
    if (from) await saveProgress(this.tutorial, { done: [...new Set([...done, from.chapter.id])], at: null })
    this.onEnd?.(true)
  }

  /** Leaves early, to be resumed at this chapter. */
  async stop() {
    if (this.#ended) return void (await this.#cleaned)
    const entry = this.#step
    await this.#close()
    if (entry) {
      await saveProgress(this.tutorial, { at: entry.chapter.id })
      ui.notifications.info(t('Stopped'))
    }
    this.onEnd?.(false)
  }

  async #close() {
    this.#ended = true
    this.#abort.abort()
    cancelAnimationFrame(this.#frame)
    Hooks.off('renderApplicationV2', this.#hook)
    this.#root.remove()
    void ui.context?.close({ animate: false })
    for (const float of document.querySelectorAll(FLOATING)) float.classList.remove(HIDDEN)
    for (const app of framedApps()) {
      // Windows the user had open come back; ones the tutorial opened go.
      if (!this.tutorial.keepWindows && !this.#before.has(app)) void app.close({ animate: false })
      else app.element.classList.remove(HIDDEN)
    }
    if (running === this) running = null
    this.#cleaned = cleanUp(this.tutorial, this.context)
    await this.#cleaned
  }
}
