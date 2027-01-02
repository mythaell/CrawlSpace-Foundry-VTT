/**
 * What a Damage Bonus, Attack Bonus, Exploding Damage or Extra Damage Taken rule does, in one plain sentence for the top of its form, and
 * which of its fields matter for what is filled in. Pure: `t` looks text up under CRAWLSPACE.Rules.Summary.
 */
type Values = Record<string, any>
type Text = (key: string, data?: Record<string, unknown>) => string

export const ATTACK_RULES = ['damageBonus', 'attackBonus', 'explodingDamage', 'damageTaken']

const text = (value: unknown) => String(value ?? '').trim()
const words = (value: unknown) => text(value).split(/[,;\n]/).map((word) => word.trim()).filter(Boolean)
const usesRank = (values: Values) => /RANK/i.test(text(values.value))

/** Fields that make no difference as the rule stands. They keep what is in them. */
export function idleFields(values: Values): string[] {
  return [
    // All attacks and Weapon attacks cover everything of the kind, whatever is named.
    ...(values.scope === 'all' || values.scope === 'weapon' ? ['target'] : []),
    // The enemies it counts against, until that is wanted.
    ...(values.against === 'some' ? [] : ['foeKind', 'foeType', 'foeRace', 'foeSize', 'foeTags']),
    ...(usesRank(values) || text(values.rankOf) ? [] : ['rankOf']),
    // Double needs no amount (Extra Damage Taken).
    ...(values.how === 'double' ? ['value'] : []),
  ]
}

function either(list: string[], t: Text) {
  if (list.length < 2) return list[0] ?? ''
  return t('Or', { first: list.slice(0, -1).join(', '), last: list[list.length - 1] })
}

/** The attacks a rule covers, as effects/specials.ts damageModifierApplies reads it; '' when it covers none. */
function attacks(values: Values, t: Text) {
  const names = words(values.target)
  const tags = words(values.tags)
  const scope = text(values.scope)
  const lowered = names.map((name) => name.toLowerCase())
  let covered = ''
  if (scope === 'all' || lowered.includes('all')) covered = t('Attacks.all')
  else if (scope === 'weapon') covered = t('Attacks.weapon')
  else if (scope === 'melee' || scope === 'ranged') covered = names.length ? t('KindWith', { kind: t(`Attacks.${scope}`), names: either(names, t) }) : t(`Attacks.${scope}`)
  else if (names.length) {
    const others = names.filter((name) => name.toLowerCase() !== 'weapon')
    const weapon = !scope && others.length < names.length
    covered = either([...(weapon ? [t('Attacks.weapon')] : []), ...(others.length || !weapon ? [t('With', { names: either(weapon ? others : names, t) })] : [])], t)
  } else if (scope) covered = t(`Attacks.${scope}`)
  else if (tags.length) covered = t('Attacks.all')
  if (!covered) return ''
  return tags.length ? t('Tagged', { attacks: covered, tags: either(tags, t) }) : covered
}

/** "bosses that are Undead and Huge": '' when it counts against anyone. */
function foeNames(values: Values, t: Text) {
  if (values.against !== 'some') return ''
  const traits = ['foeType', 'foeRace', 'foeSize', 'foeTags'].map((key) => either(words(values[key]), t)).filter(Boolean)
  const kind = text(values.foeKind)
  if (!kind && !traits.length) return ''
  const who = t(`Foe.${kind || 'any'}`)
  return traits.length ? t('Tagged', { attacks: who, tags: traits.length > 1 ? t('And', { first: traits.slice(0, -1).join(', '), last: traits[traits.length - 1] }) : traits[0] }) : who
}

/** " against bosses that are Undead and Huge". */
function foes(values: Values, t: Text) {
  const names = foeNames(values, t)
  return names ? t('Against', { foes: names }) : ''
}

/** Extra Damage Taken: "Melee attacks from Elites that are Undead deal 1d6 more damage to the bearer." */
function takenSummary(values: Values, t: Text) {
  const names = foeNames(values, t)
  if (values.against === 'some' && !names) return t('NoFoes')
  const amount = text(values.value).replace(/^\+/, '').replace(/\s*%$/, '')
  if (values.how !== 'double' && !amount) return t('NoDamage')
  const types = either(words(values.types), t)
  const health = values.health === 'hurt' || values.health === 'half' ? t(`Health.${values.health}`) : ''
  return t(`Taken.${['percent', 'double'].includes(values.how) ? values.how : 'add'}`, {
    amount,
    hits: t(`Taken.Hits.${values.scope === 'melee' || values.scope === 'ranged' ? values.scope : 'all'}`),
    foes: names || t('Taken.Anyone'),
    types: types ? ` ${types}` : '',
    only: types ? t('Taken.Only', { types }) : '',
    health,
  })
}

/** The sentence, or what is still missing. */
export function attackRuleSummary(id: string, values: Values, t: Text): string {
  if (id === 'damageTaken') return takenSummary(values, t)
  const made = attacks(values, t)
  if (!made) return t('NoAttacks')
  const covered = made + foes(values, t)
  const amount = text(values.value).replace(/^\+/, '')
  const pierces = id === 'damageBonus' && values.pierce === 'yes'
  if (id !== 'explodingDamage' && !amount && !pierces) return t(id === 'attackBonus' ? 'NoBonus' : 'NoDamage')
  const health = values.health === 'hurt' || values.health === 'half' ? t(`Health.${values.health}`) : ''
  const types = either(words(values.types), t)
  const main = id === 'explodingDamage' || amount ? t(id, { amount, types: types ? ` ${types}` : '', attacks: covered, health }) : ''
  return [
    main,
    ...(pierces ? [main ? t('PiercesToo') : t('Pierces', { attacks: covered, health })] : []),
    ...(id !== 'explodingDamage' && amount && usesRank(values) && text(values.rankOf) ? [t('RankOf', { name: text(values.rankOf) })] : []),
  ].filter(Boolean).join(' ')
}
