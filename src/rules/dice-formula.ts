/**
 * Dice formula text, shared by everything that takes a formula: Roll20's spellings rewritten into modifiers Foundry's
 * own parser reads (dice/modifiers.ts adds the ones it lacks), prompts (`?{Label|default}`), the turn tracker flag and
 * nested `[[ ]]`. Pure, so tests can import it.
 *
 * A formula Foundry already understood keeps its meaning. Only spellings Foundry ignored or refused are given one:
 * there `>` and `<` include the number itself, as on Roll20 (`3d6!>4`, `10d6<4`, `1d20ro<2`), while Foundry's own
 * modifiers stay strict (`3d6x>4`, `2d8r<2`, `5d10cs>7`).
 */

/* ---------------------------------------- Prompts ---------------------------------------- */

export type PromptOption = { label: string; value: string }
export type DicePrompt = { label: string; value: string; options: PromptOption[] }

/** The index after the bracket closing the one at `start`, or -1. */
function closeOf(text: string, start: number, open: string, close: string) {
  let depth = 0
  for (let index = start; index < text.length; index++) {
    if (text[index] === open) depth++
    else if (text[index] === close && --depth === 0) return index + 1
  }
  return -1
}

/** Split at a separator outside any braces. */
function splitTop(text: string, separator: string, limit = Infinity) {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let index = 0; index < text.length && parts.length < limit - 1; index++) {
    if (text[index] === '{') depth++
    else if (text[index] === '}') depth--
    else if (text[index] === separator && depth === 0) {
      parts.push(text.slice(from, index))
      from = index + 1
    }
  }
  return [...parts, text.slice(from)]
}

/** Roll20 writes these four as entities inside a prompt's options, to keep them from ending it. */
const unescapeOption = (text: string) =>
  text.replace(/&#(?:124|44|125|123);|&(?:verbar|vert|comma|rbrace|rcub|lcub|lbrace);/gi, (entity) =>
    /124|ver/i.test(entity) ? '|' : /44|comma/i.test(entity) ? ',' : /125|rbrace|rcub/i.test(entity) ? '}' : '{',
  )

/** A formula cut into plain text and its prompts. An unclosed `?{` is plain text. */
function pieces(text: string): (string | { body: string })[] {
  const list: (string | { body: string })[] = []
  let from = 0
  for (let at = text.indexOf('?{'); at !== -1; at = text.indexOf('?{', from)) {
    const end = closeOf(text, at + 1, '{', '}')
    if (end === -1) break
    if (at > from) list.push(text.slice(from, at))
    list.push({ body: text.slice(at + 2, end - 1) })
    from = end
  }
  if (from < text.length) list.push(text.slice(from))
  return list
}

function readPrompt(body: string): DicePrompt {
  const [label, ...rest] = splitTop(body, '|')
  // One value is a text box's default; several are a dropdown, each "value" or "label,value".
  const options =
    rest.length < 2
      ? []
      : rest.map((entry) => {
          const [name, value] = splitTop(entry, ',', 2)
          return { label: unescapeOption(name).trim(), value: unescapeOption(value ?? name).trim() }
        })
  return { label: label.trim(), value: options.length ? options[0].value : unescapeOption(rest[0] ?? '').trim(), options }
}

export const hasPrompts = (text: unknown) => typeof text === 'string' && pieces(text).some((piece) => typeof piece !== 'string')

/** The prompts to ask, one for each label: a repeated label reuses the first one's answer. */
export function promptsIn(texts: string | string[], answered: Record<string, string> = {}): DicePrompt[] {
  const found = new Map<string, DicePrompt>()
  for (const text of [texts].flat())
    for (const piece of pieces(String(text ?? ''))) {
      if (typeof piece === 'string') continue
      const prompt = readPrompt(piece.body)
      if (!(prompt.label in answered) && !found.has(prompt.label)) found.set(prompt.label, prompt)
    }
  return [...found.values()]
}

/** Prompts replaced by their answers, else their defaults; nothing at all counts as `blank`. */
export function fillPrompts(text: string, answers: Record<string, string> = {}, blank = '0'): string {
  let filled = String(text ?? '')
  // An option can hold a prompt of its own.
  for (let round = 0; round < 10 && hasPrompts(filled); round++) filled = answerPrompts(filled, (prompt) => answers[prompt.label] ?? prompt.value, blank)
  return filled
}

/** One pass of answers: null leaves that prompt as it is. */
export function answerPrompts(text: string, answer: (prompt: DicePrompt) => string | null | undefined, blank = '0'): string {
  return pieces(text)
    .map((piece) => {
      if (typeof piece === 'string') return piece
      const value = answer(readPrompt(piece.body))
      return value === null || value === undefined ? `?{${piece.body}}` : value.trim() || blank
    })
    .join('')
}

/** Prompts by name, for a formula shown on a button: `?{Extra dice|0}d6` is "(Extra dice?)d6". */
export const showPrompts = (text: string) =>
  answerPrompts(text, (prompt) => `(${prompt.label.replace(/[?\s]+$/, '')}?)`)

/**
 * Change a formula's text without touching what a prompt says: `change` gets the text outside prompts and, unless
 * `outsideOnly`, the values a prompt can give, never its label or its options' labels.
 */
export function outsidePrompts(text: string, change: (part: string) => string, outsideOnly = false): string {
  if (!text.includes('?{')) return change(text)
  const inPrompt = (body: string) => {
    const [label, ...rest] = splitTop(body, '|')
    const values = rest.map((entry) => {
      if (rest.length < 2) return outsidePrompts(entry, change)
      const [name, value] = splitTop(entry, ',', 2)
      return value === undefined ? name : `${name},${outsidePrompts(value, change)}`
    })
    return `?{${[label, ...values].join('|')}}`
  }
  return pieces(text)
    .map((piece) => (typeof piece === 'string' ? change(piece) : outsideOnly ? `?{${piece.body}}` : inPrompt(piece.body)))
    .join('')
}

/* ---------------------------------------- Turn tracker ---------------------------------------- */

export type TrackerFlag = '=' | '+' | '-'
const TRACKER = /&(?:amp;)?\{tracker(?::([+-]))?\}/gi

/** `&{tracker}` taken out of a formula, and how the roll goes to the tracker (`:+` and `:-` change the number there). */
export function splitTracker(text: string): { formula: string; tracker: TrackerFlag | null } {
  let tracker: TrackerFlag | null = null
  const formula = text.replace(TRACKER, (_match, sign?: string) => {
    tracker = (sign as TrackerFlag) ?? '='
    return ''
  })
  return { formula: tracker ? formula.trim() : text, tracker }
}

/* ---------------------------------------- Nested [[ ]] ---------------------------------------- */

/** The index after the `]]` that closes the `[[` at `start`, or -1. Flavor text and prompts inside are skipped. */
function closeInline(text: string, start: number): number {
  let index = start + 2
  while (index < text.length) {
    if (text.startsWith('[[', index)) {
      index = closeInline(text, index)
      if (index === -1) return -1
    } else if (text.startsWith(']]', index)) return index + 2
    else if (text[index] === '[') {
      const end = text.indexOf(']', index)
      if (end === -1) return -1
      index = end + 1
    } else if (text.startsWith('?{', index)) {
      const end = closeOf(text, index + 1, '{', '}')
      if (end === -1) return -1
      index = end
    } else index++
  }
  return -1
}

/** Every outermost `[[...]]` replaced by what `change` makes of its inside. */
function replaceInline(text: string, change: (inner: string) => string): string {
  let result = ''
  let from = 0
  for (let at = text.indexOf('[['); at !== -1; at = text.indexOf('[[', from)) {
    const end = closeInline(text, at)
    if (end === -1) break
    result += text.slice(from, at) + change(text.slice(at + 2, end - 2))
    from = end
  }
  return result + text.slice(from)
}

/** The inside of each `[[...]]` in a text changed, its brackets kept. */
export const mapInline = (text: string, change: (inner: string) => string) => replaceInline(text, (inner) => `[[${change(inner)}]]`)

/** Inline rolls inside a formula are parentheses: `[[1d6]]d6` rolls 1d6, then that many d6. */
export function flattenBrackets(formula: string): string {
  if (!formula.includes('[[')) return formula
  const text = formula.trim()
  if (text.startsWith('[[') && closeInline(text, 0) === text.length) return flattenBrackets(text.slice(2, -2)).trim()
  return replaceInline(formula, (inner) => `(${flattenBrackets(inner).trim()})`)
}

/** Chat or journal text: only the brackets nested inside an inline roll change, so Foundry finds where it ends. */
export const flattenInlineText = (text: string) =>
  text.includes('[[') ? replaceInline(text, (inner) => `[[${inner.includes('[[') ? replaceInline(inner, (nested) => `(${flattenBrackets(nested).trim()})`) : inner}]]`) : text

/* ---------------------------------------- Dice in a formula ---------------------------------------- */

export type DiceText = {
  /** "" (one die), a number, or a group in parentheses. */
  count: string
  /** `d` as written. */
  d: string
  /** A number, `%`, a letter (`F`) or a group in parentheses. */
  faces: string
  modifiers: string
}

// What Foundry's grammar takes as modifiers. A space may come before a sign, as in "3d6 !>4".
const MODIFIERS = /^(?:\s*(?=[!<>=]))?[^ (){}[\]$+\-*/,?]*/
const FACES = /^d(\d+|%|[a-z](?![a-z0-9_(])|(?=\())/i

/**
 * Walk a formula, rewriting its dice terms and the modifiers after a pool's `}`. Flavor text, prompts, data references
 * and words (function names, unfilled tokens) are copied as they are. `nested` also visits the dice that decide how
 * many dice are rolled, or how many sides they have.
 */
export function mapDice(formula: string, dice: (term: DiceText) => string, options: { nested?: boolean; pool?: (modifiers: string) => string } = {}): string {
  const { nested = true, pool = (modifiers) => modifiers } = options
  const inner = (text: string) => mapDice(text, dice, options)
  let result = ''
  let index = 0
  const group = (open: string, close: string) => {
    const end = closeOf(formula, index, open, close)
    return end === -1 ? null : formula.slice(index, end)
  }
  while (index < formula.length) {
    const rest = formula.slice(index)
    if (rest.startsWith('?{')) {
      const end = closeOf(formula, index + 1, '{', '}')
      if (end === -1) return result + rest
      result += formula.slice(index, end)
      index = end
      continue
    }
    const copied = /^(?:ᚖ[^ᚖ]*ᚖ|\[(?!\[)[^\]]*\]|@\{?[\w.]+\}?)/.exec(rest)
    if (copied) {
      result += copied[0]
      index += copied[0].length
      continue
    }
    let count = ''
    if (rest[0] === '(') {
      const text = group('(', ')')
      if (text === null) return result + rest
      const counts = FACES.test(formula.slice(index + text.length))
      if (!counts || nested) count = `(${inner(text.slice(1, -1))})`
      else count = text
      index += text.length
      if (!counts) {
        result += count
        continue
      }
    } else if (rest[0] === '{') {
      const text = group('{', '}')
      if (text === null) return result + rest
      index += text.length
      const modifiers = MODIFIERS.exec(formula.slice(index))![0]
      index += modifiers.length
      result += `{${inner(text.slice(1, -1))}}${pool(modifiers)}`
      continue
    } else {
      const number = /^\d+/.exec(rest)?.[0] ?? ''
      if (!FACES.test(rest.slice(number.length))) {
        // A plain number, a word or a symbol.
        const plain = /^(?:\d[\w.]*|[a-z_][\w.]*)/i.exec(rest)?.[0] ?? rest[0]
        result += plain
        index += plain.length
        continue
      }
      count = number
      index += number.length
    }
    const d = formula[index]
    let faces = FACES.exec(formula.slice(index))![1]
    index += 1 + faces.length
    if (!faces) {
      const text = group('(', ')')
      if (text === null) return result + count + formula.slice(index - 1)
      faces = nested ? `(${inner(text.slice(1, -1))})` : text
      index += text.length
    }
    const modifiers = MODIFIERS.exec(formula.slice(index))![0]
    index += modifiers.length
    result += dice({ count, d, faces, modifiers })
  }
  return result
}

/**
 * Every die in a formula exploding: a highest face rolls another die, again and again (`2d6kh+STR` → `2d6kh!+STR`).
 * Dice that already explode keep their own way, and dice that only decide how many are rolled are left alone.
 */
export const explodeFormula = (formula: string) =>
  mapDice(
    String(formula),
    ({ count, d, faces, modifiers }) => {
      const explodes = /[!x]/i.test(modifiers.replace(/max/gi, ''))
      // A one-sided die would never stop.
      return `${count}${d}${faces}${modifiers}${explodes || Number(faces) === 1 ? '' : '!'}`
    },
    { nested: false },
  )

/* ---------------------------------------- Roll20's modifiers ---------------------------------------- */

/** Roll20's `>` and `<` include the number itself; no sign means equal to it. */
const inclusive = (sign: string | undefined) => (sign === '>' ? '>=' : sign === '<' ? '<=' : sign || '=')

// Longest first, as Foundry matches them. The last row is what CrawlSpace adds (dice/modifiers.ts).
const NAMES = 'even|odd|min|max|rr|xo|kh|kl|dh|dl|cs|cf|df|sf|ms|ct|fl|hs|hf|xc|xp|ro|mt|sa|sd|r|x|k|d|m|s|f'
const NAMED = new RegExp(`^(${NAMES})`, 'i')

function translateModifiers(modifiers: string, highlight: boolean): string {
  let rest = modifiers.trim()
  // Exploding happens while the dice are rolling, so it goes first wherever it is written.
  let exploding = ''
  let result = ''
  let counting = false
  while (rest) {
    const take = (pattern: RegExp) => {
      const match = pattern.exec(rest)
      if (match) rest = rest.slice(match[0].length)
      return match
    }
    let match = take(/^(!!|!p|!)(?:([<>=]+)?(\d+))?/i)
    if (match) {
      const name = match[1] === '!!' ? 'xc' : match[1] === '!' ? 'x' : 'xp'
      exploding += name + (match[3] ? `${inclusive(match[2])}${match[3]}` : '')
      continue
    }
    match = take(/^([<>=]+)(\d+)/)
    if (match) {
      result += `ct${inclusive(match[1])}${match[2]}`
      counting = true
      continue
    }
    if (counting && (match = take(/^f([<>=]+)?(\d+)/i))) {
      result += `fl${inclusive(match[1])}${match[2]}`
      continue
    }
    match = take(NAMED)
    if (!match) {
      result += rest[0]
      rest = rest.slice(1)
      continue
    }
    const name = match[1].toLowerCase()
    if (/^(?:k|kh|kl|d|dh|dl|min|max|even|odd|s|sa|sd|f)$/.test(name)) result += name + (/^(?:s|sa|sd|even|odd)$/.test(name) ? '' : take(/^\d*/)![0])
    else if (name === 'ro' || (highlight && (name === 'cs' || name === 'cf'))) {
      const [, sign, target] = take(/^([<>=]+)?(\d+)?/)!
      result += `${name === 'cs' ? 'hs' : name === 'cf' ? 'hf' : name}${target ? `${inclusive(sign)}${target}` : ''}`
    } else if (name === 'm' || name === 'mt') {
      const [, need, sign, target] = take(/^(\d+)?(?:([<>=]+)(\d+))?/)!
      result += `${name}${need ?? ''}${target ? `${inclusive(sign)}${target}` : ''}`
    } else result += name + take(/^\d*[<>=]*\d*/)![0]
  }
  return exploding + result
}

/**
 * A formula as Foundry's parser takes it. `highlight`: `cs` and `cf` only colour dice, as on Roll20, instead of
 * counting them, as in Foundry. Translating a translated formula changes nothing.
 */
export function translateFormula(formula: string, options: { highlight?: boolean } = {}): string {
  const text = flattenBrackets(splitTracker(fillPrompts(formula)).formula)
  return mapDice(
    text,
    ({ count, d, faces, modifiers }) => `${count}${d}${faces === '%' ? '100' : faces}${translateModifiers(modifiers, !!options.highlight)}`,
    { pool: (modifiers) => translateModifiers(modifiers, !!options.highlight) },
  )
}
