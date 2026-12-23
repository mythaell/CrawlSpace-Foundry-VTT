/**
 * The Actors sidebar's sort button: by name, by hand, and for the GM by level (rules/actor-sort.ts). By level is this
 * user's own setting on top of Foundry's by name, so folders stay in name order and nothing is saved on the actors.
 */
import { nextActorSort, type ActorSort } from '../rules/actor-sort'

const SETTING = 'actorLevelSort'

export function actorSortMode(): ActorSort {
  if (game.user.isGM && game.settings.get('crawlspace', SETTING)) return 'level'
  return game.actors.sortingMode === 'm' ? 'manual' : 'name'
}

function sortableDirectory(Base: any) {
  return class CrawlActorDirectory extends Base {
    static DEFAULT_OPTIONS = { actions: { toggleSort: CrawlActorDirectory.#onToggleSort } }

    static async #onToggleSort(this: any) {
      const next = nextActorSort(actorSortMode(), game.user.isGM)
      await game.settings.set('crawlspace', SETTING, next === 'level')
      if ((this.collection.sortingMode === 'm') !== (next === 'manual')) this.collection.toggleSortingMode()
      this.render()
    }

    async _prepareHeaderContext(context: any, options: any) {
      await super._prepareHeaderContext(context, options)
      if (actorSortMode() === 'level') context.sortMode = { icon: 'fa-solid fa-arrow-down-1-9', label: 'CRAWLSPACE.ActorSort.Level' }
    }
  }
}

export function registerActorSort() {
  game.settings.register('crawlspace', SETTING, { scope: 'client', config: false, type: Boolean, default: false })
  CONFIG.ui.actors = sortableDirectory(CONFIG.ui.actors)
  // Foundry redraws the list for a new name or folder, not a new level.
  Hooks.on('updateActor', (_actor: any, changes: any) => {
    const leveled = ['system.level', 'system.kind', 'system.details.level'].some((key) => foundry.utils.hasProperty(changes, key))
    if (leveled && actorSortMode() === 'level') ui.actors.render()
  })
}
