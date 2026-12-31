/**
 * A rule's change as people read it: some changes keep their fields as JSON text inside `value`, which shows as one
 * long line full of escaped quotes. `readableChange` opens that up for the JSON editor and `storedChange` packs it
 * again. Pure, so tests can import it.
 */
import { TRIGGERED_TYPE } from './trigger-events.ts'

const isObject = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value)

function opened(value: unknown) {
  if (typeof value !== 'string' || !value.trim().startsWith('{')) return value
  try {
    const data = JSON.parse(value)
    return isObject(data) ? data : value
  } catch {
    return value
  }
}

export function readableChange(change: Record<string, any>): Record<string, any> {
  const { effect: _effect, ...rest } = change ?? {}
  if (!('value' in rest)) return rest
  const value = opened(rest.value)
  if (rest.type === TRIGGERED_TYPE && isObject(value) && isObject(value.change)) return { ...rest, value: { ...value, change: readableChange(value.change) } }
  return { ...rest, value }
}

export function storedChange(change: Record<string, any>): Record<string, any> {
  if (!isObject(change.value)) return change
  const value = change.type === TRIGGERED_TYPE && isObject(change.value.change) ? { ...change.value, change: storedChange(change.value.change) } : change.value
  return { ...change, value: JSON.stringify(value) }
}
