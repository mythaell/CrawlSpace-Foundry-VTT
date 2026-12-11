/**
 * Viewers' sight (rules/party.ts viewerSeesThrough): a user the GM marked as watching a party sees the canvas
 * through that party's tokens, so a stream shows the same vision and fog of war the party has, without the viewer
 * owning or observing any of the party's actors. Their explored fog builds up as the party explores; with the
 * scene's fog set to shared exploration it is the party's whole explored map.
 */
import { membersOfParty, viewerPartyOf } from '../actors/party'
import { viewerSeesThrough } from '../rules/party'

/** The watched party's actor ids, kept until a party, a crawler or a user changes. */
let watched: Set<string> | null = null

function watchedIds() {
  if (watched) return watched
  const key = viewerPartyOf()
  watched = new Set(key ? membersOfParty(key).map((actor: any) => actor.id) : [])
  return watched
}

/** Called from the CrawlSpace token's _isVisionSource when Foundry's own test says no. */
export function viewerVisionSource(token: any) {
  if (game.user.isGM || !viewerPartyOf()) return false
  const doc = token.document
  const actorId = doc.actorId ?? token.actor?.id
  return viewerSeesThrough({
    isGM: game.user.isGM,
    viewerKey: viewerPartyOf(),
    tokenVision: !!canvas.visibility?.tokenVision,
    hasSight: !!token.hasSight,
    sameLevel: doc.level === canvas.level?.id,
    hidden: !!doc.hidden,
    inWatchedParty: !!actorId && watchedIds().has(actorId),
    controlsSighted: token.layer.controlled.some((other: any) => !other.document.hidden && other.hasSight),
  })
}

/** Rebuild every token's sight, after the watched party or its crawlers change. */
const refreshSight = foundry.utils.debounce(() => {
  watched = null
  if (!canvas?.ready || game.user.isGM) return
  for (const token of canvas.tokens.placeables) token.initializeVisionSource()
  canvas.perception.update({ refreshVision: true, refreshLighting: true })
}, 100)

export function registerViewerVision() {
  const clear = () => {
    watched = null
    refreshSight()
  }
  Hooks.on('crawlspacePartiesChanged', clear)
  Hooks.on('createActor', clear)
  Hooks.on('deleteActor', clear)
}
