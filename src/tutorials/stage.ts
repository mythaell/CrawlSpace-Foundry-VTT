/**
 * The practice room: a small scene with a copy of someone's crawler in it, and whatever else a tutorial needs (two rats
 * to fight, a friendly shopkeeper, a pony, a recipe and its materials). Everything in it is real, so attacks, spells,
 * crafting and the rest work as they do in the game, and nothing touches their own crawler.
 *
 * Only a GM can make scenes and fights, so for a player the active GM's client makes the room, does the GM's part when a
 * step needs it (`act`), and deletes it all at the end, or when that player disconnects.
 */
import { linkFollower, unlinkFollower } from '../actors/companions'
import { gmTool, registerGmTool } from '../socket'
import type { Rect, TutorialContext } from '../rules/tutorials'
import { until } from './kit'
import { clearPracticeOf, isPractice, makePractice, practiceDocumentsOf, practiceFlags, practiceOwner } from './practice'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Tutorial.Practice.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Tutorial.Practice.${key}`))
const OWNER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER
const OBSERVER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER

/** What else is in the room. The crawler always is. */
export type StageOptions = { rats?: boolean; fight?: boolean; npc?: boolean; mount?: boolean; pet?: boolean; craft?: boolean; loot?: boolean; badge?: boolean; friend?: boolean }
type StageIds = { stamp: string; crawler: string; mobs: string[]; friend?: string; npc?: string; mount?: string; pet?: string; recipe?: string; combat?: string; tokens: string[] }

const PHASES = { declaration: 0, reaction: 1, resolution: 2, crawler: 3 }

/** A room can be made: this user is a GM, or one is here to make it. */
export const canStage = () => game.user.isGM || !!game.users.activeGM

// ---------- What is in the room ----------

const ATTACKS = () => [{ id: foundry.utils.randomID(), name: t('Bite'), publishedToHit: '14', damage: '1d6 + 1', damageTypes: ['Slashing'] }]
export const mobData = (name = t('Mob')) => ({
  name,
  type: 'mob',
  img: 'icons/creatures/mammals/rodent-rat-diseaed-gray.webp',
  system: { kind: 'mob', level: 2, floor: 1, attacks: ATTACKS(), flavor: t('Flavor') },
  prototypeToken: { disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE },
})

const attackSkill = (name: string, damage: string, type: string) => ({
  name,
  type: 'skill',
  img: 'icons/skills/melee/strike-sword-steel-yellow.webp',
  system: { stat: 'STR', checkType: 'Attack', isAttack: true, rank: { value: 3 }, damage: { formula: damage, types: [type] } },
})
/** The copy's own gear, so every step has what it needs whatever the real crawler carries. */
const kit = () => [
  attackSkill(t('SwordSkill'), '1d8 + STR', 'Slashing'),
  { name: t('Weapon'), type: 'weapon', img: 'icons/svg/sword.svg', system: { weaponType: 'melee', skill: t('SwordSkill'), equipped: true, hand: 'main' } },
  { name: 'Shield Block', type: 'skill', img: 'icons/equipment/shield/heater-steel-worn.webp', system: { stat: 'STR', rank: { value: 3 } } },
  { name: t('Shield'), type: 'equipment', img: 'icons/equipment/shield/heater-steel-worn.webp', system: { slot: 'arms', isShield: true, armorDr: 2, equipped: true, hand: 'off' } },
  {
    name: t('Spell'),
    type: 'spell',
    img: 'icons/magic/lightning/bolt-strike-blue.webp',
    system: { stat: 'INT', checkType: 'Attack', isAttack: true, mana: '2', range: '60 ft', rank: { value: 3 }, damage: { formula: '1d8', types: ['Electric'] }, description: `<p>${t('SpellText')}</p>` },
  },
  { name: t('Potion'), type: 'consumable', img: 'icons/consumables/potions/bottle-round-corked-red.webp', system: { consumableType: 'potion', quantity: 3, healing: { formula: '4' } } },
]
const materials = () => [
  { name: 'Alchemy', type: 'skill', img: 'icons/tools/laboratory/bowl-liquid-orange.webp', system: { stat: 'INT', rank: { value: 3 } } },
  { name: t('Table'), type: 'craftingTable', img: 'icons/tools/laboratory/alembic-glass-ball-blue.webp', system: { category: 'alchemy', tier: 1 } },
  { name: t('Herb'), type: 'material', img: 'icons/consumables/plants/leaf-herb-green.webp', system: { quantity: 6 } },
  { name: t('Water'), type: 'material', img: 'icons/consumables/potions/bottle-round-corked-blue.webp', system: { quantity: 4 } },
]
/** Two herbs and some water, easy to make and never sent to the GM. */
const recipeItem = () => ({
  name: t('Salve'),
  type: 'consumable',
  img: 'icons/consumables/potions/vial-cork-green.webp',
  system: { consumableType: 'other', healing: { formula: '2' }, description: `<p>${t('SalveText')}</p>` },
  flags: {
    crawlspace: {
      recipes: [
        {
          id: 'practice',
          category: 'alchemy',
          method: 'quick',
          difficulty: 1,
          minutes: 10,
          visibility: 'known',
          approval: 'auto',
          output: { quantity: 1 },
          skills: [{ name: 'Alchemy', rank: 1 }],
          tables: [{ category: 'alchemy', tier: 1 }],
          ingredients: [
            { name: t('Herb'), img: 'icons/consumables/plants/leaf-herb-green.webp', quantity: 2 },
            { name: t('Water'), img: 'icons/consumables/potions/bottle-round-corked-blue.webp', quantity: 1 },
          ],
        },
      ],
    },
  },
})
/** A stray, for the crawler to link. */
const petData = () => ({
  name: t('Pet'),
  type: 'companion',
  img: 'icons/creatures/mammals/dog-husky-white-blue.webp',
  system: { kind: 'pet' },
  prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY },
})

/** Fills in the copy: its hotlist, full mana and full health. */
async function readyCrawler(crawler: any) {
  const slot = (name: string) => crawler.items.find((item: any) => item.name === name)?.id ?? ''
  await crawler.update({ 'system.hotlist.items': [slot(t('Spell')), slot(t('Potion'))], 'system.health.value': 100 })
  await crawler.update({ 'system.mana.value': Number(crawler.system.mana?.max) || 0 })
}

// ---------- The GM's side ----------

/** On the GM's client: makes the room for a user. It is found by its stamp once everything is in it. */
async function build(userId: string, stamp: string, options: StageOptions = {}, baseId = '') {
  const user = game.users.get(userId)
  if (!user || !game.user.isGM) return
  await clearPracticeOf(userId)
  const found = game.actors.get(baseId)
  const base = found?.type === 'crawler' && found.testUserPermission(user, 'OWNER') ? found : null
  const flags = practiceFlags(userId)
  const owned = user.isGM ? {} : { ownership: { default: 0, [userId]: OWNER() } }
  const seen = user.isGM ? {} : { ownership: { default: 0, [userId]: OBSERVER() } }
  const make = (documentName: string, data: Record<string, any>) => makePractice(documentName, data, { owner: userId })

  const crawler = await make('Actor', {
    name: base ? t('CopyOf', { name: base.name }) : t('Crawler'),
    type: 'crawler',
    img: base?.img || 'icons/svg/mystery-man.svg',
    ...owned,
    system: { attributes: { str: { value: 6 }, dex: { value: 6 }, con: { value: 6 }, int: { value: 8 }, cha: { value: 4 } }, details: { level: 3, floor: 1, aiFavor: 1 } },
    items: [...kit(), ...(options.craft ? materials() : [])],
    prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY, texture: { src: base?.prototypeToken?.texture?.src || base?.img || 'icons/svg/mystery-man.svg' } },
  })
  await readyCrawler(crawler)
  const fight = options.fight || options.rats || options.loot
  const mobs = fight ? [await make('Actor', mobData(`${t('Mob')} 1`)), await make('Actor', mobData(`${t('Mob')} 2`))] : []
  if (options.loot) await mobs[0]?.createEmbeddedDocuments('Item', [{ name: t('Loot'), type: 'loot', img: 'icons/commodities/treasure/token-gold-gem-purple.webp' }])
  if (options.badge) await mobs[0]?.addDebuff?.('burned')
  // Someone to help: another crawler, who a player can see but not control.
  const friend = options.friend
    ? await make('Actor', { name: t('Friend'), type: 'crawler', img: 'icons/environment/people/commoner.webp', ...seen, system: { details: { level: 3, floor: 1 } }, prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY } })
    : null
  const npc = options.npc ? await make('Actor', { name: t('Npc'), type: 'npc', img: 'icons/environment/people/commoner.webp', ...seen, prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY } }) : null
  const mount = options.mount
    ? await make('Actor', { name: t('Mount'), type: 'companion', img: 'icons/environment/creatures/horse-brown.webp', ...owned, system: { kind: 'mount', master: crawler.uuid, size: 'Large' }, prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY, width: 2, height: 2 } })
    : null
  const pet = options.pet ? await make('Actor', { ...petData(), ...owned }) : null
  const recipe = options.craft ? await make('Item', { ...recipeItem(), ...seen }) : null

  const place = async (actor: any, x: number, y: number) => (await actor.getTokenDocument({ x, y, actorLink: true, flags })).toObject()
  const scene = await make('Scene', {
    name: t('Room'),
    navigation: false,
    ...seen,
    width: 1200,
    height: 900,
    padding: 0,
    tokenVision: false,
    fog: { mode: 0 },
    backgroundColor: '#20262e',
    grid: { type: CONST.GRID_TYPES.SQUARE, size: 100, distance: 5, units: 'ft' },
  })
  const made = await scene.createEmbeddedDocuments('Token', [
    await place(crawler, 400, 400),
    ...(mobs.length ? [await place(mobs[0], 500, 300), await place(mobs[1], 600, 500)] : []),
    ...(npc ? [await place(npc, 600, 400)] : []),
    ...(mount ? [await place(mount, 600, 300)] : []),
    ...(friend ? [await place(friend, 500, 600)] : []),
  ])
  // They don't always come back in that order, and the steps count on it.
  const tokens = [crawler, ...mobs, npc, mount, friend].filter(Boolean).map((actor: any) => made.find((token: any) => token.actorId === actor.id))
  let combat: any = null
  if (options.fight) {
    combat = await make('Combat', { scene: scene.id, active: true })
    await combat.createEmbeddedDocuments('Combatant', tokens.map((token: any) => ({ tokenId: token.id, sceneId: scene.id, actorId: token.actorId })))
  }
  const ids: StageIds = {
    stamp,
    crawler: crawler.id,
    mobs: mobs.map((mob: any) => mob.id),
    ...(friend ? { friend: friend.id } : {}),
    ...(npc ? { npc: npc.id } : {}),
    ...(mount ? { mount: mount.id } : {}),
    ...(pet ? { pet: pet.id } : {}),
    ...(recipe ? { recipe: recipe.id } : {}),
    ...(combat ? { combat: combat.id } : {}),
    tokens: tokens.map((token: any) => token.id),
  }
  await scene.setFlag('crawlspace', 'stage', ids)
}

const stageOf = (userId: string) => game.scenes.find((scene: any) => practiceOwner(scene) === userId && scene.flags.crawlspace.stage)
const placesOf = (ids: StageIds) => ({
  crawler: game.actors.get(ids.crawler),
  mobs: ids.mobs.map((id) => game.actors.get(id)),
  friend: ids.friend ? game.actors.get(ids.friend) : null,
  pet: ids.pet ? game.actors.get(ids.pet) : null,
  combat: ids.combat ? game.combats.get(ids.combat) : null,
})

/** Puts the round at a phase with nothing declared, done or used yet. */
async function freshRound(combat: any, phase: number) {
  const economy = Object.fromEntries(Object.keys(combat.flags?.crawlspace?.economy ?? {}).map((id) => [`flags.crawlspace.economy.${id}`, { round: 0, used: [], adjust: 0, favor: 0 }]))
  await combat.update({ ...economy, 'flags.crawlspace.phase': phase, 'flags.crawlspace.done': [], 'flags.crawlspace.declarations': [], round: Math.max(1, Number(combat.round) || 0), turn: 0 })
}

/** What the GM does in a practice room, by name. Each only ever touches the room of the user who asked. */
const ACTS: Record<string, (stage: ReturnType<typeof placesOf>, userId: string, ...args: any[]) => unknown> = {
  /** The crawlers' phase, with every Action left. */
  crawlerTurn: async ({ combat }) => combat && freshRound(combat, PHASES.crawler),
  /** The attack cards a step of the Attack Cards tutorial is about (player-cards.ts). The crawler's comes first. */
  cards: async ({ combat, crawler, friend, mobs }, _userId, deal = 'one') => {
    if (!combat) return
    await freshRound(combat, PHASES.declaration)
    const fighter = (actor: any) => combat.combatants.find((entry: any) => entry.actorId === actor?.id)
    const [me, ally] = [fighter(crawler), fighter(friend)]
    const bite = (mob: any) => ({ mobCombatantId: fighter(mob)?.id, attackId: mob.system.attacks[0].id })
    const shared = deal === 'both' || deal === 'rolled'
    await combat.declareAttacks((shared ? mobs : mobs.slice(0, 1)).map(bite), [me.id])
    if (deal === 'party' || deal === 'near') await combat.declareAttacks([bite(mobs[1])], [ally.id])
    const made = combat.crawl.declarations
    if (deal === 'near') {
      // One short of the number to beat, so any Intervene die is enough.
      const { attack, targets } = made[1]
      const toHit = Math.floor(Number(targets[0].toHit ?? attack.toHit) || 0)
      await combat.respondToDeclaration(made[1].id, ally.id, 'evade', toHit - 1, 10)
    }
    if (deal === 'rolled') {
      for (const entry of made) await combat.respondToDeclaration(entry.id, me.id, 'tank', null, null)
      await combat.rollCardDamage(made[0].messageId)
    }
  },
  /** Applies the last damage the crawler rolled to the rat, as pressing the card's button does. */
  hurtMob: async ({ mobs, crawler }, userId) => {
    const card = [...game.messages].reverse().find((message: any) => practiceOwner(message) === userId && message.flags.crawlspace.kind === 'damage')
    const total = Math.max(1, Math.floor(Number(card?.rolls?.[0]?.total) || 5))
    // Never enough to end the fight before the tutorial does.
    await mobs[0]?.applyDamage(total, { types: card?.flags.crawlspace.types ?? ['Slashing'], attacker: crawler?.uuid })
  },
  /** The crawler loses some health, or all of it. */
  hurtCrawler: async ({ crawler }, _userId, value = 60) => crawler?.update({ 'system.health.value': Math.max(0, Math.min(100, Math.floor(Number(value) || 0))) }),
  burn: async ({ crawler }) => crawler?.addDebuff('burned'),
  /** The stray dog follows the crawler, or nobody. */
  link: async ({ crawler, pet }) => crawler && pet && linkFollower(pet, crawler),
  unlink: async ({ pet }) => pet && unlinkFollower(pet),
  /** The first rat dies, so there is a body to loot. */
  kill: async ({ mobs }) => mobs[0]?.toggleStatusEffect(CONFIG.specialStatusEffects?.DEFEATED ?? 'dead', { active: true, overlay: true }),
}

async function perform(userId: string, name: string, ...args: unknown[]) {
  const ids = stageOf(userId)?.flags.crawlspace.stage as StageIds | undefined
  if (ids && Object.hasOwn(ACTS, name)) await ACTS[name](placesOf(ids), userId, ...args)
}

// ---------- The user's side ----------

/** Has the GM's client do something in this user's room. For a player it is only sent: wait for what it changes. */
export const act = (name: string, ...args: unknown[]) => gmTool('tutorialAct', name, ...args)

/** Makes the room and takes only this user there. False when it couldn't be made. */
export async function openStage(context: TutorialContext, options: StageOptions, base?: any): Promise<boolean> {
  context.cameFrom = canvas.scene?.id ?? null
  const stamp = foundry.utils.randomID()
  const notice = ui.notifications.info(t('Preparing'), { permanent: true })
  try {
    await gmTool('tutorialStage', stamp, options, base?.id ?? '')
    const scene = await until(() => game.scenes.find((entry: any) => entry.flags?.crawlspace?.stage?.stamp === stamp), 30000)
    if (!scene) {
      // Whatever the GM's client still makes goes away again.
      if (!game.user.isGM) await gmTool('tutorialClear')
      return false
    }
    const ids = scene.flags.crawlspace.stage as StageIds
    Object.assign(context, placesOf(ids), {
      scene,
      tokens: ids.tokens.map((id) => scene.tokens.get(id)),
      npc: game.actors.get(ids.npc),
      mount: game.actors.get(ids.mount),
      recipe: game.items.get(ids.recipe),
      staged: true,
      stageIds: ids,
    })
    context.actor = context.crawler
    context.data = { ...context.data, name: context.crawler?.name ?? '' }
    await scene.view()
    await until(() => canvas.ready && canvas.scene === scene && canvas.tokens.get(ids.tokens[0]), 10000)
    return true
  } finally {
    ui.notifications.remove(notice)
  }
}

/** Back to the scene the user came from, before the practice one is deleted. */
export async function closeStage(context: TutorialContext) {
  for (const token of [...game.user.targets]) token.setTarget(false, { releaseOthers: false })
  if (!isPractice(canvas.scene)) return
  canvas.tokens?.releaseAll()
  const back = (context.cameFrom && game.scenes.get(context.cameFrom)) || game.scenes.active
  if (back) await back.view()
}

/** A token of the room by its place in `context.tokens`: the crawler, then the rats, the shopkeeper, the pony or the friend. */
export const stageToken = (context: TutorialContext, index: number) => canvas.tokens?.get(context.tokens?.[index]?.id)

/** Where some of the room's tokens are on the screen, with `room` more squares around them. */
export function tokensRect(context: TutorialContext, from = 0, to = 3, room = 0): Rect | null {
  const placed = (context.tokens ?? []).slice(from, to).map((token: any) => canvas.tokens?.get(token?.id)).filter(Boolean)
  if (!placed.length || canvas.scene?.id !== context.scene?.id) return null
  const more = room * canvas.grid.size
  const corner = (x: number, y: number) => canvas.clientCoordinatesFromCanvas({ x, y })
  const start = corner(Math.min(...placed.map((token: any) => token.bounds.left)) - more, Math.min(...placed.map((token: any) => token.bounds.top)) - more)
  const end = corner(Math.max(...placed.map((token: any) => token.bounds.right)) + more, Math.max(...placed.map((token: any) => token.bounds.bottom)) + more)
  return { left: start.x, top: start.y, width: end.x - start.x, height: end.y - start.y }
}

/** One job at a time for each user, so clearing the last room never touches the one being built. */
const jobs = new Map<string, Promise<unknown>>()
function inTurn<T>(userId: string, job: () => Promise<T> | T): Promise<T> {
  const next = (jobs.get(userId) ?? Promise.resolve()).then(job)
  jobs.set(userId, next.catch(() => {}))
  return next
}

export function registerStage() {
  registerGmTool('tutorialStage', (userId, stamp, options, baseId) => inTurn(userId, () => build(userId, String(stamp), options ?? {}, String(baseId ?? ''))))
  registerGmTool('tutorialAct', (userId, name, ...args) => inTurn(userId, () => perform(userId, String(name), ...args)))
  registerGmTool('tutorialClear', (userId) => inTurn(userId, () => clearPracticeOf(userId)))
  // A player who leaves in the middle can't tidy up after themselves.
  Hooks.on('userConnected', (user: any, connected: boolean) => {
    if (!connected && game.user.isActiveGM && practiceDocumentsOf(user.id).length) void inTurn(user.id, () => clearPracticeOf(user.id))
  })
  Hooks.once('ready', () => {
    if (!game.user.isActiveGM) return
    for (const user of game.users) if (!user.active) void clearPracticeOf(user.id)
  })
}
