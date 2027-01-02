/**
 * What the rule guides (apps/rule-guide.ts) show: a few examples of each rule, as its form's values and the settings of
 * the effect that holds it. Their words, and what goes in each input, are in the language file under
 * CRAWLSPACE.RuleGuide. Pure, so tests can import it.
 */
export const GUIDE_KEY = 'CRAWLSPACE.RuleGuide'

/** One rule box of an example: this guide's rule unless `rule` names another beside it on the same effect. */
export type ExampleRule = { rule?: string; values: Record<string, string | number>; trigger?: Record<string, string | number> }

/** The settings of an example's effect that aren't as a new effect has them (on self, nothing else). `item`: 'spell' for On self when cast. */
export type ExampleEffect = {
  item?: 'spell'
  applies?: 'target' | 'area'
  affects?: 'friendly' | 'hostile' | 'neutral' | 'all'
  kind?: 'buff' | 'debuff'
  duration?: string
  stacks?: number
  maxStacks?: number
  requiredRank?: number
  untilRank?: number
}
export type GuideExample = { effect?: ExampleEffect; rules: ExampleRule[] }

/** A dropdown value as a language key: no dots or spaces, and blank is `none`. */
export const optionKey = (value: string) => value.replace(/[. ]/g, '_') || 'none'

/** The language keys that say what goes in an input, the rule's own words first. */
export const fieldTextKeys = (ruleId: string, field: { name: string; label: string }) => [
  `${GUIDE_KEY}.Rule.${ruleId}.Field.${field.name}`,
  `${GUIDE_KEY}.Field.${field.label.split('.').pop()}`,
]

/** An example's effect as an effect's own data (what effects/effect-header.ts reads). */
export const exampleEffect = ({ applies, affects, kind, duration, item: _item, ...system }: ExampleEffect = {}) => ({
  transfer: !applies,
  disabled: false,
  flags: { crawlspace: { inArea: applies === 'area' ? { affects: affects ?? 'all' } : false } },
  system: { conditionType: kind ?? '', durationText: duration ?? '', ...system },
})

/** By rule id. */
export const RULE_GUIDES: Record<string, GuideExample[]> = {
  statBonus: [
    { rules: [{ values: { stat: 'STR', value: 2 } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '10 minutes' }, rules: [{ values: { stat: 'DEX', value: -3 } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { stat: 'STR', value: 2 }, trigger: { when: 'hitAny' } }] },
    { effect: { applies: 'target', kind: 'buff', duration: '1 hour' }, rules: [{ values: { stat: 'INT', value: 4 } }] },
  ],
  baseStatBonus: [
    { rules: [{ values: { stat: 'CON', value: 2 } }] },
    { rules: [{ values: { stat: 'CHA', value: -1 } }] },
    { rules: [{ values: { stat: 'INT', value: 1 } }] },
  ],
  statModifier: [
    { rules: [{ values: { stat: 'DEX', value: 1 } }] },
    { effect: { duration: '1 minute' }, rules: [{ values: { stat: 'CHA', value: 1 }, trigger: { when: 'rollCritSuccess' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 minute' }, rules: [{ values: { stat: 'STR', value: -2 } }] },
  ],
  statPercent: [
    { rules: [{ values: { stat: 'STR', value: 10 } }] },
    { effect: { item: 'spell', kind: 'buff', duration: '1 minute' }, rules: [{ values: { stat: 'DEX', value: 50 } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 hour' }, rules: [{ values: { stat: 'CON', value: -25 } }] },
  ],
  modLoss: [
    { effect: { applies: 'target', kind: 'debuff', duration: '1 round' }, rules: [{ values: { stat: 'DEX', scope: 'attack,evade' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '10 minutes' }, rules: [{ values: { stat: 'STR', scope: 'all' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '10 minutes' }, rules: [{ values: { stat: 'CHA', scope: 'check' } }] },
  ],
  evade: [
    { rules: [{ values: { value: 1 } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { value: 2 }, trigger: { when: 'hitAny', timing: 'after' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 minute' }, rules: [{ values: { value: -2 } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { value: 3 }, trigger: { when: 'rollAmazing' } }] },
  ],
  move: [
    { rules: [{ values: { value: 10 } }] },
    { rules: [{ values: { value: -5 } }] },
    { effect: { duration: '2 rounds' }, rules: [{ values: { value: 10 }, trigger: { when: 'damaged' } }] },
  ],
  step: [
    { rules: [{ values: { value: 5 } }] },
    { effect: { applies: 'area', affects: 'all' }, rules: [{ values: { value: -5 } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { value: 10 }, trigger: { when: 'rollCritSuccess', with: 'Weapon' } }] },
  ],
  movementLimit: [
    { effect: { applies: 'target', kind: 'debuff', duration: '2 rounds' }, rules: [{ values: { value: 'noMove' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 minute' }, rules: [{ values: { value: 'noStep' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: 'Until the end of the next action you take' }, rules: [{ values: { value: 'noStepNextAction' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: 'Until the end of combat' }, rules: [{ values: { value: 'prone' } }] },
  ],
  skillRank: [
    { rules: [{ values: { target: 'Lockpicking', value: 2 } }] },
    { rules: [{ values: { target: 'Swimming, Climbing', value: 1 } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 hour' }, rules: [{ values: { target: 'Lockpicking', value: -3 } }] },
    { effect: { duration: '1 minute' }, rules: [{ values: { target: 'Javelin', value: 2 }, trigger: { when: 'kill' } }] },
  ],
  baseSkillRank: [
    { rules: [{ values: { target: 'Swordsmanship', value: 3 } }] },
    { rules: [{ values: { target: 'Climbing', value: 2 } }] },
    { rules: [{ values: { target: 'Stealth, Lockpicking', value: 1 } }] },
  ],
  spellRank: [
    { rules: [{ values: { target: 'Fireball', value: 1 } }] },
    { rules: [{ values: { target: 'Fireball, Magic Missile', value: 2 } }] },
    { effect: { duration: '1 minute' }, rules: [{ values: { target: 'Magic Missile', value: 1 }, trigger: { when: 'rollCritSuccess', with: 'Magic Missile' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '10 minutes' }, rules: [{ values: { target: 'Fireball', value: -2 } }] },
  ],
  baseSpellRank: [
    { rules: [{ values: { target: 'Magic Missile', value: 1 } }] },
    { rules: [{ values: { target: 'Fireball', value: 3 } }] },
    { rules: [{ values: { target: 'Fireball, Magic Missile', value: 1 } }] },
  ],
  range: [
    { rules: [{ values: { target: 'All', value: 30 } }] },
    { rules: [{ values: { target: 'Fireball', value: 20 } }] },
    { effect: { applies: 'area', affects: 'all' }, rules: [{ values: { target: 'All', value: -30 } }] },
  ],
  rankCap: [
    { rules: [{ values: { target: 'Swordsmanship', value: 20 } }] },
    { rules: [{ values: { target: 'All', value: 20 } }] },
    { rules: [{ values: { target: 'Stealth, Lockpicking', value: 16 } }] },
  ],
  rollMode: [
    { rules: [{ values: { kind: 'attackMode', target: 'Ranged', value: 'advantage' } }] },
    { rules: [{ values: { kind: 'checkMode', target: 'Stealth', value: 'advantage' } }] },
    { effect: { item: 'spell', kind: 'buff', duration: '1 minute' }, rules: [{ values: { kind: 'incomingAttackMode', target: 'All', value: 'disadvantage' } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { kind: 'checkMode', target: 'All', value: 'disadvantage' }, trigger: { when: 'rollCritFail' } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { kind: 'evadeMode', target: 'All', value: 'advantage' }, trigger: { when: 'damaged', limit: 'combat' } }] },
  ],
  dieSize: [
    { rules: [{ values: { target: 'This item', value: '+1' } }] },
    { rules: [{ values: { target: 'Intervene', value: 'd8' } }] },
    { rules: [{ values: { target: 'Healing', value: '+2' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 minute' }, rules: [{ values: { target: 'Damage', value: '-1' } }] },
    { rules: [{ values: { target: 'Fireball', value: 'd10' } }] },
  ],
  inherentSpell: [
    { rules: [{ values: { target: 'Magic Missile', value: 3, cooldown: '1 hour' } }] },
    { rules: [{ values: { target: 'Light', value: 1, cooldown: '' } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { target: 'Fireball', value: 5, cooldown: '1 day' }, trigger: { when: 'kill' } }] },
  ],
  attackBonus: [
    { rules: [{ values: { value: '1', scope: 'weapon' } }] },
    { rules: [{ values: { value: '2', scope: '', target: 'Javelin' } }] },
    { rules: [{ values: { value: '3', scope: 'all', against: 'some', foeSize: 'Huge, Colossal, Gargantuan' } }] },
    { rules: [{ values: { value: 'RANK', scope: 'ranged', rankOf: 'Stealth' } }] },
    { effect: { duration: '2 rounds' }, rules: [{ values: { value: '1', scope: 'all' }, trigger: { when: 'rollAnySuccess', with: 'Weapon' } }] },
  ],
  damageBonus: [
    { effect: { applies: 'target', kind: 'buff', duration: '10 minutes' }, rules: [{ values: { value: '1d6', types: 'Fire', scope: 'weapon', pierce: 'no' } }] },
    { rules: [{ values: { value: '1d6', scope: '', target: 'Javelin', pierce: 'no' } }] },
    { rules: [{ values: { value: '2', scope: 'spells', tags: 'Fire', pierce: 'no' } }] },
    { rules: [{ values: { value: '1d8', types: 'Holy', scope: 'weapon', against: 'some', foeKind: 'bossOrElite', foeType: 'Undead', pierce: 'no' } }] },
    { rules: [{ values: { value: '1d8', scope: 'melee', pierce: 'yes', health: 'half' } }] },
  ],
  explodingDamage: [
    { rules: [{ values: { scope: 'spells', tags: 'Fire' } }] },
    { rules: [{ values: { scope: 'weapon' } }] },
    { rules: [{ values: { scope: '', target: 'Javelin' } }] },
    { rules: [{ values: { scope: 'all', health: 'half' } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { scope: 'all' }, trigger: { when: 'rollCritSuccess' } }] },
  ],
  armorPiercing: [
    { rules: [{ values: {} }] },
    { effect: { requiredRank: 10 }, rules: [{ values: {} }] },
    { rules: [{ values: {} }, { rule: 'dieSize', values: { target: 'This item', value: '-1' } }] },
  ],
  dr: [
    { effect: { item: 'spell', kind: 'buff', duration: '1 minute' }, rules: [{ values: { value: 3 } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 hour' }, rules: [{ values: { value: -2 } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { value: 2 }, trigger: { when: 'hitAny' } }] },
    { rules: [{ values: { value: 1 } }] },
  ],
  resistance: [
    { rules: [{ values: { value: 'Fire' } }] },
    { effect: { item: 'spell', kind: 'buff', duration: '1 round' }, rules: [{ values: { value: 'All' } }] },
    { effect: { duration: '1 minute' }, rules: [{ values: { value: 'Ice' }, trigger: { when: 'damaged' } }] },
    { rules: [{ values: { value: 'Fire' } }, { values: { value: 'Ice' } }] },
  ],
  vulnerability: [
    { rules: [{ values: { value: 'Fire' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 minute' }, rules: [{ values: { value: 'Electric' } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { value: 'All' }, trigger: { when: 'rollCritFail' } }] },
  ],
  damageTaken: [
    { rules: [{ values: { how: 'add', value: '5', against: 'some', foeRace: 'Orc' } }] },
    { rules: [{ values: { how: 'double', against: 'some', foeType: 'Beast, Beastly, Animal' } }] },
    { rules: [{ values: { how: 'percent', value: '20', against: 'some', foeKind: 'bossOrElite', foeType: 'Undead', scope: 'melee' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 hour' }, rules: [{ values: { how: 'add', value: '1d6', against: '', types: 'Ice' } }] },
  ],
  immunity: [
    { rules: [{ values: { value: 'Fire' } }] },
    { rules: [{ values: { value: 'Poison' } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { value: 'All' }, trigger: { when: 'hitCrit', timing: 'after', limit: 'floor' } }] },
  ],
  conditionImmunity: [
    { rules: [{ values: { value: 'Poisoned' } }] },
    { rules: [{ values: { value: 'Stunned' } }] },
    { effect: { duration: '1 minute' }, rules: [{ values: { value: 'Terrified' }, trigger: { when: 'kill' } }] },
  ],
  magicDamageCap: [
    { rules: [{ values: { target: 'Spells' } }] },
    { effect: { applies: 'area', affects: 'all' }, rules: [{ values: { target: '' } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { target: 'Skills' }, trigger: { when: 'damaged' } }] },
  ],
  areaDamageHalf: [
    { rules: [{ values: {} }] },
    { effect: { duration: '1 round' }, rules: [{ values: {}, trigger: { when: 'targeted', limit: 'round' } }] },
    { rules: [{ values: {} }, { rule: 'resistance', values: { value: 'Fire' } }] },
  ],
  evadeFailGuard: [
    { rules: [{ values: {} }] },
    { rules: [{ values: {} }] },
    { effect: { duration: '1 minute' }, rules: [{ values: {}, trigger: { when: 'damaged' } }] },
  ],
  slotCap: [
    { rules: [{ values: { value: 1, scope: 'melee', unless: 'amazing' } }] },
    { rules: [{ values: { value: 3, scope: 'all', unless: 'never' } }] },
    { rules: [{ values: { value: 2, scope: 'ranged', unless: 'critical' } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { value: 1, scope: 'all', unless: 'never' }, trigger: { when: 'dying', limit: 'floor' } }] },
  ],
  healthBonus: [
    { rules: [{ values: { target: '1,2,3,4,5,6,7,8,9,10', value: '1' } }] },
    { rules: [{ values: { target: '1,2,3', value: '5' } }] },
    { rules: [{ values: { target: '10', value: 'F' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 hour' }, rules: [{ values: { target: '6,7,8,9,10', value: '-2' } }] },
  ],
  conditionShield: [
    { effect: { item: 'spell', kind: 'buff', duration: '10 minutes' }, rules: [{ values: { slots: '3', perSlot: '10', scope: 'all' } }] },
    { effect: { item: 'spell', kind: 'buff', duration: '10 minutes' }, rules: [{ values: { slots: 'INT', perSlot: 'CON', scope: 'all' } }] },
    { effect: { item: 'spell', kind: 'buff', duration: '1 hour' }, rules: [{ values: { slots: '2', perSlot: '15', scope: 'nonMagic' } }] },
    { effect: { duration: '1 minute' }, rules: [{ values: { slots: '1', perSlot: '20', scope: 'all' }, trigger: { when: 'hitCrit', limit: 'combat' } }] },
  ],
  regenPerRound: [
    { rules: [{ values: { value: '1', interval: '10 minutes' } }] },
    { effect: { applies: 'target', kind: 'buff', duration: '4 hours' }, rules: [{ values: { value: '2', interval: '1 hour' } }] },
    { effect: { item: 'spell', kind: 'buff', duration: '3 rounds' }, rules: [{ values: { value: '20%', interval: '1 round' } }] },
    { rules: [{ values: { value: '1', interval: '1 hour', fastInterval: '10 minutes', fastStat: 'CON' } }] },
  ],
  mana: [
    { rules: [{ values: { value: 5 } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 hour' }, rules: [{ values: { value: -10 } }] },
    { rules: [{ values: { value: 3 } }] },
  ],
  manaPerRound: [
    { rules: [{ values: { value: '1', interval: '1 minute' } }] },
    { effect: { item: 'spell', kind: 'buff', duration: '1 hour' }, rules: [{ values: { value: 'INT', interval: '10 minutes' } }] },
    { effect: { applies: 'target', kind: 'buff', duration: '3 rounds' }, rules: [{ values: { value: '10%', interval: '1 round' } }] },
    { rules: [{ values: { value: '2', interval: '10 minutes', fastInterval: '1 minute', fastStat: 'INT' } }] },
  ],
  applyCondition: [
    { rules: [{ values: { condition: 'Burned', stacks: 1, target: 'other' }, trigger: { when: 'rollCritSuccess', timing: 'after' } }] },
    { rules: [{ values: { condition: 'Poisoned', stacks: 1, target: 'other' }, trigger: { when: 'hitAny', timing: 'after' } }] },
    { rules: [{ values: { condition: 'Staggered', stacks: 1, target: 'self' }, trigger: { when: 'rollCritFail' } }] },
    { rules: [{ values: { condition: 'Blood Trail', stacks: 2, target: 'other' }, trigger: { when: 'rollAnySuccess', timing: 'after', limit: 'round' } }] },
    { rules: [{ values: { condition: 'Enraged', stacks: 1, target: 'self' }, trigger: { when: 'kill', foe: 'level' } }] },
  ],
  reduceCondition: [
    { effect: { applies: 'target' }, rules: [{ values: { condition: 'Poisoned', stacks: 1, target: 'self' } }] },
    { effect: { applies: 'target' }, rules: [{ values: { condition: 'Burned', stacks: 0, target: 'self' } }] },
    { rules: [{ values: { condition: 'Terrified', stacks: 0, target: 'self' }, trigger: { when: 'rollAmazing' } }] },
    { rules: [{ values: { condition: 'Blood Trail', stacks: 1, target: 'self' }, trigger: { when: 'cleanUp' } }] },
  ],
  rollCheck: [
    { rules: [{ values: { skill: 'Performance', atLeast: 'amazing', award: 'popularity', amount: '1' }, trigger: { when: 'kill' } }] },
    { rules: [{ values: { skill: 'Pickpocket', atLeast: 'success', award: 'gold', amount: '10*F' }, trigger: { when: 'kill', limit: 'round' } }] },
    { rules: [{ values: { skill: 'Meditation', atLeast: 'amazing', award: 'heal', amount: '1' }, trigger: { when: 'damaged', limit: 'combat' } }] },
  ],
  reward: [
    { rules: [{ values: { award: 'gold', amount: '5*F' }, trigger: { when: 'kill' } }] },
    { rules: [{ values: { award: 'heal', amount: '1' }, trigger: { when: 'rollCritSuccess', timing: 'after' } }] },
    { rules: [{ values: { award: 'loseSlots', amount: '1' }, trigger: { when: 'rollAnySuccess', timing: 'after' } }] },
    { rules: [{ values: { award: 'mana', amount: '3' }, trigger: { when: 'kill', with: 'Fireball' } }] },
    { rules: [{ values: { award: 'aiFavor', amount: '1' }, trigger: { when: 'kill', limit: 'day' } }] },
  ],
  note: [
    { rules: [{ values: { text: 'The amulet cracks. Roll on the curse table.' }, trigger: { when: 'hitCrit' } }] },
    { rules: [{ values: { text: 'The sword sighs. Loudly.' }, trigger: { when: 'rollCritFail' } }] },
    { rules: [{ values: { text: 'The bomb ticks. Move one die down.' }, trigger: { when: 'cleanUp' } }] },
    { rules: [{ values: { text: 'A voice offers a deal. GM: name the price.' }, trigger: { when: 'dying', limit: 'floor' } }] },
  ],
  adoptForm: [
    { rules: [{ values: { kind: 'race', pool: 'library', offer: 3, anyFromRank: 0, stats: 'yes', skills: 'yes', abilities: 'yes', roll: '1d2', need: 2, lasts: 'revert', keepRanksFromRank: 0 } }] },
    { rules: [{ values: { kind: 'class', pool: 'random', offer: 3, anyFromRank: 0, stats: 'yes', skills: 'yes', abilities: 'yes', roll: '1d2', need: 2, lasts: 'floor', keepRanksFromRank: 0 } }] },
    { rules: [{ values: { kind: 'race', pool: 'any', offer: 3, anyFromRank: 0, stats: 'no', skills: 'no', abilities: 'roll', roll: '1d6', need: 4, lasts: 'revert', keepRanksFromRank: 0 } }] },
    { rules: [{ values: { kind: 'race', pool: 'library', offer: 3, anyFromRank: 10, stats: 'yes', skills: 'yes', abilities: 'yes', roll: '1d2', need: 2, lasts: 'revert', keepRanksFromRank: 15 } }] },
  ],
  hotlist: [
    { rules: [{ values: { value: 2 } }] },
    { rules: [{ values: { value: -3 } }] },
    { rules: [{ values: { value: 1 } }] },
  ],
  extraActions: [
    { effect: { item: 'spell', kind: 'buff', duration: '1 round' }, rules: [{ values: { value: 1 } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 round' }, rules: [{ values: { value: -1 } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { value: 1 }, trigger: { when: 'kill', limit: 'combat' } }] },
  ],
  cleanupDamage: [
    { effect: { applies: 'target', kind: 'debuff', duration: '3 rounds' }, rules: [{ values: { formula: '1d6+F', types: 'Acid' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 minute', maxStacks: 5 }, rules: [{ values: { formula: '1d4', types: 'Piercing' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: 'Until the end of combat' }, rules: [{ values: { formula: '2d6', types: 'Fire, Poison' } }] },
    { effect: { item: 'spell', kind: 'buff', duration: '3 rounds' }, rules: [{ values: { formula: '5', types: '' } }] },
  ],
  lightOrb: [
    { rules: [{ values: { bright: 20, dim: 40, range: 0 } }] },
    { effect: { duration: '1 hour' }, rules: [{ values: { bright: 15, dim: 30, range: 0 } }] },
    { effect: { applies: 'target', duration: '1 hour' }, rules: [{ values: { bright: 20, dim: 40, range: 30 } }] },
    { effect: { duration: '1 minute' }, rules: [{ values: { bright: 5, dim: 10, range: 0 }, trigger: { when: 'rollCritSuccess' } }] },
  ],
  darkOrb: [
    { rules: [{ values: { bright: 10, dim: 15, range: 0 } }] },
    { effect: { applies: 'target', duration: '1 hour' }, rules: [{ values: { bright: 20, dim: 30, range: 40 } }] },
    { effect: { duration: '1 round' }, rules: [{ values: { bright: 15, dim: 20, range: 0 }, trigger: { when: 'hitAny' } }] },
  ],
  raiseMinion: [
    { effect: { applies: 'target', duration: '10 minutes' }, rules: [{ values: {} }] },
    { effect: { applies: 'target', duration: '1 hour' }, rules: [{ values: {} }, { rule: 'damageBonus', values: { value: '1d6', types: 'Necrotic', scope: 'all', pierce: 'no' } }] },
    { effect: { applies: 'target', duration: '1 hour' }, rules: [{ values: {} }, { rule: 'lightOrb', values: { bright: 10, dim: 20, range: 0 } }] },
  ],
  clockworkCopies: [
    { effect: { applies: 'target', duration: '1 minute' }, rules: [{ values: { copies: 1 } }] },
    { effect: { applies: 'target', duration: '1 minute' }, rules: [{ values: { copies: 2 } }] },
    { effect: { applies: 'target', duration: '3 rounds' }, rules: [{ values: { copies: 5 } }] },
  ],
  custom: [
    { effect: { item: 'spell', kind: 'buff', duration: '1 minute' }, rules: [{ values: { key: 'system.dr.factor', type: 'multiply', value: '2' } }] },
    { effect: { applies: 'target', kind: 'debuff', duration: '1 minute' }, rules: [{ values: { key: 'system.evade.bonus', type: 'override', value: '0' } }] },
    { rules: [{ values: { key: 'system.move.bonus', type: 'upgrade', value: '10' } }] },
    { effect: { applies: 'area', affects: 'all' }, rules: [{ values: { key: 'system.step.bonus', type: 'downgrade', value: '0' } }] },
  ],
}

/** The guide to the effect settings themselves. Each rule names itself. */
export const SETTINGS_EXAMPLES: GuideExample[] = [
  { effect: { applies: 'target', kind: 'debuff', duration: '10 minutes' }, rules: [{ rule: 'statBonus', values: { stat: 'DEX', value: -3 } }] },
  { effect: { duration: '1 round' }, rules: [{ rule: 'evade', values: { value: 2 }, trigger: { when: 'hitAny', timing: 'after' } }] },
  { effect: { requiredRank: 5, untilRank: 10 }, rules: [{ rule: 'dr', values: { value: 1 } }] },
  { effect: { applies: 'target', kind: 'debuff', duration: '1 minute', maxStacks: 3 }, rules: [{ rule: 'cleanupDamage', values: { formula: '1d4', types: 'Poison' } }] },
  { effect: { applies: 'area', affects: 'friendly', kind: 'buff' }, rules: [{ rule: 'regenPerRound', values: { value: '1', interval: '1 round' } }] },
]

/** The settings in an effect's own window: their labels, and the options of the ones that have a list. */
export const SETTINGS_FIELDS: { id: string; label: string; options: string[] }[] = [
  { id: 'applies', label: 'CRAWLSPACE.Effect.Applies', options: ['CRAWLSPACE.Effect.OnSelf', 'CRAWLSPACE.Effect.OnCast', 'CRAWLSPACE.Effect.OnTarget', 'CRAWLSPACE.Effect.InArea'] },
  { id: 'affects', label: 'CRAWLSPACE.Effect.AreaAffects', options: ['CRAWLSPACE.Aura.Targets.friendly', 'CRAWLSPACE.Aura.Targets.hostile', 'CRAWLSPACE.Aura.Targets.neutral', 'CRAWLSPACE.Aura.Targets.all'] },
  { id: 'kind', label: 'CRAWLSPACE.Effect.Kind', options: ['CRAWLSPACE.Effect.Plain', 'CRAWLSPACE.Effect.Buff', 'CRAWLSPACE.Effect.Debuff'] },
  { id: 'duration', label: 'CRAWLSPACE.Effect.Duration', options: [] },
  { id: 'stacks', label: 'CRAWLSPACE.Effect.Stacks', options: [] },
  { id: 'maxStacks', label: 'CRAWLSPACE.Effect.MaxStacks', options: [] },
  { id: 'requiredRank', label: 'CRAWLSPACE.Effect.RequiredRank', options: [] },
  { id: 'untilRank', label: 'CRAWLSPACE.Effect.UntilRank', options: [] },
  { id: 'castRank', label: 'CRAWLSPACE.Effect.CastRank', options: [] },
  { id: 'benefit', label: 'CRAWLSPACE.Build.Benefit', options: [] },
  { id: 'description', label: 'CRAWLSPACE.Item.Description', options: [] },
]
