/**
 * Two-sided trades: two players (or a player and a GM) each put items and gold on the table, and nothing moves until
 * both accept. Started from the CarlRPG toolbar, or the right-click menu of a player's name or of their character in
 * the Actors tab. Handing over one item is a drop on a token instead (actors/item-transfer.ts).
 *
 * One GM's client holds each trade (`sessions`) and is the only one that changes it: players send what they want to
 * do, it checks that against the real characters, and sends the result to everyone with the window open. It makes the
 * swap too, after asking the GMs when the Trading between players setting says so. A trade isn't saved: if a trader or
 * that GM leaves, it is cancelled and nothing changes hands.
 */
import { amountLabel, isGiveable, oneTrade, tradeRule, transfer } from '../actors/item-transfer'
import { cleanOffer, emptyOffer, sameOffer, tradeAmount, type TradeOffer, type TradeSide, type TradeState } from '../rules/trades'
import { hostTool, registerClientTool, registerGmTool, tellUsers } from '../socket'

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api
const t = (key: string, data?: Record<string, unknown>) => (data ? game.i18n.format(`CRAWLSPACE.Trade.${key}`, data) : game.i18n.localize(`CRAWLSPACE.Trade.${key}`))
const esc = (text: unknown) => foundry.utils.escapeHTML(String(text ?? ''))
const TRADERS = ['crawler', 'companion', 'minion', 'npc', 'mob']
/** How long both have to back out once they have both accepted. */
const CLOSING_MS = 2000

const actorOf = async (uuid: string): Promise<any> => {
  const actor: any = uuid ? await fromUuid(uuid).catch(() => null) : null
  return actor?.documentName === 'Actor' ? actor : null
}
const purseOf = (actor: any) => (actor?.type === 'crawler' ? Math.max(0, Math.floor(Number(actor.system.details?.gold) || 0)) : 0)

/* ------------------------------------------------------------------ */
/* The GM's side: holding the trades                                   */
/* ------------------------------------------------------------------ */

type Session = TradeState & { watchers: Set<string>; logId: string; cardId: string; timer?: ReturnType<typeof setTimeout> }
const sessions = new Map<string, Session>()

const traders = (session: Session) => session.sides.map((side) => side.userId)
const audience = (session: Session) => [...new Set([...traders(session), ...session.watchers])]
const stateOf = ({ id, hostId, private: secret, stage, rev, sides }: Session): TradeState => ({ id, hostId, private: secret, stage, rev, sides })
const show = (session: Session) => tellUsers(audience(session), 'tradeState', stateOf(session))
const say = (users: string[], key: string, data: Record<string, unknown> = {}, warn = false) => tellUsers(users, 'tradeSay', key, data, warn)
const newSide = (userId: string, actor?: any): TradeSide => ({ userId, actorUuid: actor?.uuid ?? '', name: actor?.name ?? '', img: actor?.img ?? '', items: [], gold: 0, maxGold: 0, accepted: false })

/** May this user trade as this character? */
const mayTradeAs = (user: any, actor: any) => !!actor && TRADERS.includes(actor.type) && actor.testUserPermission(user, 'OWNER')

/** What a side can offer now. Gold only goes from one crawler to another: nobody else has a purse. */
async function stockOf(session: Session, index: number) {
  const [actor, other] = await Promise.all([actorOf(session.sides[index].actorUuid), actorOf(session.sides[1 - index].actorUuid)])
  const items = (actor?.items.contents ?? []).filter(isGiveable).map((item: any) => ({ id: item.id, name: item.name, img: item.img, quantity: item.system.quantity }))
  return { items, gold: other?.type === 'crawler' ? purseOf(actor) : 0 }
}

async function setOffer(session: Session, index: number, asked: any) {
  const stock = await stockOf(session, index)
  Object.assign(session.sides[index], cleanOffer(asked, stock), { maxGold: stock.gold })
}

/** Back to choosing: nobody has accepted, and a card waiting for the GMs is put away. */
function reopen(session: Session, answer: CardAnswer = 'CalledOff') {
  clearTimeout(session.timer)
  session.stage = 'open'
  for (const side of session.sides) side.accepted = false
  void closeCard(session, answer)
}

async function askTrade(userId: string, toUserId: string, actorUuid: string, secret: unknown) {
  const [from, to] = [game.users.get(userId), game.users.get(toUserId)]
  const actor = await actorOf(actorUuid)
  if (!from || !to?.active || from === to || !mayTradeAs(from, actor)) return
  if ([...sessions.values()].some((session) => traders(session).includes(userId) && traders(session).includes(toUserId))) return say([userId], 'Busy', {}, true)
  const session: Session = { id: foundry.utils.randomID(), hostId: game.user.id, private: !!secret, stage: 'asked', rev: 0, sides: [newSide(userId, actor), newSide(toUserId)], watchers: new Set(), logId: '', cardId: '' }
  sessions.set(session.id, session)
  tellUsers([userId], 'tradeWaiting', { id: session.id, hostId: session.hostId, name: to.name })
  tellUsers([toUserId], 'tradeAsked', { id: session.id, hostId: session.hostId, userId, user: from.name, actor: actor.name, actorUuid, secret: session.private })
}

/** The asked player's answer: the character they trade as, or '' for no. */
async function answerTrade(userId: string, id: string, actorUuid: string) {
  const session = sessions.get(id)
  if (!session || session.stage !== 'asked' || session.sides[1].userId !== userId) return actorUuid ? say([userId], 'Over', {}, true) : undefined
  const user = game.users.get(userId)
  const actor = await actorOf(actorUuid)
  const same = !!actor && actor.uuid === session.sides[0].actorUuid
  if (!user || same || !mayTradeAs(user, actor)) {
    sessions.delete(id)
    tellUsers([session.sides[0].userId], 'tradeDialogClosed', id)
    if (same) return say(traders(session), 'SameCharacter', {}, true)
    return say([session.sides[0].userId], 'Declined', { name: user?.name ?? '' }, true)
  }
  session.sides[1] = newSide(userId, actor)
  session.stage = 'open'
  await setOffer(session, 0, {})
  await setOffer(session, 1, {})
  tellUsers([session.sides[0].userId], 'tradeDialogClosed', id)
  show(session)
  await startLog(session)
}

async function offerTrade(userId: string, id: string, asked: any) {
  const session = sessions.get(id)
  const index = session ? traders(session).indexOf(userId) : -1
  if (!session || index < 0 || session.stage === 'asked') return
  const { items, gold } = session.sides[index]
  await setOffer(session, index, asked)
  if (!sameOffer({ items, gold }, session.sides[index])) {
    session.rev += 1
    reopen(session)
  }
  show(session)
}

async function acceptTrade(userId: string, id: string, accepted: unknown, rev: unknown) {
  const session = sessions.get(id)
  const index = session ? traders(session).indexOf(userId) : -1
  if (!session || index < 0 || session.stage === 'asked') return
  if (!accepted) {
    const side = session.sides[1 - index].accepted
    reopen(session)
    session.sides[1 - index].accepted = side
    return show(session)
  }
  // The other side changed it as this was sent, or there is nothing to trade: they see it as it is now.
  if (session.stage !== 'open' || rev !== session.rev || session.sides.every(emptyOffer)) return show(session)
  session.sides[index].accepted = true
  if (session.sides.every((side) => side.accepted)) {
    session.stage = 'closing'
    session.timer = setTimeout(() => void settle(session).catch((error: any) => ui.notifications.error(error.message)), CLOSING_MS)
  }
  show(session)
}

/** Both accepted: to the GMs for approval, or straight to the swap. A trade with a GM needs no other. */
async function settle(session: Session) {
  if (!sessions.has(session.id) || session.stage !== 'closing') return
  if (tradeRule() !== 'ask' || traders(session).some((id) => game.users.get(id)?.isGM)) return finish(session)
  session.stage = 'gm'
  show(session)
  const message = await ChatMessage.create({
    content: cardContent(session),
    speaker: { alias: t('Title') },
    whisper: game.users.filter((user: any) => user.isGM).map((user: any) => user.id),
    flags: { crawlspace: { kind: 'tradeSwap', tradeId: session.id, hostId: session.hostId } },
  })
  session.cardId = message.id
  // They backed out while the card was being made.
  if ((session.stage as string) !== 'gm' || !sessions.has(session.id)) await closeCard(session, 'CalledOff')
}

/** A GM's answer to the card. */
async function judgeTrade(userId: string, id: string, approve: unknown, messageId: string) {
  if (!game.users.get(userId)?.isGM) return
  const session = sessions.get(id)
  if (!session || session.stage !== 'gm') {
    const message = game.messages.get(messageId)
    if (message && !message.flags?.crawlspace?.answered) await answerCard(message, t('Over'), false)
    return
  }
  if (approve) return finish(session)
  reopen(session, 'Declined')
  show(session)
  say(traders(session), 'GMDeclined', {}, true)
}

/** Make the swap. Both offers are checked against the characters once more; if anything is short, back to choosing. */
async function finish(session: Session) {
  await oneTrade(async () => {
    if (!sessions.has(session.id)) return
    const before = session.sides.map(({ items, gold }) => ({ items, gold }))
    await setOffer(session, 0, before[0])
    await setOffer(session, 1, before[1])
    if (!before.every((offer, index) => sameOffer(offer, session.sides[index]))) {
      session.rev += 1
      reopen(session)
      show(session)
      return say(traders(session), 'Changed', {}, true)
    }
    sessions.delete(session.id)
    const actors = await Promise.all(session.sides.map((side) => actorOf(side.actorUuid)))
    let good = true
    try {
      const gold = session.sides[1].gold - session.sides[0].gold
      // Found before anything moves: what one side hands over may join a stack the other is giving.
      const moves = session.sides.flatMap((side, index) => side.items.map((line) => ({ item: actors[index].items.get(line.id), to: actors[1 - index], quantity: line.quantity })))
      for (const { item, to, quantity } of moves) await transfer(item, to, false, quantity)
      if (gold) {
        await actors[0].update({ 'system.details.gold': Math.max(0, purseOf(actors[0]) + gold) })
        await actors[1].update({ 'system.details.gold': Math.max(0, purseOf(actors[1]) - gold) })
      }
    } catch (error) {
      good = false
      console.error('CrawlSpace | trade', error)
    }
    await closeCard(session, 'Approved')
    tellUsers(audience(session), 'tradeOver', session.id)
    say(traders(session), good ? 'Done' : 'Failed', {}, !good)
    if (good) await endLog(session, true)
  })
}

/** The trade ends without a deal. */
async function cancelTrade(session: Session, key: string, name = '') {
  clearTimeout(session.timer)
  sessions.delete(session.id)
  const asked = session.stage === 'asked'
  tellUsers(audience(session), asked ? 'tradeDialogClosed' : 'tradeOver', session.id)
  return { asked, tell: (users: string[]) => say(users, key, { name }, true) }
}

async function leaveTrade(userId: string, id: string) {
  const session = sessions.get(id)
  if (!session) return
  if (!traders(session).includes(userId)) return void session.watchers.delete(userId)
  const name = game.users.get(userId)?.name ?? ''
  const { asked, tell } = await cancelTrade(session, session.stage === 'asked' ? 'Withdrawn' : 'Closed', name)
  tell(audience(session).filter((entry) => entry !== userId))
  if (!asked) await Promise.all([closeCard(session, 'CalledOff'), endLog(session, false)])
}

function watch(userId: string, id: string) {
  const session = sessions.get(id)
  const user = game.users.get(userId)
  if (!session || session.stage === 'asked' || !user) return say([userId], 'Over', {}, true)
  if (session.private && !user.isGM && !traders(session).includes(userId)) return
  if (!traders(session).includes(userId)) session.watchers.add(userId)
  tellUsers([userId], 'tradeState', stateOf(session))
}

/* The chat messages: one that tells the table about the trade, and the GMs' card. */

const offerLines = (side: TradeOffer) => [...side.items.map((line) => ({ img: line.img, text: amountLabel(line.name, line.quantity) })), ...(side.gold ? [{ img: '', text: t('GoldAmount', { gold: side.gold.toLocaleString() }) }] : [])]
const offerHtml = (session: Session) =>
  session.sides
    .map((side) => {
      const lines = offerLines(side).map(({ img, text }) => `<li>${img ? `<img src="${esc(img)}" alt="">` : '<i class="fa-solid fa-coins"></i>'} ${esc(text)}</li>`)
      return `<p class="trade-gives">${esc(t('Gives', { name: side.name }))}</p><ul class="craft-card-list">${lines.join('') || `<li>${esc(t('GivesNothing'))}</li>`}</ul>`
    })
    .join('')
const card = (body: string) => `<div class="crawl-card craft-card trade-card">${body}</div>`

function logContent(session: Session, key: string, body = '') {
  const [a, b] = session.sides.map((side) => side.name)
  return card(`<p><i class="fa-solid fa-handshake"></i> ${esc(t(key, { a, b }))}</p>${body}`)
}

async function startLog(session: Session) {
  const near = game.users.filter((user: any) => user.isGM || traders(session).includes(user.id)).map((user: any) => user.id)
  const message = await ChatMessage.create({
    content: logContent(session, 'LogStarted', `<div class="card-buttons"><button type="button" data-crawl-action="trade-watch"><i class="fa-solid fa-eye"></i> ${esc(t('Watch'))}</button></div>`),
    speaker: { alias: t('Title') },
    whisper: session.private ? near : [],
    flags: { crawlspace: { kind: 'tradeLog', tradeId: session.id, hostId: session.hostId, names: session.sides.map((side) => side.name) } },
  })
  session.logId = message.id
}

const endLog = (session: Session, done: boolean) =>
  game.messages.get(session.logId)?.update({ content: done ? logContent(session, 'LogDone', offerHtml(session)) : logContent(session, 'LogCancelled'), 'flags.crawlspace.ended': true })

const giveText = (key: string) => game.i18n.localize(`CRAWLSPACE.Give.${key}`)
const cardContent = (session: Session) =>
  card(`<h4 class="card-title"><i class="fa-solid fa-handshake"></i> ${esc(t('RequestTitle'))}</h4><div class="trade-offers">${offerHtml(session)}</div>
    <div class="card-buttons"><button type="button" data-crawl-action="trade-approve"><i class="fa-solid fa-check"></i> ${esc(giveText('Approve'))}</button><button type="button" data-crawl-action="trade-decline"><i class="fa-solid fa-xmark"></i> ${esc(giveText('Decline'))}</button></div>`)

/** Swap a card's buttons for its answer. */
function answerCard(message: any, answer: string, good: boolean) {
  const body = new DOMParser().parseFromString(message.content, 'text/html').body
  const line = document.createElement('p')
  line.className = `craft-answer craft-answer-${good ? 'approved' : 'declined'}`
  line.textContent = answer
  body.querySelector('.card-buttons')?.replaceWith(line)
  return message.update({ content: body.innerHTML, 'flags.crawlspace.answered': good ? 'approved' : 'declined' })
}

/** CalledOff: the players changed it, backed out or left before the GMs answered. */
type CardAnswer = 'Approved' | 'Declined' | 'CalledOff'
async function closeCard(session: Session, answer: CardAnswer) {
  const message = game.messages.get(session.cardId)
  session.cardId = ''
  if (message && !message.flags?.crawlspace?.answered) await answerCard(message, answer === 'CalledOff' ? t('CalledOff') : giveText(answer), answer === 'Approved')
}

/** The GMs' card's buttons (chat/cards.ts). The GM holding the trade may be another one. */
export async function answerSwap(message: any, approve: boolean) {
  const flags = message.flags?.crawlspace
  if (!game.user.isGM || flags?.answered) return
  if (!game.users.get(flags.hostId)?.active) return answerCard(message, t('Over'), false)
  await hostTool(flags.hostId, 'tradeJudge', flags.tradeId, approve, message.id)
}

/** The Watch button on the table's message. */
export async function watchTrade(message: any) {
  const flags = message.flags?.crawlspace
  if (!game.users.get(flags?.hostId)?.active) return ui.notifications.warn(t('Over'))
  await hostTool(flags.hostId, 'tradeWatch', flags.tradeId)
}

/* ------------------------------------------------------------------ */
/* The players' side: asking, answering and the window                 */
/* ------------------------------------------------------------------ */

/** The characters this user could trade as: theirs first, then the tokens they have selected. */
function myCharacters() {
  const picked = (canvas?.tokens?.controlled ?? []).map((token: any) => token.actor)
  const owned = game.actors.filter((actor: any) => actor.isOwner && (!game.user.isGM || actor.type !== 'mob')).sort((a: any, b: any) => a.name.localeCompare(b.name, game.i18n.lang))
  const crawlersFirst = [...owned.filter((actor: any) => actor.type === 'crawler'), ...owned.filter((actor: any) => actor.type !== 'crawler')]
  const list = [...(game.user.isGM ? picked : []), game.user.character, ...picked, ...crawlersFirst].filter((actor: any) => mayTradeAs(game.user, actor))
  return [...new Map(list.map((actor: any) => [actor.uuid, actor])).values()] as any[]
}
const options = (list: { value: string; label: string }[], chosen = '') => list.map(({ value, label }) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label)}</option>`).join('')
const field = (label: string, input: string, hint = '') => `<div class="form-group"><label>${esc(label)}</label><div class="form-fields">${input}</div>${hint ? `<p class="hint">${esc(hint)}</p>` : ''}</div>`
const characterField = (list: any[]) => field(t('As'), `<select name="actor">${options(list.map((actor) => ({ value: actor.uuid, label: actor.name })))}</select>`)

/** Ask another player to trade: who with, as whom, and whether the table hears of it. */
export async function requestTrade(userId = '') {
  const users = game.users.filter((user: any) => user.active && user.id !== game.user.id)
  if (!users.length) return ui.notifications.warn(t('NoOne'))
  const list = myCharacters()
  if (!list.length) return ui.notifications.warn(t('NoCharacter'))
  if (!game.users.activeGM) return ui.notifications.warn(game.i18n.localize('CRAWLSPACE.Warn.NeedGM'))
  const names = users.map((user: any) => ({ value: user.id, label: user.character ? `${user.name} (${user.character.name})` : user.name }))
  const form = await DialogV2.prompt({
    window: { title: t('Title'), icon: 'fa-solid fa-handshake' },
    classes: ['crawlspace', 'crawl-trade-ask'],
    position: { width: 420 },
    rejectClose: false,
    content: `${field(t('User'), `<select name="user">${options(names, userId)}</select>`)}${characterField(list)}${field(t('Private'), '<input type="checkbox" name="secret">', t('PrivateHint'))}`,
    ok: { label: t('Send'), icon: 'fa-solid fa-paper-plane', callback: (_event: Event, button: any) => ({ user: button.form.elements.user.value, actor: button.form.elements.actor.value, secret: button.form.elements.secret.checked }) },
  })
  if (!form || !game.users.activeGM) return
  await hostTool(game.users.activeGM.id, 'tradeAsk', form.user, form.actor, form.secret)
}

/** Dialogs the GM's client closed, so their closing isn't an answer. The word can come before the dialog has opened. */
const settled = new Set<string>()
const closeSettled = (id: string) => (_event: Event, dialog: any) => void (settled.has(id) && dialog.close())
const dialogId = (id: string) => `crawl-trade-ask-${id}`

async function tradeWaiting({ id, hostId, name }: { id: string; hostId: string; name: string }) {
  await DialogV2.wait({
    id: dialogId(id),
    window: { title: t('Title'), icon: 'fa-solid fa-handshake' },
    classes: ['crawlspace'],
    rejectClose: false,
    render: closeSettled(id),
    content: `<p>${esc(t('Waiting', { name }))}</p>`,
    buttons: [{ action: 'cancel', label: t('CancelRequest'), icon: 'fa-solid fa-xmark' }],
  })
  if (!settled.delete(id)) await hostTool(hostId, 'tradeLeave', id)
}

const muted = new Set<string>()

async function tradeAsked(ask: { id: string; hostId: string; userId: string; user: string; actor: string; actorUuid: string; secret: boolean }) {
  const answer = (actorUuid = '') => hostTool(ask.hostId, 'tradeAnswer', ask.id, actorUuid)
  if (muted.has(ask.userId)) return answer()
  const list = myCharacters().filter((actor) => actor.uuid !== ask.actorUuid)
  if (!list.length) {
    ui.notifications.warn(t('NoCharacter'))
    return answer()
  }
  const chosen = await DialogV2.wait({
    id: dialogId(ask.id),
    window: { title: t('AskedTitle'), icon: 'fa-solid fa-handshake' },
    classes: ['crawlspace', 'crawl-trade-ask'],
    position: { width: 440 },
    rejectClose: false,
    render: closeSettled(ask.id),
    content: `<p>${esc(t(ask.secret ? 'AskedPrivate' : 'AskedText', { actor: ask.actor, user: ask.user }))}</p>${characterField(list)}`,
    buttons: [
      { action: 'accept', label: t('Accept'), icon: 'fa-solid fa-check', default: true, callback: (_event: Event, button: any) => button.form.elements.actor.value },
      { action: 'decline', label: t('Decline'), icon: 'fa-solid fa-xmark', callback: () => '' },
      { action: 'mute', label: t('Mute'), icon: 'fa-solid fa-bell-slash', callback: () => 'mute' },
    ],
  })
  if (settled.delete(ask.id)) return
  if (chosen === 'mute') muted.add(ask.userId)
  await answer(chosen && chosen !== 'mute' ? chosen : '')
}

function closeDialog(id: string) {
  settled.add(id)
  void foundry.applications.instances.get(dialogId(id))?.close()
}

const appId = (id: string) => `crawl-trade-${id}`

export class TradeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS: any = {
    classes: ['crawlspace', 'crawl-trade'],
    position: { width: 600, height: 'auto' },
    window: { icon: 'fa-solid fa-handshake', resizable: true },
    actions: { accept: TradeApp.#onAccept, remove: TradeApp.#onRemove },
  }

  static PARTS = { main: { template: 'systems/crawlspace/templates/apps/trade.hbs', scrollable: ['.trade-side.mine .trade-items', '.trade-side.theirs .trade-items'] } }

  state: TradeState
  /** The trade ended on the GM's side: closing the window says nothing more. */
  over = false

  constructor(state: TradeState) {
    super({ id: appId(state.id) })
    this.state = state
  }

  get title() {
    return `${t('Title')}: ${this.state.sides.map((side: TradeSide) => side.name).join(' / ')}`
  }

  /** This user's place in the trade; -1 when watching. */
  get place() {
    return this.state.sides.findIndex((side: TradeSide) => side.userId === game.user.id)
  }

  async _prepareContext() {
    const { state, place } = this
    const first = Math.max(0, place)
    const sides = await Promise.all(
      [first, 1 - first].map(async (index) => {
        const side = state.sides[index]
        const actor = await actorOf(side.actorUuid)
        const mine = index === place
        const items = await Promise.all(
          side.items.map(async (line) => {
            const text = await foundry.applications.ux.TextEditor.implementation.enrichHTML(String(actor?.items.get(line.id)?.system.description ?? ''), { secrets: false })
            return { ...line, stack: line.max > 1, tooltip: `<strong>${esc(line.name)}</strong>${text}` }
          }),
        )
        return { ...side, items, mine, user: game.users.get(side.userId)?.name ?? '', max: side.maxGold.toLocaleString(), goldText: side.gold.toLocaleString(), showGold: mine ? side.maxGold > 0 : side.gold > 0 }
      }),
    )
    const key = state.stage === 'closing' ? 'Closing' : state.stage === 'gm' ? 'WaitingGM' : place < 0 ? 'Watching' : ''
    return { sides, watching: place < 0, status: key && t(key), accepted: place >= 0 && state.sides[place].accepted, empty: state.sides.every(emptyOffer) }
  }

  /** A field being typed in when the other side changes something keeps what was typed. */
  async take(state: TradeState) {
    this.state = state
    const active = document.activeElement as HTMLInputElement | null
    const typed = active?.name && this.element?.contains(active) && active.type === 'number' ? { name: active.name, value: active.value } : null
    await this.render()
    const input: HTMLInputElement | null = typed && this.element?.querySelector(`input[name="${typed.name}"]`)
    if (input) {
      input.focus()
      input.value = typed!.value
    }
  }

  _onFirstRender(context: any, options: any) {
    super._onFirstRender?.(context, options)
    this.element.addEventListener('dragover', (event: DragEvent) => event.preventDefault())
    this.element.addEventListener('drop', (event: DragEvent) => void this.#onDrop(event))
    this.element.addEventListener('change', (event: Event) => this.#onChange(event.target as HTMLInputElement))
  }

  #send(change: (offer: TradeOffer) => void) {
    if (this.place < 0) return
    const { items, gold } = this.state.sides[this.place]
    const offer = { items: items.map((line) => ({ ...line })), gold }
    change(offer)
    return hostTool(this.state.hostId, 'tradeOffer', this.state.id, { items: offer.items.map(({ id, quantity }) => ({ id, quantity })), gold: offer.gold })
  }

  async #onDrop(event: DragEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (this.place < 0) return
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event)
    if (data?.type !== 'Item' || !data.uuid) return
    const item: any = await fromUuid(data.uuid).catch(() => null)
    const side = this.state.sides[this.place]
    if (!item || item.parent?.uuid !== side.actorUuid) return ui.notifications.warn(t('NotYours', { name: side.name }))
    if (!isGiveable(item)) return ui.notifications.warn(t('NotGoods', { item: item.name }))
    // One at a time, like picking them up; dropping it again adds another.
    await this.#send((offer) => {
      const line = offer.items.find((entry) => entry.id === item.id)
      if (line) line.quantity = Math.min(tradeAmount(item.system.quantity), line.quantity + 1)
      else offer.items.push({ id: item.id, name: item.name, img: item.img, quantity: 1, max: tradeAmount(item.system.quantity) })
    })
  }

  #onChange(input: HTMLInputElement) {
    const value = Math.floor(Number(input.value) || 0)
    if (input.name === 'gold') return void this.#send((offer) => void (offer.gold = Math.max(0, value)))
    const id = input.closest<HTMLElement>('[data-item-id]')?.dataset.itemId
    if (!id) return
    void this.#send((offer) => {
      if (value < 1) offer.items = offer.items.filter((line) => line.id !== id)
      else for (const line of offer.items) if (line.id === id) line.quantity = value
    })
  }

  static async #onRemove(this: TradeApp, _event: Event, target: HTMLElement) {
    const id = target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId
    await this.#send((offer) => void (offer.items = offer.items.filter((line) => line.id !== id)))
  }

  static async #onAccept(this: TradeApp) {
    if (this.place < 0) return
    await hostTool(this.state.hostId, 'tradeAccept', this.state.id, !this.state.sides[this.place].accepted, this.state.rev)
  }

  _onClose(options: any) {
    super._onClose(options)
    windows.delete(this.state.id)
    if (!this.over && game.users.get(this.state.hostId)?.active) void hostTool(this.state.hostId, 'tradeLeave', this.state.id)
  }
}

/** The open trade windows, from before they are drawn: a change or the trade's end can arrive while one is opening. */
const windows = new Map<string, TradeApp>()

/** The trade as it stands now: its window opens, or shows the change. */
async function tradeState(state: TradeState) {
  const open = windows.get(state.id)
  if (open) return open.take(state)
  closeDialog(state.id)
  const app = new TradeApp(state)
  windows.set(state.id, app)
  await app.render({ force: true })
  if (app.place < 0 || app.over) return
  // The character's inventory goes beside it, to drag from.
  const sheet = (await actorOf(state.sides[app.place].actorUuid))?.sheet
  if (!sheet) return
  await sheet.render({ force: true, tab: 'inventory' })
  const room = window.innerWidth - (ui.sidebar?.element?.offsetWidth ?? 0)
  const width = Number(sheet.position?.width) || 700
  const left = Math.max(10, Math.floor((room - width - 610) / 2))
  sheet.setPosition({ left })
  app.setPosition({ left: Math.max(10, Math.min(room - 610, left + width + 10)), top: Math.max(20, Number(sheet.position?.top) || 60) })
  app.bringToFront()
}

function tradeOver(id: string) {
  const app = windows.get(id)
  if (!app) return
  app.over = true
  void app.close()
}

export function registerTrades() {
  registerGmTool('tradeAsk', askTrade)
  registerGmTool('tradeAnswer', answerTrade)
  registerGmTool('tradeOffer', offerTrade)
  registerGmTool('tradeAccept', acceptTrade)
  registerGmTool('tradeLeave', leaveTrade)
  registerGmTool('tradeWatch', watch)
  registerGmTool('tradeJudge', judgeTrade)
  registerClientTool('tradeWaiting', tradeWaiting)
  registerClientTool('tradeAsked', tradeAsked)
  registerClientTool('tradeDialogClosed', closeDialog)
  registerClientTool('tradeState', tradeState)
  registerClientTool('tradeOver', tradeOver)
  registerClientTool('tradeSay', (key: string, data: Record<string, unknown>, warn: boolean) => ui.notifications[warn ? 'warn' : 'info'](t(key, data)))

  const entry = (userOf: (li: HTMLElement) => any) => ({
    label: 'CRAWLSPACE.Trade.Title',
    icon: 'fa-solid fa-handshake',
    visible: (li: HTMLElement) => {
      const user = userOf(li)
      return !!user?.active && user.id !== game.user.id
    },
    onClick: (_event: Event, li: HTMLElement) => requestTrade(userOf(li).id),
  })
  Hooks.on('getUserContextOptions', (_app: any, list: any[]) => void list.push(entry((li) => game.users.get(li.closest<HTMLElement>('[data-user-id]')?.dataset.userId))))
  Hooks.on('getActorContextOptions', (_app: any, list: any[]) => {
    const player = (li: HTMLElement) => {
      const actor = game.actors.get(li.closest<HTMLElement>('[data-entry-id]')?.dataset.entryId)
      return actor && game.users.find((user: any) => user.active && !user.isGM && user.id !== game.user.id && (user.character ? user.character.id === actor.id : actor.testUserPermission(user, 'OWNER')))
    }
    list.push(entry(player))
  })

  Hooks.on('userConnected', (user: any, connected: boolean) => {
    if (connected) return
    for (const session of [...sessions.values()]) {
      session.watchers.delete(user.id)
      if (!traders(session).includes(user.id)) continue
      void cancelTrade(session, 'Left', user.name).then(({ asked, tell }) => {
        tell(audience(session).filter((id) => id !== user.id))
        if (!asked) return Promise.all([closeCard(session, 'CalledOff'), endLog(session, false)])
      })
    }
    // The GM holding this trade is gone, and the trade with them.
    let lost = false
    for (const { state } of [...windows.values()]) {
      if (state.hostId !== user.id) continue
      tradeOver(state.id)
      lost = true
    }
    if (lost) ui.notifications.warn(t('HostLeft'))
  })

  // Trades that were open when their GM's client closed or reloaded: their messages stop offering to watch or approve.
  Hooks.once('ready', async () => {
    if (!game.user.isActiveGM) return
    for (const message of game.messages.contents) {
      const flags = message.flags?.crawlspace
      if (!['tradeLog', 'tradeSwap'].includes(flags?.kind) || flags.ended || flags.answered) continue
      if (flags.hostId !== game.user.id && game.users.get(flags.hostId)?.active) continue
      if (flags.kind === 'tradeSwap') await answerCard(message, t('Over'), false)
      else await message.update({ content: card(`<p><i class="fa-solid fa-handshake"></i> ${esc(t('LogCancelled', { a: flags.names?.[0], b: flags.names?.[1] }))}</p>`), 'flags.crawlspace.ended': true })
    }
  })
}
