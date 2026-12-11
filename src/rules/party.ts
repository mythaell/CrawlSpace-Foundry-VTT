/**
 * Who is in the party. The GM adds and removes crawlers (flags.crawlspace.inParty). Until anyone has been
 * added, the party is guessed: the crawlers a player owns, or every crawler while no player owns one.
 * A crawler the GM removed stays out either way.
 */
type Member = { type?: string; system?: { crawler?: boolean }; hasPlayerOwner?: boolean; flags?: { crawlspace?: { inParty?: boolean } } }

export const partyFlag = (actor: Member) => actor.flags?.crawlspace?.inParty

/**
 * A crawler: a crawler actor, or a mob the GM marked as one (system.crawler), for GM-run crawlers kept on the
 * simpler mob sheet. Both join parties and stand with them on the boss battle splash.
 */
export const isCrawler = (actor: { type?: string; system?: { crawler?: boolean } } | null | undefined) =>
  actor?.type === 'crawler' || (actor?.type === 'mob' && !!actor.system?.crawler)

/** A crawler mob is in the players' party only when the GM put it there. */
const addedOnly = (actor: Member) => actor.type === 'mob'

export function pickParty<T extends Member>(crawlers: T[]): T[] {
  if (crawlers.some((actor) => partyFlag(actor) === true)) return crawlers.filter((actor) => partyFlag(actor) === true)
  const candidates = crawlers.filter((actor) => partyFlag(actor) !== false && !addedOnly(actor))
  const owned = candidates.filter((actor) => actor.hasPlayerOwner)
  return owned.length ? owned : candidates
}

/** Other parties: crawler groups outside the players' party, kept in a world setting. Only the players' party has frames. */
export type OtherParty = { id: string; name: string }

/** A clean list from the setting: entries with an id, names trimmed, no repeated ids. */
export function cleanParties(list: unknown): OtherParty[] {
  const seen = new Set<string>()
  return (Array.isArray(list) ? list : [])
    .filter((entry) => entry && typeof entry === 'object' && typeof entry.id === 'string' && entry.id && !seen.has(entry.id) && !!seen.add(entry.id))
    .map((entry) => ({ id: entry.id, name: typeof entry.name === 'string' ? entry.name.trim() : '' }))
}

/**
 * The party a crawler stands with: the players' party when it is a member (its name, or the fallback when the
 * GM hasn't named it), else the other party in flags.crawlspace.partyId, else '' (Solo).
 */
export function partyNameOf(
  actor: { id?: string; flags?: { crawlspace?: { partyId?: unknown } } },
  { members, playerName, fallback, parties }: { members: Set<string | undefined>; playerName: string; fallback: string; parties: OtherParty[] },
) {
  if (members.has(actor.id)) return playerName.trim() || fallback
  const id = actor.flags?.crawlspace?.partyId
  return parties.find((party) => party.id === id)?.name || ''
}

/**
 * Several parties in one world. Every party has frames, a party screen and a party chat, but each user sees only
 * one: a player sees the party their crawler is in, a viewer (a user the GM marked as watching a party, with no
 * character of their own in it) sees the party they watch, and the GM sees the party they switched to. A party is
 * named by its key: 'players' for the players' party, else the other party's id.
 */
export const PLAYERS = 'players'

/** A crawler's party key: 'players', an other party's id, or '' (Solo). */
export function partyKeyOf(actor: { id?: string; flags?: { crawlspace?: { partyId?: unknown } } }, players: Set<string | undefined>, parties: OtherParty[]) {
  if (players.has(actor.id)) return PLAYERS
  const id = actor.flags?.crawlspace?.partyId
  return typeof id === 'string' && parties.some((party) => party.id === id) ? id : ''
}

/** Is the key a party that exists: 'players', or an other party's id. */
export const isPartyKey = (key: unknown, parties: OtherParty[]): key is string => key === PLAYERS || (typeof key === 'string' && !!key && parties.some((party) => party.id === key))

/** The party a viewer watches, as kept on the user (flags.crawlspace.viewerParty); '' when they aren't a viewer. */
export const viewerKeyOf = (user: { isGM?: boolean; flags?: { crawlspace?: { viewerParty?: unknown } } } | null | undefined, parties: OtherParty[]) => {
  if (!user || user.isGM) return ''
  const key = user.flags?.crawlspace?.viewerParty
  return isPartyKey(key, parties) ? key : ''
}

/**
 * The party a user sees. The GM: the party they picked, else the players' party. A viewer: the party they watch.
 * A player: the party of their assigned character when it is in one, else of the first crawler they own that is;
 * '' (no party, so no frames, party screen or party chat) when none is.
 */
export function userPartyKey({ isGM, viewerKey, gmChoice, characterKey, ownedKeys, parties }: { isGM: boolean; viewerKey?: string; gmChoice?: unknown; characterKey?: string; ownedKeys: string[]; parties: OtherParty[] }) {
  if (isGM) return isPartyKey(gmChoice, parties) ? gmChoice : PLAYERS
  if (viewerKey && isPartyKey(viewerKey, parties)) return viewerKey
  if (characterKey && isPartyKey(characterKey, parties)) return characterKey
  return ownedKeys.find((key) => isPartyKey(key, parties)) ?? ''
}

/** A party's chat thread id ('party-players' or 'party-<id>'). */
export const partyThreadOf = (key: string) => (key ? `party-${key}` : '')

/**
 * Does a viewer see through this token? A viewer has no character and no rights to the party's sheets, yet sees
 * what the party sees: each visible, sighted token of a crawler in the party they watch, on the level being
 * viewed, lights their canvas, as an owner's tokens would; unless they control a sighted token themselves.
 */
export function viewerSeesThrough({ isGM, viewerKey, tokenVision, hasSight, sameLevel, hidden, inWatchedParty, controlsSighted }: {
  isGM: boolean
  viewerKey: string
  tokenVision: boolean
  hasSight: boolean
  sameLevel: boolean
  hidden: boolean
  inWatchedParty: boolean
  controlsSighted: boolean
}) {
  return !isGM && !!viewerKey && tokenVision && hasSight && sameLevel && !hidden && inWatchedParty && !controlsSighted
}
