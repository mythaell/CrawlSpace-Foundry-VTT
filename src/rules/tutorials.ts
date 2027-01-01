/**
 * The plain parts of the in-game tutorials (tutorials/runner.ts shows them, apps/tutorial-browser.ts lists them): what a
 * tutorial is made of, how long it takes, where its card goes, what is dimmed, and what a player has finished.
 *
 * Text comes from the language file by key. A tutorial's `key` holds Title and Summary, each chapter adds its id
 * (`<key>.<chapter>.Title`), and each step adds its own (`<key>.<chapter>.<step>.Title` and `.Text`).
 */

/** `data` fills the {words} in a tutorial's text. `pressed` is on while a step gets ready because the user pressed the one before. */
export type TutorialContext = { data?: Record<string, unknown>; pressed?: boolean; [key: string]: any }

export type TutorialStep = {
  id: string
  /** The Foundry sidebar tab this step needs open. */
  sidebar?: string
  /** One of the tutorial's windows: opened, brought to the front and lit while the rest of the screen is dim. */
  window?: string
  /** The tab of that window this step needs. */
  tab?: string
  /** What to highlight: the first visible match inside the window (or on the page, without one). */
  target?: string | ((context: TutorialContext) => string)
  /** Highlight something drawn on the canvas instead: one of the tutorial's `spots`. */
  spot?: string
  /** One of the tutorial's `setups`, run each time the step shows, before its window opens. It must be safe to repeat. */
  setup?: string
  /** Highlight every match together instead of the first. */
  span?: boolean
  /** The user presses the highlighted thing to go on. */
  press?: boolean
  /** The user right-clicks the highlighted thing to go on, which opens its menu. */
  right?: boolean
  /** A keybinding to press while pointing at the highlighted token, such as 'core.target', to go on. */
  key?: string
  /** Drag this onto the highlighted thing to go on: it is lit as well, in the `beside` window or anywhere on the page. */
  from?: string | ((context: TutorialContext) => string)
  /** A second of the tutorial's windows, shown to the left of the first. */
  beside?: string
  /** The highlighted area works while this step shows. Only for things that change nothing. */
  use?: boolean
  /** Skipped when its target isn't there, such as an attack row on a crawler with no attacks. */
  optional?: boolean
}

export type TutorialChapter = { id: string; steps: TutorialStep[] }

export type Tutorial = {
  id: string
  /** 'player', 'create' (making items, actors and journals), 'gm', 'effects' (a guide to each rule), or a module's id. */
  group: string
  /** A language key: the heading its cards sit under inside the group. */
  section?: string
  /** A player sees it only with this Foundry permission, such as 'ITEM_CREATE'. The GM always does. */
  needs?: string
  /** Only the GM sees it. The 'gm' group always is. */
  gmOnly?: boolean
  icon: string
  /** Language key prefix. */
  key: string
  chapters: TutorialChapter[]
  /** Nothing to play: its card opens a window to look things up in. It has no chapters. */
  open?: () => unknown
  /** What the steps work on, gathered when the tutorial starts. */
  context?: () => TutorialContext
  /** A language key saying what must exist first, or null when it can start. */
  missing?: (context: TutorialContext) => string | null
  /** The windows its steps use, by name. */
  windows?: Record<string, (context: TutorialContext) => any>
  /** Windows it opened stay open at the end. Otherwise they are closed. */
  keepWindows?: boolean
  /** What steps get ready before they show, by name. */
  setups?: Record<string, (context: TutorialContext) => unknown>
  /** Where things on the canvas are on the screen, by name. */
  spots?: Record<string, (context: TutorialContext) => Rect | null>
  /** Runs once before the first step, such as making practice documents (tutorials/practice.ts). False stops it there. */
  start?: (context: TutorialContext) => unknown
  /** Runs once when the tutorial ends in any way. Practice documents are deleted after it. */
  end?: (context: TutorialContext) => unknown
}

export type FlatStep = { chapter: TutorialChapter; step: TutorialStep; chapterIndex: number; stepIndex: number }
export type Rect = { left: number; top: number; width: number; height: number }

/** Every step in order, across the chapters. */
export const flatSteps = (tutorial: Tutorial): FlatStep[] =>
  tutorial.chapters.flatMap((chapter, chapterIndex) => chapter.steps.map((step, stepIndex) => ({ chapter, step, chapterIndex, stepIndex })))

/** Where a chapter starts in the flat list; an unknown chapter starts at the beginning. */
export const chapterStart = (tutorial: Tutorial, chapterId?: string | null) =>
  Math.max(0, flatSteps(tutorial).findIndex((entry) => entry.chapter.id === chapterId))

/** Every language key a tutorial needs. */
export function tutorialKeys(tutorial: Tutorial): string[] {
  const keys = [`${tutorial.key}.Title`, `${tutorial.key}.Summary`]
  for (const chapter of tutorial.chapters) {
    keys.push(`${tutorial.key}.${chapter.id}.Title`)
    for (const step of chapter.steps) keys.push(`${tutorial.key}.${chapter.id}.${step.id}.Title`, `${tutorial.key}.${chapter.id}.${step.id}.Text`)
  }
  return keys
}

/** Seconds to get through a chapter: reading at 200 words a minute, plus two seconds a step to find the place. */
export function chapterSeconds(tutorial: Tutorial, chapter: TutorialChapter, text: (key: string) => string) {
  const words = chapter.steps
    .map((step) => `${text(`${tutorial.key}.${chapter.id}.${step.id}.Title`)} ${text(`${tutorial.key}.${chapter.id}.${step.id}.Text`)}`)
    .join(' ')
    .replace(/<[^>]+>/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length
  return Math.floor((words * 60) / 200) + chapter.steps.length * 2
}

/** Whole minutes to show, never less than 1. */
export const minutesOf = (seconds: number) => Math.max(1, Math.floor((seconds + 30) / 60))

// ---------- What is dimmed ----------

export const pad = (rect: Rect, by: number): Rect => ({ left: rect.left - by, top: rect.top - by, width: rect.width + by * 2, height: rect.height + by * 2 })

/** The part of a rectangle inside another, or null when they don't meet. */
export function clip(rect: Rect, by: Rect): Rect | null {
  const left = Math.max(rect.left, by.left)
  const top = Math.max(rect.top, by.top)
  const width = Math.min(rect.left + rect.width, by.left + by.width) - left
  const height = Math.min(rect.top + rect.height, by.top + by.height) - top
  return width > 0 && height > 0 ? { left, top, width, height } : null
}

/** One rectangle around several, or null for none. */
export function union(rects: Rect[]): Rect | null {
  if (!rects.length) return null
  const left = Math.min(...rects.map((rect) => rect.left))
  const top = Math.min(...rects.map((rect) => rect.top))
  const right = Math.max(...rects.map((rect) => rect.left + rect.width))
  const bottom = Math.max(...rects.map((rect) => rect.top + rect.height))
  return { left, top, width: right - left, height: bottom - top }
}

function roundedPath({ left, top, width, height }: Rect, radius: number) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  return `M${left + r} ${top}h${width - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - width}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - height}a${r} ${r} 0 0 1 ${r} ${-r}z`
}

/** An even-odd SVG path covering `area` except for `hole`. */
export const maskPath = (area: Rect, hole: Rect | null, radius = 8, areaRadius = 0) =>
  `${roundedPath(area, areaRadius)}${hole ? roundedPath(hole, radius) : ''}`

/** One more hole for a mask path. */
export const holePath = (hole: Rect | null, radius = 8) => (hole ? roundedPath(hole, radius) : '')

const overlap = (a: Rect, b: Rect | null) => {
  const shared = b && clip(a, b)
  return shared ? shared.width * shared.height : 0
}

/**
 * Where the step's card goes: beside the highlighted part without covering it, off the lit window too when there is
 * room, else inside the window. With nothing highlighted it sits beside the window, or in the middle of the screen.
 */
export function placeCard(size: { width: number; height: number }, view: { width: number; height: number }, target: Rect | null, lit: Rect | null, gap = 16): { left: number; top: number } {
  const margin = 6
  const fit = (left: number, top: number): Rect => ({
    left: Math.max(margin, Math.min(left, view.width - size.width - margin)),
    top: Math.max(margin, Math.min(top, view.height - size.height - margin)),
    ...size,
  })
  const center = fit((view.width - size.width) / 2, (view.height - size.height) / 2)
  const focus = target ?? lit
  if (!focus) return { left: center.left, top: center.top }
  const middle = focus.top + (focus.height - size.height) / 2
  const across = focus.left + (focus.width - size.width) / 2
  const spots: Rect[] = []
  if (lit) spots.push(fit(lit.left + lit.width + gap, middle), fit(lit.left - size.width - gap, middle))
  spots.push(
    fit(focus.left + focus.width + gap, middle),
    fit(focus.left - size.width - gap, middle),
    fit(across, focus.top + focus.height + gap),
    fit(across, focus.top - size.height - gap),
  )
  // Covering the highlighted part is far worse than covering the rest of the window. Ties keep the order above.
  const cost = (spot: Rect) => overlap(spot, target) * 10000 + overlap(spot, lit)
  const best = spots.reduce((least, spot) => (cost(spot) < cost(least) ? spot : least))
  return { left: best.left, top: best.top }
}

// ---------- What a user has finished ----------

/** Finished chapters, and the chapter to resume at after leaving early. */
export type TutorialProgress = { done: string[]; at: string | null }

export function cleanProgress(stored: unknown, tutorial: Tutorial): TutorialProgress {
  const entry = (stored && typeof stored === 'object' ? (stored as any)[tutorial.id] : null) ?? {}
  const ids = tutorial.chapters.map((chapter) => chapter.id)
  return {
    done: ids.filter((id) => Array.isArray(entry.done) && entry.done.includes(id)),
    at: ids.includes(entry.at) ? entry.at : null,
  }
}

/** A card that only opens a window has nothing in it to finish. */
export const isFinished = (progress: TutorialProgress, tutorial: Tutorial) => !tutorial.open && progress.done.length === tutorial.chapters.length

/** The same order, with the finished ones after the rest. */
export const finishedLast = (tutorials: Tutorial[], finished: (tutorial: Tutorial) => boolean) =>
  [...tutorials.filter((tutorial) => !finished(tutorial)), ...tutorials.filter(finished)]

/** Whether a user sees a tutorial. `can` says which of Foundry's permissions they have. */
export const maySee = (tutorial: Tutorial, isGM: boolean, can: (permission: string) => boolean = () => false) =>
  isGM || (tutorial.group !== 'gm' && !tutorial.gmOnly && (!tutorial.needs || can(tutorial.needs)))

/** The tutorials a user sees, in the order they were registered. */
export const visibleTutorials = (tutorials: Tutorial[], isGM: boolean, can?: (permission: string) => boolean) => tutorials.filter((tutorial) => maySee(tutorial, isGM, can))

/** Whether a tutorial's title, summary or a chapter title has every word typed. */
export function matchesSearch(tutorial: Tutorial, query: string, text: (key: string) => string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const all = [`${tutorial.key}.Title`, `${tutorial.key}.Summary`, ...tutorial.chapters.map((chapter) => `${tutorial.key}.${chapter.id}.Title`)].map(text).join(' ').toLowerCase()
  return words.every((word) => all.includes(word))
}
