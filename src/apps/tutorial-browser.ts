/**
 * The Tutorials window, opened from the CrawlSpace section of the Settings tab or game.crawlspace.tutorials.open():
 * every tutorial the user can play, by group (players, GM, then each module, then the rule guides), with its chapters and what is finished.
 * Finished ones sit at the bottom of their group, and Hide Completed leaves them out.
 */
import { chapterSeconds, finishedLast, isFinished, matchesSearch, minutesOf, visibleTutorials, type Tutorial } from '../rules/tutorials'
import { ROLL_COMMANDS_CARD } from './roll-commands'
import { RULE_GUIDE_CARDS } from './rule-guide'
import { CREATE_TUTORIALS } from '../tutorials/create'
import { CRAWLER_SHEET } from '../tutorials/crawler-sheet'
import { appWith, menuWith, rightClick, settingsWindow, showControls } from '../tutorials/kit'
import { GM_TUTORIALS } from '../tutorials/gm'
import { PLAYER_TUTORIALS } from '../tutorials/player'
import { makePractice, registerPractice } from '../tutorials/practice'
import { registerStage } from '../tutorials/stage'
import { allTutorials, progressOf, registerAll, registerTutorial, registerTutorialProgress } from '../tutorials/registry'
import { activeTutorial, startTutorial, stopTutorial } from '../tutorials/runner'

const { ApplicationV2 } = foundry.applications.api
const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Tutorial.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Tutorial.${key}`))
const local = (key: string): string => game.i18n.localize(key)
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))

const groupLabel = (group: string) => (['player', 'create', 'gm', 'effects'].includes(group) ? t(`Group.${group}`) : (game.modules.get(group)?.title ?? group))
/** Players, the GM, modules in the order they registered, then the rule guides. */
const groupOrder = (group: string) => (group === 'effects' ? 4 : ['player', 'create', 'gm', group].indexOf(group))
/** Hide Completed stays as it was left until the page reloads. */
let hideCompleted = false

export class TutorialBrowser extends ApplicationV2 {
  [key: string]: any
  static DEFAULT_OPTIONS: any = {
    id: 'crawl-tutorials',
    classes: ['crawlspace', 'crawl-tutorials'],
    window: { title: 'CRAWLSPACE.Tutorial.Title', icon: 'fa-solid fa-graduation-cap', resizable: true },
    position: { width: 620, height: 680 },
    actions: {
      play: TutorialBrowser.onPlay,
      group: TutorialBrowser.onGroup,
      hideCompleted: TutorialBrowser.onHideCompleted,
    },
  }

  group = ''
  query = ''
  /** The tutorials with their chapters open. */
  expanded = new Set<string>()

  async _renderHTML() {
    const tutorials = visibleTutorials(allTutorials(), game.user.isGM, (permission) => game.user.can(permission))
    const groups = [...new Set(tutorials.map((tutorial) => tutorial.group))].sort((a, b) => groupOrder(a) - groupOrder(b))
    if (this.group && !groups.includes(this.group)) this.group = ''
    const tab = (group: string, label: string) => `<button type="button" data-action="group" data-group="${esc(group)}" class="${this.group === group ? 'active' : ''}" aria-pressed="${this.group === group}">${esc(label)}</button>`
    const cards = (group: string) => {
      let section = ''
      return finishedLast(tutorials.filter((tutorial) => tutorial.group === group), (tutorial) => isFinished(progressOf(tutorial), tutorial))
        .map((tutorial) => {
          const heading = tutorial.section && tutorial.section !== section ? `<h4 class="tutorial-section">${esc(local(tutorial.section))}</h4>` : ''
          section = tutorial.section ?? ''
          return heading + this.#card(tutorial)
        })
        .join('')
    }
    return `
      <div class="tutorial-top">
        <p class="hint">${esc(t('Hint'))}</p>
        <div class="tutorial-search">
          <input type="search" name="search" value="${esc(this.query)}" placeholder="${esc(t('Search'))}" aria-label="${esc(t('Search'))}">
          <button type="button" data-action="hideCompleted" class="${hideCompleted ? 'active' : ''}" aria-pressed="${hideCompleted}">${esc(t('HideCompleted'))}</button>
        </div>
        ${groups.length > 1 ? `<nav>${tab('', t('All'))}${groups.map((group) => tab(group, groupLabel(group))).join('')}</nav>` : ''}
      </div>
      <div class="tutorial-list">
        ${groups
          .filter((group) => !this.group || group === this.group)
          .map((group) => `<section data-tutorial-group><h3>${esc(groupLabel(group))}</h3>${cards(group)}</section>`)
          .join('')}
        <p class="hint tutorial-none" hidden></p>
      </div>`
  }

  #card(tutorial: Tutorial) {
    const progress = progressOf(tutorial)
    const finished = isFinished(progress, tutorial)
    const seconds = tutorial.chapters.map((chapter) => chapterSeconds(tutorial, chapter, local))
    const missing = tutorial.missing?.(tutorial.context?.() ?? {})
    const off = missing ? 'disabled' : ''
    const play = tutorial.open ? 'Open' : progress.at && !finished ? 'Resume' : finished ? 'Again' : 'Start'
    const chapters = tutorial.chapters
      .map((chapter, index) => {
        const done = progress.done.includes(chapter.id)
        return `<li><button type="button" data-action="play" data-tutorial="${esc(tutorial.id)}" data-chapter="${esc(chapter.id)}" ${off}>
          <i class="fa-solid ${done ? 'fa-circle-check done' : 'fa-circle-play'}" ${done ? `aria-label="${esc(t('Done'))}"` : ''}></i>
          <span class="chapter-name">${index + 1}. ${esc(local(`${tutorial.key}.${chapter.id}.Title`))}</span>
          <small>${esc(t('Minutes', { minutes: minutesOf(seconds[index]) }))}</small></button></li>`
      })
      .join('')
    return `
      <article class="tutorial-card ${finished ? 'finished' : ''}" data-tutorial-card="${esc(tutorial.id)}">
        <header>
          <i class="${esc(tutorial.icon)} tutorial-icon"></i>
          <div class="tutorial-about">
            <h4>${esc(local(`${tutorial.key}.Title`))}${finished ? ` <i class="fa-solid fa-circle-check done" aria-label="${esc(t('Done'))}"></i>` : ''}</h4>
            <p>${esc(local(`${tutorial.key}.Summary`))}</p>
            ${missing ? `<p class="tutorial-missing"><i class="fa-solid fa-circle-info"></i> ${esc(local(missing))}</p>` : ''}
          </div>
          <button type="button" class="tutorial-play" data-action="play" data-tutorial="${esc(tutorial.id)}" data-chapter="${esc((play === 'Resume' && progress.at) || '')}" ${off}><i class="fa-solid ${tutorial.open ? 'fa-up-right-from-square' : 'fa-play'}"></i> ${esc(t(play))}</button>
        </header>
        ${tutorial.open ? '' : `<details ${this.expanded.has(tutorial.id) ? 'open' : ''}>
          <summary>${esc(t('Chapters', { done: progress.done.length, chapters: tutorial.chapters.length, minutes: minutesOf(seconds.reduce((sum, value) => sum + value, 0)) }))}</summary>
          <ol>${chapters}</ol>
        </details>`}
      </article>`
  }

  _replaceHTML(result: string, content: HTMLElement) {
    const scroll = content.querySelector('.tutorial-list')?.scrollTop ?? 0
    content.innerHTML = result
    content.querySelector('.tutorial-list')!.scrollTop = scroll
  }

  _onRender(context: any, options: any) {
    super._onRender(context, options)
    const root = this.element as HTMLElement
    const search = root.querySelector<HTMLInputElement>('[name=search]')!
    search.addEventListener('input', () => {
      this.query = search.value
      this.#filter()
    })
    for (const details of root.querySelectorAll('details'))
      details.addEventListener('toggle', () => {
        const id = details.closest<HTMLElement>('[data-tutorial-card]')!.dataset.tutorialCard!
        if (details.open) this.expanded.add(id)
        else this.expanded.delete(id)
      })
    this.#filter()
  }

  #filter() {
    const root = this.element as HTMLElement
    const shown = new Set(allTutorials().filter((tutorial) => matchesSearch(tutorial, this.query, local)).map((tutorial) => tutorial.id))
    for (const card of root.querySelectorAll<HTMLElement>('[data-tutorial-card]')) card.hidden = !shown.has(card.dataset.tutorialCard!) || (hideCompleted && card.classList.contains('finished'))
    // A heading goes with the last of its cards.
    for (const heading of root.querySelectorAll<HTMLElement>('.tutorial-section')) {
      let card = heading.nextElementSibling as HTMLElement | null
      while (card?.matches('[data-tutorial-card][hidden]')) card = card.nextElementSibling as HTMLElement | null
      heading.hidden = !card?.matches('[data-tutorial-card]')
    }
    for (const section of root.querySelectorAll<HTMLElement>('[data-tutorial-group]')) section.hidden = !section.querySelector('[data-tutorial-card]:not([hidden])')
    const none = root.querySelector<HTMLElement>('.tutorial-none')!
    none.hidden = !!root.querySelector('[data-tutorial-card]:not([hidden])')
    none.textContent = t(hideCompleted && !root.querySelector('[data-tutorial-card]:not(.finished)') ? 'AllCompleted' : 'NoMatch')
  }

  static onGroup(this: TutorialBrowser, _event: PointerEvent, target: HTMLElement) {
    this.group = target.dataset.group ?? ''
    return this.render()
  }

  static onHideCompleted(this: TutorialBrowser) {
    hideCompleted = !hideCompleted
    return this.render()
  }

  /** The window makes way for the tutorial, and comes back with the new checkmarks when it is played to the end. */
  static async onPlay(this: TutorialBrowser, _event: PointerEvent, target: HTMLElement) {
    const { tutorial, chapter } = target.dataset
    if (allTutorials().find(({ id }) => id === tutorial)?.open) return startTutorial(tutorial!)
    this.expanded.add(tutorial!)
    await this.close()
    return startTutorial(tutorial!, chapter || null, (finished) => finished && void this.render({ force: true }))
  }
}

export function openTutorials() {
  if (activeTutorial()) return
  return (foundry.applications.instances.get('crawl-tutorials') ?? new TutorialBrowser()).render({ force: true })
}

/** `start(id, chapter)` plays one; a module adds its own with `register`. */
export const tutorialsApi = { open: openTutorials, start: startTutorial, kit: { appWith, menuWith, rightClick, settingsWindow, makePractice, showControls }, stop: stopTutorial, register: registerTutorial, list: allTutorials, active: activeTutorial }

export function registerTutorials() {
  registerTutorialProgress()
  registerPractice()
  registerStage()
  registerAll([CRAWLER_SHEET, ...PLAYER_TUTORIALS, ROLL_COMMANDS_CARD, ...CREATE_TUTORIALS, ...GM_TUTORIALS, ...RULE_GUIDE_CARDS])
}
