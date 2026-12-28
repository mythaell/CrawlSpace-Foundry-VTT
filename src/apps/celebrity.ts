/**
 * The Celebrity window (GM; rules/celebrity.ts): a crawler's Sponsors, a Bard's patron, and interview shows. It works
 * out what a Check's result means and hands it over (a Benefactor Box, Popularity, gold), always at the GM's click.
 * Opened from the CarlRPG controls, the Character tab, or game.crawlspace.celebrity.open().
 */
import { rollFame, type FameTable } from './celebrity-tables'
import { playedPartiesCrawlers } from '../actors/party'
import { outcomeLabel, type AttackOutcome } from '../rules/core'
import { ATTITUDES, AUDITION_CHECKS, BOX_TIERS, SPONSOR_LIMIT, auditionStep, emptyDeal, gigEarnings, interviewPopularity, patronAgrees, playToSponsors, signingBlock, type Attitude, type SponsorDeal } from '../rules/celebrity'

const { ApplicationV2 } = foundry.applications.api
const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Celebrity.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Celebrity.${key}`))
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const TABS = ['sponsors', 'patron', 'shows'] as const
type Tab = (typeof TABS)[number]

/** A Check's results, a Near Miss (a Fail by 1 or 2) among them. */
const RESULTS = ['Critical hit', 'Amazing hit', 'Hit', 'Near', 'Miss', 'Major miss', 'Crit miss'] as const
const readResult = (value: string): { outcome: AttackOutcome; near: boolean } => (value === 'Near' ? { outcome: 'Miss', near: true } : { outcome: (RESULTS as readonly string[]).includes(value) ? (value as AttackOutcome) : 'Hit', near: false })
const resultLabel = (value: string) => (value === 'Near' ? game.i18n.localize('CRAWLSPACE.Roll.NearMiss') : outcomeLabel(value as AttackOutcome, true))

const floorOf = (actor: any) => Math.floor(Number(actor.system.details.floor) || 0)
const sponsorsOf = (actor: any): { name: string; deal: SponsorDeal }[] =>
  Array.from({ length: SPONSOR_LIMIT }, (_, index) => ({ name: String(actor.system.details.sponsors[index] ?? '').trim(), deal: { ...emptyDeal(), ...(actor._source.system.celebrity?.deals?.[index] ?? {}) } }))
const patronOf = (actor: any) => foundry.utils.deepClone(actor._source.system.celebrity.patron)

async function saveSponsors(actor: any, sponsors: { name: string; deal: SponsorDeal }[]) {
  const extra = actor._source.system.details.sponsors.slice(SPONSOR_LIMIT)
  await actor.update({ 'system.details.sponsors': [...sponsors.map((entry) => entry.name), ...extra], 'system.celebrity.deals': sponsors.map((entry) => entry.deal) })
}

const post = (icon: string, title: string, lines: string[]) =>
  ChatMessage.create({ speaker: { alias: game.i18n.localize('CRAWLSPACE.Combat.SystemAI') }, content: `<div class="crawl-card celebrity-card"><h4 class="card-title"><i class="fa-solid ${icon}"></i> ${esc(title)}</h4>${lines.map((line) => `<p>${esc(line)}</p>`).join('')}</div>` })

const changePopularity = (actor: any, change: number) => actor.update({ 'system.details.popularity': (Number(actor.system.details.popularity) || 0) + change })

/** A sealed Benefactor Box from a Sponsor; the GM fills it (or it is generated when opened, like any box). */
const giveBox = (actor: any, tier: string, sponsor: string) =>
  actor.createEmbeddedDocuments('Item', [{ name: t('BoxName', { tier }), type: 'lootBox', img: 'icons/svg/chest.svg', system: { sealed: true, quantity: 1, tier, boxType: 'Benefactor', notes: t('BoxFrom', { sponsor }), loot: null } }])

export class CelebrityApp extends ApplicationV2 {
  [key: string]: any
  static DEFAULT_OPTIONS: any = {
    id: 'crawl-celebrity',
    classes: ['crawlspace', 'crawl-celebrity'],
    window: { title: 'CRAWLSPACE.Celebrity.Title', icon: 'fa-solid fa-star', resizable: true },
    position: { width: 640, height: 620 },
  }

  tab: Tab = 'sponsors'
  actorId = ''
  /** What is typed or picked but not yet used, by field name, so a redraw keeps it. */
  draft: Record<string, string | boolean> = {}

  get crawlers(): any[] {
    return game.actors.filter((actor: any) => actor.type === 'crawler').sort((a: any, b: any) => a.name.localeCompare(b.name))
  }
  get actor(): any {
    return game.actors.get(this.actorId) ?? playedPartiesCrawlers()[0] ?? this.crawlers[0] ?? null
  }

  #select(name: string, options: { value: string; label: string }[], fallback = '') {
    const chosen = String(this.draft[name] ?? fallback)
    return `<select name="${esc(name)}">${options.map((option) => `<option value="${esc(option.value)}" ${option.value === chosen ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select>`
  }
  #input(name: string, type = 'text', fallback: string | number = '') {
    return `<input type="${type}" name="${esc(name)}" value="${esc(this.draft[name] ?? fallback)}">`
  }
  #result(name: string) {
    return this.#select(name, RESULTS.map((value) => ({ value, label: resultLabel(value) })), 'Hit')
  }

  async _renderHTML() {
    const tabs = `<nav>${TABS.map((tab) => `<button type="button" data-tab="${tab}" class="${this.tab === tab ? 'active' : ''}">${esc(t(`Tab.${tab}`))}</button>`).join('')}</nav>`
    const actor = this.actor
    if (!actor) return `${tabs}<p class="hint">${esc(t('NoCrawlers'))}</p>`
    if (this.tab === 'shows') return tabs + this.#shows()
    const who = `<div class="fame-row"><label>${esc(t('Crawler'))}<select data-crawler>${this.crawlers.map((entry) => `<option value="${entry.id}" ${entry === actor ? 'selected' : ''}>${esc(entry.name)}</option>`).join('')}</select></label></div>`
    return tabs + who + (this.tab === 'sponsors' ? this.#sponsors(actor) : this.#patron(actor))
  }

  #sponsors(actor: any) {
    const floor = floorOf(actor)
    const sponsors = sponsorsOf(actor)
    const signed = sponsors.map((entry, index) => ({ ...entry, index })).filter((entry) => entry.name)
    const rows = signed
      .map(({ name, deal, index }) => {
        const status = [
          deal.floor !== null ? t('SignedOn', { floor: deal.floor }) : '',
          deal.blockedFloor === floor ? t('Blocked') : deal.boxFloor === floor ? t('BoxSent') : '',
          deal.downgrade ? t('Downgraded', { n: deal.downgrade }) : '',
        ].filter(Boolean)
        return `<fieldset><legend>${esc(name)}</legend><div class="fame-row"><label>${esc(t('Type'))}<input type="text" data-deal="${index}" data-key="type" value="${esc(deal.type)}"></label><label>${esc(t('Reason'))}<input type="text" data-deal="${index}" data-key="reason" value="${esc(deal.reason)}"></label><button type="button" data-do="drop" data-index="${index}"><i class="fa-solid fa-user-slash"></i> ${esc(t('Drop'))}</button></div>${status.length ? `<p class="fame-status">${esc(status.join(' · '))}</p>` : ''}</fieldset>`
      })
      .join('')
    const block = signingBlock(sponsors.map((entry) => ({ name: entry.name, floor: entry.deal.floor })), floor, !!this.draft.replacing)
    const sign = `<fieldset><legend>${esc(t('Sign'))}</legend><p class="hint">${esc(t('SignHint'))}</p><div class="fame-row"><label>${esc(t('Name'))}${this.#input('signName')}</label><label>${esc(t('Type'))}${this.#input('signType')}</label><label>${esc(t('Reason'))}${this.#input('signReason')}</label></div><div class="fame-row"><label class="check"><span><input type="checkbox" name="replacing" ${this.draft.replacing ? 'checked' : ''}> ${esc(t('Replacing'))}</span></label><button type="button" data-do="sign" ${block ? 'disabled' : ''}><i class="fa-solid fa-signature"></i> ${esc(t('SignButton'))}</button></div>${block ? `<p class="fame-status">${esc(t(`Block.${block}`))}</p>` : ''}</fieldset>`
    const options = signed.length ? signed.map((entry) => ({ value: String(entry.index), label: entry.name })) : [{ value: '', label: t('NoSponsor') }]
    const play = `<fieldset><legend>${esc(t('Play'))}</legend><p class="hint">${esc(t('PlayHint'))}</p><div class="fame-row"><label>${esc(t('Sponsor'))}${this.#select('playSponsor', options, options[0].value)}</label><label>${esc(t('Result'))}${this.#result('playResult')}</label><label class="check"><span><input type="checkbox" name="playHigh" ${this.draft.playHigh ? 'checked' : ''}> ${esc(t('Better'))}</span></label><button type="button" data-do="play">${esc(t('Apply'))}</button></div></fieldset>`
    const box = signed.length
      ? `<fieldset><legend>${esc(t('SendBox'))}</legend><p class="hint">${esc(t('SendBoxHint'))}</p><div class="fame-row"><label>${esc(t('Sponsor'))}${this.#select('boxSponsor', options, options[0].value)}</label><label>${esc(game.i18n.localize('CRAWLSPACE.Browser.Filter.Tier'))}${this.#select('boxTier', BOX_TIERS.map((tier) => ({ value: tier, label: tier })), 'Bronze')}</label><button type="button" data-do="box"><i class="fa-solid fa-box"></i> ${esc(t('Send'))}</button></div></fieldset>`
      : ''
    return rows + sign + play + box
  }

  #patron(actor: any) {
    const patron = patronOf(actor)
    const floor = floorOf(actor)
    if (!patron.stage) {
      const banned = patron.bannedFloor === floor
      return `<fieldset><legend>${esc(t('Audition'))}</legend><p class="hint">${esc(t('AuditionHint'))}</p>${banned ? `<p class="fame-status">${esc(t('Banned'))}</p>` : ''}<div class="fame-row"><label>${esc(t('Patron'))}${this.#input('patronName')}</label><label>${esc(t('Attitude'))}${this.#attitude('patronAttitude', 'reluctant')}</label><button type="button" data-do="audition" ${banned ? 'disabled' : ''}>${esc(t('StartAudition'))}</button><button type="button" data-do="signPatron" ${banned ? 'disabled' : ''} data-tooltip="${esc(t('SkipHint'))}">${esc(t('SkipAudition'))}</button></div></fieldset>`
    }
    const skills = actor.items.filter((item: any) => ['skill', 'spell'].includes(item.type)).map((item: any) => item.name).sort((a: string, b: string) => a.localeCompare(b))
    if (patron.stage === 'audition') {
      const left = skills.filter((name: string) => !patron.skills.includes(name))
      return `<fieldset><legend>${esc(t('AuditionFor', { patron: patron.name }))}</legend><p>${esc(t('AuditionStatus', { n: patron.checks + 1, of: AUDITION_CHECKS, attitude: t(`Attitudes.${patron.attitude}`) }))}${patron.forgiving ? ` · ${esc(t('Forgiving'))}` : ''}</p><p class="hint">${esc(t('AuditionCheckHint'))}</p><div class="fame-row"><label>${esc(game.i18n.localize('CRAWLSPACE.Browser.Filter.Skill'))}${this.#select('auditionSkill', left.map((name: string) => ({ value: name, label: name })), left[0] ?? '')}</label><label>${esc(t('Result'))}${this.#result('auditionResult')}</label><button type="button" data-do="auditionCheck">${esc(t('Apply'))}</button><button type="button" data-do="endPatron">${esc(t('CallOff'))}</button></div></fieldset>`
    }
    return `<fieldset><legend>${esc(t('PatronOf', { patron: patron.name }))}</legend><div class="fame-row"><button type="button" data-do="endPatron"><i class="fa-solid fa-handshake-slash"></i> ${esc(t('EndPatron'))}</button><button type="button" data-do="murder"><i class="fa-solid fa-skull"></i> ${esc(t('Murdered'))}</button></div></fieldset>
      <fieldset><legend>${esc(t('PatronQuest'))}</legend><p class="hint">${esc(t('QuestHint'))}</p><div class="fame-row"><label><textarea data-patron-quest rows="3">${esc(patron.quest)}</textarea></label></div><div class="fame-row"><button type="button" data-do="rollQuest" ${patron.quest ? 'disabled' : ''}><i class="fa-solid fa-dice"></i> ${esc(t('RollQuest'))}</button><button type="button" data-do="rollFavor" ${patron.quest ? 'disabled' : ''}><i class="fa-solid fa-dice"></i> ${esc(t('RollFavor'))}</button><button type="button" data-do="questDone" ${patron.quest ? '' : 'disabled'}><i class="fa-solid fa-check"></i> ${esc(t('QuestDone'))}</button></div></fieldset>
      <fieldset><legend>${esc(t('Gig'))}</legend><p class="hint">${esc(t('GigHint'))}</p><div class="fame-row"><label>${esc(game.i18n.localize('CRAWLSPACE.Browser.Filter.Skill'))}${this.#select('gigSkill', skills.map((name: string) => ({ value: name, label: name })), skills[0] ?? '')}</label><label>${esc(t('Result'))}${this.#result('gigResult')}</label><label class="narrow">${esc(t('Modifier'))}${this.#input('gigModifier', 'number', 0)}</label><button type="button" data-do="gig"><i class="fa-solid fa-coins"></i> ${esc(t('Pay'))}</button></div></fieldset>`
  }

  #attitude(name: string, fallback: Attitude) {
    return this.#select(name, ATTITUDES.map((value) => ({ value, label: t(`Attitudes.${value}`) })), fallback)
  }

  #shows() {
    const party = new Set(playedPartiesCrawlers().map((actor: any) => actor.id))
    const roll = (kind: FameTable) => `<button type="button" data-roll="${kind}"><i class="fa-solid fa-dice"></i> ${esc(t(`Table.${kind}`))}</button>`
    const guests = this.crawlers
      .map((actor) => {
        const on = this.draft[`guest.${actor.id}`] ?? party.has(actor.id)
        const { outcome, near } = readResult(String(this.draft[`show.${actor.id}`] ?? 'Hit'))
        return `<div class="fame-row"><label class="check"><span><input type="checkbox" name="guest.${actor.id}" ${on ? 'checked' : ''}> ${esc(actor.name)}</span></label><label>${esc(t('Result'))}${this.#result(`show.${actor.id}`)}</label><label class="narrow">${esc(game.i18n.localize('CRAWLSPACE.Awards.popularity'))}${this.#input(`fame.${actor.id}`, 'number', interviewPopularity(outcome, near))}</label></div>`
      })
      .join('')
    return `<fieldset><legend>${esc(t('Show'))}</legend><div class="fame-row"><label>${esc(t('Name'))}${this.#input('showName')}</label><label>${esc(t('Host'))}${this.#input('showHost')}</label></div><div class="fame-row">${(['quirk', 'greenRoom', 'cruel', 'gift', 'late'] as const).map(roll).join('')}</div></fieldset><fieldset><legend>${esc(t('Guests'))}</legend><p class="hint">${esc(t('GuestsHint'))}</p>${guests}<div class="fame-row"><button type="button" data-do="wrapShow"><i class="fa-solid fa-clapperboard"></i> ${esc(t('WrapShow'))}</button></div></fieldset>`
  }

  _replaceHTML(result: string, content: HTMLElement) {
    content.innerHTML = result
  }

  _onRender(context: any, options: any) {
    super._onRender(context, options)
    const root = this.element as HTMLElement
    const actor = this.actor
    root.querySelectorAll<HTMLElement>('[data-tab]').forEach((button) => button.addEventListener('click', () => ((this.tab = button.dataset.tab as Tab), this.render())))
    root.querySelector<HTMLSelectElement>('[data-crawler]')?.addEventListener('change', (event) => {
      this.actorId = (event.target as HTMLSelectElement).value
      this.draft = {}
      this.render()
    })
    root.querySelectorAll<HTMLInputElement>('[name]').forEach((input) => {
      input.addEventListener('input', () => (this.draft[input.name] = input.type === 'checkbox' ? input.checked : input.value))
      input.addEventListener('change', () => {
        // A new result resets the Popularity beside it; "replaces a Sponsor" changes whether one can sign.
        if (input.name.startsWith('show.')) delete this.draft[input.name.replace('show.', 'fame.')]
        if (input.name.startsWith('show.') || input.name === 'replacing') this.render()
      })
    })
    root.querySelectorAll<HTMLInputElement>('[data-deal]').forEach((input) =>
      input.addEventListener('change', () => {
        const sponsors = sponsorsOf(actor)
        ;(sponsors[Number(input.dataset.deal)].deal as any)[input.dataset.key as string] = input.value
        void saveSponsors(actor, sponsors)
      }),
    )
    root.querySelector<HTMLTextAreaElement>('[data-patron-quest]')?.addEventListener('change', (event) => void actor.update({ 'system.celebrity.patron.quest': (event.target as HTMLTextAreaElement).value }))
    root.querySelectorAll<HTMLElement>('[data-roll]').forEach((button) => button.addEventListener('click', () => void this.#rollShow(button.dataset.roll as FameTable)))
    root.querySelectorAll<HTMLButtonElement>('[data-do]').forEach((button) =>
      button.addEventListener('click', async () => {
        // One click, one result.
        button.disabled = true
        try {
          await this.#act(button.dataset.do as string, actor, Number(button.dataset.index))
        } finally {
          this.render()
        }
      }),
    )
  }

  #field(name: string, fallback = '') {
    const input = (this.element as HTMLElement).querySelector<HTMLInputElement>(`[name="${CSS.escape(name)}"]`)
    return String(input?.value ?? this.draft[name] ?? fallback).trim()
  }

  async #rollShow(kind: FameTable) {
    const { total, text } = await rollFame(kind)
    await ChatMessage.create({ whisper: ChatMessage.getWhisperRecipients('GM'), speaker: { alias: game.i18n.localize('CRAWLSPACE.Combat.SystemAI') }, content: `<div class="crawl-card celebrity-card"><h4 class="card-title"><i class="fa-solid fa-dice"></i> ${esc(t(`Table.${kind}`))}</h4><p><b>${total}</b> · ${esc(text)}</p></div>` })
  }

  async #act(op: string, actor: any, index: number) {
    if (!game.user.isGM) return
    const floor = floorOf(actor)
    const sponsors = sponsorsOf(actor)
    const patron = patronOf(actor)
    const savePatron = (change: Record<string, unknown>) => actor.update({ 'system.celebrity.patron': { ...patron, ...change } })
    const noPatron = { name: '', stage: '', attitude: 'reluctant', checks: 0, skills: [], forgiving: false, quest: '' }
    switch (op) {
      case 'sign': {
        const name = this.#field('signName')
        const slot = sponsors.findIndex((entry) => !entry.name)
        if (!name || slot < 0) return ui.notifications.warn(t('NeedsName'))
        sponsors[slot] = { name, deal: { ...emptyDeal(), type: this.#field('signType'), reason: this.#field('signReason'), floor } }
        await saveSponsors(actor, sponsors)
        this.draft = {}
        return post('fa-star', t('Signed', { sponsor: name }), [t('SignedText', { name: actor.name, sponsor: name })])
      }
      case 'drop':
        return this.#drop(actor, sponsors, index)
      case 'play': {
        const chosen = this.#field('playSponsor')
        const slot = chosen === '' ? -1 : Number(chosen)
        const { outcome, near } = readResult(this.#field('playResult', 'Hit'))
        const { deal, result } = playToSponsors(outcome, near, slot >= 0 ? sponsors[slot].deal : null, floor, !!this.draft.playHigh)
        const sponsor = slot >= 0 ? sponsors[slot].name : ''
        if (result.result === 'dropped') return this.#drop(actor, sponsors, slot)
        if (deal && slot >= 0) {
          sponsors[slot].deal = deal
          await saveSponsors(actor, sponsors)
        }
        if (result.result === 'box') await giveBox(actor, result.tier, sponsor)
        return post('fa-star', t('PlayTitle', { name: actor.name }), [t(`Played.${result.result}`, { name: actor.name, sponsor, tier: result.result === 'box' ? result.tier : '' })])
      }
      case 'box': {
        const sponsor = sponsors[Number(this.#field('boxSponsor'))]?.name ?? ''
        const tier = this.#field('boxTier', 'Bronze')
        await giveBox(actor, tier, sponsor)
        return post('fa-box', t('BoxName', { tier }), [t('Played.box', { name: actor.name, sponsor, tier })])
      }
      case 'audition':
      case 'signPatron': {
        const name = this.#field('patronName')
        if (!name) return ui.notifications.warn(t('NeedsName'))
        await savePatron({ ...noPatron, name, stage: op === 'audition' ? 'audition' : 'signed', attitude: this.#field('patronAttitude', 'reluctant') })
        this.draft = {}
        return op === 'signPatron' ? post('fa-masks-theater', name, [t('PatronAgrees', { name: actor.name, patron: name })]) : undefined
      }
      case 'auditionCheck': {
        const skill = this.#field('auditionSkill')
        const { outcome, near } = readResult(this.#field('auditionResult', 'Hit'))
        const step = auditionStep(patron.attitude, outcome, near, patron.forgiving)
        const checks = patron.checks + 1
        const lines = [t('AuditionResult', { skill, result: resultLabel(near ? 'Near' : outcome), attitude: t(`Attitudes.${step.attitude}`) })]
        let forgiving = patron.forgiving
        if (step.event) {
          const { total, text } = await rollFame(step.event)
          lines.push(text)
          if (step.event === 'benefit' && total === 1) forgiving = true
        }
        const over = step.over || checks >= AUDITION_CHECKS
        const agreed = over && !step.over && patronAgrees(step.attitude)
        if (step.over) lines.push(t('StormsOff', { patron: patron.name }))
        else if (over) lines.push(t(agreed ? 'PatronAgrees' : 'PatronRefuses', { name: actor.name, patron: patron.name }))
        await savePatron(over ? { ...noPatron, ...(agreed ? { name: patron.name, stage: 'signed', attitude: step.attitude } : {}) } : { attitude: step.attitude, checks, forgiving, skills: [...patron.skills, skill].filter(Boolean) })
        delete this.draft.auditionSkill
        return post('fa-masks-theater', t('AuditionFor', { patron: patron.name }), lines)
      }
      case 'endPatron':
        return savePatron(noPatron)
      case 'murder':
        await savePatron({ ...noPatron, bannedFloor: floor })
        return post('fa-skull', patron.name, [t('MurderedText', { name: actor.name, patron: patron.name })])
      case 'rollQuest':
      case 'rollFavor': {
        const { text } = await rollFame(op === 'rollQuest' ? 'quest' : 'favor')
        return savePatron({ quest: text })
      }
      case 'questDone':
        await savePatron({ quest: '' })
        return post('fa-check', t('PatronQuest'), [t('QuestDoneText', { name: actor.name, patron: patron.name }), patron.quest])
      case 'gig': {
        const skill = this.#field('gigSkill')
        const item = actor.items.find((entry: any) => ['skill', 'spell'].includes(entry.type) && entry.name === skill)
        const { outcome, near } = readResult(this.#field('gigResult', 'Hit'))
        const pay = gigEarnings(outcome, Number(item?.system.rank.total) || 0, floor, Number(this.#field('gigModifier', '0')) || 0)
        if (pay.crawler) await actor.update({ 'system.details.gold': (Number(actor.system.details.gold) || 0) + pay.crawler })
        return post('fa-music', t('Gig'), [t('GigText', { name: actor.name, skill, result: resultLabel(near ? 'Near' : outcome), total: pay.total.toLocaleString(), cut: pay.patron.toLocaleString(), patron: patron.name, gold: pay.crawler.toLocaleString() })])
      }
      case 'wrapShow': {
        const lines: string[] = []
        for (const guest of this.crawlers) {
          if (!(this.element as HTMLElement).querySelector<HTMLInputElement>(`[name="guest.${guest.id}"]`)?.checked) continue
          const change = Math.trunc(Number(this.#field(`fame.${guest.id}`, '0')) || 0)
          const result = resultLabel(this.#field(`show.${guest.id}`, 'Hit'))
          if (change) await changePopularity(guest, change)
          lines.push(t('GuestLine', { name: guest.name, result, change: change > 0 ? `+${change}` : String(change) }))
        }
        if (!lines.length) return ui.notifications.warn(t('NoGuests'))
        const title = this.#field('showName') || t('Show')
        const host = this.#field('showHost')
        this.draft = {}
        return post('fa-clapperboard', host ? t('ShowWith', { show: title, host }) : title, lines)
      }
    }
  }

  async #drop(actor: any, sponsors: { name: string; deal: SponsorDeal }[], index: number) {
    const name = sponsors[index]?.name
    if (!name) return
    sponsors[index] = { name: '', deal: emptyDeal() }
    await saveSponsors(actor, sponsors)
    // A dropped crawler can sign a replacement on the same floor.
    this.draft.replacing = true
    return post('fa-user-slash', t('DroppedTitle', { sponsor: name }), [t('Played.dropped', { name: actor.name, sponsor: name })])
  }
}

export function openCelebrity(tab: Tab = 'sponsors', actor?: any) {
  if (!game.user.isGM) return ui.notifications.warn(t('GMOnly'))
  const app = (foundry.applications.instances.get('crawl-celebrity') as CelebrityApp | undefined) ?? new CelebrityApp()
  if (TABS.includes(tab)) app.tab = tab
  if (actor?.id && actor.id !== app.actorId) Object.assign(app, { actorId: actor.id, draft: {} })
  return app.render({ force: true })
}

export const celebrityApi = { open: openCelebrity, roll: rollFame }

export function registerCelebrity() {
  Hooks.on('updateActor', (actor: any) => {
    if (actor.type === 'crawler') foundry.applications.instances.get('crawl-celebrity')?.render()
  })
}
