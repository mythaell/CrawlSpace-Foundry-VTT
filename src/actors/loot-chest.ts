/**
 * Loot chests (rules/loot-chest.ts): an actor that is only an inventory, dragged onto a map. The GM fills it from the
 * item list, compendiums or journals; locks and unlocks it from its token's HUD or its sheet; and hands items out by
 * dragging them onto a crawler's token or sheet, or with Give. While unlocked, players double-click it and loot it
 * like a body (apps/looting.ts). Each item can be persistent, locked, or for certain crawlers only.
 */
import { receiveItem, chestFlags } from './item-transfer'
import { chestLeaves } from '../rules/loot-chest'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Chest.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Chest.${key}`))
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))

export const isChest = (actor: any) => actor?.type === 'lootChest'
export const chestLocked = (actor: any) => isChest(actor) && !!actor.system?.locked
export const CHEST_IMG = 'icons/containers/chest/chest-reinforced-steel-brown.webp'

/** The crawlers players play: who items can be given to, or kept for. */
export const playerCrawlers = () =>
  (game.actors?.contents ?? []).filter((actor: any) => actor.type === 'crawler' && actor.hasPlayerOwner).sort((a: any, b: any) => a.name.localeCompare(b.name))

/** Lock or unlock the chest (the GM's token HUD and the sheet). */
export async function toggleChestLock(actor: any) {
  if (!isChest(actor) || !actor.isOwner) return
  const locked = !actor.system.locked
  await actor.update({ 'system.locked': locked })
  ui.notifications.info(t(locked ? 'NowLocked' : 'NowUnlocked', { name: actor.name }))
}

/** Pick which crawlers may see an item; none picked means everyone. */
export async function chooseViewers(item: any) {
  const chosen = new Set<string>(chestFlags(item).visibleTo ?? [])
  const crawlers = playerCrawlers()
  if (!crawlers.length) return ui.notifications.warn(t('NoCrawlers'))
  const rows = crawlers
    .map((actor: any) => `<label class="checkbox"><input type="checkbox" name="viewer" value="${esc(actor.uuid)}" ${chosen.has(actor.uuid) ? 'checked' : ''}> <img src="${esc(actor.img)}" alt="" width="24" height="24"> ${esc(actor.name)}</label>`)
    .join('')
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: t('ViewersTitle', { name: item.name }), icon: 'fa-solid fa-eye' },
    content: `<p class="hint">${esc(t('ViewersHint'))}</p><div class="crawl-chest-viewers">${rows}</div>`,
    ok: {
      label: t('Save'),
      callback: (_event: Event, button: any) => [...button.form.querySelectorAll('input[name="viewer"]:checked')].map((input: any) => input.value),
    },
    rejectClose: false,
  })
  if (!Array.isArray(picked)) return
  await item.update({ 'flags.crawlspace.chest.visibleTo': picked })
}

/** The GM hands an item (some of a stack) from the chest to a crawler; a persistent item stays. */
export async function giveFromChest(item: any) {
  const crawlers = playerCrawlers()
  if (!crawlers.length) return ui.notifications.warn(t('NoCrawlers'))
  const quantity = Math.max(1, Math.floor(Number(item.system?.quantity) || 1))
  const options = crawlers.map((actor: any) => `<option value="${esc(actor.uuid)}">${esc(actor.name)}</option>`).join('')
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: t('GiveTitle', { name: item.name }), icon: 'fa-solid fa-hand-holding' },
    content: `<div class="form-group"><label>${esc(t('GiveTo'))}</label><select name="to">${options}</select></div>${
      quantity > 1 ? `<div class="form-group"><label>${esc(t('HowMany'))}</label><input type="number" name="count" min="1" max="${quantity}" value="${quantity}"></div>` : ''
    }`,
    ok: {
      label: t('Give'),
      callback: (_event: Event, button: any) => ({ to: button.form.elements.to.value, count: Number(button.form.elements.count?.value) || 1 }),
    },
    rejectClose: false,
  })
  if (!result?.to) return
  const target: any = await fromUuid(result.to)
  if (!target) return
  const count = Math.min(quantity, Math.max(1, Math.floor(result.count)))
  await receiveItem(target, item, count)
  const leaves = chestLeaves(chestFlags(item), count)
  if (leaves >= quantity) await item.delete()
  else if (leaves > 0) await item.update({ 'system.quantity': quantity - leaves })
  ui.notifications.info(t('Given', { item: count > 1 ? `${item.name} ×${count}` : item.name, name: target.name }))
}

export function registerLootChests() {
  // A new chest: a chest picture, an unlinked token (each chest on a map has its own contents), no vision.
  Hooks.on('preCreateActor', (actor: any, data: any) => {
    if (data?.type !== 'lootChest') return
    const img = !data.img || data.img === 'icons/svg/mystery-man.svg' ? CHEST_IMG : data.img
    actor.updateSource({
      img,
      prototypeToken: {
        actorLink: false,
        disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL,
        displayName: CONST.TOKEN_DISPLAY_MODES.HOVER,
        sight: { enabled: false },
        texture: { src: data.prototypeToken?.texture?.src && data.prototypeToken.texture.src !== 'icons/svg/mystery-man.svg' ? data.prototypeToken.texture.src : img },
      },
    })
  })

  // The GM's token HUD locks and unlocks a chest.
  Hooks.on('renderTokenHUD', (hud: any, html: HTMLElement) => {
    const actor = (hud.document ?? hud.object?.document)?.actor
    if (!game.user.isGM || !isChest(actor)) return
    const column = (html instanceof HTMLElement ? html : (html as any)[0])?.querySelector?.('.col.right')
    if (!column || column.querySelector('[data-crawl-chest-lock]')) return
    const locked = !!actor.system.locked
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `control-icon${locked ? ' active' : ''}`
    button.dataset.crawlChestLock = ''
    const label = t(locked ? 'Unlock' : 'Lock')
    button.dataset.tooltip = label
    button.setAttribute('aria-label', label)
    button.innerHTML = `<i class="fa-solid ${locked ? 'fa-lock' : 'fa-lock-open'}"></i>`
    button.addEventListener('click', async (event) => {
      event.preventDefault()
      event.stopPropagation()
      await toggleChestLock(actor)
      hud.render?.()
    })
    column.append(button)
  })
}
