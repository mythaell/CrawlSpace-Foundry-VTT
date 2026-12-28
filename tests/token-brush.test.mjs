import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brushStops, hasOwnCutout, scrollForZoom, stampCenters, stepViewZoom, undoDepth, UndoStack } from '../src/tokens/brush.ts'

test('a soft brush stamps evenly along a stroke, without restamping its start', () => {
  const points = stampCenters({ x: 0, y: 0 }, { x: 10, y: 0 }, 2.5)
  assert.deepEqual(points.map((p) => p.x), [2.5, 5, 7.5, 10])
  assert.deepEqual(stampCenters({ x: 3, y: 4 }, { x: 3, y: 4 }, 2), [{ x: 3, y: 4 }], 'a click stamps once')
  assert.equal(stampCenters({ x: 0, y: 0 }, { x: 1, y: 0 }, 0).length, 4, 'tiny spacing is floored at a quarter pixel')
})

test('brush hardness sets where the edge starts to fade', () => {
  assert.deepEqual(brushStops(1), [[0, 1], [1, 1]])
  assert.deepEqual(brushStops(0.4), [[0, 1], [0.4, 1], [1, 0]])
  assert.deepEqual(brushStops(-2), [[0, 1], [0, 1], [1, 0]])
})

test('undo and redo walk back and forth, and a new edit drops the redo', () => {
  const history = new UndoStack(10)
  history.record('a')
  history.record('b')
  assert.equal(history.undo('c'), 'b')
  assert.equal(history.undo('b'), 'a')
  assert.equal(history.undo('a'), undefined)
  assert.equal(history.redo('a'), 'b')
  history.record('b')
  assert.equal(history.canRedo, false)
})

test('the undo history keeps only its newest steps', () => {
  const history = new UndoStack(2)
  for (const state of ['a', 'b', 'c']) history.record(state)
  assert.equal(history.undo('d'), 'c')
  assert.equal(history.undo('c'), 'b')
  assert.equal(history.canUndo, false)
})

test('undo depth fits the picture size', () => {
  assert.equal(undoDepth(100, 100), 40)
  assert.equal(undoDepth(4000, 4000), 3)
  assert.equal(undoDepth(1024, 1024), 40, "capped at 40")
  assert.equal(undoDepth(2048, 2048), 12)
})

test('view zoom steps between 100% and 800%, snapping to 100%', () => {
  assert.equal(stepViewZoom(1, -1), 1)
  assert.equal(stepViewZoom(1, 1), 1.25)
  assert.equal(stepViewZoom(1.25, -1), 1)
  assert.equal(stepViewZoom(7, 1), 8)
})

test('zooming the view keeps the point under the pointer in place', () => {
  // The pointer is 100 px into a box scrolled 50 px: content point 150. At double zoom it is at 300, so scroll 200.
  assert.equal(scrollForZoom(50, 100, 1, 2), 200)
  assert.equal(scrollForZoom(200, 100, 2, 1), 50)
  assert.equal(scrollForZoom(0, 10, 2, 1), 0, 'never scrolls past the start')
})

test('a picture with a see-through background is its own cut-out; an opaque one, or one with a few soft pixels, is not', () => {
  const picture = (clear, total = 100) => Uint8ClampedArray.from({ length: total * 4 }, (_, i) => (i % 4 === 3 ? (i >> 2 < clear ? 0 : 255) : 10))
  assert.equal(hasOwnCutout(picture(60)), true)
  assert.equal(hasOwnCutout(picture(5)), true)
  assert.equal(hasOwnCutout(picture(4)), false)
  assert.equal(hasOwnCutout(picture(0)), false)
})
