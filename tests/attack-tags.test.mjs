import test from 'node:test'
import assert from 'node:assert/strict'
import { attackTags, namedRank, tagsCover } from '../src/rules/attack-tags.ts'
import { attackBonus, damageBonuses, explodesDamage, piercesArmor } from '../src/effects/specials.ts'
import { damageRollFormula } from '../src/rules/damage-effects.ts'
import { explodeFormula, translateFormula } from '../src/rules/dice-formula.ts'
import { ruleById } from '../src/effects/rules.ts'

const skill = (name, total) => ({ type: 'skill', name, system: { rank: { total } } })
const actorWith = (specials, items = []) => ({ items: Object.assign([...items], { get: () => null }), system: { specials, health: {} } })
const bonus = (data) => ({ type: 'damageBonus', source: 'Ring', value: '2', ...data })

test('an attack is tagged by its damage types, its items and Magic or Area', () => {
  assert.deepEqual(attackTags({ types: ['Fire'], magic: true }, [{ system: { tags: ['Silvered', 'fire'] } }, null, { system: { tags: 'Old, Rusty' } }]), ['fire', 'silvered', 'old', 'rusty', 'magic'])
  assert.equal(tagsCover('', []), true)
  assert.equal(tagsCover('Cold, FIRE', ['fire']), true)
  assert.equal(tagsCover('Cold', ['fire']), false)
})

test('a rule for fire spells covers those only', () => {
  const actor = actorWith([bonus({ damageScope: 'spells', tags: 'Fire' })])
  const count = (kind, tags) => damageBonuses(actor, ['Bolt'], kind === undefined, kind, 3, false, tags).length
  assert.equal(count('spell', ['fire']), 1)
  assert.equal(count('spell', ['cold']), 0)
  assert.equal(count(undefined, ['fire']), 0)
})

test('tags narrow every scope, and stand alone when nothing else is named', () => {
  const covers = (data, weapon, tags) => damageBonuses(actorWith([bonus(data)]), ['Sword'], weapon, undefined, 0, false, tags).length === 1
  assert.equal(covers({ target: 'All', damageScope: 'all', tags: 'silvered' }, true, []), false)
  assert.equal(covers({ target: 'Weapon', tags: 'silvered' }, true, ['silvered']), true)
  assert.equal(covers({ target: '', tags: 'silvered' }, false, ['silvered']), true)
  assert.equal(covers({ target: '' }, true, ['silvered']), false)
})

test('armor piercing and attack bonuses follow the tags too', () => {
  const actor = actorWith([bonus({ target: 'Weapon', tags: 'silvered', armorPiercing: true }), { type: 'attackBonus', target: 'All', value: 'RANK', tags: 'silvered', rankOf: 'Smithing' }], [skill('Smithing', 4)])
  assert.equal(piercesArmor(actor, [], ['Sword'], true, undefined, false, ['silvered']), true)
  assert.equal(piercesArmor(actor, [], ['Sword'], true, undefined, false, []), false)
  assert.equal(attackBonus(actor, ['Sword'], true, undefined, 9, false, ['silvered']), 4)
  assert.equal(attackBonus(actor, ['Sword'], true, undefined, 9, false, []), 0)
})

test("RANK_DIE uses the chosen skill's Rank, the attack's when none is chosen, and nothing without the skill", () => {
  const formula = (data, items) => damageBonuses(actorWith([bonus({ target: 'Weapon', value: 'RANK_DIE', ...data })], items), ['Sword'], true, undefined, 6)[0].formula
  assert.equal(formula({ rankOf: 'smithing' }, [skill('Smithing', 12)]), '(1d12)')
  assert.equal(formula({}, [skill('Smithing', 12)]), '(1d6)')
  assert.equal(formula({ rankOf: 'Smithing' }, []), '(0)')
  assert.equal(namedRank([], ''), null)
})

test('the rule editor keeps the new fields, and leaves them out when blank', () => {
  for (const id of ['damageBonus', 'attackBonus']) {
    const rule = ruleById(id)
    const values = rule.read(rule.write({ target: 'All', value: 'RANK_DIE', tags: ' Fire, Cold ', rankOf: ' Smithing ' }))
    assert.equal(values.tags, 'Fire, Cold')
    assert.equal(values.rankOf, 'Smithing')
    const plain = JSON.parse(rule.write({ target: 'All', value: '1' }).value)
    assert.ok(!('tags' in plain) && !('rankOf' in plain))
  }
})

test('Exploding Damage covers what it names, and explodes every die of the roll', () => {
  const actor = actorWith([{ type: 'explodingDamage', source: 'Ring', damageScope: 'spells', tags: 'Fire' }])
  assert.equal(explodesDamage(actor, ['Bolt'], false, 'spell', undefined, ['fire']), true)
  assert.equal(explodesDamage(actor, ['Bolt'], false, 'spell', undefined, ['cold']), false)
  assert.equal(explodesDamage(actor, ['Torch'], true, undefined, false, ['fire']), false)
  const roll = (damage, tier) => damageRollFormula({ explode: true, ...damage }, { floor: 3, tier }).replace(/\s/g, '')
  assert.equal(roll({ formula: '2d6+INT', rankDice: '1d8', undoubled: '1d4' }, 'critical'), '4d6!+@intMod+1d8!+1d4!')
  assert.equal(damageRollFormula({ formula: '2d6' }, { floor: 3 }), '2d6')
})

test('exploding leaves dice that already explode, one-sided dice and counting dice alone', () => {
  assert.equal(explodeFormula('3d6!'), '3d6!')
  assert.equal(explodeFormula('3d6x>=5 + 1d1'), '3d6x>=5 + 1d1')
  assert.equal(explodeFormula('(1d4)d6 + 5'), '(1d4)d6! + 5')
  assert.equal(translateFormula(explodeFormula('2d6kh')), '2d6xkh')
  assert.equal(translateFormula(explodeFormula('4d6max3')), '4d6xmax3')
})

test('an Exploding Damage rule keeps what is filled in', () => {
  const rule = ruleById('explodingDamage')
  const change = rule.write({ target: '', scope: 'spells', tags: 'Fire', when: '' })
  assert.deepEqual(JSON.parse(change.value), { target: '', value: '', damageScope: 'spells', tags: 'Fire' })
  assert.equal(rule.read(change).tags, 'Fire')
})

test('"Only when" is kept apart from the rule\'s trigger', () => {
  for (const id of ['damageBonus', 'attackBonus', 'explodingDamage']) {
    const rule = ruleById(id)
    assert.ok(!rule.fields.some((field) => field.name === 'when'), id)
    const saved = (values) => JSON.parse(rule.write({ target: 'All', value: '1', ...values }).value)
    assert.equal(saved({ health: 'half', when: 'always' }).when, 'half', id)
    assert.equal('when' in saved({ health: '', when: 'always' }), false, id)
    assert.equal(rule.read(rule.write({ target: 'All', health: 'hurt' })).health, 'hurt', id)
    // Saved by a version that put the trigger here.
    assert.equal(rule.read({ key: id, type: 'crawlspace.special', value: JSON.stringify({ target: 'All', when: 'always' }) }).health, '', id)
  }
})
