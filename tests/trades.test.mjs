import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanOffer, emptyOffer, isTrade, sameOffer, tradeAmount } from '../src/rules/trades.ts'

test('what counts as a trade', () => {
  assert.equal(isTrade('crawler', 'crawler', false), true)
  assert.equal(isTrade('crawler', 'npc', false), true)
  assert.equal(isTrade('companion', 'crawler', false), true)
  // Owning both crawlers doesn't skip the GM.
  assert.equal(isTrade('crawler', 'crawler', true), true)
  // Their own pet, a chest, or an item from no one's inventory.
  assert.equal(isTrade('crawler', 'companion', true), false)
  assert.equal(isTrade('crawler', 'lootChest', false), false)
  assert.equal(isTrade(undefined, 'crawler', false), false)
})

test('how many go', () => {
  assert.equal(tradeAmount(5), 5)
  assert.equal(tradeAmount(5, 2), 2)
  assert.equal(tradeAmount(5, '3'), 3)
  assert.equal(tradeAmount(5, 9), 5)
  assert.equal(tradeAmount(5, -4), 1)
  assert.equal(tradeAmount(5, 2.9), 2)
  assert.equal(tradeAmount(5, 'x'), 5)
  assert.equal(tradeAmount(undefined, 3), 1)
})

const stock = { items: [{ id: 'a', name: 'Potion', img: 'p.png', quantity: 5 }, { id: 'b', name: 'Sword', img: 's.png', quantity: undefined }], gold: 100 }

test("an offer never holds more than its owner has", () => {
  const offer = cleanOffer({ items: [{ id: 'a', quantity: 9, name: 'Faked' }, { id: 'a', quantity: 1 }, { id: 'b', quantity: 3 }, { id: 'gone', quantity: 1 }], gold: 250.7 }, stock)
  assert.deepEqual(offer.items, [{ id: 'a', name: 'Potion', img: 'p.png', quantity: 5, max: 5 }, { id: 'b', name: 'Sword', img: 's.png', quantity: 1, max: 1 }])
  assert.equal(offer.gold, 100)
  assert.equal(cleanOffer({ gold: 12.9 }, stock).gold, 12)
  assert.equal(cleanOffer({ gold: -5 }, stock).gold, 0)
  assert.equal(emptyOffer(cleanOffer(undefined, stock)), true)
})

test('the same offer, in any order', () => {
  const one = cleanOffer({ items: [{ id: 'a', quantity: 2 }, { id: 'b' }], gold: 5 }, stock)
  assert.equal(sameOffer(one, { ...one, items: [...one.items].reverse() }), true)
  assert.equal(sameOffer(one, cleanOffer({ items: [{ id: 'a', quantity: 3 }, { id: 'b' }], gold: 5 }, stock)), false)
  assert.equal(sameOffer(one, { ...one, gold: 6 }), false)
  assert.equal(sameOffer(one, { ...one, items: one.items.slice(1) }), false)
})
