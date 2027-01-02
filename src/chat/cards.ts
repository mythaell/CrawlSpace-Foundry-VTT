import { answerUpkeepRequest } from '../apps/upkeep'
import { damageGate, phaseGate } from '../combat/strict-phases'
import { areaItemFor, placeArea, placeMobArea, splashMultiplier } from '../effects/areas'
import { undoAward } from '../apps/awards'
import { chooseForm } from '../actors/forms'
import { rollDamage, withSizeDamage } from '../dice/rolls'
import { actorAction, combatAction, gmActorAction, undoCardAction } from '../socket'
import { applyCondition, mayGive } from '../effects/use-conditions'
import { failedDebuffs } from '../rules/debuffs'
import { shieldBlockAllowed, shieldBlockFor } from '../rules/shield-block'
import { promptRepair } from '../rules/repair'
import { answerCraftRequest } from '../actors/crafting'
import { answerTradeRequest } from '../actors/item-transfer'
import { answerSwap, watchTrade } from '../apps/trade'
import { ExperimentReview } from '../apps/craft-review'
import { regeneratePet } from '../actors/pets'
import { activateCardRolls } from './card-rolls'
import { interveneBar, interveneOnCard, interveneOnDefense, interveneOnTaunt, redirectOnDefense } from '../combat/intervene'
import { awardLevels, rollGroupCheck } from '../apps/table-tools'
import { cureBloodTrail, giveClueEdge, hideDifficulties, pvpEvade, stripDifficulties } from '../effects/table-aids'
import { openAwards } from '../apps/awards'
import { answerDay, grantBoon, smite } from '../actors/worship'
import { partyCrawlers } from '../actors/party'
import { isNearMiss } from '../rules/crb-rules'
import { reflectDamage } from '../effects/buffs'
import { naturalD20 } from '../dice/rolls'
import { renderApplyRow, targetButtons, targetModOf } from './apply-rows'
import { damagesFor, showsRedirect } from '../rules/declaration-groups'
import { combatantSide as combatSide } from '../combat/combat'
import { rerollRefusal, rerollWithFavor } from '../combat/ai-favor'

/**
 * Damage and healing run on the active GM's client when there is one, so the triggers and hooks they set off
 * finish there and the card's Undo can put back everything they changed, on every side.
 */
const healthAction = (actor: any, method: string, ...args: unknown[]) =>
  !game.user.isGM && game.users.activeGM ? gmActorAction(actor, method, ...args) : actorAction(actor, method, ...args)

/** The selected tokens' actors, each once. */
const selectedActors = (): any[] => [...new Set((canvas?.tokens?.controlled ?? []).map((token: any) => token.actor).filter(Boolean))]

/** Who a damage or healing card's buttons act on: the selected tokens (chat/apply-rows.ts has the two exceptions). */
async function chosenActors(flags: any = {}) {
  const recorded = async () => (await Promise.all((flags.targets ?? []).map((uuid: string) => fromUuid(uuid)))).filter(Boolean) as any[]
  if (flags.selfOnly) return recorded()
  const selected = selectedActors()
  const found = selected.length || !flags.aboutTargets ? selected : await recorded()
  if (!found.length) ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.SelectTokens'))
  return found
}

/** Who a debuff button gives its debuff to: the attack's target (by actor UUID), else the selected tokens. */
async function debuffTargets(uuid?: string) {
  const target = uuid ? await fromUuid(uuid).catch(() => null) : null
  if (target) return [target]
  const controlled = selectedActors()
  if (!controlled.length) ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.SelectTokens'))
  return controlled
}

/** One damage card's damage on one actor, with the card's types, Shield Block and failed-Evade extras. */
async function applyCardDamage(actor: any, flags: any, total: number, multiplier: number, blocking: boolean, quiet = false) {
  // Shield Block: only for an actor that can block this damage (the toggle can't know every selected token).
  const block = blocking ? shieldBlockFor(actor) : null
  const shieldBlock = block && shieldBlockAllowed({ area: flags.area, types: flags.types }, block.rank) ? block : undefined
  if (blocking && !shieldBlock && !quiet) ui.notifications.warn(game.i18n.format('CRAWLSPACE.Damage.CannotBlock', { name: actor.name }))
  // A failed Evade's extra damage for this target (a Major Fail's +Floor, a Critical Fail's ×2).
  const mod = targetModOf(flags, actor.uuid)
  // Only in an area's Splash: half damage. Outside the placed area: none (one who took the hit for another still does).
  const splash = mod.anywhere ? 1 : splashMultiplier(actor, flags)
  if (!splash) return ui.notifications.warn(game.i18n.format('CRAWLSPACE.Area.OutsideArea', { name: actor.name }))
  await healthAction(actor, 'applyDamage', total + (Number(mod.bonus) || 0), {
    types: flags.types ?? [],
    multiplier: multiplier * (Number(mod.multiplier) || 1) * splash,
    ignoreDr: !!flags.ignoreDr,
    // A catcher's Catcher DR against the attack it caught (combat.ts).
    extraDr: Math.max(0, Math.floor(Number(mod.dr) || 0)) || undefined,
    fromDebuff: flags.fromDebuff || undefined,
    armorPiercing: flags.armorPiercing,
    magic: flags.magic,
    area: flags.area,
    damageKind: flags.damageKind ?? undefined,
    magicBase: flags.magicBase ?? undefined,
    killingBlowSpell: flags.killingBlowSpell,
    shieldBlock,
    tier: flags.tier ?? undefined,
    attacker: flags.attacker || undefined,
    sources: flags.sources ?? [],
  })
}

/** The damage rolled for the attacks on an attack card, from their damage cards. */
type CardDamage = { total: number; flags: any; targets: string[]; blocked: string[] }
function cardDamages(flags: any): CardDamage[] {
  const combat = game.combats.get(flags.combatId)
  const ids: string[] = flags.declarationIds ?? (flags.declarationId ? [flags.declarationId] : [])
  return (combat?.crawl?.declarations ?? [])
    .filter((entry: any) => ids.includes(entry.id) && entry.damage)
    .map((entry: any) => {
      const message = game.messages.get(entry.damage.messageId)
      const damageFlags = message?.flags?.crawlspace ?? {}
      return { total: Math.floor(Number(message?.rolls?.[0]?.total ?? entry.damage.total) || 0), flags: damageFlags, targets: damageFlags.targets ?? [], blocked: damageFlags.blocked ?? [] }
    })
}

/** Strict phases (combat/strict-phases.ts): the buttons that answer an attack, help with a roll, or roll mob damage. */
const ANSWER_ACTIONS = new Set(['defend', 'defend-all', 'intervene-defense', 'intervene-taunt', 'catch-hit', 'taunt-hit'])
async function inPhase(action: string | undefined, flags: any) {
  if (action === 'intervene') return phaseGate('interrupt', game.combat)
  if (ANSWER_ACTIONS.has(action ?? '')) return phaseGate('answer', game.combats.get(flags.combatId))
  if (action === 'declaration-damage' || action === 'declaration-damage-all') return damageGate(game.combats.get(flags.combatId))
  return true
}

async function onAction(message: any, button: HTMLElement): Promise<unknown> {
  const flags = message.flags?.crawlspace ?? {}
  const action = button.dataset.crawlAction
  const total = Number(message.rolls?.[0]?.total) || 0
  if (!(await inPhase(action, flags))) return
  switch (action) {
    case 'repair-item': {
      const actor = ChatMessage.getSpeakerActor(message.speaker)
      if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      return promptRepair(actor, message)
    }
    case 'place-area': {
      const item = await areaItemFor(button, ChatMessage.getSpeakerActor(message.speaker))
      if (item) await placeArea(item, message.speaker?.scene === canvas.scene?.id ? (message.speaker?.token ?? '') : '')
      return
    }
    case 'place-mob-area': {
      const actor = await fromUuid(button.closest<HTMLElement>('[data-owner-only]')?.dataset.ownerOnly ?? '')
      if (!game.user.isGM && !actor?.isOwner) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      return placeMobArea(button, actor, message.id)
    }
    case 'pet-regenerate': {
      const actor = await fromUuid(button.dataset.actorUuid ?? '')
      if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      if (actor.system.health?.value > 0) return
      return regeneratePet(actor)
    }
    case 'apply-condition': {
      const effect = fromUuidSync(button.dataset.effectUuid ?? '')
      if (!effect) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Condition.Missing'))
      if (!mayGive(effect, game.user)) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      return applyCondition(effect, [...game.user.targets].map((token: any) => token.actor).filter(Boolean))
    }
    case 'damage-tier': {
      const speaker = ChatMessage.getSpeakerActor(message.speaker)
      if (!speaker?.isOwner) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      const tier = button.dataset.tier as 'normal' | 'amazing' | 'critical'
      const hits = (flags.targets ?? []).filter((target: any) => target.success)
      const targets = hits.map((target: any) => target.uuid)
      // The Size rule's melee damage, when every target hit qualifies for it.
      const { damage, details } = withSizeDamage(flags.damage, hits)
      return rollDamage(speaker, damage, { label: flags.label, subtitle: flags.subtitle, img: flags.img, tier, targets, sources: flags.sources, itemId: flags.itemId || undefined, details, ...(flags.ownArea ? { areaUse: message.id } : {}) })
    }
    case 'apply-damage': {
      const multiplier = Number(button.dataset.multiplier) || 1
      const blocking = button.closest('.apply-row')?.querySelector('[data-crawl-action="toggle-block"]')?.getAttribute('aria-pressed') === 'true'
      for (const actor of await chosenActors(flags)) {
        // A successful Shield Block recorded on the card counts for that target without the toggle.
        const blocked = (flags.blocked ?? []).includes(actor.uuid)
        await applyCardDamage(actor, flags, total, multiplier, blocking || blocked, blocked)
      }
      return
    }
    case 'apply-card-damage':
    case 'apply-card-heal': {
      // The attack card's one apply row: every rolled damage that hit the selected token, each with its own types.
      const damages = cardDamages(flags)
      if (!damages.length) return
      const multiplier = Number(button.dataset.multiplier) || 1
      for (const actor of await chosenActors()) {
        const own = damagesFor(actor.uuid, damages)
        if (action === 'apply-card-heal') {
          await healthAction(actor, 'applyHealing', own.reduce((sum, damage) => sum + damage.total, 0), { healer: ChatMessage.getSpeakerActor(message.speaker)?.uuid })
          continue
        }
        for (const damage of own) await applyCardDamage(actor, damage.flags, damage.total, multiplier, damage.blocked.includes(actor.uuid), true)
      }
      return
    }
    case 'apply-target-damage': {
      // The creature the attack was made against, whatever is selected: this card's damage, or on a mob attack card
      // each attack's that hit it.
      const uuid = button.dataset.target ?? ''
      const actor = await fromUuid(uuid).catch(() => null)
      if (!actor) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Damage.TargetGone'))
      if (flags.kind === 'declaration') {
        for (const damage of cardDamages(flags).filter((entry) => entry.targets.includes(uuid))) await applyCardDamage(actor, damage.flags, damage.total, 1, damage.blocked.includes(uuid), true)
        return
      }
      const blocking = button.closest('.crawl-footer')?.querySelector('[data-crawl-action="toggle-block"]')?.getAttribute('aria-pressed') === 'true'
      const blocked = (flags.blocked ?? []).includes(uuid)
      return applyCardDamage(actor, flags, total, 1, blocking || blocked, blocked)
    }
    case 'apply-heal': {
      const healed = await chosenActors(flags)
      for (const actor of healed) await healthAction(actor, 'applyHealing', total, { healer: ChatMessage.getSpeakerActor(message.speaker)?.uuid })
      if (flags.firstAid) await cureBloodTrail(healed)
      return
    }
    case 'toggle-block': {
      const on = button.getAttribute('aria-pressed') !== 'true'
      button.setAttribute('aria-pressed', String(on))
      button.classList.toggle('active', on)
      return
    }
    case 'undo': {
      if (flags.undone) return
      // Newer cards undo everything the change did; older ones only put back the health.
      if (flags.undo) return undoCardAction(message)
      const actor = await fromUuid(flags.actorUuid)
      if (!actor) return
      await actorAction(actor, 'restoreHealth', flags.snapshot)
      if (message.isOwner || game.user.isGM) await message.update({ 'flags.crawlspace.undone': true })
      return
    }
    case 'choose-form': {
      const actor: any = await fromUuid(button.dataset.actorUuid ?? '')
      if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      return chooseForm(actor, button.dataset.formKey ?? '')
    }
    case 'undo-award':
      return undoAward(message)
    case 'cast-option': {
      const item = await fromUuid(button.dataset.itemUuid ?? '')
      if (!item?.actor?.isOwner) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      return item.use({ castOption: Number(button.dataset.option) })
    }
    case 'upkeep-approve':
    case 'upkeep-decline':
      return answerUpkeepRequest(message, action === 'upkeep-approve', { party: button.dataset.party === '1', skip: button.dataset.skip !== '0' })
    case 'trade-approve':
    case 'trade-decline':
      return (flags.kind === 'tradeSwap' ? answerSwap : answerTradeRequest)(message, action === 'trade-approve')
    case 'trade-watch':
      return watchTrade(message)
    case 'craft-approve':
    case 'craft-decline':
      return answerCraftRequest(message, action === 'craft-approve')
    case 'craft-review':
      if (game.user.isGM && !flags.answered) ExperimentReview.open(message)
      return
    case 'apply-debuff': {
      // "Burning", "Take Down and Terrified", "Webbed": the standard debuffs it names, and any condition of the mob's own.
      const { ids, other } = failedDebuffs(button.dataset.debuff ?? '')
      if (!ids.length && !other.length) return
      // The attack's target first (the GM has the mob selected), else the selected tokens.
      for (const actor of await debuffTargets(button.dataset.target)) {
        for (const id of ids) await actorAction(actor, 'addDebuff', id)
        for (const name of other) await actorAction(actor, 'addNamedCondition', name, button.dataset.origin ?? '')
      }
      return
    }
    case 'defend': {
      const combat = game.combats.get(flags.combatId)
      if (!combat) return
      const actor = await fromUuid(button.dataset.actor ?? '')
      if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      return combat.defendDeclaration(declarationOf(button, flags), button.dataset.target, button.dataset.kind, actor)
    }
    case 'defend-all': {
      // Evade all, Block all, Blade Clap all, Tank all on a card holding several attacks.
      const combat = game.combats.get(flags.combatId)
      if (!combat) return
      const actor = await fromUuid(button.dataset.actor ?? '')
      if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NotYours'))
      return combat.defendAll(message.id, button.dataset.target, button.dataset.kind, actor)
    }
    case 'favor-reroll': {
      // A defense roll kept off the chat log: AI Favor rerolls it from the attack card.
      const roll = game.messages.get(button.dataset.rollMessage ?? '')
      if (roll) return rerollWithFavor(roll)
      return
    }
    case 'declaration-damage': {
      const combat = game.combats.get(flags.combatId)
      if (combat && game.user.isGM) return combat.rollDeclarationDamage(declarationOf(button, flags))
      return
    }
    case 'declaration-damage-all': {
      const combat = game.combats.get(flags.combatId)
      if (combat && game.user.isGM) return combat.rollCardDamage(message.id)
      return
    }
    case 'intervene':
      return interveneOnCard(message)
    case 'intervene-defense':
      return interveneOnDefense(message, button.dataset.target ?? '', declarationOf(button, flags))
    case 'intervene-taunt':
      return interveneOnTaunt(message, Number(button.dataset.index), declarationOf(button, flags))
    case 'pvp-evade':
      return pvpEvade(message, button.dataset.target ?? '')
    case 'clue-edge':
      return giveClueEdge(partyCrawlers())
    case 'open-awards': {
      if (!game.user.isGM) return
      // One crawler (data-actor), or a boss's party (data-uuids).
      const uuids = button.dataset.uuids ? button.dataset.uuids.split(',') : [button.dataset.actor ?? '']
      const actors = (await Promise.all(uuids.filter(Boolean).map((uuid) => fromUuid(uuid).catch(() => null)))).filter(Boolean)
      return actors.length ? openAwards(actors) : undefined
    }
    case 'worship-day':
      return answerDay(message, button.dataset.actor ?? '', !!button.dataset.made)
    case 'worship-boon':
    case 'worship-smite': {
      const actor: any = game.user.isGM ? await fromUuid(button.dataset.actor ?? '') : null
      return actor ? (action === 'worship-boon' ? grantBoon(actor) : smite(actor)) : undefined
    }
    case 'group-check-roll':
      return rollGroupCheck(message, button.dataset.actor ?? '')
    case 'award-levels':
      return awardLevels(button)
    case 'reflect-damage':
      return reflectDamage(message, button)
    case 'catch-hit':
      return redirectOnDefense(message, button.dataset.target ?? '', 'catch', declarationOf(button, flags))
    case 'taunt-hit':
      return redirectOnDefense(message, button.dataset.target ?? '', 'taunt', declarationOf(button, flags))
    case 'end-turn': {
      const combat = game.combats.get(button.dataset.combat ?? '')
      if (combat) return combatAction(combat, 'markDone', button.dataset.combatant)
      return
    }
  }
}

/** The part of a card under its roll: attack outcomes and damage buttons, or per-target apply rows. */
async function renderFooter(message: any) {
  const flags = message.flags?.crawlspace ?? {}
  if (flags.kind === 'attack') {
    // A Fail by 1–2 is announced as a Near Miss, so an ally can Intervene.
    const total = (Number(message.rolls?.[0]?.total) || 0) + (flags.intervene ?? []).reduce((sum: number, entry: any) => sum + (Number(entry.value) || 0), 0)
    const natural = naturalD20(message.rolls?.[0])
    const targets = (flags.targets ?? []).map((target: any) => (isNearMiss(total, target.difficulty, natural) ? { ...target, outcome: game.i18n.localize('CRAWLSPACE.Roll.NearMiss') } : target))
    return foundry.applications.handlebars.renderTemplate('systems/crawlspace/templates/chat/card-footer.hbs', {
      isAttack: true,
      targets,
      // Ticked damage effects' debuffs: a button for each on each target hit (or for the selected tokens with none).
      effectDebuffs: flags.effectDebuffs ?? [],
      origin: message.speaker?.actor ? game.actors.get(message.speaker.actor)?.uuid ?? '' : '',
      hasDamage: !!flags.damage?.formula,
      allMissed: targets.length > 0 && targets.every((target: any) => !target.success),
    })
  }
  const html = await renderApplyRow(flags)
  if (flags.kind !== 'damage') return html
  // Inside the footer, under its apply row.
  const footer = document.createElement('div')
  footer.innerHTML = html
  footer.querySelector('.crawl-footer')?.insertAdjacentHTML('beforeend', targetButtons(flags.targets ?? []))
  return footer.innerHTML
}

/** The declaration a button on a declaration card answers: its own section's on a card holding several attacks. */
const declarationOf = (button: HTMLElement, flags: any): string => button.closest<HTMLElement>('[data-declaration-id]')?.dataset.declarationId ?? flags.declarationId

export function registerChatHandlers() {
  Hooks.on('renderChatMessageHTML', (message: any, html: HTMLElement) => {
    if (message.flags?.crawlspace?.answered) html.querySelectorAll('[data-crawl-action^="upkeep-"], [data-crawl-action^="craft-"]').forEach((button) => button.setAttribute('disabled', ''))
    // Request cards a player sends the GM: only the GM gets their buttons.
    if (!game.user.isGM) html.querySelectorAll('[data-gm-only]').forEach((element) => element.remove())
    // A mob's or follower's own buttons: only for whoever runs it.
    if (!game.user.isGM) html.querySelectorAll<HTMLElement>('[data-owner-only]').forEach((element) => !(fromUuidSync(element.dataset.ownerOnly ?? '') as any)?.isOwner && element.remove())
    const answered = message.flags?.crawlspace?.answered
    if (answered && ['craftRequest', 'craftExperiment'].includes(message.flags?.crawlspace?.kind)) {
      const badge = document.createElement('p')
      badge.className = `craft-answer craft-answer-${answered}`
      badge.textContent = game.i18n.localize(`CRAWLSPACE.Craft.Answer.${answered}`)
      html.querySelector('.craft-card')?.append(badge)
    }
    if (message.flags?.crawlspace?.repaired) html.querySelector('[data-crawl-action="repair-item"]')?.setAttribute('disabled', '')
    if (message.flags?.crawlspace?.undone) html.querySelector('[data-crawl-action="undo"], [data-crawl-action="undo-award"]')?.setAttribute('disabled', '')
    // An undone damage or healing card has its change struck through, so it no longer reads as applied.
    if (message.flags?.crawlspace?.undone && message.flags.crawlspace.kind === 'healthChange') {
      const card = html.querySelector('.crawl-card.health-change')
      if (card && !card.classList.contains('undone')) {
        card.classList.add('undone')
        card.querySelector('[data-crawl-action="undo"]')?.insertAdjacentHTML('afterend', `<span class="undone-tag"><i class="fa-solid fa-rotate-left"></i> ${foundry.utils.escapeHTML(game.i18n.localize('CRAWLSPACE.Damage.Undone'))}</span>`)
      }
    }
    // One delegated listener, so buttons added below (the footer) work too.
    html.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-crawl-action]')
      if (!button || !html.contains(button)) return
      event.preventDefault()
      event.stopPropagation()
      onAction(message, button).catch((error) => {
        console.error('CrawlSpace | chat action', error)
        ui.notifications.error(error.message)
      })
    })
    // Catch and Taunt take an attack meant for someone else: a player sees them while they own a crawler in the fight
    // that the attack doesn't target.
    if (message.flags?.crawlspace?.kind === 'declaration') {
      html.classList.add('crawl-attack-message')
      // Click a result to show its roll on the card (chat/card-rolls.ts).
      activateCardRolls(message, html)
      // The apply row is gone from a player's copy when the damage was rolled in secret, and these go with it.
      html.querySelector('.card-apply')?.insertAdjacentHTML('afterend', targetButtons(cardDamages(message.flags.crawlspace).flatMap((damage) => damage.targets)))
      const combat = game.combats.get(message.flags.crawlspace.combatId)
      const owned = (combat?.combatants ?? [])
        .filter((combatant: any) => !combatant.defeated && combatant.actor?.testUserPermission(game.user, 'OWNER') && combatSide(combatant) === 'crawler')
        .map((combatant: any) => combatant.id)
      for (const button of html.querySelectorAll<HTMLElement>('[data-crawl-action="catch-hit"], [data-crawl-action="taunt-hit"]')) {
        const id = button.closest<HTMLElement>('[data-declaration-id]')?.dataset.declarationId ?? message.flags.crawlspace.declarationId
        const declaration = (combat?.crawl?.declarations ?? []).find((entry: any) => entry.id === id)
        const targets = (declaration?.targets ?? []).map((target: any) => target.combatantId)
        if (!showsRedirect(game.user.isGM, owned, targets.length ? targets : [button.dataset.target ?? ''])) button.remove()
      }
      // Evade, Block, Blade Clap and Tank answer for your own crawler: on someone else's card only Catch, Taunt and
      // Intervene are yours to use.
      for (const button of html.querySelectorAll<HTMLElement>('[data-crawl-action="defend"], [data-crawl-action="defend-all"]'))
        if (!fromUuidSync(button.dataset.actor ?? '')?.isOwner) button.remove()
      for (const row of html.querySelectorAll('.declaration-answer-all li, .declaration-targets .defend-buttons')) if (!row.querySelector('button')) row.remove()
      for (const list of html.querySelectorAll('.declaration-answer-all')) if (!list.children.length) list.remove()
      // AI Favor rerolls only for the player who rolled it, or the GM.
      for (const button of html.querySelectorAll<HTMLElement>('[data-crawl-action="favor-reroll"]'))
        if (rerollRefusal(game.messages.get(button.dataset.rollMessage ?? ''))) button.remove()
    }
    const kind = message.flags?.crawlspace?.kind
    // The GM can keep Difficulties off players' cards (the result still shows).
    if (!game.user.isGM && hideDifficulties()) stripDifficulties(html)
    // Intervene: who helped, the new result, and the button while the card can still be helped (combat/intervene.ts).
    if (['check', 'attack'].includes(kind) && !html.querySelector('.intervene-bar')) {
      const bar = interveneBar(message)
      if (bar) html.querySelector('.message-content')?.insertAdjacentHTML('beforeend', bar)
    }
    if (!['attack', 'damage', 'healing'].includes(kind) || html.querySelector('.crawl-footer')) return
    // Cards posted before the footer existed carry their buttons in the header already.
    if (html.querySelector('.attack-targets, [data-crawl-action="damage-tier"], .crawl-apply')) return
    renderFooter(message).then((footer) => {
      if (html.querySelector('.crawl-footer')) return
      html.querySelector('.message-content')?.insertAdjacentHTML('beforeend', footer)
    })
  })
}
