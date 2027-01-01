/**
 * The rule guides: a window for each rule an effect can hold, saying what it does, what goes in each input, and a few
 * examples, and one for the settings of the effect around them. They are listed with the tutorials
 * (apps/tutorial-browser.ts), but there is nothing to play. An example is drawn by the item sheet's own effect header and
 * rule form (templates/effects), so it always looks like the real thing.
 */
import { DEBUFFS } from '../rules/debuffs'
import { DIE_TARGETS, resizeDie } from '../rules/die-size'
import { effectHeader } from '../effects/effect-header'
import { GUIDE_KEY, RULE_GUIDES, SETTINGS_EXAMPLES, SETTINGS_FIELDS, exampleEffect, fieldTextKeys, optionKey, type GuideExample } from '../effects/rule-guides'
import { ALWAYS_TRIGGERED, CATEGORIES, changeFor, guideFields, guideTriggerFields, ruleById, rulesContext, showJson } from '../effects/rules'
import { TRIGGER_GROUPS } from '../effects/trigger-events'
import type { Tutorial } from '../rules/tutorials'

const { ApplicationV2 } = foundry.applications.api
const t = (key: string, data?: Record<string, unknown>): string => (data ? game.i18n.format(`${GUIDE_KEY}.${key}`, data) : game.i18n.localize(`${GUIDE_KEY}.${key}`))
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const draw = (name: string, data: Record<string, unknown>): Promise<string> => foundry.applications.handlebars.renderTemplate(`systems/crawlspace/templates/effects/${name}.hbs`, data)
type Field = ReturnType<typeof guideFields>[number]
type Option = { label: string; text: string }

/** Long lists start folded. */
const FOLD_AT = 8

/** What every guide window shares: its blocks, and examples as effects on an item. */
abstract class GuideApp extends ApplicationV2 {
  [key: string]: any
  static DEFAULT_OPTIONS: any = {
    classes: ['crawlspace', 'crawl-rule-guide'],
    window: { icon: 'fa-solid fa-wand-magic-sparkles', resizable: true },
    position: { width: 620, height: 720 },
    actions: { json: GuideApp.onJson, settingsGuide: () => openSettingsGuide() },
  }

  abstract examples: GuideExample[]
  /** Where the examples' words are, under the guides' language key. */
  abstract words: string
  /** The icon on the examples' effects. */
  abstract img: string
  /** The rule an example's box holds when it names none. */
  ruleId = ''

  constructor(options: Record<string, unknown>) {
    super(options)
  }

  protected exampleTitle(index: number) {
    return t(`${this.words}.Example.${index + 1}.Title`)
  }

  /** The rules of one example, as an effect holding them would. */
  protected changes(index: number) {
    return this.examples[index].rules.map(({ rule, values, trigger }) => changeFor(rule ?? this.ruleId, values, trigger))
  }

  protected async exampleBlocks() {
    const blocks = await Promise.all(
      this.examples.map(async ({ effect: settings }, index) => {
        const effect = { ...exampleEffect(settings), id: '', name: this.exampleTitle(index), img: this.img }
        const header = await draw('effect-header', { example: true, effect: effectHeader(effect, { type: settings?.item ?? 'equipment' }) })
        const rules = await draw('rules', { effectId: '', example: true, rules: rulesContext({ uuid: `${this.id}-${index}`, system: { changes: this.changes(index) } }) })
        return `<section class="guide-example" data-example="${index}"><div class="effect-block">${header}${rules}</div><p>${esc(t(`${this.words}.Example.${index + 1}.Text`))}</p></section>`
      }),
    )
    return `<h3>${esc(t('Examples'))}</h3>${blocks.join('')}`
  }

  protected block(label: string, text: string, options = '') {
    return `<section class="guide-field"><h4>${esc(label)}</h4><p>${esc(text)}</p>${options}</section>`
  }

  protected optionList(options: Option[], count = options.length) {
    const list = `<dl>${options.map(({ label, text }) => (text ? `<dt>${esc(label)}</dt><dd>${esc(text)}</dd>` : `<div class="guide-options-group">${esc(label)}</div>`)).join('')}</dl>`
    return count > FOLD_AT ? `<details class="guide-options"><summary>${esc(t('ShowOptions', { count }))}</summary>${list}</details>` : list
  }

  _replaceHTML(result: string, content: HTMLElement) {
    content.innerHTML = result
  }

  static onJson(this: GuideApp, _event: PointerEvent, target: HTMLElement) {
    const example = Number(target.closest<HTMLElement>('[data-example]')?.dataset.example)
    const change = this.changes(example)[Number(target.closest<HTMLElement>('[data-rule-index]')?.dataset.ruleIndex)]
    return showJson(this.exampleTitle(example), change)
  }
}

export class RuleGuideApp extends GuideApp {
  examples: GuideExample[]
  words: string
  img: string

  constructor(ruleId: string) {
    super({ id: guideId(ruleId) })
    this.ruleId = ruleId
    this.examples = RULE_GUIDES[ruleId]
    this.words = `Rule.${ruleId}`
    this.img = IMAGES[CATEGORIES.find(({ rules }) => rules.includes(ruleId))?.id ?? 'special']
  }

  get title() {
    return t('Title', { rule: game.i18n.localize(ruleById(this.ruleId).label) })
  }

  async _renderHTML() {
    const id = this.ruleId
    const fields = guideFields(id)
    const triggered = guideTriggerFields().map((field) => this.#field(field)).join('')
    return `
      <p class="guide-about">${esc(t(`Rule.${id}.About`))}</p>
      <h3>${esc(t('Inputs'))}</h3>
      ${fields.map((field) => this.#field(field)).join('')}
      ${fields.length ? '' : `<p class="hint">${esc(t('NoInputs'))}</p>`}
      ${this.#when()}
      <details class="guide-triggered" ${ALWAYS_TRIGGERED[id] ? 'open' : ''}><summary>${esc(t('TriggerInputs'))}</summary>${triggered}</details>
      <h3>${esc(t('Header'))}</h3>
      <p class="guide-about">${esc(t('HeaderText'))}</p>
      <button type="button" class="guide-settings" data-action="settingsGuide"><i class="fa-solid fa-sliders"></i> ${esc(t('OpenSettings'))}</button>
      ${await this.exampleBlocks()}`
  }

  #field(field: Field) {
    const key = fieldTextKeys(this.ruleId, field).find((candidate) => game.i18n.has(candidate))
    return this.block(game.i18n.localize(field.label), key ? game.i18n.localize(key) : '', this.#fieldOptions(field))
  }

  #fieldOptions({ kind, options }: Field) {
    // Text inputs that know some names of their own.
    if (kind === 'condition') return this.optionList(debuffOptions())
    if (kind === 'dieTarget') return this.optionList(DIE_TARGETS.map((label) => ({ label, text: t(`Option.dieTarget.${optionKey(label)}`) })))
    if (!options) return ''
    if (kind === 'debuff') return this.optionList(debuffOptions())
    if (kind === 'dieValue') return this.optionList(options.map(({ value, label }) => ({ label, text: dieText(value) })))
    return this.optionList(
      options.map(({ value, label }) => {
        const key = `${GUIDE_KEY}.Option.${kind}.${optionKey(value)}`
        return { label, text: game.i18n.has(key) ? game.i18n.localize(key) : t('OtherOption') }
      }),
    )
  }

  /** The When dropdown, in its groups; Always only where the rule can always apply. */
  #when() {
    const forced = ALWAYS_TRIGGERED[this.ruleId]
    const option = (value: string) => ({ label: game.i18n.localize(`CRAWLSPACE.Rules.Trigger.${value}`), text: t(`Option.trigger.${value}`) })
    const triggers = TRIGGER_GROUPS.flatMap((group) => [{ label: game.i18n.localize(`CRAWLSPACE.Rules.TriggerGroup.${group.id}`), text: '' }, ...group.triggers.map(option)])
    const count = TRIGGER_GROUPS.reduce((sum, group) => sum + group.triggers.length, 0) + (forced ? 0 : 1)
    const own = `Rule.${this.ruleId}.When`
    const text = game.i18n.has(`${GUIDE_KEY}.${own}`) ? t(own) : t(forced ? 'Field.whenForced' : 'Field.when')
    return this.block(game.i18n.localize('CRAWLSPACE.Rules.Field.when'), text, this.optionList(forced ? triggers : [option('always'), ...triggers], count))
  }
}

/** The settings in an effect's own window: when they are needed, and what each does. */
export class SettingsGuideApp extends GuideApp {
  examples = SETTINGS_EXAMPLES
  words = 'Settings'
  img = 'icons/svg/aura.svg'

  constructor() {
    super({ id: guideId('settings') })
  }

  get title() {
    return t('Settings.Title')
  }

  async _renderHTML() {
    const reasons = Object.keys(foundry.utils.getProperty(game.i18n.translations, `${GUIDE_KEY}.Settings.WhenList`) ?? {})
    return `
      <p class="guide-about">${esc(t('Settings.About'))}</p>
      <h3>${esc(t('Settings.When'))}</h3>
      <p class="guide-about">${esc(t('Settings.WhenText'))}</p>
      <ul>${reasons.map((key) => `<li>${esc(t(`Settings.WhenList.${key}`))}</li>`).join('')}</ul>
      <p class="guide-about">${esc(t('Settings.Also'))}</p>
      <h3>${esc(t('Settings.Inputs'))}</h3>
      ${SETTINGS_FIELDS.map(({ id, label, options }) =>
        this.block(game.i18n.localize(label), t(`Settings.Field.${id}`), options.length ? this.optionList(options.map((option) => ({ label: game.i18n.localize(option), text: t(`Settings.Option.${id}.${option.split('.').pop()}`) }))) : ''),
      ).join('')}
      ${await this.exampleBlocks()}`
  }
}

const debuffOptions = (): Option[] => DEBUFFS.map((debuff) => ({ label: debuff.name, text: debuff.effect }))

function dieText(value: string) {
  const step = Number(value)
  return Number.isFinite(step) ? t('Option.dieValue.step', { from: 'd8', to: `d${resizeDie(8, { set: null, step })}` }) : t('Option.dieValue.set', { die: value })
}

const guideId = (name: string) => `crawl-rule-guide-${name}`
const open = (name: string, make: () => GuideApp) => (foundry.applications.instances.get(guideId(name)) ?? make()).render({ force: true })
export const openRuleGuide = (ruleId: string) => open(ruleId, () => new RuleGuideApp(ruleId))
export const openSettingsGuide = () => open('settings', () => new SettingsGuideApp())

const ICONS: Record<string, string> = {
  stats: 'fa-chart-simple',
  skillsSpells: 'fa-book-open',
  attacks: 'fa-burst',
  damageResponse: 'fa-shield-halved',
  health: 'fa-heart-pulse',
  mana: 'fa-droplet',
  special: 'fa-star',
}
const IMAGES: Record<string, string> = {
  stats: 'icons/svg/upgrade.svg',
  skillsSpells: 'icons/svg/book.svg',
  attacks: 'icons/svg/sword.svg',
  damageResponse: 'icons/svg/shield.svg',
  health: 'icons/svg/heal.svg',
  mana: 'icons/svg/waterfall.svg',
  special: 'icons/svg/aura.svg',
}

/** Their cards in the Tutorials window: the settings, then the rules in the New Rule list's categories. */
export const RULE_GUIDE_CARDS: Tutorial[] = [
  { id: 'effect-settings', group: 'effects', icon: 'fa-solid fa-sliders', key: `${GUIDE_KEY}.Settings`, chapters: [], open: () => openSettingsGuide() },
  ...CATEGORIES.flatMap(({ id, rules }) =>
    rules.map((rule) => ({
      id: `rule-${rule}`,
      group: 'effects',
      section: `CRAWLSPACE.Rules.Category.${id}`,
      icon: `fa-solid ${ICONS[id]}`,
      key: `${GUIDE_KEY}.Rule.${rule}`,
      chapters: [],
      open: () => openRuleGuide(rule),
    })),
  ),
]
