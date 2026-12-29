import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LINK_PATTERN, parseLink } from '../src/rules/inline-links.ts'

const links = (text) => [...text.matchAll(LINK_PATTERN)].map(([, kind, body, label]) => ({ link: parseLink(kind, body), label }))

test('@Check reads stats, skills, Difficulties and modes', () => {
  assert.deepEqual(links('Make a @Check[DEX|dc:15]{dodge}.'), [{ link: { kind: 'check', checks: [{ name: 'DEX', stat: 'dex' }], dc: 15, mode: null }, label: 'dodge' }])
  const { link } = links('@Check[strength,Strike|dc:floor|disadvantage]')[0]
  assert.deepEqual(link.checks, [{ name: 'strength', stat: 'str' }, { name: 'Strike', stat: null }])
  assert.equal(link.dc, 'floor')
  assert.equal(link.mode, 'disadvantage')
  assert.equal(parseLink('Check', 'Hide|dc:soon').dc, null)
})

test('@Damage reads its formula, types and tags', () => {
  const { link, label } = links('Takes @Damage[2d6[fire]+1d4[Ice]|types:poison|ap|area]{Boom}')[0]
  assert.equal(link.formula, '2d6[fire]+1d4[Ice]')
  assert.deepEqual(link.types.toSorted(), ['Fire', 'Ice', 'Poison'])
  assert.deepEqual([link.armorPiercing, link.area, link.magic, link.healing], [true, true, false, false])
  assert.equal(label, 'Boom')
  assert.equal(links('@Damage[?{Dice|1|2}d6!>4|healing]')[0].link.formula, '?{Dice|1|2}d6!>4')
})

test('@Template reads shapes by either name', () => {
  assert.deepEqual(parseLink('Template', 'type:burst|distance:20'), { kind: 'template', type: 'circle', distance: 20, width: 5, angle: 60 })
  assert.deepEqual(parseLink('Template', 'line|60|width:10'), { kind: 'template', type: 'ray', distance: 60, width: 10, angle: 60 })
  assert.deepEqual(parseLink('Template', 'cube|15'), { kind: 'template', type: 'rectangle', distance: 15, width: 15, angle: 60 })
  assert.equal(parseLink('Template', 'blob|15'), null)
  assert.equal(parseLink('Template', 'cone'), null)
})
