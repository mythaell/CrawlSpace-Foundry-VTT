/**
 * Dice modifiers Foundry doesn't have, added to its dice. rules/dice-formula.ts writes them in place of Roll20's
 * spellings, and they can be typed as they are: `ct>=4` counts dice, `fl=1` takes failures off that count, `xc`
 * compounds, `xp` penetrates, `ro` rerolls once, `hs`/`hf` colour crits, `m`/`mt` match, `s`/`sa`/`sd` sort.
 */
import { compare, countFailures, countTargets, highlight, matchDice, readTarget, sortResults, type DieResult } from '../rules/dice-results'

const LIMIT = 1000

/** Roll a die again onto one already on the table: its total goes on the same die (compounding). */
async function compound(this: any, modifier: string) {
  const { sign, target } = readTarget(modifier, this.faces)
  for (const die of this.results.filter((result: DieResult) => result.active)) {
    let value = die.result
    for (let turns = 0; compare(value, sign, target); turns++) {
      if (turns >= LIMIT) throw new Error('These dice never stop exploding.')
      const extra = await this.roll({ explode: true })
      this.results.splice(this.results.indexOf(extra), 1)
      value = extra.result
      die.result += value
      die.exploded = true
    }
  }
}

/** Explode, with 1 off each extra die. Whether it explodes again goes by the number rolled. */
async function penetrate(this: any, modifier: string) {
  const { sign, target } = readTarget(modifier, this.faces)
  for (let die of this.results.filter((result: DieResult) => result.active)) {
    let value = die.result
    for (let turns = 0; compare(value, sign, target); turns++) {
      if (turns >= LIMIT) throw new Error('These dice never stop exploding.')
      die.exploded = true
      die = await this.roll({ explode: true })
      value = die.result
      die.result -= 1
    }
  }
}

async function rerollOnce(this: any, modifier: string) {
  const { sign, target } = readTarget(modifier, this.minResult ?? 1)
  for (const die of [...this.results]) {
    if (!die.active || !compare(die.result, sign, target)) continue
    die.rerolled = true
    die.active = false
    await this.roll({ reroll: true })
  }
}

/** A pool with one roll in it counts that roll's dice, as Roll20 does ({5d6!!}>8); with several, each roll's total. */
function countPool(this: any, change: (results: DieResult[]) => void) {
  if (this.rolls.length !== 1) return change(this.results)
  const dice = this.rolls[0].dice.flatMap((term: any) => term.results) as DieResult[]
  change(dice)
  this.results[0].count = dice.reduce((sum, die) => sum + (die.active ? (die.count ?? 0) : 0), 0)
}

const sort = (descending: boolean) =>
  function (this: any) {
    sortResults(this.results, descending)
  }

const match = (counting: boolean) =>
  function (this: any, modifier: string) {
    const [, need, sign, target] = /^mt?(\d+)?(?:([<>=]+)(\d+))?/i.exec(modifier)!
    matchDice(this.results, need ? Number(need) : 2, target ? sign : null, Number(target), counting)
  }

function color(kind: 'success' | 'failure') {
  return function (this: any, modifier: string) {
    const usual = kind === 'success' ? this.maxResult : this.minResult
    const { sign, target } = readTarget(modifier, usual)
    highlight(this.results, kind, sign, target, usual)
  }
}

export function registerDiceModifiers() {
  const { Die, FateDie, PoolTerm } = foundry.dice.terms
  const shared = {
    ct(this: any, modifier: string) {
      const { sign, target } = readTarget(modifier, this.maxResult)
      countTargets(this.results, sign, target)
    },
    fl(this: any, modifier: string) {
      const { sign, target } = readTarget(modifier, this.minResult)
      countFailures(this.results, sign, target)
    },
    ro: rerollOnce,
    hs: color('success'),
    hf: color('failure'),
    m: match(false),
    mt: match(true),
    s: sort(false),
    sa: sort(false),
    sd: sort(true),
  }
  Object.assign(Die.MODIFIERS, shared, { xc: compound, xp: penetrate })
  Object.assign(FateDie.MODIFIERS, shared)
  Object.assign(PoolTerm.MODIFIERS, {
    ct(this: any, modifier: string) {
      const { sign, target } = readTarget(modifier, 1)
      countPool.call(this, (results) => countTargets(results, sign, target))
    },
    fl(this: any, modifier: string) {
      const { sign, target } = readTarget(modifier, 1)
      countPool.call(this, (results) => countFailures(results, sign, target))
    },
  })
}
