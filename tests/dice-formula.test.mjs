import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerPrompts, fillPrompts, flattenBrackets, flattenInlineText, mapDice, outsidePrompts, promptsIn, showPrompts, splitTracker, translateFormula } from '../src/rules/dice-formula.ts'
import { highlight, matchDice, readable, rollPlain } from '../src/rules/dice-results.ts'
import { doubleDice, resolveFormulaTokens, splitRankDice } from '../src/rules/core.ts'
import { resizeFormula } from '../src/rules/die-size.ts'
import { damageRollFormula, multiplyDice } from '../src/rules/damage-effects.ts'

/** A die roller that gives these faces in turn (each a [face, sides] fraction). */
const faces = (sides, ...values) => {
  let index = 0
  return () => (values[index++ % values.length] - 0.5) / sides
}

test('formulas Foundry already reads are left exactly as they are', () => {
  for (const formula of [
    '1d20+5', '2d6+5 + 1d8', '2d20kh', '2d20kh1', '3d20k1', '2d20kl1', '4d6dl1', '4d6d1', '8d100dh3', '4dF', '1d6rr1', '2d8r<2', '3d6x>4', '3d6xo6',
    '5d10cs>7', '6d6cf<=3', '6d6cs>3df', '6d6df=1', '6d6sf<3', '6d6ms>12', '6d6min2', '6d6max5', '6d6even', '6d6odd', '10d6x10>=5', '10d6r1=1',
    '{1d6,1d8}kh', '{2d6,1d8}cs>5', '1d6[fire]+@floor', '(1d4)d6', '2d(1d6)', 'floor(1d6/2)', 'max(1d6,3)', '1d6%2', '-1d4+3', '@strMod - 2', '2d6 # note', '3',
    '1d20 + 4[2d6!>4 looks like dice]', '@{abilities.d6} + d8',
  ])
    assert.equal(translateFormula(formula), formula)
})

test("Roll20's spellings become modifiers Foundry's parser takes; > and < include the number", () => {
  const cases = {
    '3d6!': '3d6x', '3d6!>4': '3d6x>=4', '3d6 !>4': '3d6x>=4', '3d6!5': '3d6x=5', '3d6!<2': '3d6x<=2', '5d6!!': '5d6xc', '5d6!!>5': '5d6xc>=5', '5d6!p': '5d6xp', '5d6!p>5': '5d6xp>=5',
    '10d6<4': '10d6ct<=4', '10d6>4': '10d6ct>=4', '10d6>=4': '10d6ct>=4', '10d6=4': '10d6ct=4', '10d6>5f1': '10d6ct>=5fl=1', '10d6<4f>5': '10d6ct<=4fl>=5',
    '2d8ro<2': '2d8ro<=2', '10d6mt': '10d6mt', '20d6mt3>4': '20d6mt3>=4', '8d6sd': '8d6sd', '4d6kh3!': '4d6xkh3', '6d10!>9>8': '6d10x>=9ct>=8', '1d%': '1d100', 'd%+2': 'd100+2',
    '{4d6!,3d8}>10f<4': '{4d6x,3d8}ct>=10fl<=4', '4dF>1': '4dFct>=1', '[[1d6]]d6': '(1d6)d6', '[[ [[1d6]]d6 ]]': '(1d6)d6', '1d20+3 &{tracker}': '1d20+3',
  }
  for (const [typed, expected] of Object.entries(cases)) {
    assert.equal(translateFormula(typed), expected)
    assert.equal(translateFormula(expected), expected, 'translating twice changes nothing')
  }
})

test('cs and cf count, as Foundry has them, unless they are set to highlight', () => {
  assert.equal(translateFormula('2d6cf<0cs>7'), '2d6cf<0cs>7')
  assert.equal(translateFormula('2d6cf<0cs>7', { highlight: true }), '2d6hf<=0hs>=7')
  assert.equal(translateFormula('1d20cs', { highlight: true }), '1d20hs')
  // A counted target stays a count either way.
  assert.equal(translateFormula('10d6ct>=4', { highlight: true }), '10d6ct>=4')
})

test('prompts: labels, defaults, dropdowns, repeats and nesting', () => {
  const text = '1d4+9+?{Sneak Attack? (1=yes)|0}*3d6+?{Sneak Attack? (1=yes)}'
  assert.deepEqual(promptsIn(text), [{ label: 'Sneak Attack? (1=yes)', value: '0', options: [] }])
  assert.equal(fillPrompts(text), '1d4+9+0*3d6+0')
  assert.equal(fillPrompts(text, { 'Sneak Attack? (1=yes)': '1' }), '1d4+9+1*3d6+1')
  assert.deepEqual(promptsIn('?{Weapon|Sword,1d8|Axe,1d12|2d6}')[0].options, [
    { label: 'Sword', value: '1d8' },
    { label: 'Axe', value: '1d12' },
    { label: '2d6', value: '2d6' },
  ])
  assert.equal(fillPrompts('?{Weapon|Sword,1d8|Axe,1d12}+2'), '1d8+2')
  assert.equal(fillPrompts('?{Kind|Plain,1|More,?{How many|3}}', { Kind: '?{How many|3}' }), '3')
  assert.equal(fillPrompts('?{Pair|A,{1d6&#44;1d8}kh|B,2}'), '{1d6,1d8}kh')
  assert.equal(fillPrompts('1+?{Unclosed|2'), '1+?{Unclosed|2')
  assert.equal(translateFormula('?{Dice|2}d6!>4'), '2d6x>=4')
  assert.equal(showPrompts('?{Extra dice?|0}d6+2'), '(Extra dice?)d6+2')
  assert.equal(answerPrompts('/r 1d20+?{Bonus}', () => null), '/r 1d20+?{Bonus}')
})

test('tokens are filled in outside prompts and in their values, never in their labels', () => {
  assert.equal(resolveFormulaTokens('1d8 + F + ?{Use STR or F?|STR, STR + 1|None,0}', { floor: 3 }), '1d8+3+?{Use STR or F?|STR, STR + 1|None,0}'.replace(' STR + 1', '@strMod+1').replace('|STR,', '|STR,'))
  assert.equal(outsidePrompts('RANK+?{Rank it|RANK}', (part) => part.replace(/\bRANK\b/g, '5')), '5+?{Rank it|5}')
  assert.deepEqual(splitRankDice('1d6+RANK_DIE+?{Extra|RANK_DIE}', 6), { base: '1d6+?{Extra|RANK_DIE}', dice: '(1d6)' })
  assert.equal(resolveFormulaTokens('4dF + F', { floor: 2 }), '4dF+2')
  assert.equal(resolveFormulaTokens('10d6>4f<2 + F', { floor: 2 }), '10d6>4f<2+2')
})

test('the tracker flag comes out of the formula', () => {
  assert.deepEqual(splitTracker('1d20+3 &{tracker}'), { formula: '1d20+3', tracker: '=' })
  assert.deepEqual(splitTracker('1d20 &amp;{tracker:+}'), { formula: '1d20', tracker: '+' })
  assert.deepEqual(splitTracker('1d20'), { formula: '1d20', tracker: null })
})

test('nested inline rolls in text keep their outer brackets, flavor and label', () => {
  assert.equal(flattenInlineText('hits [[ [[1d6]]d6 ]] and [[2d6[fire]]]{ow}'), 'hits [[ (1d6)d6 ]] and [[2d6[fire]]]{ow}')
  assert.equal(flattenInlineText('[[/r [[1d6]]d6 # x]]'), '[[/r (1d6)d6 # x]]')
  assert.equal(flattenInlineText('a [[ b'), 'a [[ b')
  assert.equal(flattenBrackets('[[1d4[ice]]]d6+[[2]]'), '(1d4[ice])d6+(2)')
})

test('doubling, resizing and multiplying dice match the old results on plain formulas', () => {
  const oldDouble = (formula) => formula.replace(/(\d*)d(\d+)/gi, (_m, count, sides) => `${(Number(count) || 1) * 2}d${sides}`)
  const change = { set: null, step: 1 }
  for (const formula of ['1d6', 'd8+2', '2d6+1d4-1', '3d6kh2+@strMod', '(1d6)+(1d4)', '2d20kl1+5', '4d6dl1', '1d6[fire]+3', '5d10cs>7', '{1d6,1d8}kh+2']) assert.equal(doubleDice(formula), oldDouble(formula))
  assert.equal(resizeFormula('2d6kh+(1d8)*2+@d6', change), '2d8kh+(1d10)*2+@d6')
  assert.equal(doubleDice('4d6d1+2'), '8d6d1+2', 'a drop is not a die')
  assert.equal(doubleDice('3d6!>4+10d6<4'), '6d6!>4+20d6<4')
  assert.equal(doubleDice('(1d4)d6'), '((1d4)*2)d6')
  assert.equal(resizeFormula('(1d4)d6!', change), '(1d6)d8!')
  assert.equal(multiplyDice('{1d6+1,2d6}kh+3', 2), '({1d6+1,2d6}kh)*2+3')
  assert.equal(damageRollFormula({ formula: '[[1d4+1]]d6!+STR', rankDice: '1d8' }, { floor: 2, tier: 'critical' }), '((1d4+1)*2)d6!+@strMod+1d8')
})

test('rolling: explosions, targets, failures, matches, drops and nested counts', () => {
  assert.equal(rollPlain('3d6!', faces(6, 6, 2, 3, 6, 1)), 18)
  assert.equal(rollPlain('3d6!>4', faces(6, 4, 1, 2, 5, 3)), 15)
  assert.equal(rollPlain('2d6!!', faces(6, 6, 6, 2, 3)), 17)
  assert.equal(rollPlain('1d6!p', faces(6, 6, 6, 3)), 6 + 5 + 2)
  assert.equal(rollPlain('5d6<4', faces(6, 4, 1, 5, 6, 3)), 3)
  assert.equal(rollPlain('5d6>4', faces(6, 4, 1, 5, 6, 3)), 3)
  assert.equal(rollPlain('5d6>5f1', faces(6, 5, 1, 1, 6, 3)), 0)
  assert.equal(rollPlain('5d6cs>4', faces(6, 4, 1, 5, 6, 3)), 2, "Foundry's cs stays strict")
  assert.equal(rollPlain('4d6dl1', faces(6, 4, 1, 5, 6)), 15)
  assert.equal(rollPlain('4d6dh1', faces(6, 4, 1, 5, 6)), 10)
  assert.equal(rollPlain('2d20kh1', faces(20, 4, 17)), 17)
  assert.equal(rollPlain('2d20kl1', faces(20, 4, 17)), 4)
  assert.equal(rollPlain('2d8ro<2', faces(8, 2, 5, 1)), 6)
  assert.equal(rollPlain('5d6mt', faces(6, 2, 2, 5, 5, 5)), 2)
  assert.equal(rollPlain('5d6mt3', faces(6, 2, 2, 5, 5, 5)), 1)
  assert.equal(rollPlain('4dF', faces(3, 1, 2, 3, 3)), 1)
  assert.equal(rollPlain('[[ [[1d6]]d6 ]]', faces(6, 2, 3, 4)), 7)
  assert.equal(rollPlain('1d4+9+?{Sneak|1}*3d6', faces(6, 1, 2, 3, 4)), 1 + 9 + 9)
  assert.equal(rollPlain('{2d6,1d8}kh1 + floor(5/2) - -1', () => 0.5), 8 + 2 + 1)
})

test('crit highlighting colours dice and never changes the total', () => {
  const dice = [1, 2, 6].map((result) => ({ result, active: true }))
  highlight(dice, 'failure', '<=', 0, 1)
  highlight(dice, 'success', '>=', 2, 6)
  assert.deepEqual(dice, [
    { result: 1, active: true, failure: false },
    { result: 2, active: true, success: true },
    { result: 6, active: true, success: true },
  ])
})

test('matching without counting only marks dice', () => {
  const dice = [3, 3, 5].map((result) => ({ result, active: true }))
  matchDice(dice, 2, null, 0, false)
  assert.deepEqual(dice.map((die) => [!!die.success, die.count]), [[true, undefined], [true, undefined], [false, undefined]])
})

test('a formula that can never stop exploding still ends', () => {
  assert.ok(readable('1d1!'))
  assert.ok(readable('3d6!>1'))
  assert.equal(mapDice('unclosed (1d6', () => 'X'), 'unclosed (1d6')
})
