/**
 * What the added dice modifiers do to rolled results (dice/modifiers.ts puts them on Foundry's dice), and a small roller
 * for rules that roll without Foundry (loot tables). Pure, so tests can import it.
 */
import { fillPrompts, translateFormula } from './dice-formula.ts'

/** A rolled die as Foundry keeps it. */
export type DieResult = { result: number; active: boolean; count?: number; success?: boolean; failure?: boolean; discarded?: boolean; rerolled?: boolean; exploded?: boolean }

export function compare(value: number, sign: string, target: number) {
  if (sign === '>') return value > target
  if (sign === '>=') return value >= target
  if (sign === '<') return value < target
  if (sign === '<=') return value <= target
  return value === target
}

/** `ct>=4`: a name, then a sign and a number (the number alone means equal to it). */
export function readTarget(modifier: string, fallback: number) {
  const [, sign, target] = /([<>=]+)?(\d+)?$/.exec(modifier)!
  return { sign: target ? sign || '=' : '=', target: target ? Number(target) : fallback }
}

const live = (results: DieResult[]) => results.filter((result) => result.active)

/** Each die that meets the target counts 1, the others 0. */
export function countTargets(results: DieResult[], sign: string, target: number) {
  for (const die of live(results)) {
    die.success = compare(die.count ?? die.result, sign, target)
    die.count = die.success ? 1 : 0
  }
}

/** After counting: each die that meets this takes one success away. */
export function countFailures(results: DieResult[], sign: string, target: number) {
  for (const die of live(results)) {
    if (!compare(die.result, sign, target)) continue
    die.count = (die.count ?? 0) - 1
    die.failure = true
    delete die.success
  }
}

/**
 * Colour dice as critical successes or failures; the total stays. The range replaces the usual one (the highest or
 * lowest face), so `cf<0` marks no failures at all.
 */
export function highlight(results: DieResult[], kind: 'success' | 'failure', sign: string, target: number, usual: number) {
  const other = kind === 'success' ? 'failure' : 'success'
  for (const die of live(results)) {
    if (compare(die.result, sign, target)) {
      die[kind] = true
      delete die[other]
    } else if (die.result === usual && die[kind] === undefined && !die[other]) die[kind] = false
  }
}

/** Dice that rolled the same number, `need` or more of them. Counting them makes the total how many such sets there are. */
export function matchDice(results: DieResult[], need: number, sign: string | null, target: number, counting: boolean) {
  const sets = new Map<number, DieResult[]>()
  for (const die of live(results)) sets.set(die.result, [...(sets.get(die.result) ?? []), die])
  for (const [value, dice] of sets) {
    const matched = dice.length >= Math.max(1, need) && (!sign || compare(value, sign, target))
    dice.forEach((die, index) => {
      if (matched) die.success = true
      if (counting) die.count = matched && index === 0 ? 1 : 0
    })
  }
}

export const sortResults = (results: DieResult[], descending: boolean) => results.sort((a, b) => (descending ? b.result - a.result : a.result - b.result))

/* ---------------------------------------- A roller without Foundry ---------------------------------------- */

const LIMIT = 1000

function keep(results: DieResult[], amount: number, keeping: boolean, highest: boolean) {
  const order = live(results).sort((a, b) => a.result - b.result)
  const drop = Math.max(0, Math.min(order.length, keeping ? order.length - amount : amount))
  // Dropping the lowest, or keeping the highest, takes them off the low end.
  for (const die of keeping === highest ? order.slice(0, drop) : order.slice(order.length - drop)) {
    die.active = false
    die.discarded = true
  }
}

const MODIFIER = /^(min|max|rr|xo|xc|xp|kh|kl|dh|dl|cs|cf|ct|fl|hs|hf|ro|mt|sa|sd|r|x|k|d|m|s)(\d*)([<>=]*)(\d*)/

function applyModifiers(results: DieResult[], modifiers: string, faces: number, roll: () => number) {
  let rest = modifiers.toLowerCase()
  while (rest) {
    const match = MODIFIER.exec(rest)
    if (!match) throw new Error('Unknown dice modifier.')
    rest = rest.slice(match[0].length)
    const [text, name, first, sign, last] = match
    const amount = first === '' ? 1 : Number(first)
    const at = readTarget(text.slice(name.length), name.startsWith('x') || name === 'cs' || name === 'hs' ? faces : 1)
    // "r2>4": at most two dice.
    let left = first && sign ? Number(first) : Infinity
    const hits = (value: number) => left > 0 && compare(value, at.sign, at.target)
    if (name === 'min' || name === 'max') {
      for (const die of results) if (name === 'min' ? die.result < amount : die.result > amount) die.count = amount
    } else if (/^[kd]/.test(name)) keep(results, amount, name[0] === 'k', name === 'k' || name[1] === 'h')
    else if (name === 'r' || name === 'rr' || name === 'ro') {
      const once = name === 'rr' ? Infinity : results.length
      for (let index = 0; index < Math.min(results.length, once, LIMIT); index++) {
        const die = results[index]
        if (!die.active || !hits(die.result)) continue
        left--
        die.active = false
        results.push({ result: roll(), active: true })
      }
    } else if (name === 'x' || name === 'xo') {
      const once = name === 'x' ? Infinity : results.length
      for (let index = 0; index < Math.min(results.length, once, LIMIT); index++)
        if (results[index].active && hits(results[index].result)) {
          left--
          results.push({ result: roll(), active: true })
        }
    } else if (name === 'xc') {
      for (const die of live(results))
        for (let value = die.result, turns = 0; compare(value, at.sign, at.target) && turns < LIMIT; turns++) die.result += value = roll()
    } else if (name === 'xp') {
      for (const die of live(results))
        for (let value = die.result, turns = 0; compare(value, at.sign, at.target) && turns < LIMIT; turns++) results.push({ result: (value = roll()) - 1, active: true })
    } else if (name === 'cs' || name === 'ct') countTargets(results, at.sign, at.target)
    else if (name === 'cf') for (const die of results) die.count = compare(die.result, at.sign, at.target) ? 1 : 0
    else if (name === 'fl') countFailures(results, at.sign, at.target)
    else if (name === 'mt') matchDice(results, first ? Number(first) : 2, last ? sign : null, Number(last), true)
  }
}

const total = (results: DieResult[]) => live(results).reduce((sum, die) => sum + (die.count ?? die.result), 0)
const FUNCTIONS: Record<string, (...values: number[]) => number> = { floor: Math.floor, ceil: Math.ceil, round: Math.round, abs: Math.abs, min: Math.min, max: Math.max }

/** Roll a formula with prompts at their defaults. Not rounded. Throws on anything it can't read. */
export function rollPlain(formula: string, rng: () => number = Math.random): number {
  const text = translateFormula(fillPrompts(formula)).replace(/\[[^\]]*\]/g, '').replace(/\s+/g, '')
  let index = 0
  const take = (pattern: RegExp) => {
    const match = pattern.exec(text.slice(index))
    if (match) index += match[0].length
    return match
  }
  const expect = (char: string) => {
    if (text[index++] !== char) throw new Error('Unreadable formula.')
  }
  const list = (close: string) => {
    const values = [sum()]
    while (text[index] === ',') {
      index++
      values.push(sum())
    }
    expect(close)
    return values
  }
  function sum(): number {
    let value = product()
    for (let sign = take(/^[+-]/); sign; sign = take(/^[+-]/)) value += (sign[0] === '-' ? -1 : 1) * product()
    return value
  }
  function product(): number {
    let value = factor()
    for (let sign = take(/^[*/%]/); sign; sign = take(/^[*/%]/)) {
      const next = factor()
      value = sign[0] === '*' ? value * next : sign[0] === '/' ? value / next : value % next
    }
    return value
  }
  function group() {
    expect('(')
    const value = sum()
    expect(')')
    return value
  }
  function factor(): number {
    const sign = take(/^[+-]+/)
    if (sign) return (sign[0].replace(/\+/g, '').length % 2 ? -1 : 1) * factor()
    const named = take(/^(floor|ceil|round|abs|min|max)(?=\()/i)
    if (named) {
      expect('(')
      return FUNCTIONS[named[1].toLowerCase()](...list(')'))
    }
    if (text[index] === '{') {
      index++
      const results = list('}').map((result) => ({ result, active: true }))
      applyModifiers(results, take(/^[a-z0-9<>=]*/i)![0], NaN, () => NaN)
      return total(results)
    }
    const number = take(/^\d+(?:\.\d+)?/)
    const count = number ? Number(number[0]) : text[index] === '(' ? group() : 1
    if (!take(/^d/i)) {
      if (!number && text[index - 1] !== ')') throw new Error('Unreadable formula.')
      return count
    }
    const fate = !!take(/^f/i)
    const sides = take(/^\d+/)
    const faces = fate ? 3 : Math.floor(sides ? Number(sides[0]) : group())
    if (!(faces >= 1) || !(count >= 0) || count > 999) throw new Error('Unreadable formula.')
    const roll = () => Math.floor(rng() * faces) + (fate ? -1 : 1)
    const results: DieResult[] = Array.from({ length: Math.floor(count) }, () => ({ result: roll(), active: true }))
    applyModifiers(results, take(/^[a-z0-9<>=]*/i)![0], fate ? 1 : faces, roll)
    return total(results)
  }
  const value = sum()
  if (index !== text.length || !Number.isFinite(value)) throw new Error('Unreadable formula.')
  return value
}

/** Can `rollPlain` read this formula? */
export function readable(formula: string) {
  try {
    rollPlain(formula, () => 0.5)
    return true
  } catch {
    return false
  }
}
