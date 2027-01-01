import { shieldBlockAllowed, shieldBlockFor } from '../rules/shield-block'

/**
 * A damage or healing card's one apply row (templates/chat/card-footer.hbs). It acts on the selected tokens, like a mob
 * attack card's. A heal that only heals its caster (`selfOnly`) acts on the caster whatever is selected, and a card about
 * particular actors (`aboutTargets`: a potion's drinker, Clean Up damage) acts on them when nothing is selected.
 */
export function applyRow(flags: any) {
  const uuids: string[] = flags.targets ?? []
  const actors = uuids.map((uuid) => fromUuidSync(uuid)).filter(Boolean)
  const names = actors.map((actor: any) => actor.name).join(', ')
  const blocks = flags.kind === 'damage' ? [...actors, game.user.character].map((actor: any) => shieldBlockFor(actor)).filter(Boolean) : []
  return {
    selfOnly: !!flags.selfOnly,
    names: flags.selfOnly || flags.aboutTargets ? names : '',
    canBlock: blocks.length > 0,
    blockAllowed: blocks.some((block: any) => shieldBlockAllowed({ area: flags.area, types: flags.types }, block.rank)),
    // What each target's defense changes, applied when it is selected: a failed Evade's extra damage, a Shield Block.
    notes: actors
      .map((actor: any) => ({
        name: actor.name,
        note: [targetModOf(flags, actor.uuid).note, (flags.blocked ?? []).includes(actor.uuid) ? game.i18n.localize('CRAWLSPACE.Damage.Blocked') : ''].filter(Boolean).join(' '),
      }))
      .filter((entry) => entry.note),
  }
}

/**
 * One target's extras on a damage card (a failed Evade's extra damage, a catcher's DR). They're keyed by the actor's
 * UUID, whose dots Foundry turns into nested objects when it saves the flags, so read them back by path.
 */
export function targetModOf(flags: any, uuid: string): { bonus?: number; multiplier?: number; note?: string; dr?: number; anywhere?: boolean } {
  const mods = flags?.targetMods ?? {}
  return (uuid && (mods[uuid] ?? foundry.utils.getProperty(mods, uuid))) || {}
}

/**
 * "Apply to the target" (a setting, off by default): a button for each creature the attack was made against, giving it
 * this damage whatever is selected. Always on the card; the body class of declaration-popout.ts shows it.
 */
export function targetButtons(uuids: string[]): string {
  const esc = foundry.utils.escapeHTML
  const buttons = [...new Set(uuids)].flatMap((uuid) => {
    const actor: any = fromUuidSync(uuid)
    if (!actor) return []
    const hint = game.i18n.format('CRAWLSPACE.Damage.ApplyTargetHint', { name: actor.name })
    return [`<button type="button" data-crawl-action="apply-target-damage" data-target="${esc(uuid)}" data-tooltip="${esc(hint)}"><i class="fa-solid fa-crosshairs"></i> <span>${esc(game.i18n.format('CRAWLSPACE.Damage.ApplyTarget', { name: actor.name }))}</span></button>`]
  })
  return buttons.length ? `<div class="apply-targets">${buttons.join('')}</div>` : ''
}

/** The apply row's HTML for a damage or healing card's flags. */
export const renderApplyRow = (flags: any) =>
  foundry.applications.handlebars.renderTemplate('systems/crawlspace/templates/chat/card-footer.hbs', {
    isAttack: false,
    healing: flags.kind === 'healing',
    row: applyRow(flags),
  })
