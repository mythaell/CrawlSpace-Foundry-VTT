import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { attackRuleSummary, idleFields } from '../src/rules/damage-rule-text.ts'
import { readableChange, storedChange } from '../src/effects/change-json.ts'
import { newChange, ruleById } from '../src/effects/rules.ts'
import { wrapTriggered } from '../src/effects/trigger-events.ts'

const words = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8')).CRAWLSPACE.Rules.Summary
const t = (key, data = {}) => {
  const text = key.split('.').reduce((at, part) => at[part], words)
  assert.equal(typeof text, 'string', key)
  return text.replace(/\{(\w+)\}/g, (_all, name) => String(data[name]))
}
const says = (values, id = 'damageBonus') => attackRuleSummary(id, values, t)

test('a damage rule says what it does', () => {
  assert.equal(says({ target: 'Javelin', value: '+1d6' }), 'Adds 1d6 damage to attacks with Javelin.')
  assert.equal(says({ scope: 'spells', tags: 'Fire, Cold', value: '2', types: 'Fire' }), 'Adds 2 Fire damage to spell attacks that are Fire or Cold.')
  assert.equal(says({ tags: 'silvered', value: 'RANK_DIE', rankOf: 'Aiming' }), 'Adds RANK_DIE damage to all attacks that are silvered. RANK is the Rank of Aiming.')
  assert.equal(says({ target: 'Weapon, Bite', value: '1' }), 'Adds 1 damage to weapon attacks or attacks with Bite.')
  assert.equal(says({ target: 'Rage', scope: 'melee', value: '3', health: 'half', pierce: 'yes' }), 'Adds 3 damage to melee attacks with Rage while at half health or less. They also ignore DR.')
  assert.equal(says({ scope: 'weapon', target: 'Sword', value: '', pierce: 'yes' }), 'Makes weapon attacks ignore DR.')
  assert.equal(says({ scope: 'spells', tags: 'Fire' }, 'explodingDamage'), "Damage dice explode on spell attacks that are Fire: a die's highest number rolls it again and adds it.")
  assert.equal(says({ target: 'All', value: '2' }, 'attackBonus'), 'Adds 2 to hit to all attacks.')
})

test('a rule says which enemies it counts against', () => {
  const base = { scope: 'weapon', value: '1d8', against: 'some' }
  assert.equal(says({ ...base, foeKind: 'boss' }), 'Adds 1d8 damage to weapon attacks against bosses.')
  assert.equal(says({ ...base, foeType: 'Undead, Beast', foeSize: 'Huge' }), 'Adds 1d8 damage to weapon attacks against enemies that are Undead or Beast and Huge.')
  assert.equal(says({ ...base, against: '', foeKind: 'boss' }), 'Adds 1d8 damage to weapon attacks.')
})

test('a rule with something missing says so', () => {
  assert.equal(says({ value: '1' }), words.NoAttacks)
  assert.equal(says({ scope: 'all' }), words.NoDamage)
  assert.equal(says({ scope: 'all' }, 'attackBonus'), words.NoBonus)
})

test('Extra Damage Taken says who hurts more, and by how much', () => {
  const taken = (values) => says({ how: 'add', value: '5', scope: 'all', against: 'some', ...values }, 'damageTaken')
  assert.equal(taken({ foeRace: 'Orc' }), 'Hits from enemies that are Orc deal 5 more damage to whoever has this.')
  assert.equal(taken({ how: 'percent', value: '20%', foeKind: 'boss', scope: 'melee' }), 'Melee hits from bosses deal 20% more damage to whoever has this.')
  assert.equal(taken({ how: 'double', value: '', against: '', types: 'Fire, Ice' }), 'Hits from anyone deal double Fire or Ice damage to whoever has this.')
  assert.equal(taken({ against: '', types: 'Ice', health: 'half' }), 'Hits from anyone deal 5 more damage to whoever has this while at half health or less if they deal Ice damage.')
  assert.equal(taken({}), words.NoFoes)
  assert.equal(taken({ foeKind: 'boss', value: '' }), words.NoDamage)
  assert.ok(idleFields({ how: 'double' }).includes('value'))
})

test('fields that make no difference are hidden', () => {
  const foes = ['foeKind', 'foeType', 'foeRace', 'foeSize', 'foeTags']
  const idle = (values) => idleFields(values).filter((name) => !foes.includes(name))
  assert.deepEqual(idle({ scope: 'all', value: '1' }), ['target', 'rankOf'])
  assert.deepEqual(idle({ scope: 'spells', value: 'RANK_DIE' }), [])
  assert.deepEqual(idle({ scope: '', value: '1', rankOf: 'Aiming' }), [])
  for (const name of foes) {
    assert.ok(idleFields({ scope: 'all', value: '1' }).includes(name))
    assert.ok(!idleFields({ scope: 'all', value: '1', against: 'some' }).includes(name))
  }
})

test('a new rule already does something', () => {
  for (const id of ['damageBonus', 'attackBonus', 'explodingDamage']) assert.ok(!says(ruleById(id).read(newChange(id)), id).includes('nothing'), id)
})

test('the JSON editor opens a rule up and packs it the same way', () => {
  const plain = ruleById('damageBonus').write({ value: '1d6', scope: 'spells', tags: 'Fire' })
  const triggered = wrapTriggered(plain, 'hitCrit')
  for (const change of [plain, triggered, { key: 'system.dr.bonus', type: 'add', value: 2, phase: 'initial' }, { key: 'x', type: 'override', value: '{not json' }]) assert.deepEqual(storedChange(readableChange(change)), change)
  assert.equal(readableChange(plain).value.tags, 'Fire')
  assert.equal(readableChange(triggered).value.change.value.tags, 'Fire')
  assert.equal('effect' in readableChange({ ...plain, effect: {} }), false)
})
