/**
 * The loot chest sheet (actors/loot-chest.ts): its lock, its gold and its inventory. Drop items anywhere on it to
 * add them; drag them out onto a crawler's token or sheet to hand them over (or use Give). Each item row switches
 * it persistent (∞), locked, or kept for certain crawlers (the eye).
 */
import { chestFlags, giveItem, isGiveable, receiveItem } from '../actors/item-transfer'
import { chooseViewers, giveFromChest, toggleChestLock } from '../actors/loot-chest'
import { isLootType } from '../rules/looting'

const { HandlebarsApplicationMixin } = foundry.applications.api
const { ActorSheetV2 } = foundry.applications.sheets

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Chest.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Chest.${key}`))

export class LootChestSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS: any = {
    classes: ['crawlspace', 'actor', 'loot-chest'],
    position: { width: 560, height: 640 },
    form: { submitOnChange: true },
    window: { resizable: true, icon: 'fa-solid fa-box-open' },
    actions: {
      toggleLock: LootChestSheet.#onToggleLock,
      editItem: LootChestSheet.#onEditItem,
      deleteItem: LootChestSheet.#onDeleteItem,
      toggleFlag: LootChestSheet.#onToggleFlag,
      viewers: LootChestSheet.#onViewers,
      give: LootChestSheet.#onGive,
    },
  }

  static PARTS = { main: { template: 'systems/crawlspace/templates/actor/loot-chest.hbs', scrollable: ['.crawl-chest-items'] } }

  get actor() {
    return this.document
  }

  async _prepareContext(options: any) {
    const context: any = await super._prepareContext(options)
    const actor = this.actor
    const items = actor.items.contents
      .filter((item: any) => isLootType(item.type))
      .sort((a: any, b: any) => (a.sort ?? 0) - (b.sort ?? 0))
      .map((item: any) => {
        const flags = chestFlags(item)
        const viewers = (flags.visibleTo ?? []).map((uuid: string) => fromUuidSync(uuid)?.name).filter(Boolean)
        return {
          id: item.id,
          name: item.name,
          img: item.img,
          quantity: item.system?.quantity,
          hasQuantity: item.system?.quantity !== undefined,
          persistent: !!flags.persistent,
          locked: !!flags.locked,
          viewers: viewers.length,
          viewersTip: viewers.length ? t('OnlyFor', { names: viewers.join(', ') }) : t('Everyone'),
        }
      })
    return Object.assign(context, {
      actor,
      system: actor.system,
      systemSource: actor.system._source,
      editable: this.isEditable,
      isGM: game.user.isGM,
      items,
      enrichedDescription: await foundry.applications.ux.TextEditor.implementation.enrichHTML(actor.system.description ?? '', { secrets: actor.isOwner, relativeTo: actor }),
    })
  }

  async _onRender(context: any, options: any) {
    await super._onRender(context, options)
    // A stack's quantity, edited in its row.
    for (const input of (this.element as HTMLElement).querySelectorAll<HTMLInputElement>('input[data-item-qty]'))
      input.addEventListener('change', (event) => {
        event.stopPropagation()
        const item = this.actor.items.get(input.closest<HTMLElement>('[data-item-id]')?.dataset.itemId)
        item?.update({ 'system.quantity': Math.max(0, Math.floor(Number(input.value) || 0)) })
      })
  }

  /** Items dropped anywhere on the chest go in: moved from another actor (copied with Ctrl), else a new copy. */
  async _onDropItem(event: DragEvent, item: any) {
    if (!item || item.parent?.uuid === this.actor.uuid) return super._onDropItem(event, item)
    if (!isGiveable(item)) return ui.notifications.warn(t('OnlyItems'))
    if (item.parent?.documentName === 'Actor') return giveItem(item, this.actor, { copy: event.ctrlKey || event.metaKey })
    if (!this.actor.isOwner) return null
    return receiveItem(this.actor, item)
  }

  #item(target: HTMLElement) {
    return this.actor.items.get(target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId)
  }

  static #onToggleLock(this: LootChestSheet) {
    return toggleChestLock(this.actor)
  }
  static #onEditItem(this: LootChestSheet, _event: Event, target: HTMLElement) {
    return this.#item(target)?.sheet?.render(true)
  }
  static #onDeleteItem(this: LootChestSheet, _event: Event, target: HTMLElement) {
    return this.#item(target)?.deleteDialog()
  }
  /** Persistent or locked, on and off. */
  static #onToggleFlag(this: LootChestSheet, _event: Event, target: HTMLElement) {
    const item = this.#item(target)
    const flag = target.dataset.flag
    if (!item || (flag !== 'persistent' && flag !== 'locked')) return
    return item.update({ [`flags.crawlspace.chest.${flag}`]: !chestFlags(item)[flag] })
  }
  static #onViewers(this: LootChestSheet, _event: Event, target: HTMLElement) {
    const item = this.#item(target)
    if (item) return chooseViewers(item)
  }
  static #onGive(this: LootChestSheet, _event: Event, target: HTMLElement) {
    const item = this.#item(target)
    if (item) return giveFromChest(item)
  }
}
