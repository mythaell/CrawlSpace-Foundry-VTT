/**
 * The Roll Commands window: everything that can be typed to roll dice, and what it does. It is listed with the tutorials
 * (apps/tutorial-browser.ts), but there is nothing to play: it stays open beside the chat to look things up in.
 */
import { commandMatches, ROLL_COMMANDS, ROLL_COMMANDS_KEY, type RollCommand } from '../rules/roll-commands'
import type { Tutorial } from '../rules/tutorials'

const { ApplicationV2 } = foundry.applications.api
const t = (key: string) => game.i18n.localize(`${ROLL_COMMANDS_KEY}.${key}`)
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))

export class RollCommandsApp extends ApplicationV2 {
  [key: string]: any
  static DEFAULT_OPTIONS: any = {
    id: 'crawl-roll-commands',
    classes: ['crawlspace', 'crawl-roll-commands'],
    window: { title: `${ROLL_COMMANDS_KEY}.Title`, icon: 'fa-solid fa-dice-d20', resizable: true },
    position: { width: 640, height: 700 },
    actions: { copy: RollCommandsApp.onCopy },
  }

  query = ''

  async _renderHTML() {
    const crits = game.settings.get('crawlspace', 'critHighlight')
    const example = (text: string) => `<button type="button" data-action="copy" data-tooltip="${esc(t('Copy'))}"><code>${esc(text)}</code></button>`
    const row = (section: string, command: RollCommand) =>
      `<li data-command><div class="command-examples">${command.examples.map(example).join('')}</div><p>${esc(t(`${section}.${command.id}${command.crits && crits ? 'On' : ''}`))}</p></li>`
    return `
      <div class="command-top">
        <p class="hint">${esc(t('Hint'))}</p>
        <input type="search" name="search" value="${esc(this.query)}" placeholder="${esc(t('Search'))}" aria-label="${esc(t('Search'))}">
      </div>
      <div class="command-list">
        ${ROLL_COMMANDS.map(({ id, rows }) => `<section><h3>${esc(t(`${id}.Title`))}</h3><p class="hint">${esc(t(`${id}.Hint`))}</p><ul>${rows.map((command) => row(id, command)).join('')}</ul></section>`).join('')}
        <p class="hint command-none" hidden>${esc(t('NoMatch'))}</p>
      </div>`
  }

  _replaceHTML(result: string, content: HTMLElement) {
    content.innerHTML = result
  }

  _onRender(context: any, options: any) {
    super._onRender(context, options)
    const search = (this.element as HTMLElement).querySelector<HTMLInputElement>('[name=search]')!
    search.addEventListener('input', () => {
      this.query = search.value
      this.#filter()
    })
    this.#filter()
  }

  #filter() {
    const root = this.element as HTMLElement
    for (const section of root.querySelectorAll<HTMLElement>('.command-list section')) {
      const title = section.querySelector('h3')!.textContent!
      for (const row of section.querySelectorAll<HTMLElement>('[data-command]')) row.hidden = !commandMatches(this.query, title, row.textContent!)
      section.hidden = !section.querySelector('[data-command]:not([hidden])')
    }
    root.querySelector<HTMLElement>('.command-none')!.hidden = !!root.querySelector('.command-list section:not([hidden])')
  }

  static async onCopy(this: RollCommandsApp, _event: PointerEvent, target: HTMLElement) {
    await game.clipboard.copyPlainText(target.textContent!)
    ui.notifications.info(t('Copied'))
  }
}

export const openRollCommands = () => (foundry.applications.instances.get('crawl-roll-commands') ?? new RollCommandsApp()).render({ force: true })

/** Its card in the Tutorials window. */
export const ROLL_COMMANDS_CARD: Tutorial = { id: 'roll-commands', group: 'player', icon: 'fa-solid fa-dice-d20', key: ROLL_COMMANDS_KEY, chapters: [], open: openRollCommands }
