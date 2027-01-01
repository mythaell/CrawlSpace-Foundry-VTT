import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ALWAYS_TRIGGERED, CATEGORIES, changeFor, guideFields, guideTriggerFields, ruleById, ruleTypeOf } from '../src/effects/rules.ts'
import { effectHeader } from '../src/effects/effect-header.ts'
import { endTriggers } from '../src/effects/end-triggers.ts'
import { effectDuration } from '../src/import/convert.ts'
import { GUIDE_KEY, RULE_GUIDES, SETTINGS_EXAMPLES, SETTINGS_FIELDS, exampleEffect, fieldTextKeys, optionKey } from '../src/effects/rule-guides.ts'
import { TRIGGERS, unwrapTriggered } from '../src/effects/trigger-events.ts'
import { advancementCap } from '../src/rules/advancementCaps.ts'

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8'))
const text = (key) => key.split('.').reduce((value, part) => value?.[part], lang)
globalThis.game = { i18n: { localize: (key) => text(key) ?? key, format: (key) => text(key) ?? key } }
globalThis.CONFIG = { ActiveEffect: { changeTypes: {} } }
/** Rules that do their work when the trigger goes off, and leave no buff. */
const ACTS_AT_ONCE = ['applyCondition', 'reduceCondition', 'rollCheck', 'reward', 'note']

/** The header shows every setting the example changes, and its duration is one the clock understands. */
function checkEffect(settings) {
  const { applies, tags, inArea } = effectHeader(exampleEffect(settings), { type: settings?.item ?? 'equipment' })
  assert.equal(applies, { target: 'On target', area: 'In area' }[settings?.applies] ?? (settings?.item === 'spell' ? 'On self when cast' : 'On self'))
  assert.equal(inArea, settings?.affects ?? null)
  const { item: _item, applies: _applies, affects: _affects, ...changed } = settings ?? {}
  assert.deepEqual(tags.map((tag) => tag.id).sort(), Object.keys(changed).sort())
  if (settings?.duration) assert.ok(effectDuration(settings.duration) || endTriggers(settings.duration).length, settings.duration)
}
const IDS = CATEGORIES.flatMap((category) => category.rules)

test('every rule on the New Rule list has a guide, and nothing else does', () => {
  assert.deepEqual(Object.keys(RULE_GUIDES).sort(), [...IDS].sort())
  assert.deepEqual(Object.keys(text(`${GUIDE_KEY}.Rule`)).sort(), [...IDS].sort())
})

for (const id of IDS) test(`the ${id} guide has its words, and three to five examples that are that rule`, () => {
  const words = text(`${GUIDE_KEY}.Rule.${id}`)
  assert.equal(words.Title, text(ruleById(id).label))
  for (const key of ['Summary', 'About']) assert.ok(words[key], key)
  const examples = RULE_GUIDES[id]
  assert.ok(examples.length >= 3 && examples.length <= 5)
  assert.equal(Object.keys(words.Example).length, examples.length)
  // Every input says what goes in it, and no words are left for an input that is gone.
  const fields = guideFields(id)
  for (const field of fields) assert.ok(fieldTextKeys(id, field).some(text), field.name)
  for (const name of Object.keys(words.Field ?? {})) assert.ok(fields.some((field) => field.name === name), name)
  for (const [index, { effect, rules }] of examples.entries()) {
    checkEffect(effect)
    // A rule a trigger hands out as a buff lasts as long as the effect says.
    if (rules[0].trigger && !ACTS_AT_ONCE.includes(id)) assert.ok(effect?.duration, `${index + 1} needs a duration`)
    assert.ok(words.Example[index + 1].Title && words.Example[index + 1].Text)
    assert.ok(rules.some(({ rule }) => !rule))
    for (const { rule, values, trigger } of rules) {
      const type = ruleById(rule ?? id)
      const change = changeFor(type.id, values, trigger)
      const inner = unwrapTriggered(change)
      assert.equal(!!inner, !!trigger)
      if (ALWAYS_TRIGGERED[type.id]) assert.ok(trigger, 'needs a trigger')
      assert.equal(ruleTypeOf(inner?.change ?? change).id, type.id)
      // The form shows what the example says.
      const read = type.read(inner?.change ?? change)
      for (const [name, value] of Object.entries(values)) assert.equal(String(read[name]), String(value), `${index + 1} ${name}`)
      for (const [name, value] of Object.entries(trigger ?? {})) assert.equal(String(inner[name]), String(value), `${index + 1} ${name}`)
      if (trigger) assert.ok(TRIGGERS.includes(trigger.when))
      // A dropdown holds only what it offers.
      for (const field of guideFields(type.id)) if (field.options && field.kind !== 'changeType' && values[field.name] !== undefined) assert.ok(field.options.some((option) => option.value === String(values[field.name])), field.name)
    }
  }
})

test('the effect settings guide has its words, for every setting in the window', () => {
  const words = text(`${GUIDE_KEY}.Settings`)
  assert.deepEqual(SETTINGS_FIELDS.map((field) => field.id).sort(), Object.keys(words.Field).sort())
  for (const { id, label, options } of SETTINGS_FIELDS) {
    assert.ok(text(label), label)
    for (const option of options) assert.ok(text(option) && words.Option[id][option.split('.').pop()], option)
  }
  assert.equal(Object.keys(words.Example).length, SETTINGS_EXAMPLES.length)
  for (const { effect, rules } of SETTINGS_EXAMPLES) {
    checkEffect(effect)
    for (const { rule, values, trigger } of rules) assert.equal(ruleTypeOf(unwrapTriggered(changeFor(rule, values, trigger))?.change ?? changeFor(rule, values)).id, rule)
  }
})

test('every dropdown option says what it does', () => {
  const own = new Set(['debuff', 'dieValue', 'changeType'])
  for (const field of [...IDS.flatMap(guideFields), ...guideTriggerFields()])
    for (const option of (!own.has(field.kind) && field.options) || []) assert.ok(text(`${GUIDE_KEY}.Option.${field.kind}.${optionKey(option.value)}`), `${field.kind} ${option.value}`)
  for (const when of ['always', ...TRIGGERS]) assert.ok(text(`${GUIDE_KEY}.Option.trigger.${when}`), when)
  for (const field of guideTriggerFields()) assert.ok(text(`${GUIDE_KEY}.Field.${field.name}`), field.name)
})

test('a Rank Cap for All covers every skill, as * does', () => {
  const cap = (target) => advancementCap('Climbing', 1, [{ name: 'Race', properties: { effects: [{ type: 'rankCap', target, value: '20' }] } }])
  assert.equal(cap('All'), 20)
  assert.equal(cap('*'), 20)
  assert.equal(cap('Swimming'), 15)
})
