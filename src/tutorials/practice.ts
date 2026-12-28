/**
 * Practice documents: what a tutorial makes to show something on, such as a mob to fight or an item added to a
 * crawler. Each carries a flag with the user it was made for. They are deleted when the tutorial ends, and any left
 * behind by a reload or a lost connection are deleted the next time that user joins. A player's practice room is made,
 * and deleted, by the GM's client (tutorials/stage.ts).
 */
import { gmTool } from '../socket'

const FLAG = 'tutorial'

/** The flags that mark a document as a user's practice document. */
export const practiceFlags = (userId: string = game.user.id) => ({ crawlspace: { [FLAG]: userId } })
/** The user a practice document was made for, or ''. */
export const practiceOwner = (document: any): string => String(document?.flags?.crawlspace?.[FLAG] ?? '')
export const isPractice = (document: any) => practiceOwner(document) === game.user.id

/** Creates a world document, or one inside `parent`, for practice: this user's, or `owner`'s. */
export async function makePractice(documentName: string, data: Record<string, any>, { owner, ...options }: Record<string, any> = {}) {
  const flags = foundry.utils.mergeObject(practiceFlags(owner), data.flags ?? {}, { inplace: false })
  return (foundry.utils.getDocumentClass(documentName) as any).create({ ...data, flags }, { renderSheet: false, ...options })
}

/** Every practice document made for a user: in the world, and on the actors they own. */
export function practiceDocumentsOf(userId: string) {
  const ours = (document: any) => practiceOwner(document) === userId
  // Combats and tokens go before the scene and actors they belong to.
  const world = [game.combats, game.messages, game.scenes, game.items, game.journal, game.tables, game.actors, game.folders]
  const owned = game.actors.filter((actor: any) => actor.isOwner && !practiceOwner(actor)).flatMap((actor: any) => [...actor.items].filter(ours))
  return [...owned, ...world.flatMap((collection: any) => [...(collection ?? [])].filter(ours))]
}

/** Deletes what this client may delete of it. */
export async function clearPracticeOf(userId: string) {
  // Twice: deleting a fight can post a card about how it ended.
  for (let pass = 0; pass < 2; pass++) {
    for (const document of practiceDocumentsOf(userId)) {
      if (!document.canUserModify(game.user, 'delete')) continue
      try {
        await document.delete()
      } catch (error) {
        // Already gone, such as a combat deleted with its scene.
        console.debug('CrawlSpace | practice document', error)
      }
    }
  }
}

/** Deletes this user's, with the GM's client taking care of what a player can't delete. */
export async function clearPractice() {
  await clearPracticeOf(game.user.id)
  if (!game.user.isGM && game.users.activeGM && practiceDocumentsOf(game.user.id).length) await gmTool('tutorialClear')
}

/** A practice room's cards are only for the user in it, whoever's client posts them, and go away with it. */
function onPreCreateMessage(message: any) {
  const { actor, scene } = message.speaker ?? {}
  const combat = message.flags?.crawlspace?.combatId
  const owner = [message, game.actors.get(actor), game.scenes.get(scene), game.combats.get(combat)].map(practiceOwner).find(Boolean)
  if (!owner) return
  // Theirs to answer, too: a card the GM's client posts for a player counts as that player's.
  const author = game.user.isGM && owner !== game.user.id && game.users.get(owner) ? { author: owner } : {}
  message.updateSource({ ...author, whisper: [owner], flags: practiceFlags(owner) })
}

/** A pet or mount made on a practice crawler's sheet is practice as well. It is linked right after it is made. */
function onUpdateActor(actor: any, changes: any, _options: any, userId: string) {
  const master = changes.system?.master
  if (!master || userId !== game.user.id || practiceOwner(actor)) return
  const owner = practiceOwner(fromUuidSync(master))
  // Only one just made: a real follower dropped on the practice crawler must never be deleted with it.
  if (owner && Date.now() - Number(actor._stats?.createdTime ?? 0) < 10000) void actor.update({ flags: practiceFlags(owner) })
}

export function registerPractice() {
  Hooks.on('updateActor', onUpdateActor)
  Hooks.on('preCreateChatMessage', onPreCreateMessage)
  Hooks.once('ready', () => void clearPractice())
}
