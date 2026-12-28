/**
 * The token maker's editing helpers that don't need a canvas: where a soft brush stamps along a stroke, the undo
 * history for the pop-out selection, and zooming the whole-token view about the pointer.
 */

export type Point = { x: number; y: number }

/**
 * Does a picture (RGBA pixels) already come without its background: at least a twentieth of it see-through? Its
 * see-through pixels read as black, so telling the background by color would take dark hair and outlines with it.
 */
export function hasOwnCutout(pixels: ArrayLike<number>) {
  let clear = 0
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] <= 24) clear++
  return clear >= (pixels.length / 4) * 0.05
}

/**
 * Where a soft brush stamps between two pointer positions, `spacing` apart. The start is left out (the previous
 * segment stamped it), except for a single click, which stamps once where it is.
 */
export function stampCenters(from: Point, to: Point, spacing: number): Point[] {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  if (length === 0) return [{ ...to }]
  const steps = Math.max(1, Math.ceil(length / Math.max(0.25, spacing)))
  const points: Point[] = []
  for (let step = 1; step <= steps; step++) {
    const t = step / steps
    points.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })
  }
  return points
}

/** The radial opacity stops for a soft brush: solid to `hardness` of the radius, then fading to nothing. */
export function brushStops(hardness: number): [number, number][] {
  const solid = Math.max(0, Math.min(1, hardness))
  return solid >= 1 ? [[0, 1], [1, 1]] : [[0, 1], [solid, 1], [1, 0]]
}

/** How many undo steps fit in about `budget` bytes for a selection of the picture's size (at least 3, at most 40). */
export function undoDepth(width: number, height: number, budget = 192 * 1024 * 1024) {
  return Math.max(3, Math.min(40, Math.floor(budget / Math.max(1, width * height * 4))))
}

/** Undo and redo for a value that is replaced whole (a selection snapshot). */
export class UndoStack<T> {
  #past: T[] = []
  #future: T[] = []
  limit: number
  constructor(limit = 20) {
    this.limit = limit
  }

  get canUndo() {
    return this.#past.length > 0
  }
  get canRedo() {
    return this.#future.length > 0
  }

  /** Remember `before` (the state an edit is about to change); a new edit forgets what was undone. */
  record(before: T) {
    this.#past.push(before)
    if (this.#past.length > this.limit) this.#past.splice(0, this.#past.length - this.limit)
    this.#future = []
  }

  /** The state to go back to, given the current one (kept for redo); undefined when there is none. */
  undo(current: T): T | undefined {
    if (!this.#past.length) return undefined
    this.#future.push(current)
    return this.#past.pop()
  }

  redo(current: T): T | undefined {
    if (!this.#future.length) return undefined
    this.#past.push(current)
    return this.#future.pop()
  }

  clear() {
    this.#past = []
    this.#future = []
  }
}

export const minViewZoom = 1
export const maxViewZoom = 8

/** The view zoom one step in or out (wheel notch or button), kept between 100% and 800%. */
export function stepViewZoom(zoom: number, direction: 1 | -1, step = 1.25) {
  const next = direction > 0 ? zoom * step : zoom / step
  // Snap to 100% rather than stopping just short of it.
  return Math.abs(next - 1) < 0.01 ? 1 : Math.max(minViewZoom, Math.min(maxViewZoom, next))
}

/**
 * The scroll position that keeps the point under the pointer still when the view zooms from `before` to `after`.
 * `pointer` is the pointer's offset inside the scrolling box; `scroll` its scroll offset (one axis).
 */
export function scrollForZoom(scroll: number, pointer: number, before: number, after: number) {
  return Math.max(0, (scroll + pointer) * (after / before) - pointer)
}
