/**
 * A PF2e-style "rules" editor over ActiveEffect changes. Each change is shown as a typed rule with its own
 * fields (Stat bonus: stat + value, Skill Rank: skill + value...), with a JSON editor for anything else.
 * Used by every item sheet's Rules tab and by the sheet of an effect on an actor, so all effects edit the same way.
 */
import { lossScope } from '../rules/mod-loss.ts'
import { CREATURE_SIZES, CREATURE_TYPES, DAMAGE_TYPES, STATS, STAT_KEYS, statKeyFromCode } from '../config.ts'
import { DEBUFFS } from '../rules/debuffs.ts'
import { CUSTOM_CHANGE_TYPES } from './mapping.ts'
import { FOE_LEVELS, TRIGGER_GROUPS, TRIGGER_LIMITS, unwrapTriggered, wrapTriggered } from './trigger-events.ts'
import { formConfig } from '../rules/forms.ts'
import { MOVEMENT_RULES } from '../rules/action-economy.ts'
import { DIE_LADDER, DIE_TARGETS } from '../rules/die-size.ts'
import { AGAINST_KINDS, againstOf } from '../rules/attack-foes.ts'
import { TAKEN_HOW } from '../rules/damage-taken.ts'
import { ATTACK_RULES, attackRuleSummary, idleFields } from '../rules/damage-rule-text.ts'
import { readableChange, storedChange } from './change-json.ts'
import { REWARD_KINDS } from './benefit-rules.ts'

/** Where a race's or class's choice goes (benefit-rules.ts CHOICE_TOKEN). */
const CHOICE = '{choice}'

/**
 * Field kinds. Besides plain text and numbers: selects (stat, damageType, debuff, rollKind, rollValue, changeType,
 * shieldScope, special), named items (skill, spell, skillOrSpell: pick from a list, drop an Item, or open the
 * linked one), a duration (typed, or picked with the clock), and damage types (ticked in a list).
 */
type Field = {
  name: string
  label: string
  kind:
    | 'stat'
    | 'number'
    | 'text'
    | 'damageType'
    | 'debuff'
    | 'rollKind'
    | 'rollValue'
    | 'changeType'
    | 'shieldScope'
    | 'special'
    | 'skill'
    | 'spell'
    | 'skillOrSpell'
    | 'duration'
    | 'damageTypes'
    | 'condition'
    | 'trigger'
    | 'timing'
    | 'foe'
    | 'against'
    | 'foeKind'
    | 'takenHow'
    | 'takenFrom'
    | 'foeType'
    | 'foeRace'
    | 'foeSize'
    | 'applyTarget'
    | 'damageScope'
    | 'yesNo'
    | 'magicKind'
    | 'statOrNone'
    | 'lossScope'
    | 'movementLimit'
    | 'textarea'
    | 'formKind'
    | 'formPool'
    | 'formPart'
    | 'formLasts'
    | 'checkTier'
    | 'rewardKind'
    | 'healthWhen'
    | 'slotCapScope'
    | 'slotCapUnless'
    | 'limit'
    | 'dieTarget'
    | 'dieValue'
    | 'attackNames'
  /** Folded under More options until it is filled in. */
  more?: boolean
  /** An example shown while it is empty. */
  hint?: string
}
type Values = Record<string, any>
type Change = { key: string; type: string; value: any; phase?: string; priority?: number | null }
type RuleType = {
  id: string
  label: string
  fields: Field[]
  match: (change: Change) => boolean
  read: (change: Change) => Values
  write: (values: Values) => Change
}

const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0)
const make = (key: string, type: string, value: unknown): Change => ({ key, type, value, phase: 'initial' })
const json = (value: unknown) => {
  try {
    return typeof value === 'string' ? JSON.parse(value) : (value ?? {})
  } catch {
    return {}
  }
}
const splitTypes = (value: unknown) =>
  (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((type) => String(type).trim())
    .filter(Boolean)
const statCode = (key: string) => STATS[(statKeyFromCode(key) ?? 'str') as keyof typeof STATS].code
const F = {
  stat: { name: 'stat', label: 'CRAWLSPACE.Rules.Field.stat', kind: 'stat' } as Field,
  value: { name: 'value', label: 'CRAWLSPACE.Rules.Field.value', kind: 'number' } as Field,
  name: { name: 'target', label: 'CRAWLSPACE.Rules.Field.name', kind: 'text' } as Field,
}

/** Stat-path rules: `system.attributes.<stat>.<field>` with an `add` change. */
const statRule = (id: string, field: string): RuleType => ({
  id,
  label: `CRAWLSPACE.Rules.Type.${id}`,
  fields: [F.stat, F.value],
  match: (c) => c.type === 'add' && new RegExp(`^system\\.attributes\\.(${STAT_KEYS.join('|')}|\\{choice\\})\\.${field}$`).test(c.key),
  read: (c) => ({ stat: STATS[c.key.split('.')[2] as keyof typeof STATS]?.code ?? CHOICE, value: c.value }),
  // A stat picked when the race or class is applied: {choice} stays in the path until then.
  write: (v) => make(`system.attributes.${String(v.stat ?? '').includes(CHOICE) ? CHOICE : (statKeyFromCode(v.stat) ?? 'str')}.${field}`, 'add', num(v.value)),
})

/** Numeric bonus on one path, e.g. `system.dr.bonus`. */
const pathRule = (id: string, path: string): RuleType => ({
  id,
  label: `CRAWLSPACE.Rules.Type.${id}`,
  fields: [F.value],
  match: (c) => c.key === path && c.type === 'add',
  read: (c) => ({ value: c.value }),
  write: (v) => make(path, 'add', num(v.value)),
})

/** Adds a word to a trait set, e.g. a Fire resistance. */
const traitRule = (id: string, trait: string, kind: Field['kind']): RuleType => ({
  id,
  label: `CRAWLSPACE.Rules.Type.${id}`,
  fields: [{ name: 'value', label: kind === 'debuff' ? 'CRAWLSPACE.Rules.Field.debuff' : 'CRAWLSPACE.Rules.Field.damageType', kind }],
  match: (c) => c.key === `system.traits.${trait}`,
  read: (c) => ({ value: c.value }),
  write: (v) => make(`system.traits.${trait}`, 'add', String(v.value ?? '')),
})

/** Custom change types keyed by a name: skill/spell ranks. */
const namedRule = (id: keyof typeof CUSTOM_CHANGE_TYPES, field: Field): RuleType => ({
  id,
  label: `CRAWLSPACE.Rules.Type.${id}`,
  fields: [field, F.value],
  match: (c) => c.type === CUSTOM_CHANGE_TYPES[id],
  read: (c) => ({ [field.name]: c.key, value: c.value }),
  write: (v) => make(String(v[field.name] ?? ''), CUSTOM_CHANGE_TYPES[id], num(v.value)),
})

/** A `crawlspace.special` rule whose data is read and written field by field. */
const specialRule = (id: string, fields: Field[], read: (data: any) => Values, write: (values: Values) => Record<string, unknown>): RuleType => ({
  id,
  label: `CRAWLSPACE.Rules.Type.${id}`,
  fields,
  match: (c) => c.type === CUSTOM_CHANGE_TYPES.special && c.key === id,
  read: (c) => read(json(c.value)),
  write: (v) => make(id, CUSTOM_CHANGE_TYPES.special, JSON.stringify(write(v))),
})

const field = (name: string, label: string, kind: Field['kind']): Field => ({ name, label: `CRAWLSPACE.Rules.Field.${label}`, kind })

/** Regeneration: an amount (number, stat or percentage) every interval, faster once the source's Rank reaches a stat. */
const regenRule = (id: string) =>
  specialRule(
    id,
    [field('value', 'amount', 'text'), field('interval', 'interval', 'duration'), field('fastInterval', 'fastInterval', 'duration'), field('fastStat', 'fastStat', 'statOrNone')],
    (d) => ({ value: d.value ?? '', interval: d.interval ?? '', fastInterval: d.fastInterval ?? '', fastStat: d.fastStat ?? '' }),
    (v) => ({ target: '', value: String(v.value ?? '').trim(), interval: String(v.interval ?? ''), fastInterval: String(v.fastInterval ?? ''), fastStat: String(v.fastStat ?? '') }),
  )

/** Light or Dark (actors/light.ts): the token shines (or darkens) with these radii; range is how far its orb may go. */
const orbRule = (id: 'lightOrb' | 'darkOrb', inner: string): RuleType => ({
  id,
  label: `CRAWLSPACE.Rules.Type.${id}`,
  fields: [
    { name: 'bright', label: `CRAWLSPACE.Rules.Field.${inner}`, kind: 'number' },
    { name: 'dim', label: 'CRAWLSPACE.Rules.Field.dimFeet', kind: 'number' },
    { name: 'range', label: 'CRAWLSPACE.Rules.Field.rangeFeet', kind: 'number' },
  ],
  match: (c) => c.type === CUSTOM_CHANGE_TYPES.special && c.key === id,
  read: (c) => {
    const data = json(c.value)
    return { bright: num(data.target), dim: num(data.dimFeet), range: num(data.value) }
  },
  write: (v) => make(id, CUSTOM_CHANGE_TYPES.special, JSON.stringify({ target: String(num(v.bright)), value: String(num(v.range)), dimFeet: String(Math.max(num(v.dim), num(v.bright))) })),
})

/** "Only when" as saved: older versions could save the rule's trigger ("always") there, which means nothing. */
const healthOnly = (when: unknown) => (when === 'hurt' || when === 'half' ? when : '')

/**
 * What narrows a Damage or Attack Bonus or Exploding Damage, kept only when filled in: the bearer's health, the
 * attack's tags, the enemies it counts against, and the skill RANK means. The health field isn't called `when`: that is every rule's trigger.
 */
const narrowing = (v: Values) => ({
  ...(healthOnly(v.health) ? { when: String(v.health) } : {}),
  ...(String(v.tags ?? '').trim() ? { tags: String(v.tags).trim() } : {}),
  ...(String(v.rankOf ?? '').trim() ? { rankOf: String(v.rankOf).trim() } : {}),
  ...(againstOf(v) ? { against: againstOf(v) } : {}),
})

/** The form's "Against" inputs from what is saved. Chosen but not filled in yet is saved too, so its inputs stay open. */
const foeValues = (d: Values): Values => {
  const against = d.against && typeof d.against === 'object' ? (d.against as Record<string, string>) : null
  return { against: against ? 'some' : '', foeKind: against?.kind ?? '', foeType: against?.type ?? '', foeRace: against?.race ?? '', foeSize: against?.size ?? '', foeTags: against?.tags ?? '' }
}

/** What the enemies a rule counts against have to be. */
const FOE_FIELDS: Field[] = [
  field('foeKind', 'foeKind', 'foeKind'),
  { ...field('foeType', 'foeType', 'foeType'), hint: 'foeType' },
  { ...field('foeRace', 'foeRace', 'foeRace'), hint: 'foeRace' },
  { ...field('foeSize', 'foeSize', 'foeSize'), hint: 'foeSize' },
  { ...field('foeTags', 'foeTags', 'text'), hint: 'foeTags' },
]

/** Which attacks a Damage or Attack Bonus or Exploding Damage covers. */
const WHICH_ATTACKS: Field[] = [
  field('scope', 'whichAttacks', 'damageScope'),
  { ...field('target', 'attackNames', 'attackNames'), hint: 'attackNames' },
  { ...field('tags', 'onlyTags', 'damageTypes'), hint: 'onlyTags' },
  field('against', 'against', 'against'),
  ...FOE_FIELDS,
]
const RANK_OF: Field = { ...field('rankOf', 'rankOf', 'skillOrSpell'), hint: 'rankOf' }
const HEALTH: Field = { ...field('health', 'attackerHealth', 'healthWhen'), more: true }

const SPLIT_SPECIALS: RuleType[] = [
  specialRule('armorPiercing', [], () => ({}), () => ({ target: '', value: '' })),
  specialRule(
    'damageBonus',
    [{ ...field('value', 'extraDamage', 'text'), hint: 'extraDamage' }, field('types', 'addsTypes', 'damageTypes'), RANK_OF, ...WHICH_ATTACKS, { ...field('pierce', 'ignoresDr', 'yesNo'), more: true }, HEALTH],
    (d) => ({ target: d.target ?? '', value: d.value ?? '', types: (Array.isArray(d.damageTypes) ? d.damageTypes : []).join(', '), scope: d.damageScope ?? '', pierce: d.armorPiercing ? 'yes' : 'no', health: healthOnly(d.when), tags: d.tags ?? '', rankOf: d.rankOf ?? '', ...foeValues(d) }),
    (v) => ({ target: String(v.target ?? '').trim(), value: String(v.value ?? '').trim(), damageTypes: splitTypes(v.types), damageScope: v.scope || '', armorPiercing: v.pierce === 'yes', ...narrowing(v) }),
  ),
  // Every damage die of the attacks it covers explodes (effects/specials.ts explodesDamage).
  specialRule(
    'explodingDamage',
    [...WHICH_ATTACKS, HEALTH],
    (d) => ({ target: d.target ?? '', scope: d.damageScope ?? '', health: healthOnly(d.when), tags: d.tags ?? '', ...foeValues(d) }),
    (v) => ({ target: String(v.target ?? '').trim(), value: '', damageScope: v.scope || '', ...narrowing(v) }),
  ),
  // To-hit for the attacks it covers: a crawler's attack roll, or a mob's attack to-hit (effects/specials.ts attackBonus).
  specialRule(
    'attackBonus',
    [{ ...field('value', 'extraToHit', 'text'), hint: 'extraToHit' }, RANK_OF, ...WHICH_ATTACKS, HEALTH],
    (d) => ({ target: d.target ?? '', value: d.value ?? '', scope: d.damageScope ?? '', health: healthOnly(d.when), tags: d.tags ?? '', rankOf: d.rankOf ?? '', ...foeValues(d) }),
    (v) => ({ target: String(v.target ?? '').trim(), value: String(v.value ?? '').trim(), damageScope: v.scope || '', ...narrowing(v) }),
  ),
  // Some enemies' hits hurt the bearer more (rules/damage-taken.ts), worked out when the damage is applied.
  specialRule(
    'damageTaken',
    [
      field('how', 'takenHow', 'takenHow'),
      { ...field('value', 'takenAmount', 'text'), hint: 'takenAmount' },
      field('against', 'takenFrom', 'takenFrom'),
      ...FOE_FIELDS,
      field('scope', 'hitsFrom', 'slotCapScope'),
      { ...field('types', 'takenTypes', 'damageTypes'), hint: 'takenTypes' },
      { ...field('health', 'ownerHealth', 'healthWhen'), more: true },
    ],
    (d) => ({ how: d.how || 'add', value: d.value ?? '', scope: d.scope || 'all', types: (Array.isArray(d.damageTypes) ? d.damageTypes : []).join(', '), health: healthOnly(d.when), ...foeValues(d) }),
    (v) => ({ target: '', how: v.how || 'add', value: String(v.value ?? '').trim(), scope: v.scope || 'all', damageTypes: splitTypes(v.types), ...narrowing({ health: v.health, against: v.against, foeKind: v.foeKind, foeType: v.foeType, foeRace: v.foeRace, foeSize: v.foeSize, foeTags: v.foeTags }) }),
  ),
  // Hits of a kind take at most this many health slots, unless the attack was good enough (a Goblin's Spunk).
  specialRule(
    'slotCap',
    [field('value', 'maxSlots', 'number'), field('scope', 'hitsFrom', 'slotCapScope'), field('unless', 'unlessResult', 'slotCapUnless')],
    (d) => ({ value: d.value ?? '1', scope: d.scope ?? 'melee', unless: d.unless ?? 'amazing' }),
    (v) => ({ target: '', value: String(Math.max(0, Math.floor(Number(v.value) || 0))), scope: v.scope || 'melee', unless: v.unless || 'amazing' }),
  ),
  specialRule('magicDamageCap', [field('target', 'from', 'magicKind')], (d) => ({ target: d.target ?? '' }), (v) => ({ target: v.target || '', value: '' })),
  specialRule('areaDamageHalf', [], () => ({}), () => ({ target: '', value: '' })),
  // A Major or Critical Fail on an Evade Check costs no extra damage (a Skellie).
  specialRule('evadeFailGuard', [], () => ({}), () => ({ target: '', value: '' })),
  regenRule('manaPerRound'),
  regenRule('regenPerRound'),
  specialRule(
    'rankCap',
    [field('target', 'skillOrSpell', 'skillOrSpell'), field('value', 'cap', 'number')],
    (d) => ({ target: d.target ?? '', value: d.value ?? 20 }),
    (v) => ({ target: String(v.target ?? '').trim(), value: String(num(v.value) || 20) }),
  ),
  // Always triggered: a condition on yourself or the other side of the roll.
  specialRule(
    'applyCondition',
    [field('condition', 'condition', 'condition'), field('stacks', 'stacks', 'number'), field('target', 'appliesTo', 'applyTarget'), field('upTo', 'stackUpTo', 'text')],
    (d) => ({ condition: d.condition ?? '', stacks: d.stacks ?? 1, target: d.target === 'other' ? 'other' : 'self', upTo: d.upTo ?? '' }),
    (v) => ({
      condition: String(v.condition ?? '').trim(),
      stacks: Math.max(1, Math.floor(num(v.stacks) || 1)),
      target: v.target === 'other' ? 'other' : 'self',
      // Again adds stacks to the copy it gave, up to a number or RANK (triggers.ts applyTriggeredCondition).
      ...(String(v.upTo ?? '').trim() ? { upTo: String(v.upTo).trim().toUpperCase() === 'RANK' ? 'RANK' : String(Math.max(0, Math.floor(num(v.upTo) || 0))) } : {}),
    }),
  ),
  // The inverse of Apply Condition (an Antidote): take stacks off a condition, removing it at the last one; 0
  // removes it outright. With a trigger it acts like Apply Condition; with none it acts when the effect is given
  // (the item used, or the condition applied from a card), on whoever gets it, or Other: the one who gave it.
  specialRule(
    'reduceCondition',
    [field('condition', 'condition', 'condition'), field('stacks', 'stacksOrAll', 'number'), field('target', 'appliesTo', 'applyTarget')],
    (d) => ({ condition: d.condition ?? '', stacks: d.stacks ?? 1, target: d.target === 'other' ? 'other' : 'self' }),
    (v) => ({ condition: String(v.condition ?? '').trim(), stacks: Math.max(0, Math.floor(num(v.stacks) || 0)), target: v.target === 'other' ? 'other' : 'self' }),
  ),
  // Take on another race's or class's abilities for a while (rules/forms.ts): a Changeling's shapeshifting, a
  // Character Actor's class for the floor. The holder picks the form on the Abilities tab.
  specialRule(
    'adoptForm',
    [
      field('kind', 'formKind', 'formKind'),
      field('pool', 'formPool', 'formPool'),
      field('offer', 'formOffer', 'number'),
      field('anyFromRank', 'formAnyFromRank', 'number'),
      field('stats', 'formStats', 'formPart'),
      field('skills', 'formSkills', 'formPart'),
      field('abilities', 'formAbilities', 'formPart'),
      field('roll', 'formRoll', 'text'),
      field('need', 'formNeed', 'number'),
      field('lasts', 'formLasts', 'formLasts'),
      field('keepRanksFromRank', 'formKeepRanks', 'number'),
    ],
    (d) => ({ ...formConfig(d) }),
    (v) => ({ target: '', value: '', ...formConfig(v) }),
  ),
  // Always triggered: roll a skill as an Unopposed Check, and on the result named or better give a reward
  // (Gladiator: after a kill, Performance; Amazing Success or better gives +1 Popularity).
  specialRule(
    'rollCheck',
    [field('skill', 'skillOrSpell', 'skillOrSpell'), field('atLeast', 'atLeast', 'checkTier'), field('award', 'award', 'rewardKind'), field('amount', 'amount', 'text')],
    (d) => ({ skill: d.skill ?? '', atLeast: d.atLeast || 'success', award: d.award || 'popularity', amount: d.amount ?? '1' }),
    (v) => ({ skill: String(v.skill ?? '').trim(), atLeast: v.atLeast || 'success', award: v.award || 'popularity', amount: String(v.amount ?? '1').trim() || '1' }),
  ),
  // Always triggered: Popularity, gold, AI Favor or healing, outright (gold equal to the floor per kill: amount F).
  specialRule(
    'reward',
    [field('award', 'award', 'rewardKind'), field('amount', 'amount', 'text')],
    (d) => ({ award: d.award || 'popularity', amount: d.amount ?? '1' }),
    (v) => ({ award: v.award || 'popularity', amount: String(v.amount ?? '1').trim() || '1' }),
  ),
  // Always triggered: its text goes on the chat card.
  specialRule('note', [field('text', 'text', 'textarea')], (d) => ({ text: d.text ?? '' }), (v) => ({ text: String(v.text ?? '') })),
]

/** Rules that only make sense with a trigger. */
export const ALWAYS_TRIGGERED: Record<string, string> = { applyCondition: 'rollAmazing', note: 'hitCrit', rollCheck: 'kill', reward: 'kill' }

/** Rule categories, in the order the New Rule list shows them. */
export const CATEGORIES: { id: string; rules: string[] }[] = [
  { id: 'stats', rules: ['statBonus', 'baseStatBonus', 'statModifier', 'statPercent', 'modLoss', 'evade', 'move', 'step', 'movementLimit'] },
  { id: 'skillsSpells', rules: ['skillRank', 'baseSkillRank', 'spellRank', 'baseSpellRank', 'range', 'rankCap', 'rollMode', 'dieSize', 'inherentSpell'] },
  { id: 'attacks', rules: ['attackBonus', 'damageBonus', 'explodingDamage', 'armorPiercing'] },
  { id: 'damageResponse', rules: ['dr', 'resistance', 'vulnerability', 'damageTaken', 'immunity', 'conditionImmunity', 'magicDamageCap', 'areaDamageHalf', 'evadeFailGuard', 'slotCap'] },
  { id: 'health', rules: ['healthBonus', 'conditionShield', 'regenPerRound'] },
  { id: 'mana', rules: ['mana', 'manaPerRound'] },
  { id: 'special', rules: ['applyCondition', 'reduceCondition', 'rollCheck', 'reward', 'note', 'adoptForm', 'hotlist', 'extraActions', 'cleanupDamage', 'lightOrb', 'darkOrb', 'raiseMinion', 'clockworkCopies', 'custom'] },
]

export const RULE_TYPES: RuleType[] = [
  statRule('statBonus', 'bonus'),
  statRule('baseStatBonus', 'value'),
  statRule('statModifier', 'modBonus'),
  {
    id: 'statPercent',
    label: 'CRAWLSPACE.Rules.Type.statPercent',
    fields: [F.stat, { name: 'value', label: 'CRAWLSPACE.Rules.Field.percent', kind: 'number' }],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.statPercent,
    read: (c) => ({ stat: statCode(c.key), value: c.value }),
    write: (v) => make(statKeyFromCode(v.stat) ?? 'str', CUSTOM_CHANGE_TYPES.statPercent, num(v.value)),
  },
  {
    id: 'modLoss',
    label: 'CRAWLSPACE.Rules.Type.modLoss',
    fields: [F.stat, { name: 'scope', label: 'CRAWLSPACE.Rules.Field.lossScope', kind: 'lossScope' }],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.modLoss,
    read: (c) => {
      const scope = lossScope(c.value)
      return { stat: statCode(c.key), scope: scope === 'all' ? 'all' : scope.join(',') }
    },
    write: (v) => make(statKeyFromCode(v.stat) ?? 'str', CUSTOM_CHANGE_TYPES.modLoss, !v.scope || v.scope === 'all' ? true : v.scope),
  },
  pathRule('mana', 'system.mana.bonus'),
  pathRule('dr', 'system.dr.bonus'),
  pathRule('evade', 'system.evade.bonus'),
  pathRule('move', 'system.move.bonus'),
  pathRule('step', 'system.step.bonus'),
  pathRule('extraActions', 'system.actions.extra'),
  {
    id: 'movementLimit',
    label: 'CRAWLSPACE.Rules.Type.movementLimit',
    fields: [{ name: 'value', label: 'CRAWLSPACE.Rules.Field.movementLimit', kind: 'movementLimit' }],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.movement,
    read: (c) => ({ value: String(c.value ?? 'noStep') }),
    write: (v) => make('movement', CUSTOM_CHANGE_TYPES.movement, (MOVEMENT_RULES as readonly string[]).includes(v.value) ? v.value : 'noStep'),
  },
  pathRule('hotlist', 'system.hotlist.bonus'),
  traitRule('resistance', 'resistances', 'damageType'),
  traitRule('vulnerability', 'vulnerabilities', 'damageType'),
  traitRule('immunity', 'immunities', 'damageType'),
  traitRule('conditionImmunity', 'conditionImmunities', 'debuff'),
  namedRule('skillRank', { name: 'target', label: 'CRAWLSPACE.Rules.Field.skill', kind: 'skill' }),
  namedRule('spellRank', { name: 'target', label: 'CRAWLSPACE.Rules.Field.spell', kind: 'spell' }),
  namedRule('baseSkillRank', { name: 'target', label: 'CRAWLSPACE.Rules.Field.skill', kind: 'skill' }),
  namedRule('baseSpellRank', { name: 'target', label: 'CRAWLSPACE.Rules.Field.spell', kind: 'spell' }),
  { ...namedRule('range', { name: 'target', label: 'CRAWLSPACE.Rules.Field.skillOrSpell', kind: 'skillOrSpell' }), fields: [{ name: 'target', label: 'CRAWLSPACE.Rules.Field.skillOrSpell', kind: 'skillOrSpell' }, { name: 'value', label: 'CRAWLSPACE.Rules.Field.rangeFeet', kind: 'number' }] },
  {
    // Its amount may be the floor (a Skin Skellie's +F in the 100% slot), so it is kept as typed (change-types.ts).
    ...namedRule('healthBonus', { name: 'target', label: 'CRAWLSPACE.Rules.Field.slots', kind: 'text' }),
    fields: [
      { name: 'target', label: 'CRAWLSPACE.Rules.Field.slots', kind: 'text' },
      { name: 'value', label: 'CRAWLSPACE.Rules.Field.value', kind: 'text' },
    ],
    write: (v) => make(String(v.target ?? ''), CUSTOM_CHANGE_TYPES.healthBonus, String(v.value ?? '').trim() || '0'),
  },
  {
    id: 'rollMode',
    label: 'CRAWLSPACE.Rules.Type.rollMode',
    fields: [
      { name: 'kind', label: 'CRAWLSPACE.Rules.Field.rollKind', kind: 'rollKind' },
      { name: 'target', label: 'CRAWLSPACE.Rules.Field.appliesTo', kind: 'skillOrSpell' },
      { name: 'value', label: 'CRAWLSPACE.Rules.Field.mode', kind: 'rollValue' },
    ],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.rollMode,
    read: (c) => {
      const [kind, target = 'All'] = String(c.key).split(':')
      return { kind, target, value: c.value }
    },
    write: (v) => make(`${v.kind || 'checkMode'}:${String(v.target || 'All').trim()}`, CUSTOM_CHANGE_TYPES.rollMode, v.value || 'advantage'),
  },
  {
    id: 'dieSize',
    label: 'CRAWLSPACE.Rules.Type.dieSize',
    fields: [
      { name: 'target', label: 'CRAWLSPACE.Rules.Field.dieTarget', kind: 'dieTarget' },
      { name: 'value', label: 'CRAWLSPACE.Rules.Field.dieValue', kind: 'dieValue' },
    ],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.dieSize,
    read: (c) => ({ target: c.key, value: c.value }),
    write: (v) => make(String(v.target || 'All').trim(), CUSTOM_CHANGE_TYPES.dieSize, String(v.value || '+1').trim()),
  },
  {
    id: 'inherentSpell',
    label: 'CRAWLSPACE.Rules.Type.inherentSpell',
    fields: [
      { name: 'target', label: 'CRAWLSPACE.Rules.Field.spell', kind: 'spell' },
      { name: 'value', label: 'CRAWLSPACE.Rules.Field.rank', kind: 'number' },
      { name: 'cooldown', label: 'CRAWLSPACE.Rules.Field.cooldown', kind: 'duration' },
    ],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.special && c.key === 'inherentSpell',
    read: (c) => {
      const data = json(c.value)
      return { target: data.target ?? '', value: data.value ?? 1, cooldown: data.cooldown ?? '' }
    },
    write: (v) =>
      make('inherentSpell', CUSTOM_CHANGE_TYPES.special, JSON.stringify({ target: String(v.target ?? '').trim(), value: String(num(v.value) || 1), cooldown: String(v.cooldown ?? '') })),
  },
  orbRule('lightOrb', 'brightFeet'),
  // The same as Light, as darkness (actors/light.ts): the token, or its placed orb, gives off darkness.
  orbRule('darkOrb', 'darkFeet'),
  {
    id: 'raiseMinion',
    label: 'CRAWLSPACE.Rules.Type.raiseMinion',
    fields: [],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.special && c.key === 'raiseMinion',
    read: () => ({}),
    write: () => make('raiseMinion', CUSTOM_CHANGE_TYPES.special, JSON.stringify({ target: '', value: '' })),
  },
  {
    // Clockwork Triplicate (actors/clockwork.ts): the pet or minion it lands on splits, copies beside it until it ends.
    id: 'clockworkCopies',
    label: 'CRAWLSPACE.Rules.Type.clockworkCopies',
    fields: [{ name: 'copies', label: 'CRAWLSPACE.Rules.Field.copies', kind: 'number' }],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.special && c.key === 'clockworkCopies',
    read: (c) => ({ copies: num(json(c.value).value) || 2 }),
    write: (v) => make('clockworkCopies', CUSTOM_CHANGE_TYPES.special, JSON.stringify({ target: '', value: String(Math.max(1, Math.floor(num(v.copies) || 2))) })),
  },
  {
    // Temporary shield slots (conditionShields.ts): each absorbs a whole slot's worth of damage, and the
    // condition ends when they are used up. Slots and size take a number or a stat (CON, CHA).
    id: 'conditionShield',
    label: 'CRAWLSPACE.Rules.Type.conditionShield',
    fields: [
      { name: 'slots', label: 'CRAWLSPACE.Rules.Field.shieldSlots', kind: 'text' },
      { name: 'perSlot', label: 'CRAWLSPACE.Rules.Field.perSlot', kind: 'text' },
      { name: 'scope', label: 'CRAWLSPACE.Rules.Field.blocks', kind: 'shieldScope' },
    ],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.special && c.key === 'shield',
    read: (c) => {
      const data = json(c.value)
      return { slots: data.value ?? '', perSlot: data.target ?? '', scope: data.scope === 'nonMagic' ? 'nonMagic' : 'all' }
    },
    write: (v) =>
      make('shield', CUSTOM_CHANGE_TYPES.special, JSON.stringify({ target: String(v.perSlot ?? '').trim(), value: String(v.slots ?? '').trim(), scope: v.scope === 'nonMagic' ? 'nonMagic' : 'all' })),
  },
  {
    // Recurring damage rolled each round in Clean Up, times the condition's stacks.
    id: 'cleanupDamage',
    label: 'CRAWLSPACE.Rules.Type.cleanupDamage',
    fields: [
      { name: 'formula', label: 'CRAWLSPACE.Rules.Field.formula', kind: 'text' },
      { name: 'types', label: 'CRAWLSPACE.Rules.Field.damageTypes', kind: 'damageTypes' },
    ],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.special && c.key === 'cleanup',
    read: (c) => {
      const data = json(c.value)
      return { formula: data.value ?? '', types: (Array.isArray(data.damageTypes) ? data.damageTypes : []).join(', ') }
    },
    write: (v) =>
      make('cleanup', CUSTOM_CHANGE_TYPES.special, JSON.stringify({ value: String(v.formula ?? '').trim(), damageTypes: splitTypes(v.types) })),
  },
  ...SPLIT_SPECIALS,
  {
    // Special kinds without a rule of their own (older data); not offered for new rules.
    id: 'special',
    label: 'CRAWLSPACE.Rules.Type.special',
    fields: [
      { name: 'special', label: 'CRAWLSPACE.Rules.Field.special', kind: 'text' },
      { name: 'target', label: 'CRAWLSPACE.Rules.Field.appliesTo', kind: 'text' },
      { name: 'value', label: 'CRAWLSPACE.Rules.Field.value', kind: 'text' },
    ],
    match: (c) => c.type === CUSTOM_CHANGE_TYPES.special,
    read: (c) => {
      const data = json(c.value)
      return { special: c.key, target: data.target ?? '', value: data.value ?? '' }
    },
    write: (v) => make(String(v.special || 'damageBonus'), CUSTOM_CHANGE_TYPES.special, JSON.stringify({ target: v.target ?? '', value: v.value ?? '' })),
  },
  {
    id: 'custom',
    label: 'CRAWLSPACE.Rules.Type.custom',
    fields: [
      { name: 'key', label: 'CRAWLSPACE.Rules.Field.key', kind: 'text' },
      { name: 'type', label: 'CRAWLSPACE.Rules.Field.changeType', kind: 'changeType' },
      { name: 'value', label: 'CRAWLSPACE.Rules.Field.value', kind: 'text' },
    ],
    match: () => true,
    read: (c) => ({ key: c.key, type: c.type, value: typeof c.value === 'string' ? c.value : JSON.stringify(c.value) }),
    write: (v) => make(String(v.key ?? ''), String(v.type || 'add'), v.value),
  },
]

export const ruleTypeOf = (change: Change) => RULE_TYPES.find((rule) => rule.match(change)) ?? RULE_TYPES[RULE_TYPES.length - 1]
export const ruleById = (id: string) => RULE_TYPES.find((rule) => rule.id === id) ?? RULE_TYPES[RULE_TYPES.length - 1]

/** What a rule with a trigger can set besides When. */
const TRIGGER_FIELDS: Field[] = [field('timing', 'timing', 'timing'), field('limit', 'limit', 'limit'), field('uses', 'uses', 'number'), field('with', 'with', 'text'), field('foe', 'foe', 'foe')]

/** Default values for a fresh rule of a type. */
function defaults(rule: RuleType): Values {
  const values: Values = {}
  for (const field of rule.fields) {
    values[field.name] =
      field.kind === 'stat' ? 'STR' : field.kind === 'number' ? 1 : field.kind === 'damageType' ? DAMAGE_TYPES[0] : field.kind === 'debuff' ? DEBUFFS[0]?.name : field.kind === 'rollKind' ? 'checkMode' : field.kind === 'rollValue' ? 'advantage' : field.kind === 'changeType' ? 'add' : ''
  }
  if (rule.id === 'special') values.special = 'damageBonus'
  if (rule.id === 'applyCondition') Object.assign(values, { condition: DEBUFFS[0]?.name ?? '', stacks: 1, target: 'other' })
  if (rule.id === 'reduceCondition') Object.assign(values, { condition: DEBUFFS[0]?.name ?? '', stacks: 1, target: 'self' })
  if (rule.id === 'damageBonus') Object.assign(values, { scope: 'weapon', value: '1', pierce: 'no' })
  if (rule.id === 'explodingDamage') values.scope = 'weapon'
  if (rule.id === 'attackBonus') Object.assign(values, { scope: 'all', value: '1' })
  if (rule.id === 'damageTaken') Object.assign(values, { how: 'add', value: '1', scope: 'all', against: 'some' })
  if (rule.id === 'slotCap') Object.assign(values, { value: 1, scope: 'melee', unless: 'amazing' })
  if (rule.id === 'rollCheck') Object.assign(values, { skill: '', atLeast: 'amazing', award: 'popularity', amount: '1' })
  if (rule.id === 'reward') Object.assign(values, { award: 'popularity', amount: '1' })
  if (rule.id === 'rankCap') values.value = 20
  if (rule.id === 'dieSize') Object.assign(values, { target: 'Damage', value: '+1' })
  if (rule.id === 'manaPerRound' || rule.id === 'regenPerRound') Object.assign(values, { value: '1', interval: '1 round' })
  if (rule.id === 'conditionShield') Object.assign(values, { slots: '1', perSlot: '10', scope: 'all' })
  if (rule.id === 'cleanupDamage') Object.assign(values, { formula: '1d6+F', types: '' })
  return values
}

export function newChange(ruleId: string) {
  const rule = ruleById(ruleId)
  const change = rule.write(defaults(rule))
  return ALWAYS_TRIGGERED[rule.id] ? wrapTriggered(change, ALWAYS_TRIGGERED[rule.id]) : change
}

const OPTIONS: Record<string, () => { value: string; label: string }[]> = {
  stat: () => Object.values(STATS).map((stat) => ({ value: stat.code, label: stat.label })),
  damageType: () => ['All', ...DAMAGE_TYPES].map((type) => ({ value: type, label: type })),
  debuff: () => DEBUFFS.map((debuff) => ({ value: debuff.name, label: debuff.name })),
  rollKind: () =>
    ['attackMode', 'checkMode', 'evadeMode', 'incomingAttackMode'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.RollKind.${value}`) })),
  lossScope: () => ['all', 'attack,evade', 'attack', 'evade', 'check'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.LossScope.${value}`) })),
  rollValue: () => ['advantage', 'disadvantage'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Roll.Mode.${value}`) })),
  movementLimit: () => MOVEMENT_RULES.map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.MovementLimit.${value}`) })),
  shieldScope: () => ['all', 'nonMagic'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.ShieldScope.${value}`) })),
  timing: () => ['before', 'after'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.Timing.${value}`) })),
  applyTarget: () => ['self', 'other'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.ApplyTarget.${value}`) })),
  healthWhen: () => ['', 'hurt', 'half'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.HealthWhen.${value || 'always'}`) })),
  slotCapScope: () => ['melee', 'ranged', 'all'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.SlotCapScope.${value}`) })),
  slotCapUnless: () => ['amazing', 'critical', 'never'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.SlotCapUnless.${value}`) })),
  damageScope: () => ['', 'all', 'weapon', 'melee', 'ranged', 'skills', 'spells'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.DamageScope.${value || 'named'}`) })),
  yesNo: () => ['no', 'yes'].map((value) => ({ value, label: game.i18n.localize(value === 'yes' ? 'Yes' : 'No') })),
  magicKind: () => ['', 'Skills', 'Spells'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.MagicKind.${value || 'any'}`) })),
  formKind: () => ['race', 'class'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Form.${value === 'race' ? 'Race' : 'Class'}`) })),
  formPool: () => ['library', 'random', 'any'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Form.Pool.${value}`) })),
  formPart: () => ['yes', 'no', 'roll'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Form.Part.${value}`) })),
  formLasts: () => ['revert', 'floor'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Form.Lasts.${value}`) })),
  checkTier: () => ['success', 'amazing', 'critical'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.CheckTier.${value}`) })),
  rewardKind: () => REWARD_KINDS.map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.RewardKind.${value}`) })),
  against: () => ['', 'some'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.Against.${value || 'anyone'}`) })),
  takenFrom: () => ['', 'some'].map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.Against.${value || 'anyone'}`) })),
  takenHow: () => TAKEN_HOW.map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.TakenHow.${value}`) })),
  foeKind: () => AGAINST_KINDS.map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.FoeKind.${value || 'any'}`) })),
  limit: () => TRIGGER_LIMITS.map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.Limit.${value || 'none'}`) })),
  foe: () => FOE_LEVELS.map((value) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.Foe.${value || 'any'}`) })),
  dieValue: () => [
    ...[-3, -2, -1, 1, 2, 3].map((step) => ({ value: step > 0 ? `+${step}` : String(step), label: game.i18n.format(`CRAWLSPACE.Rules.DieValue.${step > 0 ? 'up' : 'down'}`, { n: Math.abs(step) }) })),
    ...DIE_LADDER.map((sides) => ({ value: `d${sides}`, label: game.i18n.format('CRAWLSPACE.Rules.DieValue.set', { die: `d${sides}` }) })),
  ],
  statOrNone: () => [{ value: '', label: '—' }, ...Object.values(STATS).map((stat) => ({ value: stat.code, label: stat.label }))],
  changeType: () => Object.keys(CONFIG.ActiveEffect.changeTypes ?? { add: 1 }).map((value) => ({ value, label: value })),
}

/** A rule's fields and what each dropdown offers, for its guide (apps/rule-guide.ts). `label` is a language key. */
export const guideFields = (ruleId: string) => ruleById(ruleId).fields.map(guideField)
export const guideTriggerFields = () => TRIGGER_FIELDS.map(guideField)
const guideField = ({ name, label, kind }: Field) => ({ name, label, kind: kind as string, options: OPTIONS[kind]?.() ?? null })

/** The change a rule's form saves for these values (its trigger's settings included). */
export function changeFor(ruleId: string, values: Values, trigger?: Values): Change {
  const rule = ruleById(ruleId)
  const change = rule.write(values)
  const when = trigger?.when && trigger.when !== 'always' ? String(trigger.when) : ALWAYS_TRIGGERED[rule.id]
  return when ? wrapTriggered(change, when, trigger?.timing === 'after' ? 'after' : 'before', { limit: trigger?.limit, uses: trigger?.uses, with: trigger?.with, foe: trigger?.foe }) : change
}

/** Template data for one effect's rules. */
export function rulesContext(effect: any) {
  const changes: Change[] = effect.system?.changes ?? []
  return changes.map((change, index) => {
    const triggered = unwrapTriggered(change)
    const rule = ruleTypeOf(triggered?.change ?? change)
    const values: Values = {
      ...rule.read(triggered?.change ?? change),
      when: triggered?.when ?? 'always',
      timing: triggered?.timing ?? 'before',
      limit: triggered?.limit ?? '',
      uses: triggered?.uses ?? 1,
      with: triggered?.with ?? '',
      foe: triggered?.foe ?? '',
    }
    const fields: Field[] = [...rule.fields, { name: 'when', label: 'CRAWLSPACE.Rules.Field.when', kind: 'trigger' }]
    if (triggered)
      fields.push(...TRIGGER_FIELDS)
    const attackRule = ATTACK_RULES.includes(rule.id)
    const idle = attackRule ? idleFields(values) : []
    // These rules' trigger is rarely wanted, so it waits under More options until it is set.
    const folds = (field: Field) => attackRule && (field.more || (!triggered && field.kind === 'trigger'))
    const shown = fields.map((field) => ({ field, view: fieldView(rule, field, values, idle.includes(field.name)) }))
    const more = shown.filter(({ field }) => folds(field))
    return {
      index,
      id: rule.id,
      summary: attackRule ? attackRuleSummary(rule.id, values, (key, data) => game.i18n.format(`CRAWLSPACE.Rules.Summary.${key}`, data ?? {})) : '',
      more: more.map(({ view }) => view),
      moreOpen: openedMore.has(moreKey(effect, index)) || more.some(({ field }) => field.kind !== 'trigger' && !['', 'no'].includes(String(values[field.name] ?? ''))),
      label: game.i18n.localize(rule.label),
      triggered: !!triggered,
      fields: shown.filter(({ field }) => !folds(field)).map(({ view }) => view),
    }
  })
}

/** The rules whose More options someone has opened: every change draws the sheet again, and they stay open. */
const openedMore = new Set<string>()
const moreKey = (effect: any, index: number) => `${effect.uuid}:${index}`

/** Template data for one field. An `idle` one is hidden, and keeps its value. */
function fieldView(rule: RuleType, field: Field, values: Values, idle: boolean) {
  if (field.kind === 'trigger') return triggerField(rule.id, String(values.when))
  const value = values[field.name] ?? ''
  const options = OPTIONS[field.kind]?.()
  if (options && value !== '' && !options.some((option) => option.value === String(value))) options.push({ value: String(value), label: String(value) })
  const named = NAMED_KINDS[field.kind]
  return {
    name: field.name,
    label: game.i18n.localize(field.label),
    value,
    idle,
    hint: field.hint ? game.i18n.localize(`CRAWLSPACE.Rules.Example.${field.hint}`) : '',
    isNumber: field.kind === 'number',
    options: options?.map((option) => ({ ...option, selected: option.value === String(value) })),
    named: named
      ? { list: `crawl-names-${field.kind}`, types: named.join(','), several: field.kind === 'attackNames', uuid: field.kind === 'condition' ? conditionUuid(String(value)) : linkedUuid(String(value), named) }
      : null,
    list: FOE_LISTS[field.kind] ?? '',
    duration: field.kind === 'duration',
    damageTypes: field.kind === 'damageTypes',
    textarea: field.kind === 'textarea',
  }
}

/** The When dropdown, grouped: always (not for rules that only work triggered), your roll, attacks on you, other events. */
function triggerField(ruleId: string, when: string) {
  const option = (value: string) => ({ value, label: game.i18n.localize(`CRAWLSPACE.Rules.Trigger.${value}`), selected: value === when })
  const groups = TRIGGER_GROUPS.map((group) => ({ label: game.i18n.localize(`CRAWLSPACE.Rules.TriggerGroup.${group.id}`), options: group.triggers.map(option) }))
  return {
    name: 'when',
    label: game.i18n.localize('CRAWLSPACE.Rules.Field.when'),
    value: when,
    groups: ALWAYS_TRIGGERED[ruleId] ? groups : [{ label: '', options: [option('always')] }, ...groups],
  }
}

/** A condition field holds a standard condition's name, or a dropped effect's UUID. */
const conditionUuid = (value: string) => (/^(Actor|Item|Compendium|Scene)\./.test(value) ? value : '')

/** Lists offered while typing what an enemy is; anything else can be typed. */
const FOE_LISTS: Record<string, string> = { foeType: 'crawl-foe-types', foeRace: 'crawl-foe-races', foeSize: 'crawl-foe-sizes' }

/** The item types a named field takes (ActiveEffect: a dropped condition). */
const NAMED_KINDS: Partial<Record<Field['kind'], string[]>> = { skill: ['skill'], spell: ['spell'], skillOrSpell: ['skill', 'spell'], dieTarget: ['skill', 'spell', 'weapon'], attackNames: ['skill', 'spell', 'weapon'], condition: ['ActiveEffect'] }

/** Skills or spells by name from the world and the Item compendia (one entry per name, world first). */
function namedItems(types: string[]) {
  const found = new Map<string, string>()
  for (const item of game.items ?? []) if (types.includes(item.type) && !found.has(item.name)) found.set(item.name, item.uuid)
  for (const pack of game.packs ?? []) {
    if (pack.documentName !== 'Item') continue
    for (const entry of pack.index ?? []) if (types.includes(entry.type) && !found.has(entry.name)) found.set(entry.name, entry.uuid ?? pack.getUuid?.(entry._id))
  }
  return found
}

/** Every spell's name in the world and the Item compendia, sorted (a scroll's Casts spell list). */
export const spellNames = () => [...namedItems(['spell']).keys()].sort((a, b) => a.localeCompare(b))

/** Every skill's name in the world and the Item compendia, sorted (a weapon's or consumable's Skill list). */
export const skillItemNames = () => [...namedItems(['skill']).keys()].sort((a, b) => a.localeCompare(b))

/** The world or compendium item a named field points at, if there is one. */
function linkedUuid(name: string, types: string[]) {
  const key = name.trim().toLowerCase()
  if (!key || key === 'all') return ''
  for (const [entry, uuid] of namedItems(types)) if (entry.toLowerCase() === key) return uuid
  return ''
}

/** Datalists for the named fields: every skill, spell, or both (with "All" for roll modes). */
export function rulesDatalists() {
  const list = (types: string[], extra: string[] = []) => [...extra, ...[...namedItems(types).keys()].sort((a, b) => a.localeCompare(b))]
  return [
    { id: 'crawl-names-skill', names: list(['skill']) },
    { id: 'crawl-names-spell', names: list(['spell']) },
    { id: 'crawl-names-skillOrSpell', names: list(['skill', 'spell'], ['All']) },
    { id: 'crawl-names-dieTarget', names: list(['skill', 'spell', 'weapon'], [...DIE_TARGETS]) },
    { id: 'crawl-names-attackNames', names: list(['skill', 'spell', 'weapon']) },
    { id: 'crawl-foe-types', names: [...CREATURE_TYPES] },
    { id: 'crawl-foe-races', names: list(['race']) },
    { id: 'crawl-foe-sizes', names: CREATURE_SIZES.map((size) => size.name) },
    { id: 'crawl-names-condition', names: DEBUFFS.map((debuff) => debuff.name).sort((a, b) => a.localeCompare(b)) },
  ]
}

/** The New Rule list, by category (custom JSON last). */
export const ruleTypeChoices = () =>
  CATEGORIES.map((category) => ({
    label: game.i18n.localize(`CRAWLSPACE.Rules.Category.${category.id}`),
    rules: category.rules
      .map((id) => ({ value: id, label: game.i18n.localize(ruleById(id).label) }))
      .sort((a, b) => (a.value === 'custom' ? 1 : b.value === 'custom' ? -1 : a.label.localeCompare(b.label))),
  }))

/** Read one rule block's inputs back into a change (wrapped when it has a trigger). */
function changeFromBlock(block: HTMLElement): Change {
  const values: Values = {}
  for (const input of block.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-rule-field]'))
    values[input.dataset.ruleField as string] = input.value
  return changeFor(block.dataset.ruleType ?? 'custom', values, values)
}

async function writeChanges(effect: any, mutate: (changes: Change[]) => void) {
  const changes = foundry.utils.deepClone(effect._source.system?.changes ?? [])
  mutate(changes)
  // Prepared changes carry a back-reference to their effect; never store it.
  for (const change of changes) delete (change as any).effect
  await effect.update({ 'system.changes': changes })
}

/**
 * Wire up every `[data-rules-effect]` list inside `root`. `effectFor(id)` returns the ActiveEffect.
 * Inputs carry no `name`, so the surrounding sheet's form ignores them.
 */
export function bindRulesEditor(root: HTMLElement, effectFor: (id: string) => any, editable: boolean) {
  for (const list of root.querySelectorAll<HTMLElement>('[data-rules-effect]')) {
    const effect = () => effectFor(list.dataset.rulesEffect as string)
    if (!editable) {
      for (const input of list.querySelectorAll<HTMLInputElement>('input, select, button')) input.disabled = true
      continue
    }
    for (const input of list.querySelectorAll<HTMLElement>('[data-rule-field]')) {
      input.addEventListener('change', async (event) => {
        event.stopPropagation()
        const block = input.closest<HTMLElement>('[data-rule-index]')
        if (!block) return
        const index = Number(block.dataset.ruleIndex)
        const change = changeFromBlock(block)
        await writeChanges(effect(), (changes) => {
          changes[index] = { ...changes[index], ...change }
        })
      })
    }
    for (const more of list.querySelectorAll<HTMLDetailsElement>('.rule-more')) {
      more.addEventListener('toggle', () => {
        const key = moreKey(effect(), Number(more.closest<HTMLElement>('[data-rule-index]')?.dataset.ruleIndex))
        if (more.open) openedMore.add(key)
        else openedMore.delete(key)
      })
    }
    for (const input of list.querySelectorAll<HTMLInputElement>('[data-named-types]')) {
      input.addEventListener('dragover', (event) => event.preventDefault())
      input.addEventListener('drop', async (event) => {
        event.preventDefault()
        event.stopPropagation()
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event)
        const types = (input.dataset.namedTypes ?? '').split(',')
        const dropped: any = (data?.type === 'Item' || data?.type === 'ActiveEffect') && data.uuid ? await fromUuid(data.uuid) : null
        if (dropped?.documentName === 'ActiveEffect' && types.includes('ActiveEffect')) {
          const standard = DEBUFFS.find((debuff) => dropped.statuses?.has(debuff.id))
          input.value = standard?.name ?? dropped.uuid
          input.dispatchEvent(new Event('change', { bubbles: true }))
          return
        }
        if (dropped?.documentName !== 'Item' || !types.includes(dropped.type)) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Rules.DropWrongType'))
        // A list of names takes another; the rest hold one.
        const listed = input.hasAttribute('data-named-several') ? splitTypes(input.value) : []
        input.value = [...listed.filter((name) => name.toLowerCase() !== dropped.name.toLowerCase()), dropped.name].join(', ')
        input.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }
    for (const link of list.querySelectorAll<HTMLElement>('[data-rule-open]')) {
      link.addEventListener('click', async (event) => {
        event.preventDefault()
        event.stopPropagation()
        const linked: any = await fromUuid(link.dataset.ruleOpen as string)
        linked?.sheet?.render(true)
      })
    }
    for (const button of list.querySelectorAll<HTMLElement>('[data-rule-damage-types]')) {
      button.addEventListener('click', async (event) => {
        event.preventDefault()
        event.stopPropagation()
        const input = button.parentElement?.querySelector<HTMLInputElement>('input')
        if (!input) return
        const typed = splitTypes(input.value)
        const picked = await pickDamageTypes(typed)
        if (!picked) return
        // Tags typed by hand beside the damage types stay.
        const standard = new Set(DAMAGE_TYPES.map((type: string) => type.toLowerCase()))
        input.value = [...picked, ...typed.filter((type) => !standard.has(type.toLowerCase()))].join(', ')
        input.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }
    for (const button of list.querySelectorAll<HTMLElement>('[data-rule-action]')) {
      button.addEventListener('click', async (event) => {
        event.preventDefault()
        event.stopPropagation()
        const block = button.closest<HTMLElement>('[data-rule-index]')
        const index = Number(block?.dataset.ruleIndex)
        const target = effect()
        switch (button.dataset.ruleAction) {
          case 'delete':
            // The rules after it move up one.
            for (const key of [...openedMore]) if (key.startsWith(`${target.uuid}:`)) openedMore.delete(key)
            return writeChanges(target, (changes) => changes.splice(index, 1))
          case 'json':
            return editJson(target, index)
          case 'add': {
            const select = list.querySelector<HTMLSelectElement>('[data-rule-new]')
            return writeChanges(target, (changes) => changes.push(newChange(select?.value ?? 'statBonus')))
          }
        }
      })
    }
  }
}

/** Tick damage types in a list; null if cancelled. */
async function pickDamageTypes(selected: string[]): Promise<string[] | null> {
  const chosen = new Set(selected.map((type) => type.toLowerCase()))
  const esc = foundry.utils.escapeHTML
  const content = `<div class="crawl-check-grid">${DAMAGE_TYPES.map(
    (type: string) => `<label><input type="checkbox" name="type" value="${esc(type)}" ${chosen.has(type.toLowerCase()) ? 'checked' : ''}> ${esc(type)}</label>`,
  ).join('')}</div>`
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize('CRAWLSPACE.Rules.Field.damageTypes') },
    classes: ['crawlspace', 'crawl-pick-dialog'],
    position: { width: 420 },
    content,
    rejectClose: false,
    ok: { label: game.i18n.localize('CRAWLSPACE.Sheet.Apply'), callback: (_event: Event, button: any) => [...button.form.querySelectorAll('[name=type]:checked')].map((input: any) => input.value) },
  })
  return Array.isArray(result) ? result : null
}

const jsonText = (change: Record<string, any>) => JSON.stringify(readableChange(change), null, 2)
const jsonBox = (text: string, attributes = '') =>
  `<textarea name="json" class="crawl-json-editor" rows="${Math.min(28, Math.max(10, text.split('\n').length + 1))}" spellcheck="false" wrap="off" ${attributes}>${foundry.utils.escapeHTML(text)}</textarea>`

/** A guide's example as the JSON editor shows it, to read and copy. */
export async function showJson(name: string, change: Record<string, any>) {
  const text = jsonText(change)
  const copy = await foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.format('CRAWLSPACE.RuleGuide.Json', { name }) },
    position: { width: 560 },
    classes: ['crawlspace', 'crawl-json-dialog'],
    content: `<p class="hint">${foundry.utils.escapeHTML(game.i18n.localize('CRAWLSPACE.RuleGuide.JsonHint'))}</p>${jsonBox(text, 'readonly')}`,
    buttons: [
      { action: 'copy', label: game.i18n.localize('CRAWLSPACE.RuleGuide.Copy'), icon: 'fa-solid fa-copy', default: true },
      { action: 'close', label: game.i18n.localize('Close') },
    ],
    rejectClose: false,
  })
  if (copy !== 'copy') return
  await game.clipboard.copyPlainText(text)
  ui.notifications.info(game.i18n.localize('CRAWLSPACE.RuleGuide.Copied'))
}

/** Edit one change as raw JSON, like PF2e's rule element editor. What isn't valid comes back to be fixed. */
async function editJson(effect: any, index: number) {
  let text = jsonText(effect._source.system?.changes?.[index] ?? {})
  for (;;) {
    const result = await foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.format('CRAWLSPACE.Rules.EditJson', { name: effect.name }) },
      position: { width: 560 },
      classes: ['crawlspace', 'crawl-json-dialog'],
      content: jsonBox(text),
      ok: { label: game.i18n.localize('CRAWLSPACE.Sheet.Apply'), callback: (_event: Event, button: any) => button.form.elements.json.value },
      rejectClose: false,
    })
    if (typeof result !== 'string') return
    try {
      const parsed = JSON.parse(result)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('{ … }')
      return await writeChanges(effect, (changes) => {
        changes[index] = { phase: 'initial', ...storedChange(parsed) } as Change
      })
    } catch (error: any) {
      ui.notifications.error(game.i18n.format('CRAWLSPACE.Rules.BadJson', { error: error.message }))
      text = result
    }
  }
}
