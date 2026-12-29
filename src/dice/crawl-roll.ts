import { fillPrompts, hasPrompts, splitTracker, translateFormula, type TrackerFlag } from '../rules/dice-formula'
import { askPrompts } from './prompts'

/** World setting: `cs` and `cf` colour dice (Roll20) rather than count them (Foundry). */
const highlightCrits = () => !!(game.settings?.settings?.has('crawlspace.critHighlight') && game.settings.get('crawlspace', 'critHighlight'))

/**
 * Native Foundry rolls, with CrawlSpace totals always rounded down (including negative totals), that also read Roll20's
 * formula spellings (rules/dice-formula.ts). Foundry makes its default rolls with this class (chat, inline rolls, roll
 * tables), and so should any formula someone typed: `Roll.create(formula)`, never `new Roll(formula)`.
 *
 * Prompts are asked as the roll is made. A roll with nobody to ask (`allowInteractive: false`, as for the inline rolls
 * in a description, or `ask` set to false) and a window closed without an answer use the prompts' defaults.
 */
export class CrawlRoll extends Roll {
  // Foundry serializes this name in chat rolls; it must survive production minification.
  static get name() { return 'CrawlRoll' }

  /** False for a roll nobody should be asked about. */
  ask = true
  /** The formula as typed, when Foundry's parser needed it written another way. */
  #typed: string | null = null

  constructor(formula = '', data: any = {}, options: any = {}) {
    super(formula, data, options)
    this.#keepTyped(formula)
  }

  static parse(formula: any = '', data: any = {}) {
    if (typeof formula !== 'string') return super.parse(formula, data)
    // Data first, so a value or formula it fills in is read the same way.
    return super.parse(translateFormula(this.replaceFormulaData(formula, data, { missing: '0' }), { highlight: highlightCrits() }), data)
  }

  #keepTyped(formula: string) {
    const cls = this.constructor as any
    const { formula: typed, tracker } = splitTracker(cls.replaceFormulaData(formula, this.data, { missing: '0' }))
    if (tracker) this.options.tracker = tracker
    this.#typed = hasPrompts(typed) || translateFormula(typed, { highlight: highlightCrits() }) !== typed ? typed.trim() : null
    if (this.#typed) this._formula = this.#typed
  }

  get formula() {
    return this.#typed ?? super.formula
  }

  /** How this roll goes to the turn tracker, if it does (dice/roll-text.ts). */
  get tracker(): TrackerFlag | null {
    return this.options.tracker ?? null
  }

  alter(...args: any[]) {
    this.#typed = null
    return super.alter(...args)
  }

  async _evaluate(options: any = {}) {
    if (this.#typed && hasPrompts(this.#typed)) {
      const asked = this.ask && options.allowInteractive !== false && !options.maximize && !options.minimize
      const answers = asked ? await askPrompts([this.#typed]) : null
      const filled = fillPrompts(this.#typed, answers ?? {})
      this.terms = (this.constructor as any).parse(filled, this.data)
      this._formula = this.resetFormula()
      this.#keepTyped(filled)
    }
    await super._evaluate(options)
    if (typeof this._total === 'number') this._total = Math.floor(this._total)
    return this
  }

  _evaluateSync(options: any = {}) {
    super._evaluateSync(options)
    if (typeof this._total === 'number') this._total = Math.floor(this._total)
    return this
  }

  _evaluateTotal() {
    return Math.floor(super._evaluateTotal())
  }

  /** An inline result whose crit range was set (`cs`, `cf`) shows how it went on the number itself. */
  toAnchor(options: any = {}) {
    const anchor = super.toAnchor(options)
    const dice = this.dice.filter((term: any) => term.modifiers.some((modifier: string) => /^h[sf]/.test(modifier))).flatMap((term: any) => term.results.filter((result: any) => result.active).map((result: any) => term.getResultCSS(result)))
    if (dice.some((css: any[]) => css.includes('success') || css.includes('max'))) anchor.classList.add('crawl-crit')
    if (dice.some((css: any[]) => css.includes('failure') || css.includes('min'))) anchor.classList.add('crawl-fumble')
    return anchor
  }
}
