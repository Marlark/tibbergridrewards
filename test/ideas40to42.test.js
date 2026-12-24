'use strict';

// Idea #40 (advice), #41 (the net as a range) and #42 (the reward has fallen).

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const { costOf, adviceFor, adviceText } = require('../lib/advice');
const { addToMonth, estimate } = require('../lib/profit');
const { checkDrop } = require('../lib/rewardDrop');
const { shiftDay } = require('../lib/periods');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };
const GridRewardDevice = require('../drivers/grid-reward/device');

const battery = (over = {}) => ({
  id: 'b1', kind: 'battery', priceCost: 1, wearCost: 2, demandCost: 0, lossCost: 0.4, lossBase: 4, ...over,
});

const monthOf = (net, parts, count = 6, key = 'b1') => {
  let store = {};
  for (let i = 0; i < count; i += 1) store = addToMonth(store, '2026-12', key, net, parts);
  return store['2026-12'][key];
};

test('#41: a battery varies by wear and loss, a car only when its energy is estimated', () => {
  const b = costOf(battery());
  assert.deepStrictEqual([b.downWear, b.upWear, b.downLoss, b.upLoss], [1, 1, 0.2, 0.2]);
  assert.strictEqual(costOf(battery({ lossCost: 0 })).upLoss, 0, 'no loss counted cannot be less');
  const car = costOf({ kind: 'vehicle', priceCost: 10, demandCost: 0 });
  assert.deepStrictEqual([car.downCar, car.upCar], [1, 5]);
  assert.strictEqual(costOf({ kind: 'vehicle', priceCost: 10, energyMeasured: true }).upCar, 0);
});

test('#41: the month keeps the sums, the home for every part and a device for its own', () => {
  const parts = [battery(), battery({ id: 'b2' })];
  assert.strictEqual(monthOf(1, parts, 2, 'home').cost.wear, 8);
  assert.strictEqual(monthOf(1, parts, 2, 'home').cost.n, 2, 'sessions, not parts');
  assert.strictEqual(monthOf(1, parts, 2).cost.wear, 4);
  assert.strictEqual(monthOf(1, [], 2).cost, undefined);
});

test('#40: plus, minus with its cause, unsure with what decides, and too little', () => {
  assert.strictEqual(adviceFor(monthOf(5, [battery()])).code, 'plus');
  const minus = adviceFor(monthOf(-5, [battery()]));
  assert.deepStrictEqual([minus.code, minus.cause, minus.low, minus.high], ['minus', 'wear', -37.2, -22.8]);
  const unsure = adviceFor(monthOf(0.5, [battery()]));
  assert.deepStrictEqual([unsure.code, unsure.cause, unsure.low, unsure.high], ['unsure', 'wear', -4.2, 10.2]);
  assert.strictEqual(adviceFor(monthOf(5, [battery()], 4)).code, 'little');
  const old = adviceFor({ net: -3, sessions: 20 });
  assert.deepStrictEqual([old.code, old.low, old.counted], ['waiting', null, 0]);
  assert.strictEqual(adviceFor(undefined), null);
});

test('#40: the sentences, also when only some sessions are behind them', () => {
  const homey = makeHomey();
  const entry = monthOf(5, [battery()]);
  const text = adviceText(homey, 'Battery', adviceFor({ ...entry, sessions: 7 }), 'kr');
  assert.strictEqual(text, 'Battery: net 30.00 kr, probably between 21.60 and 38.40 kr. It pays off. Keep it as it is. Based on 6 of 7 sessions.');
  // Mostly sessions from before the update: no range and no verdict.
  const few = adviceFor({ ...entry, sessions: 45 });
  assert.deepStrictEqual([few.code, few.low, few.high], ['waiting', null, null]);
  const flat = adviceFor(monthOf(5, [{ id: 'c1', kind: 'vehicle', priceCost: 0 }], 6, 'c1'));
  assert.strictEqual(adviceText(homey, 'Car', flat, 'kr'), 'Car: net 30.00 kr. It pays off. Keep it as it is.');
});

test('#41: the estimate says what the charged energy cost, also with the loss set to 0', () => {
  const at = Date.parse('2026-12-01T00:00:00Z');
  const prices = Array.from({ length: 24 }, (_, h) => ({ startsAt: new Date(at + h * 3600000).toISOString(), energy: 1 }));
  const r = estimate({
    kind: 'vehicle', reason: 'excess', reward: 10, startedAt: at, endedAt: at + 3600000, prices, dayStart: at, dayEnd: at + 24 * 3600000, carKw: 2,
  });
  assert.strictEqual(r.lossBase, 2);
});

const days = (today, count, of) => Array.from({ length: count }, (_, i) => ({ date: shiftDay(today, -(i + 1)), ...of(i + 1) }));
const usual = { reward: 10, sessions: 4, minutes: 40 };

test('#42: fires once on a fall, names the cause, and again only after a recovery', () => {
  const today = '2026-12-24';
  const list = days(today, 70, (ago) => (ago <= 14 ? { reward: 4, sessions: 1, minutes: 10 } : usual));
  const first = checkDrop(list, today);
  assert.deepStrictEqual(first, { alarm: true, fire: { percent: 60, cause: 'fewer' } });
  assert.deepStrictEqual(checkDrop(list, today, { alarm: true }), { alarm: true, fire: null });
  assert.deepStrictEqual(checkDrop(days(today, 70, () => usual), today, { alarm: true }), { alarm: false, fire: null });
  const pay = days(today, 70, (ago) => (ago <= 14 ? { ...usual, reward: 4 } : usual));
  assert.strictEqual(checkDrop(pay, today).fire.cause, 'lower_pay');
});

test('#42: a car plugged in much less is the cause; too little history says nothing', () => {
  const today = '2026-12-24';
  const list = days(today, 70, (ago) => (ago <= 14 ? { ...usual, reward: 4 } : usual));
  const car = days(today, 60, (ago) => ({ pluggedMs: ago <= 14 ? 1 : 10, observedMs: 20 }));
  const seldom = days(today, 60, (ago) => ({ pluggedMs: ago <= 14 ? 1 : 2, observedMs: 100 }));
  assert.strictEqual(checkDrop(list, today, { cars: [seldom] }).fire.cause, 'lower_pay');
  assert.strictEqual(checkDrop(list, today, { cars: [car] }).fire.cause, 'unplugged');
  assert.strictEqual(checkDrop(list.slice(0, 30), today).fire, null);
  assert.strictEqual(checkDrop(list.map((d) => ({ ...d, incomplete: true })), today).fire, null);
});

async function homeDevice(t) {
  let now = Date.parse('2026-12-31T22:00:00Z'); // 23:00 in Stockholm
  t.mock.method(Date, 'now', () => now);
  t.mock.timers.enable({ apis: ['Date'], now });
  const at = (iso) => { now = Date.parse(iso); t.mock.timers.setTime(now); };
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  await home.onInit();
  t.after(async () => { await home.onUninit(); });
  const cards = () => homey.triggered.filter((x) => x.id === 'monthly_advice');
  return { home, homey, at, cards };
}

test('#40: the card comes once for the month that ended, after its waiting nets', async (t) => {
  const { home, at, cards } = await homeDevice(t);
  await home._checkAdvice(); // the first run only notes where it starts
  assert.strictEqual(cards().length, 0);
  for (let i = 0; i < 6; i += 1) home.store.addProfit('2026-12', { home: 5, b1: 5 }, [battery()]);
  home.store.setPendingProfit([{ startedAt: 1, endedAt: Date.parse('2026-12-31T21:00:00Z'), flex: ['b1'] }]);
  at('2027-01-01T01:00:00Z');
  await home._checkAdvice();
  assert.strictEqual(cards().length, 0, 'a net of December is still waited for');
  home.store.setPendingProfit([]);
  await home._checkAdvice();
  await home._checkAdvice();
  assert.strictEqual(cards().length, 1);
});

test('#40: unsure names the assumption that can turn the answer', () => {
  // The loss is set to 0: it can only make the net lower.
  const a = adviceFor(monthOf(0.3, [battery({ wearCost: 0.4, lossCost: 0, lossBase: 8 })]));
  assert.deepStrictEqual([a.code, a.cause], ['unsure', 'loss']);
});
