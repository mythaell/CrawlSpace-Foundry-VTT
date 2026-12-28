/**
 * The token maker from the CrawlSpace app (tokenCreatorDialog.ts) as a Foundry window: a round ring around an
 * actor's portrait (or any image), with pop-out artwork that reaches past the ring. Use Token uploads the PNG into the
 * world and makes it the actor's token; Download PNG saves it instead.
 */
import { ActorPopup } from './actions-config'
import { ensureDirectory, tokenFolder } from './account-import'
import {
  backdropColor,
  blankSelection,
  brushSelection,
  cutoutFromBackdrop,
  drawToken,
  exportToken,
  exportTokenBlob,
  fitArtwork,
  fitPopOut,
  fitReach,
  rgbHex,
  tokenCanvasSize,
  tokenDesignSize,
  tokenFrameScale,
  popOutSelection,
  type TokenBorder,
  type TokenImage,
  type TokenLook,
  type TokenPlacement,
} from '../tokens/token-render'
import { maxViewZoom, minViewZoom, scrollForZoom, stepViewZoom, undoDepth, UndoStack } from '../tokens/brush'

const t = (key: string, data?: Record<string, unknown>) => game.i18n.format(`CRAWLSPACE.TokenMaker.${key}`, data ?? {})
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'token'
type Point = { x: number; y: number }
/** The preview canvas's largest edge in device pixels, however far the view is zoomed (keeps redraws quick). */
const maxPreviewPixels = 3072

function copyCanvas(source: HTMLCanvasElement) {
  const copy = document.createElement('canvas')
  copy.width = source.width
  copy.height = source.height
  copy.getContext('2d')!.drawImage(source, 0, 0)
  return copy
}

/** Loads an image whose pixels can be read (same-origin, or a site that allows it). Waits on load, not decode(). */
export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`Could not load ${src}`))
    image.src = src
  })
}

/** The layer drawn at the picture's size, so it lines up pixel for pixel. */
function sameSize(layer: HTMLImageElement, image: HTMLImageElement) {
  if (layer.naturalWidth === image.naturalWidth && layer.naturalHeight === image.naturalHeight) return layer
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d')!.drawImage(layer, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** A picture read and fitted for a token: the creature centered in the ring (or reaching past it for pop-out). */
export type FittedToken = {
  image: HTMLImageElement
  cutout: TokenImage | null
  homes: { ring: TokenPlacement; popOut: TokenPlacement }
  look: TokenLook
}

/** The token maker's default ring. */
export const defaultTokenLook: TokenLook = { ringColor: '#00e650', fill: '#d0d0d0', border: 'standard', zoom: 1, popOut: false, pixelArt: false }

/**
 * Reads a picture and fits the creature the way the token maker does when it opens: cut out of its flat backdrop (or
 * the given transparent foreground layer), centered, with the ring filled in the backdrop's color. Throws when the
 * picture can't be read.
 */
export async function fitToken(src: string, { foreground, pixelArt }: { foreground?: string; pixelArt?: boolean } = {}): Promise<FittedToken> {
  const image = await loadImage(src)
  // Reading pixels fails for images from other sites that don't allow it.
  backdropColor(image)
  image.dataset.source = src
  const layer = foreground ? await loadImage(foreground).catch(() => null) : null
  const cutout = layer ? sameSize(layer, image) : cutoutFromBackdrop(image, backdropColor(image))
  const ring = fitArtwork(image, fitReach.ring, cutout)
  const popOut = fitPopOut(image, cutout)
  return {
    image,
    cutout,
    homes: {
      ring: { scale: ring.scale, offsetX: ring.offsetX, offsetY: ring.offsetY },
      popOut: { scale: popOut.scale, offsetX: popOut.offsetX, offsetY: popOut.offsetY },
    },
    look: { ...defaultTokenLook, fill: rgbHex(ring.backdrop), pixelArt: pixelArt ?? /\.(gif)$/i.test(src) },
  }
}

/** Uploads a token PNG into the data folder (made when missing); returns its path. */
export async function uploadTokenPng(blob: Blob, directory: string, fileName: string) {
  await ensureDirectory(directory)
  const file = new File([blob], fileName, { type: 'image/png' })
  const FilePicker = foundry.applications.apps.FilePicker.implementation
  const result: any = await FilePicker.upload('data', directory, file, {}, { notify: false })
  if (!result?.path) throw new Error(t('UploadFailed'))
  return result.path as string
}

export class TokenMakerApp extends ActorPopup {
  static DEFAULT_OPTIONS: any = {
    classes: ['crawlspace', 'token-maker'],
    position: { width: 440, height: 'auto' },
    window: { icon: 'fa-solid fa-circle-user', resizable: true },
    actions: {
      chooseImage: TokenMakerApp.#onChooseImage,
      fit: TokenMakerApp.#onFit,
      autoSelect: TokenMakerApp.#onAutoSelect,
      clearSelection: TokenMakerApp.#onClearSelection,
      download: TokenMakerApp.#onDownload,
      useToken: TokenMakerApp.#onUseToken,
      viewIn: TokenMakerApp.#onViewIn,
      viewOut: TokenMakerApp.#onViewOut,
      viewReset: TokenMakerApp.#onViewReset,
      toggleLarge: TokenMakerApp.#onToggleLarge,
      toggleLock: TokenMakerApp.#onToggleLock,
      undo: TokenMakerApp.#onUndo,
      redo: TokenMakerApp.#onRedo,
    },
  }

  // Scrolls when taller than the screen (styles cap the window at the viewport's height).
  static PARTS = { main: { template: 'systems/crawlspace/templates/apps/token-maker.hbs', scrollable: [''] } }

  /**
   * Opens the token maker for an actor (a token's actor edits that token). Modules can start it from another image
   * (source), give the creature as its own transparent layer (foreground, the same picture without its background)
   * and ask for pixel-art scaling; game.crawlspace.openTokenMaker calls this.
   */
  static open(actor: any, { source, foreground, pixelArt }: { source?: string; foreground?: string; pixelArt?: boolean } = {}) {
    const id = `crawl-token-maker-${actor.uuid.replace(/\./g, '-')}`
    const app = (foundry.applications.instances.get(id) as TokenMakerApp | undefined) ?? new TokenMakerApp(actor, { id })
    if (source) {
      app.source = source
      app.foregroundHint = foreground
      // Reload even when the same picture is open, so a new foreground layer is read.
      app.image = null
    }
    app.pixelHint = pixelArt
    return app.render({ force: true })
  }

  /** The image being turned into a token: the portrait unless another was chosen. */
  source = ''
  image: HTMLImageElement | null = null
  error = ''
  // The creature without its flat background; null hides pop-out effects.
  cutout: TokenImage | null = null
  placement: TokenPlacement = { scale: 1, offsetX: 0, offsetY: 0 }
  // Fitted placements: inside the ring, and larger so pop-out artwork reaches into the margin.
  homes: { ring: TokenPlacement; popOut: TokenPlacement } = { ring: this.placement, popOut: this.placement }
  selection: HTMLCanvasElement | null = null
  look: TokenLook = { ...defaultTokenLook }
  tool: 'move' | 'add' | 'erase' = 'move'
  /** Brush diameter in design pixels (the ring is 512 across), and how much of its edge fades (0–90%). */
  brush = 18
  softness = 0
  /** Selections before each brush stroke, Auto-select or Clear, for undo. */
  history = new UndoStack<HTMLCanvasElement | null>()
  /** How far the whole token (ring and all) is magnified in the preview; it scrolls past 100%. */
  viewZoom = 1
  /** The larger window: the preview fills most of the screen with the controls beside it. */
  large = false
  /** Locked artwork can't be zoomed or moved: the wheel and Move drags work the view instead, so a stray scroll can't spoil it. */
  locked = false
  /** Where the window was before the larger view, to go back to. */
  #smallPosition: { left: number; top: number } | null = null
  /** The larger window's height: Foundry puts the window back to its auto height on every render. */
  #largeHeight = 0
  output = 512
  busy = false
  /** Set by open(): whether the next image is pixel art. Otherwise only GIFs are. */
  pixelHint: boolean | undefined
  /** Set by open(): the creature on transparency, used instead of cutting it out of its backdrop. */
  foregroundHint: string | undefined

  get title() {
    return `${t('Title')}: ${this.actor.name}`
  }

  /** Uploading needs Foundry's file upload permission; everyone can download. */
  get canUpload() {
    return this.editable && game.user.can('FILES_UPLOAD')
  }

  async _prepareContext() {
    if (!this.source) this.source = this.actor.img ?? ''
    if (this.source && this.image?.dataset.source !== this.source) await this.#load(this.source)
    return {
      ready: !!this.image,
      error: this.error,
      size: tokenDesignSize,
      look: this.look,
      tool: this.tool,
      brush: this.brush,
      softness: this.softness,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      viewPercent: Math.round(this.viewZoom * 100),
      large: this.large,
      locked: this.locked,
      output: this.output,
      canPop: !!this.cutout,
      canUpload: this.canUpload,
      editable: this.editable,
      borders: Object.fromEntries((['standard', 'thin', 'thick', 'double'] as TokenBorder[]).map((key) => [key, t(`Border.${key}`)])),
      tools: { move: t('Tool.move'), add: t('Tool.add'), erase: t('Tool.erase') },
      outputs: { 256: '256 px', 512: '512 px', 1024: '1024 px' },
    }
  }

  /** Read the image and fit the creature, the way the app's dialog does when it opens. */
  async #load(src: string) {
    this.error = ''
    this.image = null
    let fitted: FittedToken
    try {
      fitted = await fitToken(src, { foreground: this.foregroundHint, pixelArt: this.pixelHint })
    } catch {
      this.error = t('CantRead')
      return
    }
    this.image = fitted.image
    this.cutout = fitted.cutout
    this.homes = fitted.homes
    // The ring color and border the GM chose stay; the fill, zoom and pop-out follow the new picture.
    this.look = { ...this.look, fill: fitted.look.fill, zoom: 1, popOut: false, pixelArt: fitted.look.pixelArt }
    this.placement = { ...this.homes.ring }
    this.selection = null
    this.history.clear()
    this.tool = 'move'
  }

  /**
   * The larger view keeps a fixed height (the one it opened at, or that the window was dragged to). Foundry puts the
   * window back to its default auto height when it renders, and at auto height keeping the stage square shrinks it a
   * little each time.
   */
  setPosition(position: any = {}) {
    if (this.large) {
      if (typeof position.height === 'number') this.#largeHeight = position.height
      else position = { ...position, height: this.#largeHeight }
    }
    return super.setPosition(position)
  }

  _onClose(options: any) {
    this.#resizer?.disconnect()
    return super._onClose?.(options)
  }

  #resizer: ResizeObserver | null = null

  get #canvas() {
    return (this.element as HTMLElement).querySelector<HTMLCanvasElement>('canvas.token-maker-preview')
  }
  get #home() {
    return this.look.popOut ? this.homes.popOut : this.homes.ring
  }
  get #brushing() {
    return this.look.popOut && this.tool !== 'move'
  }

  /** The canvas edge in design pixels: pop-out adds a margin around the ring. */
  get #side() {
    return tokenCanvasSize(this.look.popOut)
  }

  #redraw() {
    const canvas = this.#canvas
    if (!canvas || !this.image) return
    const side = this.#side
    // Drawn at the size it shows on screen (sharp when the view is zoomed in), within a limit that keeps it quick.
    const shown = canvas.getBoundingClientRect().width || side
    const resolution = Math.max(1, Math.min(maxPreviewPixels / side, (shown * (window.devicePixelRatio || 1)) / side))
    const pixels = Math.round(side * resolution)
    // Resizing also clears it.
    if (canvas.width !== pixels) canvas.width = canvas.height = pixels
    canvas.classList.toggle('brushing', this.#brushing)
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(pixels / side, 0, 0, pixels / side, 0, 0)
    drawToken(ctx, this.image, this.placement, this.look, {
      selection: this.selection,
      guide: this.#brushing ? this.cutout : null,
    })
  }

  /** Magnify the whole token in the preview, keeping the point under `focus` (client coordinates) in place. */
  #setViewZoom(zoom: number, focus?: { clientX: number; clientY: number }) {
    const root = this.element as HTMLElement
    const stage = root.querySelector<HTMLElement>('[data-stage]')
    if (!stage || zoom === this.viewZoom) return
    const rect = stage.getBoundingClientRect()
    const pointer = focus ? { x: focus.clientX - rect.left, y: focus.clientY - rect.top } : { x: rect.width / 2, y: rect.height / 2 }
    const before = this.viewZoom
    this.viewZoom = zoom
    stage.style.setProperty('--view', String(zoom))
    stage.scrollLeft = scrollForZoom(stage.scrollLeft, pointer.x, before, zoom)
    stage.scrollTop = scrollForZoom(stage.scrollTop, pointer.y, before, zoom)
    const level = root.querySelector<HTMLElement>('[data-view-level]')
    if (level) level.textContent = `${Math.round(zoom * 100)}%`
    this.#redraw()
  }

  /** Remember the selection before an edit, so it can be undone. */
  #remember() {
    if (this.image) this.history.limit = undoDepth(this.image.width, this.image.height)
    this.history.record(this.selection && copyCanvas(this.selection))
    this.#syncHistory()
  }

  #syncHistory() {
    const root = this.element as HTMLElement
    const undo = root.querySelector<HTMLButtonElement>('[data-action=undo]'),
      redo = root.querySelector<HTMLButtonElement>('[data-action=redo]')
    if (undo) undo.disabled = !this.history.canUndo
    if (redo) redo.disabled = !this.history.canRedo
  }

  #undo(redo = false) {
    if (!this.look.popOut) return
    const current = this.selection && copyCanvas(this.selection)
    const state = redo ? this.history.redo(current) : this.history.undo(current)
    if (state === undefined) return
    this.selection = state
    this.#syncHistory()
    this.#redraw()
  }

  #setBrush(size: number) {
    this.brush = Math.max(1, Math.min(120, Math.round(size)))
    const root = this.element as HTMLElement
    const slider = root.querySelector<HTMLInputElement>('[data-field=brush]'),
      label = root.querySelector<HTMLElement>('[data-brush-size]')
    if (slider) slider.value = String(this.brush)
    if (label) label.textContent = String(this.brush)
  }

  /** In the larger view the stage is the biggest square that fits beside the controls. */
  #sizeStage() {
    const root = this.element as HTMLElement
    const view = root.querySelector<HTMLElement>('[data-view]'),
      stage = root.querySelector<HTMLElement>('[data-stage]'),
      bar = root.querySelector<HTMLElement>('.token-maker-viewbar')
    if (!view || !stage) return
    if (!this.large) {
      stage.style.removeProperty('width')
      stage.style.removeProperty('height')
    } else {
      const edge = Math.floor(Math.max(200, Math.min(view.clientWidth, view.clientHeight - (bar?.offsetHeight ?? 0) - 8)))
      stage.style.width = stage.style.height = `${edge}px`
    }
    this.#redraw()
  }

  #fit() {
    this.placement = { ...this.#home }
    this.look.zoom = 1
    const zoom = (this.element as HTMLElement).querySelector<HTMLInputElement>('[data-field=zoom]')
    if (zoom) zoom.value = '1'
    this.#redraw()
  }

  #fitted() {
    return this.look.zoom === 1 && (['scale', 'offsetX', 'offsetY'] as const).every((key) => this.placement[key] === this.#home[key])
  }

  /** The creature's top half pops out (head, raised hands, weapons) with what hangs down from it outside the ring. */
  #autoSelect() {
    if (!this.image || !this.cutout) return
    this.selection = popOutSelection(this.image, this.cutout, this.placement, { zoom: this.look.zoom, border: this.look.border })
    this.#redraw()
  }

  /** A pointer position in design space. */
  #designPoint(event: { clientX: number; clientY: number }): Point {
    const canvas = this.#canvas!
    const rect = canvas.getBoundingClientRect()
    const side = this.#side
    return { x: ((event.clientX - rect.left) * side) / rect.width, y: ((event.clientY - rect.top) * side) / rect.height }
  }

  #stroke(from: Point, to: Point, erase: boolean) {
    if (!this.image || !this.cutout || !this.selection) return
    brushSelection(this.selection, this.cutout, this.image, this.placement, this.look.zoom, {
      from,
      to,
      diameter: this.brush,
      erase,
      center: this.#side / 2,
      hardness: 1 - this.softness / 100,
    })
    this.#redraw()
  }

  /** The brush outline under the pointer, at the brush's size on screen. */
  #showCursor(event: PointerEvent | null, erase = this.tool === 'erase') {
    const root = this.element as HTMLElement
    const cursor = root.querySelector<HTMLElement>('.token-maker-cursor'),
      stage = root.querySelector<HTMLElement>('[data-stage]'),
      canvas = this.#canvas
    if (!cursor || !stage || !canvas) return
    if (!event || !this.#brushing) {
      cursor.hidden = true
      return
    }
    const stageRect = stage.getBoundingClientRect()
    const diameter = (this.brush * canvas.getBoundingClientRect().width) / this.#side
    cursor.hidden = false
    cursor.classList.toggle('erase', erase)
    cursor.style.width = cursor.style.height = `${diameter}px`
    cursor.style.left = `${event.clientX - stageRect.left + stage.scrollLeft - diameter / 2}px`
    cursor.style.top = `${event.clientY - stageRect.top + stage.scrollTop - diameter / 2}px`
  }

  async _onRender(context: any, options: any) {
    await super._onRender(context, options)
    const root = this.element as HTMLElement
    root.classList.toggle('large', this.large)
    const canvas = this.#canvas
    const stage = root.querySelector<HTMLElement>('[data-stage]')
    const field = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-field="${name}"]`)
    const zoom = field<HTMLInputElement>('zoom')
    const popTools = root.querySelector<HTMLElement>('[data-pop-tools]')

    field<HTMLInputElement>('ring')?.addEventListener('input', (event) => {
      this.look.ringColor = (event.target as HTMLInputElement).value
      this.#redraw()
    })
    field<HTMLInputElement>('fill')?.addEventListener('input', (event) => {
      this.look.fill = (event.target as HTMLInputElement).value
      this.#redraw()
    })
    field<HTMLSelectElement>('border')?.addEventListener('change', (event) => {
      this.look.border = (event.target as HTMLSelectElement).value as TokenBorder
      this.#redraw()
    })
    zoom?.addEventListener('input', () => {
      this.look.zoom = Number(zoom.value)
      this.#redraw()
    })
    field<HTMLSelectElement>('output')?.addEventListener('change', (event) => (this.output = Number((event.target as HTMLSelectElement).value)))
    field<HTMLInputElement>('brush')?.addEventListener('input', (event) => this.#setBrush(Number((event.target as HTMLInputElement).value)))
    field<HTMLInputElement>('softness')?.addEventListener('input', (event) => {
      this.softness = Number((event.target as HTMLInputElement).value)
      const label = root.querySelector<HTMLElement>('[data-softness]')
      if (label) label.textContent = `${this.softness}%`
    })
    field<HTMLSelectElement>('tool')?.addEventListener('change', (event) => {
      this.tool = (event.target as HTMLSelectElement).value as any
      this.#redraw()
    })
    field<HTMLInputElement>('pop')?.addEventListener('change', (event) => {
      // Untouched artwork follows the fit for the new mode, so turning pop-out on shows the effect at once.
      const untouched = this.#fitted()
      this.look.popOut = (event.target as HTMLInputElement).checked
      if (popTools) popTools.hidden = !this.look.popOut
      // Fit first, so Auto-select cuts the creature's top half where it will sit.
      if (untouched) this.#fit()
      if (this.look.popOut && !this.selection) this.#autoSelect()
      else this.#redraw()
      if (!this.large) this.setPosition({ height: 'auto' })
    })
    if (!canvas || !stage) return
    stage.style.setProperty('--view', String(this.viewZoom))

    // The larger view keeps the stage square as the window is resized; both views redraw at the new size.
    this.#resizer?.disconnect()
    this.#resizer = new ResizeObserver(() => this.#sizeStage())
    this.#resizer.observe(root.querySelector('[data-view]')!)

    let dragPoint: Point | null = null
    /** While dragging: brushing (with whether it erases), moving the artwork, or panning the zoomed view. */
    let mode: 'brush' | 'move' | 'pan' | null = null
    let erasing = false
    let panFrom = { x: 0, y: 0, left: 0, top: 0 }
    let spaceHeld = false
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault()
        // Ctrl (or a trackpad pinch) magnifies the whole token, as the wheel alone does while the artwork is locked;
        // otherwise the wheel zooms the artwork inside the ring.
        if (event.ctrlKey || event.metaKey || this.locked) {
          this.#setViewZoom(stepViewZoom(this.viewZoom, event.deltaY < 0 ? 1 : -1), event)
          this.#showCursor(null)
          return
        }
        const old = this.look.zoom
        this.look.zoom = Math.max(0.5, Math.min(4, old * Math.exp(-Math.sign(event.deltaY) * 0.1)))
        if (zoom) zoom.value = String(this.look.zoom)
        // Zoom about the pointer.
        const factor = 1 / this.look.zoom - 1 / old
        const point = this.#designPoint(event)
        this.placement.offsetX += (point.x - this.#side / 2) * factor
        this.placement.offsetY += (point.y - this.#side / 2) * factor
        this.#redraw()
      },
      { passive: false },
    )
    canvas.addEventListener('pointerdown', (event) => {
      canvas.focus()
      canvas.setPointerCapture(event.pointerId)
      // Middle button or Space pans the zoomed view, as Move does while the artwork is locked.
      if (event.button === 1 || spaceHeld || (event.button === 0 && this.locked && !this.#brushing)) {
        event.preventDefault()
        mode = 'pan'
        panFrom = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop }
        canvas.classList.add('panning')
        return
      }
      if (event.button !== 0) return
      dragPoint = this.#designPoint(event)
      if (this.#brushing) {
        mode = 'brush'
        // Alt switches Reveal and Erase for this stroke.
        erasing = (this.tool === 'erase') !== event.altKey
        this.#remember()
        this.#stroke(dragPoint, dragPoint, erasing)
      } else mode = 'move'
    })
    canvas.addEventListener('pointermove', (event) => {
      this.#showCursor(mode === 'pan' ? null : event, mode === 'brush' ? erasing : (this.tool === 'erase') !== event.altKey)
      if (mode === 'pan') {
        stage.scrollLeft = panFrom.left - (event.clientX - panFrom.x)
        stage.scrollTop = panFrom.top - (event.clientY - panFrom.y)
        return
      }
      if (!dragPoint || !mode) return
      const point = this.#designPoint(event)
      if (mode === 'brush') this.#stroke(dragPoint, point, erasing)
      else {
        this.placement.offsetX += (point.x - dragPoint.x) / this.look.zoom
        this.placement.offsetY += (point.y - dragPoint.y) / this.look.zoom
        this.#redraw()
      }
      dragPoint = point
    })
    canvas.addEventListener('pointerleave', () => this.#showCursor(null))
    canvas.addEventListener('lostpointercapture', () => {
      dragPoint = null
      mode = null
      canvas.classList.remove('panning')
    })
    // Keep the middle button from starting the browser's autoscroll.
    canvas.addEventListener('mousedown', (event) => event.button === 1 && event.preventDefault())
    canvas.addEventListener('keyup', (event) => {
      if (event.code === 'Space') {
        spaceHeld = false
        canvas.classList.remove('pan-ready')
      }
    })
    canvas.addEventListener('blur', () => {
      spaceHeld = false
      canvas.classList.remove('pan-ready')
    })
    canvas.addEventListener('keydown', (event) => {
      // Keep the scene and Foundry's own shortcuts (undo, pan) from acting on these keys too.
      const handled = () => {
        event.preventDefault()
        event.stopPropagation()
      }
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
        handled()
        this.#undo(key === 'y' || event.shiftKey)
        return
      }
      if (event.code === 'Space') {
        handled()
        spaceHeld = true
        canvas.classList.add('pan-ready')
        return
      }
      if (event.key === '[' || event.key === ']') {
        handled()
        // Finer steps for small brushes.
        const step = this.brush < 10 ? 1 : this.brush < 40 ? 2 : 5
        this.#setBrush(this.brush + (event.key === ']' ? step : -step))
        return
      }
      if ((event.ctrlKey || event.metaKey) && (event.key === '=' || event.key === '+' || event.key === '-')) {
        handled()
        this.#setViewZoom(stepViewZoom(this.viewZoom, event.key === '-' ? -1 : 1))
        return
      }
      const direction = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[event.key]
      if (!direction || this.locked) return
      handled()
      const step = (event.shiftKey ? 16 : 3) / this.look.zoom
      this.placement.offsetX += direction[0] * step
      this.placement.offsetY += direction[1] * step
      this.#redraw()
    })
    this.#sizeStage()
  }

  static #onViewIn(this: TokenMakerApp) {
    this.#setViewZoom(stepViewZoom(this.viewZoom, 1))
  }

  static #onViewOut(this: TokenMakerApp) {
    this.#setViewZoom(stepViewZoom(this.viewZoom, -1))
  }

  static #onViewReset(this: TokenMakerApp) {
    this.#setViewZoom(minViewZoom)
  }

  /** Switch between the compact window and one that fills most of the screen. */
  static async #onToggleLarge(this: TokenMakerApp) {
    this.large = !this.large
    if (this.large) {
      this.#smallPosition = { left: this.position.left, top: this.position.top }
      const width = Math.min(window.innerWidth - 40, 1280)
      this.#largeHeight = window.innerHeight - 40
      this.setPosition({ width, height: this.#largeHeight, left: Math.floor((window.innerWidth - width) / 2), top: 20 })
    } else {
      this.setPosition({ width: 440, height: 'auto', ...(this.#smallPosition ?? {}) })
      this.viewZoom = Math.min(this.viewZoom, maxViewZoom)
    }
    await this.render()
  }

  /** Lock or unlock the artwork's size and place, without redrawing the window (the view keeps its zoom and scroll). */
  static #onToggleLock(this: TokenMakerApp) {
    this.locked = !this.locked
    const root = this.element as HTMLElement
    const button = root.querySelector<HTMLButtonElement>('[data-action=toggleLock]')
    if (button) {
      button.setAttribute('aria-pressed', String(this.locked))
      button.classList.toggle('active', this.locked)
      const label = t(this.locked ? 'Unlock' : 'Lock')
      button.dataset.tooltip = label
      button.setAttribute('aria-label', label)
      button.querySelector('i')?.classList.replace(this.locked ? 'fa-lock-open' : 'fa-lock', this.locked ? 'fa-lock' : 'fa-lock-open')
    }
    for (const control of root.querySelectorAll<HTMLInputElement | HTMLButtonElement>('[data-field=zoom], [data-action=fit]')) control.disabled = this.locked
    this.#canvas?.classList.toggle('locked', this.locked)
  }

  static #onUndo(this: TokenMakerApp) {
    this.#undo()
  }

  static #onRedo(this: TokenMakerApp) {
    this.#undo(true)
  }

  static async #onChooseImage(this: TokenMakerApp) {
    const FilePicker = foundry.applications.apps.FilePicker.implementation
    new FilePicker({
      type: 'image',
      current: this.source,
      callback: (path: string) => {
        this.source = path
        this.foregroundHint = undefined
        this.render()
      },
    }).render({ force: true })
  }

  static #onFit(this: TokenMakerApp) {
    if (!this.locked) this.#fit()
  }

  static #onAutoSelect(this: TokenMakerApp) {
    this.#remember()
    this.#autoSelect()
  }

  static #onClearSelection(this: TokenMakerApp) {
    if (!this.image) return
    this.#remember()
    this.selection = blankSelection(this.image)
    this.tool = 'add'
    const tool = (this.element as HTMLElement).querySelector<HTMLSelectElement>('[data-field=tool]')
    if (tool) tool.value = 'add'
    this.#redraw()
  }

  #fileName() {
    return `${slug(this.actor.name)}-token`
  }

  static #onDownload(this: TokenMakerApp) {
    if (!this.image) return
    const link = document.createElement('a')
    link.download = `${this.#fileName()}.png`
    link.href = exportToken(this.image, this.placement, this.look, this.selection, this.output)
    link.click()
  }

  /** Upload the PNG into the world and make it this actor's token (a token's own actor: that token). */
  static async #onUseToken(this: TokenMakerApp, _event: Event, button: HTMLButtonElement) {
    if (!this.image || this.busy || !this.canUpload) return
    this.busy = true
    button.disabled = true
    try {
      const blob = await exportTokenBlob(this.image, this.placement, this.look, this.selection, this.output)
      // A new name each time, so browsers and Foundry don't show a cached older token.
      const path = await uploadTokenPng(blob, tokenFolder(), `${this.#fileName()}-${Date.now().toString(36)}.png`)
      // Pop-out art spills past the ring, so the token is drawn larger than its grid square.
      const scale = this.look.popOut ? tokenFrameScale : 1
      const texture = { 'texture.src': path, 'texture.scaleX': scale, 'texture.scaleY': scale, 'texture.fit': 'contain', 'ring.enabled': false }
      const actor = this.actor
      if (actor.isToken) await actor.token.update(texture)
      else {
        await actor.update(Object.fromEntries(Object.entries(texture).map(([key, value]) => [`prototypeToken.${key}`, value])))
        // Placed tokens of a linked actor follow it; unlinked tokens keep their own look.
        if (actor.prototypeToken.actorLink)
          for (const scene of game.scenes) {
            const updates = scene.tokens.filter((token: any) => token.actorId === actor.id && token.actorLink).map((token: any) => ({ _id: token.id, ...texture }))
            // Owners of the actor may update its tokens; a scene they can't edit is skipped.
            if (updates.length) await scene.updateEmbeddedDocuments('Token', updates).catch(() => null)
          }
      }
      ui.notifications.info(t('Saved', { name: actor.name }))
      await this.close()
    } catch (error: any) {
      ui.notifications.error(error?.message || t('UploadFailed'))
    } finally {
      this.busy = false
      button.disabled = false
    }
  }
}
