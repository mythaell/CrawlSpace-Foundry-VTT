import test from 'node:test'
import assert from 'node:assert/strict'
import { againstOf, foeMatches, foesMatch } from '../src/rules/attack-foes.ts'
import { ruleById } from '../src/effects/rules.ts'

const mob = (system = {}, items = []) => ({ type: 'mob', system: { kind: 'mob', size: '4', ...system }, items })

test('each kind of enemy', () => {
  assert.ok(foeMatches({ kind: 'boss' }, mob({ kind: 'boss' })))
  assert.ok(foeMatches({ kind: 'boss' }, mob({ kind: 'god' })))
  assert.ok(!foeMatches({ kind: 'boss' }, mob({ elite: true })))
  assert.ok(foeMatches({ kind: 'elite' }, mob({ elite: true })))
  for (const system of [{ kind: 'boss' }, { elite: true }]) assert.ok(foeMatches({ kind: 'bossOrElite' }, mob(system)))
  assert.ok(foeMatches({ kind: 'nonResident' }, mob({ outsider: true })))
  assert.ok(!foeMatches({ kind: 'nonResident' }, mob()))
  assert.ok(foeMatches({ kind: 'crawler' }, mob({ crawler: true })))
  assert.ok(foeMatches({ kind: 'crawler' }, { type: 'crawler', system: {} }))
})

test('type, race, size and tags: any name in a box, and every box', () => {
  const zombie = mob({ type: 'Undead (Zombie)', race: 'Elf', size: '6', tags: 'Slow, Armored' })
  assert.ok(foeMatches({ type: 'beast, undead' }, zombie))
  assert.ok(foeMatches({ type: 'Undead', race: 'elf', size: 'Huge', tags: 'armored' }, zombie))
  assert.ok(foeMatches({ size: '5, 6' }, zombie))
  assert.ok(!foeMatches({ type: 'Undead', size: 'Large' }, zombie))
  assert.ok(!foeMatches({ tags: 'armor' }, zombie))
  assert.ok(foeMatches({ race: 'Goblin', size: 'small' }, { type: 'crawler', system: { details: { size: 'Small' } }, items: [{ type: 'race', name: 'Goblin' }] }))
})

test('every target has to match, and there has to be one', () => {
  const boss = mob({ kind: 'boss' })
  assert.ok(foesMatch({ kind: 'boss' }, [boss, boss]))
  assert.ok(!foesMatch({ kind: 'boss' }, [boss, mob()]))
  assert.ok(!foesMatch({ kind: 'boss' }, []))
  assert.ok(foesMatch(undefined, []))
})

test('the form saves only what was filled in, and reads it back', () => {
  assert.equal(againstOf({ against: '', foeKind: 'boss' }), null)
  assert.deepEqual(againstOf({ against: 'some', foeKind: 'boss', foeTags: ' ' }), { kind: 'boss' })
  for (const id of ['damageBonus', 'attackBonus', 'explodingDamage', 'damageTaken']) {
    const rule = ruleById(id)
    const read = rule.read(rule.write({ scope: 'all', value: '1', against: 'some', foeType: 'Undead', foeSize: 'Huge' }))
    assert.deepEqual([read.against, read.foeKind, read.foeType, read.foeSize], ['some', '', 'Undead', 'Huge'], id)
    assert.equal(rule.read(rule.write({ scope: 'all', value: '1' })).against, '', id)
    // Chosen with nothing filled in yet: the boxes stay open.
    assert.equal(rule.read(rule.write({ scope: 'all', value: '1', against: 'some' })).against, 'some', id)
  }
})
