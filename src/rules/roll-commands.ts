/**
 * The roll commands in the Roll Commands window (apps/roll-commands.ts), in the order they are shown. What each one does
 * is in the language file, under CRAWLSPACE.Tutorial.Rolls.<section>.<row>. Pure, so a test can check every example.
 */

export type RollCommand = {
  id: string
  /** What to type. Clicking one copies it. */
  examples: string[]
  /** Its words change with the crit range setting: `<id>On` while `cs` and `cf` only colour the dice. */
  crits?: boolean
}
export type RollCommandSection = { id: string; rows: RollCommand[] }

export const ROLL_COMMANDS: RollCommandSection[] = [
  {
    id: 'chat',
    rows: [
      { id: 'roll', examples: ['/r 1d20+5'] },
      { id: 'several', examples: ['/r 2d6+5 + 1d8'] },
      { id: 'label', examples: ['/r 2d6 # Falling rocks'] },
      { id: 'data', examples: ['/r 1d20+@dexMod'] },
      { id: 'gm', examples: ['/gmroll 1d20+5'] },
      { id: 'blind', examples: ['/blindroll 1d20+5'] },
      { id: 'self', examples: ['/selfroll 1d20+5'] },
      { id: 'public', examples: ['/publicroll 1d20+5'] },
    ],
  },
  {
    id: 'text',
    rows: [
      { id: 'inline', examples: ['/em attacks: [[1d20+3]]'] },
      { id: 'button', examples: ['[[/r 1d20+5]]{Climb the wall}'] },
      { id: 'nested', examples: ['[[ [[1d6]]d6 ]]'] },
    ],
  },
  {
    id: 'keep',
    rows: [
      { id: 'high', examples: ['2d20kh1', '3d20k1'] },
      { id: 'low', examples: ['2d20kl1'] },
      { id: 'drop', examples: ['4d6dl1', '8d100dh3'] },
      { id: 'pool', examples: ['{1d20+5,15}kh'] },
    ],
  },
  {
    id: 'again',
    rows: [
      { id: 'explode', examples: ['3d6!'] },
      { id: 'explodeOn', examples: ['3d6!>4'] },
      { id: 'compound', examples: ['3d6!!'] },
      { id: 'penetrate', examples: ['3d6!p'] },
      { id: 'once', examples: ['1d20ro<2'] },
      { id: 'keepOn', examples: ['2d8rr1'] },
    ],
  },
  {
    id: 'count',
    rows: [
      { id: 'targets', examples: ['10d6<4', '10d6>5'] },
      { id: 'failures', examples: ['10d6>5f1'] },
      { id: 'matches', examples: ['8d6mt'] },
      { id: 'crits', examples: ['1d20cs>18', '1d20cf<3', '2d6cf<0cs>7'], crits: true },
    ],
  },
  {
    id: 'dice',
    rows: [
      { id: 'fate', examples: ['4dF'] },
      { id: 'percent', examples: ['1d%'] },
      { id: 'sort', examples: ['6d6sd'] },
    ],
  },
  {
    id: 'ask',
    rows: [
      { id: 'prompt', examples: ['/r 1d20+?{Bonus|2}'] },
      { id: 'repeat', examples: ['[[1d4+9+?{Sneak Attack? (1=yes)|0}*3d6]]'] },
      { id: 'menu', examples: ['/r ?{Weapon|Sword,1d8|Axe,1d12}+2'] },
    ],
  },
  {
    id: 'tracker',
    rows: [
      { id: 'set', examples: ['/r 1d20+3 &{tracker}'] },
      { id: 'change', examples: ['/r 1d4 &{tracker:+}', '/r 1d4 &{tracker:-}'] },
    ],
  },
  {
    id: 'links',
    rows: [
      { id: 'check', examples: ['@Check[DEX|dc:15]', '@Check[STR|dc:floor|advantage]'] },
      { id: 'damage', examples: ['@Damage[2d6+STR[fire]|ap]{Burn}', '@Damage[1d4|healing]'] },
      { id: 'template', examples: ['@Template[cone|30]', '@Template[circle|20]'] },
    ],
  },
  {
    id: 'boxes',
    rows: [
      { id: 'stat', examples: ['1d8+STR'] },
      { id: 'rank', examples: ['1d6+RANK', 'RANK_DIE+2'] },
      { id: 'floor', examples: ['2d6+F'] },
    ],
  },
]

export const ROLL_COMMANDS_KEY = 'CRAWLSPACE.Tutorial.Rolls'

/** Every language key the window needs. */
export const rollCommandKeys = () => [
  ...['Title', 'Summary', 'Hint', 'Search', 'NoMatch', 'Copy', 'Copied'].map((key) => `${ROLL_COMMANDS_KEY}.${key}`),
  ...ROLL_COMMANDS.flatMap((section) => [
    `${ROLL_COMMANDS_KEY}.${section.id}.Title`,
    `${ROLL_COMMANDS_KEY}.${section.id}.Hint`,
    ...section.rows.flatMap((row) => [`${ROLL_COMMANDS_KEY}.${section.id}.${row.id}`, ...(row.crits ? [`${ROLL_COMMANDS_KEY}.${section.id}.${row.id}On`] : [])]),
  ]),
]

/** Whether a row's words, its section's title or its examples have every word typed. */
export function commandMatches(query: string, ...texts: string[]) {
  const all = texts.join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => all.includes(word))
}
