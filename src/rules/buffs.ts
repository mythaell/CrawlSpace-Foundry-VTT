/**
 * The standard buffs: on the token HUD's status list beside the debuffs, and in the Game Content "Buffs &
 * Conditions" compendium (tools/build-content-module.mjs adds any the database lacks). Internal buffs work all the
 * time; External buffs fire when something triggers them, and the player chooses whether to use them. The text is
 * our own summary, not the book's.
 *
 * What does the work: rules/debuffs.ts NAMED_CHANGES (Anti-Piercing, Good Sleep, Invisible, Iron Skin, Replenish),
 * instantRestore (Recovery, Restore), effects/buffs.ts (Damage Reflection's card, Resistances & Immunities' damage
 * types, Sticky Feet's duration) and apps/table-tools.ts (Safe Fall).
 */

export type BuffKind = 'internal' | 'external'

export type BuffDefinition = {
  id: string
  name: string
  kind: BuffKind
  text: string
  /** How long it lasts, for the effect's duration text. */
  duration: string
  durationSeconds: number | null
  img: string
}

const HOUR = 3600

export const BUFFS: BuffDefinition[] = [
  { id: 'anti-piercing', name: 'Anti-Piercing', kind: 'internal', text: "The armor's DR still counts against Armor-Piercing damage.", duration: 'While the armor is worn.', durationSeconds: null, img: 'icons/svg/shield.svg' },
  { id: 'good-sleep', name: 'Good Sleep', kind: 'internal', text: "Adds the Floor number to each of the crawler's Stats.", duration: '30 hours.', durationSeconds: 30 * HOUR, img: 'icons/svg/sleep.svg' },
  { id: 'invisible', name: 'Invisible', kind: 'internal', text: "Can't be targeted by anything that needs sight, and their gear is hidden too. Counts as an Unseen Attacker: Advantage on their attacks, Disadvantage on attacks against them.", duration: 'Until they give themselves away.', durationSeconds: null, img: 'icons/svg/invisible.svg' },
  { id: 'iron-skin-potion', name: 'Iron Skin Potion', kind: 'internal', text: "The crawler's DR is doubled.", duration: '30 minutes.', durationSeconds: 1800, img: 'icons/svg/stoned.svg' },
  { id: 'lajabless-day', name: 'Lajabless: Day', kind: 'internal', text: 'A Lajabless by day: +5 INT, STR is halved, and Spells cost half the Mana.', duration: 'Until night (swap it beside the race on the crawler sheet).', durationSeconds: null, img: 'icons/magic/nature/symbol-sun-yellow.webp' },
  { id: 'lajabless-night', name: 'Lajabless: Night', kind: 'internal', text: 'A Lajabless by night: +5 STR, then STR is doubled, and Spells cost double the Mana.', duration: 'Until day (swap it beside the race on the crawler sheet).', durationSeconds: null, img: 'icons/magic/nature/symbol-moon-stars-white.webp' },
  { id: 'recovery-buff', name: 'Recovery Buff', kind: 'internal', text: 'Health is refilled at once (the buff then ends). Usable once every 5 hours.', duration: 'Instant.', durationSeconds: null, img: 'icons/svg/heal.svg' },
  { id: 'replenish-buff', name: 'Replenish Buff', kind: 'internal', text: 'Regain Mana equal to INT every 10 minutes.', duration: 'Until removed.', durationSeconds: null, img: 'icons/svg/regen.svg' },
  { id: 'restore-buff', name: 'Restore Buff', kind: 'internal', text: 'Mana is refilled at once (the buff then ends). Usable once every 5 hours.', duration: 'Instant.', durationSeconds: null, img: 'icons/svg/upgrade.svg' },
  { id: 'rooted-in-place', name: 'Rooted in Place', kind: 'internal', text: "Can't be pushed, pulled, slid or otherwise moved against their will.", duration: 'Until removed.', durationSeconds: null, img: 'icons/svg/anchor.svg' },
  { id: 'sticky-feet', name: 'Sticky Feet', kind: 'internal', text: 'The crawler can Climb as Movement, for as many minutes as their DEX.', duration: 'DEX minutes.', durationSeconds: null, img: 'icons/svg/wingfoot.svg' },
  {
    id: 'damage-reflection',
    name: 'Damage Reflection',
    kind: 'external',
    text: 'Fires when one attack costs the crawler at least as many Health Bar slots as the buff has stacks (3 stacks: 3 slots): they may make the attacker lose 1 slot.',
    duration: 'Until removed.',
    durationSeconds: null,
    img: 'icons/svg/fire-shield.svg',
  },
  {
    id: 'resistances-immunities',
    name: 'Resistances & Immunities',
    kind: 'external',
    text: 'Fires against one or more damage types: Resistance halves that damage, Immunity ignores it. Name it "Resistance (Fire)" or "Immunity (Poison, Cold)"; putting it on from the token asks which.',
    duration: 'Until removed.',
    durationSeconds: null,
    img: 'icons/svg/mage-shield.svg',
  },
  { id: 'safe-fall', name: 'Safe Fall', kind: 'external', text: 'A fall does no Bludgeoning damage, and the crawler lands on their feet instead of prone.', duration: 'Until removed.', durationSeconds: null, img: 'icons/svg/wing.svg' },
]

export const buffById = (id: string) => BUFFS.find((buff) => buff.id === id)
export const buffByName = (name: string) => {
  const plain = String(name ?? '').trim().toLowerCase()
  return BUFFS.find((buff) => buff.name.toLowerCase() === plain) ?? BUFFS.find((buff) => plain.startsWith(`${buff.name.toLowerCase()} (`))
}

/** The buff's description: its kind first, then what it does and how long. */
export const buffDescription = (buff: BuffDefinition) => `<p><strong>${buff.kind === 'external' ? 'External Buff.' : 'Internal Buff.'}</strong> ${buff.text}</p><p><em>${buff.duration}</em></p>`

/** Damage Reflection's slot threshold: its stacks (at least 1). */
export const reflectionThreshold = (stacks: unknown) => Math.max(1, Math.floor(Number(stacks) || 1))

/** Damage Reflection stacks up to this many. */
export const REFLECTION_MAX_STACKS = 20

/** Whether a hit costing this many slots fires Damage Reflection. */
export const reflectionFires = (slotsLost: number, threshold: number) => Math.floor(Number(slotsLost) || 0) >= Math.max(1, Math.floor(threshold))

export type BuffResponse = { damageType: string; response: 'Resistance' | 'Immunity' }

/**
 * The damage responses a buff named "Resistance (Fire)", "Resistances (Fire, Cold)" or "Immunity (Poison)" gives.
 * Anything else gives none.
 */
export function buffDamageResponses(name: string): BuffResponse[] {
  const match = /^\s*(resistances?|immunit(?:y|ies))\s*\(([^)]+)\)\s*$/i.exec(String(name ?? ''))
  if (!match) return []
  const response = /^resist/i.test(match[1]) ? 'Resistance' : 'Immunity'
  return match[2]
    .split(/[,/&]|\band\b/i)
    .map((type) => type.trim())
    .filter(Boolean)
    .map((type) => ({ damageType: type.replace(/\b\w/g, (letter) => letter.toUpperCase()), response }))
}

/** Sticky Feet lasts DEX minutes. */
export const stickyFeetSeconds = (dex: number) => Math.max(0, Math.floor(Number(dex) || 0)) * 60
