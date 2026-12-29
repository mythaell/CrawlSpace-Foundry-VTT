/**
 * Formulas in text: prompts and nested inline rolls in chat, the turn tracker flag, and the @Check, @Damage and
 * @Template links in descriptions (rules/inline-links.ts).
 */
import { placeTemplate } from '../effects/areas'
import { markForAdvancement } from '../documents/item'
import { fillPrompts, flattenInlineText, hasPrompts, mapInline, showPrompts, type TrackerFlag } from '../rules/dice-formula'
import { floorCheckDc } from '../rules/floor-checks'
import { LINK_PATTERN, parseLink, type InlineLink } from '../rules/inline-links'
import { STATS } from '../config'
import { askPrompts } from './prompts'
import { penaltyModifiers, rollCheck, rollDamage } from './rolls'

const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Dice.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Dice.${key}`))

/* ---------------------------------------- Chat commands ---------------------------------------- */

/** Every chat command asks for the prompts in it first; closing the window sends nothing. */
function wrapChatCommands() {
  for (const config of Object.values(foundry.applications.sidebar.tabs.ChatLog.CHAT_COMMANDS) as any[]) {
    const original = config.fn
    if (config.isRoll) {
      config.fn = async function (this: any, command: string, match: any, chatData: any, createOptions: any) {
        // A multi-line command is a list of matches, one for each line; each is [all, command, formula, flavor].
        const lines = (config.isMultiline ? match : [match]).filter(Boolean)
        const texts: string[] = lines.flatMap((line: string[]) => [line[2] ?? '', line[3] ?? ''])
        if (texts.some(hasPrompts)) {
          const answers = await askPrompts(texts, { hint: 'Cancel' })
          if (!answers) return false
          for (const line of lines) {
            line[2] = fillPrompts(line[2] ?? '', answers)
            if (line[3]) line[3] = fillPrompts(line[3], answers, '')
          }
        }
        return original.call(this, command, match, chatData, createOptions)
      }
      continue
    }
    config.fn = async function (this: any, command: string, match: any, chatData: any, createOptions: any) {
      const result = await original.call(this, command, match, chatData, createOptions)
      if (result === false || typeof chatData.content !== 'string') return result
      let content: string = chatData.content
      if (hasPrompts(content)) {
        const { TextEditor } = foundry.applications.ux
        const answers = await askPrompts([content], { hint: 'Cancel', decode: (text) => TextEditor.decodeHTML(text), encode: (text) => foundry.utils.escapeHTML(text) })
        if (!answers) return false
        // An empty answer is 0 inside an inline roll, and nothing in the text around it.
        content = fillPrompts(mapInline(content, (inner) => fillPrompts(inner, answers)), answers, '')
      }
      chatData.content = flattenInlineText(content)
      return result
    }
  }
}

/* ---------------------------------------- Inline rolls ---------------------------------------- */

function extendTextEditor() {
  const Base = CONFIG.ux.TextEditor
  CONFIG.ux.TextEditor = class CrawlTextEditor extends Base {
    /** Foundry ends an inline roll at the first `]]`: nested ones become parentheses first. */
    static async _enrichInlineRolls(rollData: any, text: Text[], options: any = {}) {
      for (const node of text) if (node.data?.includes('[[')) {
        const flat = flattenInlineText(node.data)
        if (flat !== node.data) node.data = flat
      }
      return super._enrichInlineRolls(rollData, text, options)
    }

    static async _createInlineRoll(match: RegExpMatchArray, rollData: any, options: any = {}) {
      const anchor = await super._createInlineRoll(match, rollData, options)
      // A roll button without a label shows its formula: name its prompts rather than spell them out.
      const formula = anchor?.dataset.formula
      if (formula && !match[4] && hasPrompts(formula)) anchor.lastChild.textContent = showPrompts(formula)
      return anchor
    }
  }
}

/* ---------------------------------------- Turn tracker ---------------------------------------- */

/** Put a roll on the selected tokens' places in the encounter (`&{tracker}`), adding them to it when they aren't in. */
async function sendToTracker(total: number, flag: TrackerFlag, speaker: any) {
  const spoken = speaker?.token ? game.scenes.get(speaker.scene)?.tokens.get(speaker.token) : null
  const selected = canvas.ready ? canvas.tokens.controlled.map((token: any) => token.document) : []
  const tokens = selected.length ? selected : spoken ? [spoken] : []
  if (!tokens.length) return ui.notifications.warn(t('TrackerNoToken'))
  const missing = tokens.filter((token: any) => !token.combatant)
  try {
    if (missing.length) await TokenDocument.implementation.createCombatants(missing)
    const updates = new Map<any, any[]>()
    for (const token of tokens) {
      const combatant = token.combatant ?? game.combats.viewed?.combatants.find((entry: any) => entry.tokenId === token.id)
      if (!combatant) continue
      const now = Number(combatant.initiative) || 0
      const initiative = flag === '+' ? now + total : flag === '-' ? now - total : total
      updates.set(combatant.combat, [...(updates.get(combatant.combat) ?? []), { _id: combatant.id, initiative }])
    }
    for (const [combat, changes] of updates) await combat.updateEmbeddedDocuments('Combatant', changes)
  } catch (error) {
    console.warn('CrawlSpace | turn tracker', error)
    ui.notifications.warn(t('TrackerFailed'))
  }
}

/** Rolls in a new message flagged for the tracker: its own, or an inline result in its text. */
function trackedRolls(message: any): { total: number; flag: TrackerFlag }[] {
  const rolls = [...(message.rolls ?? [])]
  if (String(message.content).includes('tracker')) {
    const template = document.createElement('template')
    template.innerHTML = message.content
    for (const anchor of template.content.querySelectorAll<HTMLElement>('a.inline-roll[data-roll]')) {
      try {
        rolls.push(Roll.fromJSON(unescape(anchor.dataset.roll!)))
      } catch {
        // Not a roll: nothing to send.
      }
    }
  }
  return rolls.filter((roll: any) => roll?.options?.tracker).map((roll: any) => ({ total: Math.floor(Number(roll.total) || 0), flag: roll.options.tracker }))
}

/* ---------------------------------------- @Check, @Damage and @Template ---------------------------------------- */

function linkLabel(link: InlineLink, index = 0) {
  if (link.kind === 'check') {
    const { name, stat } = link.checks[index]
    const check = stat ? STATS[stat].code : name
    return link.dc === null ? t('CheckLink', { check }) : t('CheckLinkDc', { check, dc: link.dc === 'floor' ? t('FloorDc') : link.dc })
  }
  if (link.kind === 'template') return t(`Template.${link.type}`, { n: link.distance })
  const types = link.types.filter((type) => !link.formula.toLowerCase().includes(`[${type.toLowerCase()}]`))
  return [showPrompts(link.formula), ...types, ...(link.healing ? [game.i18n.localize('CRAWLSPACE.Damage.Healing')] : [])].join(' ')
}

const LINK_ICONS = { check: 'fa-dice-d20', damage: 'fa-burst', template: 'fa-ruler-combined' }

function linkElement(match: RegExpMatchArray, options: any = {}) {
  const [, kind, body, label] = match
  const link = parseLink(kind, body)
  if (!link) return null
  const document_ = options.relativeTo
  const actor = document_?.documentName === 'Actor' ? document_ : document_?.actor
  const make = (index: number) => {
    const anchor = document.createElement('a')
    anchor.className = 'crawl-roll-link'
    Object.assign(anchor.dataset, { crawlLink: kind, body, index: String(index), label: label ?? '', actor: actor?.uuid ?? '' })
    const icon = document.createElement('i')
    icon.className = `fa-solid ${LINK_ICONS[link.kind]}`
    icon.inert = true
    anchor.append(icon, ` ${label && (link.kind !== 'check' || link.checks.length === 1) ? label : linkLabel(link, index)}`)
    return anchor
  }
  if (link.kind !== 'check' || link.checks.length === 1) return make(0)
  const group = document.createElement('span')
  link.checks.forEach((_check, index) => group.append(...(index ? [' '] : []), make(index)))
  return group
}

/** Who rolls: the actor whose sheet the link is on when the user owns it, else the selected token's, else their own. */
async function linkActor(uuid: string) {
  const own: any = uuid ? await fromUuid(uuid) : null
  if (own?.isOwner) return own
  return ChatMessage.implementation.getSpeakerActor(ChatMessage.implementation.getSpeaker()) ?? game.user.character ?? null
}

async function useLink(anchor: HTMLElement, fast: boolean) {
  const { crawlLink, body, index, label, actor: uuid } = anchor.dataset
  const link = parseLink(crawlLink!, body!)
  if (!link) return
  if (link.kind === 'template') return placeTemplate(link, label || linkLabel(link))
  const actor = await linkActor(uuid ?? '')
  if (link.kind === 'damage') {
    const { formula, types, armorPiercing, magic, area, healing } = link
    return rollDamage(actor, { formula, types, armorPiercing, magic, area }, { label: label || (healing ? game.i18n.localize('CRAWLSPACE.Damage.Healing') : undefined), healing, targets: [...game.user.targets].map((token: any) => token.actor?.uuid).filter(Boolean) })
  }
  if (!actor) return ui.notifications.warn(t('NoActor'))
  const { name, stat } = link.checks[Number(index) || 0]
  const skill = stat ? null : actor.items.find((item: any) => ['skill', 'spell'].includes(item.type) && item.name.toLowerCase() === name.toLowerCase())
  if (!stat && !skill) return ui.notifications.warn(t('NoSkill', { name: actor.name, skill: name }))
  const result = await rollCheck(actor, {
    label: label || (stat ? game.i18n.format('CRAWLSPACE.Roll.StatCheck', { stat: STATS[stat].label }) : skill.name),
    kind: 'check',
    modifiers: stat ? [{ label: STATS[stat].label, value: Number(actor.system.attributes?.[stat]?.mod) || 0, stat }, ...penaltyModifiers(actor)] : skill.checkModifiers(),
    sources: stat ? [STATS[stat].code, STATS[stat].label] : [skill.name],
    difficulty: link.dc === 'floor' ? floorCheckDc(actor.system.details?.floor ?? actor.system.floor, stat ? 'stat' : 'skill') : link.dc,
    extraModes: link.mode ? [link.mode] : [],
    fast,
    flags: stat ? { statCheck: true } : {},
  })
  if (result && skill) await markForAdvancement([skill])
  return result
}

export function registerRollText() {
  game.settings.register('crawlspace', 'critHighlight', {
    name: 'CRAWLSPACE.Settings.CritHighlight.Name',
    hint: 'CRAWLSPACE.Settings.CritHighlight.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: false,
  })
  wrapChatCommands()
  extendTextEditor()
  CONFIG.TextEditor.enrichers.push({ pattern: LINK_PATTERN, enricher: async (match: RegExpMatchArray, options: any) => linkElement(match, options) })
  document.addEventListener('click', (event) => {
    const anchor = (event.target as HTMLElement | null)?.closest?.<HTMLElement>('a.crawl-roll-link')
    if (!anchor) return
    event.preventDefault()
    void useLink(anchor, event.shiftKey)
  })
  Hooks.on('createChatMessage', async (message: any) => {
    if (!message.isAuthor) return
    for (const { total, flag } of trackedRolls(message)) await sendToTracker(total, flag, message.speaker)
  })
}
