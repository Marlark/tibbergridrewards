'use strict';

// Did the sessions pay off? (#87)

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const {
  estimate, estimateByDay, sessionNet, averagePrice, extremeAverage, addToMonth, monthValues,
} = require('../lib/profit');
const { TibberPublicClient } = require('../lib/prices');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');

const H = 3600 * 1000;
const DAY = Date.parse('2026-11-23T23:00:00Z'); // local midnight in Stockholm, 24 Nov
const at = (h) => DAY + h * H;
const iso = (h) => new Date(at(h)).toISOString();
// Hour h costs h/10 per kWh: 0.0 at midnight … 2.3 at 23:00.
const PRICES = Array.from({ length: 24 }, (_, h) => ({ startsAt: iso(h), energy: h / 10, total: h / 10 + 1 }));
// w is the power in W; Tibber sends the energy of the quarter in Wh, which is a quarter of w.
const quarters = (fromH, toH, w, field) => {
  const out = [];
  for (let t = at(fromH); t < at(toH); t += H / 4) out.push({ time: new Date(t).toISOString(), charged: 0, discharged: 0, [field]: w / 4 });
  return out;
};
const base = {
  prices: PRICES, dayStart: DAY, dayEnd: DAY + 24 * H, wear: 0.5,
};

test('price helpers: time-weighted average, cheapest and dearest hours', () => {
  assert.strictEqual(averagePrice(PRICES, at(10), at(11)), 1);
  assert.strictEqual(Math.round(averagePrice(PRICES, at(10.5), at(11.5)) * 100) / 100, 1.05);
  assert.strictEqual(averagePrice([], at(10), at(11)), null);
  assert.strictEqual(extremeAverage(PRICES, DAY, DAY + 24 * H, 2, { cheapest: true }), 0.05); // 0.0 and 0.1
  assert.strictEqual(Math.round(extremeAverage(PRICES, DAY, DAY + 24 * H, 1, { cheapest: false }) * 10) / 10, 2.3);
});

test('battery discharging: the energy was worth more at the evening peak, plus wear', () => {
  // 17–18 (1.7/kWh), 4 kW: 4 kWh. Worth 2.3 at the dearest hour: 4 × 0.6 + 4 × 0.5 wear = 4.4.
  const r = sessionNet({
    ...base, kind: 'battery', reason: 'shortage', reward: 5, startedAt: at(17), endedAt: at(18), actual: quarters(17, 18, 4000, 'discharged'),
  });
  // priceCost is what is left when the wear is taken away: 4 × 0.6.
  assert.deepStrictEqual(r, {
    net: 0.6, cost: 4.4, charged: 0, discharged: 4, priceCost: 2.4, wearCost: 2, demandCost: 0, lossCost: 0, lossBase: 0, chargeKw: 0,
  });
});

test('battery charging: dearer than the night, so it cost the difference', () => {
  // 10–11 (1.0/kWh), 2 kW: 2 kWh that could have been charged at 0.0. Cost 2.
  const r = sessionNet({
    ...base, kind: 'battery', reason: 'excess', reward: 1.5, startedAt: at(10), endedAt: at(11), actual: quarters(10, 11, 2000, 'charged'),
  });
  assert.strictEqual(r.cost, 2);
  assert.strictEqual(r.net, -0.5);
});

test('car: charging at excess costs the price difference; a pause at shortage is free', () => {
  // 30 min × 11 kW = 5.5 kWh at 1.0, the cheapest half hour is 0.0.
  const excess = sessionNet({
    ...base, kind: 'vehicle', reason: 'excess', reward: 2, startedAt: at(10), endedAt: at(10.5), carKw: 11,
  });
  assert.deepStrictEqual(excess, {
    net: -3.5, cost: 5.5, charged: 5.5, discharged: 0, priceCost: 5.5, wearCost: 0, demandCost: 0, lossCost: 0, lossBase: 5.5, chargeKw: 11,
  });
  const shortage = sessionNet({
    ...base, kind: 'vehicle', reason: 'shortage', reward: 2, startedAt: at(10), endedAt: at(10.5),
  });
  assert.deepStrictEqual(shortage, {
    net: 2, cost: 0, charged: 0, discharged: 0, priceCost: 0, wearCost: 0, demandCost: 0, lossCost: 0, lossBase: 0, chargeKw: 0,
  });
});

test('without prices for the session nothing is estimated', () => {
  assert.strictEqual(sessionNet({
    ...base, prices: [], kind: 'vehicle', reason: 'excess', reward: 2, startedAt: at(10), endedAt: at(11),
  }), null);
});

test('month totals: net, share of sessions that paid off, profitable', () => {
  let s = addToMonth({}, '2026-11', 'home', 0.6);
  s = addToMonth(s, '2026-11', 'home', -0.5);
  s = addToMonth(s, '2026-11', 'home', 1);
  assert.deepStrictEqual(monthValues(s, '2026-11', 'home'), { net: 1.1, share: 67, profitable: true });
  assert.strictEqual(monthValues(s, '2026-12', 'home'), null);
});

// --- Through the devices ---

test('a session: net per device in the history, month values on the home and the battery', async (t) => {
  let now = at(16.9);
  t.mock.method(Date, 'now', () => now);
  t.mock.method(TibberPublicClient.prototype, 'getPrices', async () => ({ prices: PRICES, currency: 'SEK' }));
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  home.getSetting = (k) => ({ tibber_token: 'tok' }[k]);
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  battery._pollBattery = async () => {};
  battery.getSetting = (k) => ({ battery_wear: 0.5 }[k]);
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [battery] };
  await home.onInit();
  await battery.onInit();
  await home._queue;
  assert.strictEqual(home.getCapabilityValue('grid_reward_spot_price'), 1.6);

  const st = (typename, month, batt) => ({
    homeId: 'h1',
    state: { __typename: typename },
    rewardCurrentMonth: month,
    rewardAllTime: 100,
    flexDevices: [{
      __typename: 'GridRewardBattery', kind: 'battery', batteryId: 'b1', state: { __typename: batt },
    }],
  });
  const send = async (s) => {
    subs[0].emit('data', s, 'h1');
    // The net is counted by a job that the session's own job queues, so wait until the queue stands still.
    for (let q = null; q !== home._queue;) { q = home._queue; await q; }
  };
  await send(st('GridRewardAvailable', 10, 'GridRewardAvailable'));
  now = at(17);
  await send(st('GridRewardDelivering', 10, 'GridRewardDelivering'));
  battery.lastActual = quarters(17, 18, 4000, 'discharged');
  battery.lastActualAt = at(18) + 3 * 60000;
  now = at(18);
  await send(st('GridRewardAvailable', 14.95, 'GridRewardAvailable'));
  now = at(18) + 40 * 1000;
  await send(st('GridRewardAvailable', 15, 'GridRewardAvailable')); // settlement: reward 5

  const [session] = home.getHistory();
  assert.strictEqual(session.reward, 5);
  assert.strictEqual(session.net, 0.6);
  assert.strictEqual(session.cost, 4.4);
  // One part for the battery, with the wear it was saved with (#22).
  assert.strictEqual(session.calc.parts.length, 1);
  assert.deepStrictEqual([session.calc.parts[0].id, session.calc.parts[0].kind, session.calc.parts[0].wear, session.calc.parts[0].wearCost, session.calc.parts[0].discharged], ['b1', 'battery', 0.5, 2, 4]);
  assert.strictEqual(home.getCapabilityValue('grid_reward_net_month'), 0.6);
  assert.strictEqual(home.getCapabilityValue('grid_reward_profitable_share'), 100);
  assert.strictEqual(home.getCapabilityValue('grid_reward_profitable'), true);
  assert.strictEqual(battery.getCapabilityValue('flex_net_month'), 0.6);
  assert.strictEqual(battery.getCapabilityValue('flex_profitable_share'), 100);
  await home.onUninit();
  await battery.onUninit();
});

test('without a token: no profit values and no net in the history', async (t) => {
  t.mock.method(Date, 'now', () => at(10));
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  home.getSetting = () => undefined;
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  await home.onInit();
  assert.strictEqual(home.hasCapability('grid_reward_net_month'), false);
  await home.onUninit();
});

// --- Sessions across midnight, and missing data (#88) ---

test('a session across midnight: net as with all prices and all quarters', async (t) => {
  // Three local days; hour h counted from the first midnight (DAY). Tomorrow is dearer.
  const energyAt = (h) => (h < 24 ? ((h + 24) % 24) / 10 : 1 + ((h % 24) / 20));
  const all = Array.from({ length: 72 }, (_, i) => i - 24)
    .map((h) => ({ startsAt: iso(h), energy: energyAt(h), total: 2 }));
  const energy = quarters(22, 25, 4000, 'discharged');

  t.mock.timers.enable({ apis: ['Date'], now: at(23.4) });
  const setNow = (h) => t.mock.timers.setTime(at(h));
  // Like Tibber: only today's and tomorrow's prices …
  t.mock.method(TibberPublicClient.prototype, 'getPrices', async () => {
    const today = Math.floor((Date.now() - DAY) / (24 * H)) * 24;
    return { prices: all.filter((x) => Date.parse(x.startsAt) >= at(today) && Date.parse(x.startsAt) < at(today + 48)), currency: 'SEK' };
  });
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  home.getSetting = (k) => ({ tibber_token: 'tok' }[k]);
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  battery.getSetting = (k) => ({ battery_wear: 0.5 }[k]);
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [battery] };
  await home.onInit();
  await battery.onInit();
  await home._queue;
  // … and only the quarters from the requested start until now.
  home.client = {
    query: async (q, v) => ({
      me: {
        home: {
          batteryTimeline: {
            energyFlow: {
              // At worst: a running quarter has a part of its energy, complete 60 s after its end.
              items: energy.filter((x) => Date.parse(x.time) >= Date.parse(v.timelineFrom) && Date.parse(x.time) < Date.now())
                .map((x) => ({
                  kind: 'ACTUAL', ...x, discharged: x.discharged * (Date.now() >= Date.parse(x.time) + H / 4 + 60000 ? 1 : 0.5),
                })),
            },
          },
        },
      },
    }),
  };
  const st = (typename, month, batt) => ({
    homeId: 'h1',
    state: { __typename: typename, reason: 'shortage' },
    rewardCurrentMonth: month,
    rewardAllTime: 100,
    flexDevices: [{
      __typename: 'GridRewardBattery', kind: 'battery', batteryId: 'b1', state: { __typename: batt },
    }],
  });
  const send = async (s) => { subs[0].emit('data', s, 'h1'); await home._queue; };
  const refresh = async () => { await home._fetchPrices(home.priceClient); await battery._pollBattery(); };

  await send(st('GridRewardAvailable', 10, 'GridRewardAvailable'));
  setNow(23.5);
  await send(st('GridRewardDelivering', 10, 'GridRewardDelivering'));
  setNow(23.9);
  await refresh();
  setNow(24.2); // the hourly price fetch and the battery poll, after midnight
  await refresh();
  setNow(24.5 + 3 / 3600); // real sessions end a few seconds after the quarter
  await send(st('GridRewardAvailable', 14.95, 'GridRewardAvailable'));
  setNow(24.5 + 13 / 3600);
  await battery._pollBattery(); // the poll 10 s after the status change
  setNow(24.5 + 43 / 3600);
  await send(st('GridRewardAvailable', 15, 'GridRewardAvailable')); // settlement: reward 5
  assert.strictEqual(home.getHistory()[0].reward, 5);
  assert.strictEqual('net' in home.getHistory()[0], false, 'the last quarter may not be complete: the net waits');
  assert.strictEqual(home.store.getPendingProfit().length, 1);
  setNow(24.5 + 5 / 60);
  await battery._pollBattery(); // the next regular poll
  await home._queue;
  assert.strictEqual(home.store.getPendingProfit().length, 1, 'the last quarter is seen once with this value: not final yet (#12)');
  setNow(24.5 + 10 / 60);
  await battery._pollBattery(); // and again with the same value
  await home._queue;
  assert.strictEqual(home.store.getPendingProfit().length, 0);

  // Split at midnight (#13): each part is compared with its own day.
  const expected = estimateByDay({
    kind: 'battery', reason: 'shortage', reward: 5, startedAt: at(23.5), endedAt: at(24.5) + 3000, prices: all, actual: energy, wear: 0.5,
  }, (ms) => DAY + Math.floor((ms - DAY) / (24 * H)) * 24 * H);
  assert.strictEqual(expected.discharged, 4);
  const [session] = home.getHistory();
  assert.strictEqual(session.reward, 5);
  assert.strictEqual(session.cost, expected.cost);
  assert.strictEqual(session.net, expected.net);
  assert.strictEqual(home.getCapabilityValue('grid_reward_net_month'), expected.net);
  assert.strictEqual(home.store.getProfit()['2026-11'].b1.sessions, 1, 'counted once');
  await battery._pollBattery();
  await home._queue;
  assert.strictEqual(home.store.getProfit()['2026-11'].b1.sessions, 1, 'and not again');
  await home.onUninit();
  await battery.onUninit();
});

test('missing data gives no net, never a net that is too high', () => {
  const input = {
    ...base, kind: 'battery', reason: 'shortage', reward: 5, startedAt: at(17), endedAt: at(18), actual: quarters(17, 18, 4000, 'discharged'),
  };
  assert.ok(sessionNet(input), 'complete data: a net');
  assert.strictEqual(sessionNet({ ...input, actual: [] }), null, 'no energy known for the battery');
  assert.strictEqual(sessionNet({ ...input, prices: PRICES.filter((x) => Date.parse(x.startsAt) >= at(17.5)) }), null, 'prices for only a part of the session');
  assert.strictEqual(sessionNet({ ...input, dayStart: DAY - 24 * H, dayEnd: DAY }), null, 'no prices for the day to compare with');
  // A session without energy is complete: the battery was ready but not used.
  assert.strictEqual(sessionNet({ ...input, actual: quarters(17, 18, 0, 'discharged') }).net, 5);
  // A pause of the car costs nothing, so it needs no prices for the day.
  assert.strictEqual(sessionNet({ ...input, kind: 'vehicle', dayStart: DAY - 24 * H, dayEnd: DAY }).net, 5);
});

test('missing data: the cause is named, for the log', () => {
  const input = {
    ...base, kind: 'battery', reason: 'shortage', reward: 5, startedAt: at(17), endedAt: at(18), actual: quarters(17, 18, 4000, 'discharged'),
  };
  const why = (change) => estimate({ ...input, ...change }).missing;
  assert.strictEqual(why({}), undefined);
  assert.strictEqual(why({ prices: [] }), 'spot prices do not cover the session');
  assert.ok(why({ actual: input.actual.slice(0, 3) }).startsWith(`no battery energy for the quarter ${iso(17.75)} (3 quarters`));
  assert.ok(why({ actualAt: at(18) }).includes('not fetched since it was complete'));
  const other = { dayStart: DAY - 24 * H, dayEnd: DAY };
  assert.ok(why(other).includes('most expensive'));
  assert.ok(why({ ...other, actual: quarters(17, 18, 4000, 'charged') }).includes('cheapest'));
});

test('a battery whose energy never comes: no net, the month is not changed, and the wait ends', async (t) => {
  let now = at(18);
  t.mock.method(Date, 'now', () => now);
  t.mock.method(TibberPublicClient.prototype, 'getPrices', async () => ({ prices: PRICES, currency: 'SEK' }));
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  home.getSetting = (k) => ({ tibber_token: 'tok' }[k]);
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  battery._pollBattery = async () => {};
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [battery] };
  await home.onInit();
  await battery.onInit();
  await home._queue;
  const ev = {
    type: 'session_ended', reward: 5, minutes: 60, startedAt: at(17), endedAt: at(18), reason: 'shortage', flex: ['b1'],
  };
  await home._fireEvents([ev]);
  assert.strictEqual(home.getHistory().length, 1, 'the session itself is kept');
  assert.strictEqual('net' in home.getHistory()[0], false);
  assert.deepStrictEqual(home.store.getProfit(), {});
  assert.strictEqual(home.store.getPendingProfit().length, 1);
  now = at(18) + 4 * H;
  home.retryProfit();
  await home._queue;
  assert.strictEqual(home.store.getPendingProfit().length, 0);
  assert.deepStrictEqual(home.store.getProfit(), {});
  const line = home.logs.find((l) => l.includes('Session net not estimated'));
  assert.ok(line.includes(`for ${iso(17)} to ${iso(18)}: battery: no battery energy for the quarter ${iso(17)}`), line);
  await home.onUninit();
  await battery.onUninit();
});

test('a missing day of prices is not filled with the last price before it', () => {
  const prices = [...PRICES, { startsAt: iso(48), energy: 1, total: 2 }]; // day 2 is missing
  assert.strictEqual(averagePrice(prices, at(30), at(31)), null);
});

test('battery: exactly the session\'s quarters, and a net only when all of them are known', () => {
  const input = {
    ...base, kind: 'battery', reason: 'shortage', reward: 5, startedAt: at(17), endedAt: at(18) + 3000, wear: 0.5,
  };
  const four = quarters(17, 18, 4000, 'discharged');
  // Real sessions end a few seconds after the quarter: the next quarter is not theirs.
  const next = { time: iso(18), charged: 0, discharged: 2000 };
  assert.strictEqual(sessionNet({ ...input, actual: [...four, next] }).discharged, 4);
  assert.strictEqual(sessionNet({ ...input, actual: four }).discharged, 4, 'and it need not be known');
  // Settled before Tibber has the last quarter, or with a hole: unknown, not cheaper.
  assert.strictEqual(sessionNet({ ...input, actual: four.slice(0, 3) }), null);
  assert.strictEqual(sessionNet({ ...input, actual: [four[0], four[2], four[3]] }), null);
  // Started within a quarter: that quarter is needed too. A very short session has one quarter.
  assert.strictEqual(sessionNet({ ...input, startedAt: at(17) + 7 * 60000, actual: four.slice(1) }), null);
  assert.strictEqual(sessionNet({
    ...input, endedAt: at(17) + 30000, actual: four.slice(0, 1),
  }).discharged, 1);
  // Fetched before the last quarter was complete: its energy may be only a part.
  assert.strictEqual(sessionNet({ ...input, actual: four, actualAt: at(18) + 60000 }), null);
  assert.ok(sessionNet({ ...input, actual: four, actualAt: at(18) + 2 * 60000 }));
  // A session that ends within a quarter needs that quarter, complete.
  const mid = { ...input, endedAt: at(17.6), actual: four };
  assert.strictEqual(sessionNet({ ...mid, actualAt: at(17.7) }), null);
  assert.strictEqual(sessionNet({ ...mid, actualAt: at(17.75) + 2 * 60000 }).discharged, 3);
});

test('a day with too few prices is not compared with', () => {
  assert.strictEqual(extremeAverage(PRICES.slice(0, 1), DAY, DAY + 24 * H, 3), null);
});

test('a problem in the estimate never loses the session itself', async (t) => {
  t.mock.method(Date, 'now', () => at(18));
  t.mock.method(TibberPublicClient.prototype, 'getPrices', async () => ({ prices: PRICES, currency: 'SEK' }));
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  home.getSetting = (k) => ({ tibber_token: 'tok' }[k]);
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  await home.onInit();
  await home._queue;
  home._sessionProfit = () => { throw new Error('boom'); };
  await home._fireEvents([{
    type: 'session_ended', reward: 5, minutes: 60, startedAt: at(17), endedAt: at(18), reason: 'shortage', flex: ['b1'],
  }]);
  assert.strictEqual(home.getHistory().length, 1);
  assert.ok(homey.triggered.some((x) => x.id === 'session_ended'));
  await home.onUninit();
});

// The queue of sessions waiting for their net
async function homeWithToken(t) {
  t.mock.method(Date, 'now', () => at(18));
  t.mock.method(TibberPublicClient.prototype, 'getPrices', async () => ({ prices: PRICES, currency: 'SEK' }));
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  home.getSetting = (k) => ({ tibber_token: 'tok' }[k]);
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  await home.onInit();
  await home._queue;
  return { homey, home };
}
const ended = (h, flex = ['v1']) => ({
  type: 'session_ended', reward: 2, minutes: 30, startedAt: at(h), endedAt: at(h + 0.5), reason: 'shortage', flex,
});

test('the queue: a failure while saving one session never counts another twice', async (t) => {
  const { home } = await homeWithToken(t);
  await home.setStoreValue('flexDevices', [{ id: 'v1', kind: 'vehicle' }]);
  const { addProfit } = home.store;
  home.store.setPendingProfit([ended(15), ended(16)]);
  let calls = 0;
  home.store.addProfit = function add(...a) {
    calls += 1;
    if (calls === 2) throw new Error('disk full');
    return addProfit.apply(this, a);
  };
  home._settleProfit();
  home._settleProfit();
  assert.strictEqual(home.store.getProfit()['2026-11'].home.sessions, 1);
  assert.deepStrictEqual(home.store.getPendingProfit(), []);
  await home.onUninit();
});

test('the queue: a damaged store neither stops the session nor gets stuck', async (t) => {
  const { homey, home } = await homeWithToken(t);
  await home.setStoreValue('flexDevices', [{ id: 'v1', kind: 'vehicle' }]);
  for (const bad of [{}, 'abc', [null, { endedAt: 'x', flex: ['v1'] }, { startedAt: at(16), endedAt: at(17) }]]) {
    homey.settings.set('profitpending:h1', bad);
    assert.deepStrictEqual(home.store.getPendingProfit(), []);
  }
  homey.settings.set('profitpending:h1', {});
  await home._fireEvents([ended(17)]);
  assert.strictEqual(home.getHistory()[0].net, 2);
  assert.ok(homey.triggered.some((x) => x.id === 'session_ended'));
  await home.onUninit();
});

test('the queue: a car/battery Tibber no longer reports is not taken for a free car', async (t) => {
  const { home } = await homeWithToken(t);
  await home.setStoreValue('flexDevices', []);
  await home._fireEvents([ended(17, ['gone'])]);
  assert.strictEqual('net' in home.getHistory()[0], false);
  assert.deepStrictEqual(home.store.getProfit(), {});
  await home.onUninit();
});

// --- #11 the break-even reward ---

test('#11: the lowest reward that pays off now: the dearest hours left minus the price now, plus wear', () => {
  const { breakEven } = require('../lib/profit');
  const input = { prices: PRICES, dayEnd: DAY + 24 * H, wear: 0.5 };
  assert.strictEqual(breakEven({ ...input, now: at(10) + 5 * 60 * 1000, hours: 1 }), 1.8, '2.3 at 23:00 minus 1.0, plus 0.5');
  assert.strictEqual(breakEven({ ...input, now: at(10) + 5 * 60 * 1000, hours: 2 }), 1.75, 'the two dearest hours: 2.25');
  assert.strictEqual(breakEven({ ...input, now: at(23) + 60 * 1000, hours: 1 }), 0.5, 'the dearest hour is now: wear only');
  assert.strictEqual(breakEven({ ...input, now: at(30), hours: 1 }), null, 'no price for now');
  assert.strictEqual(breakEven({ ...input, prices: [], now: at(10), hours: 1 }), null);
});

test('#11: late in the day, or for a large battery, the hours that remain are used', () => {
  const { breakEven } = require('../lib/profit');
  const input = { prices: PRICES, dayEnd: DAY + 24 * H, wear: 0.5 };
  assert.strictEqual(breakEven({ ...input, now: at(22) + 1000, hours: 5 }), 0.55, 'hours 22 and 23: 2.25 - 2.2 + 0.5');
  assert.strictEqual(breakEven({ ...input, now: at(23) + 1000, hours: 24 }), 0.5);
  assert.ok(breakEven({ ...input, now: at(10) + 1000, hours: 40 }) > 0.5, 'a large battery still gets a value');
});

test('a session that keeps failing is let go after the longest wait, not tried for ever', async (t) => {
  let now = at(18);
  t.mock.method(Date, 'now', () => now);
  t.mock.method(TibberPublicClient.prototype, 'getPrices', async () => ({ prices: PRICES, currency: 'SEK' }));
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  home.getSetting = (k) => ({ tibber_token: 'tok' }[k]);
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  await home.onInit();
  await home._queue;
  home._sessionProfit = () => { throw new Error('boom'); };
  await home._fireEvents([{
    type: 'session_ended', reward: 5, minutes: 60, startedAt: at(17), endedAt: at(18), reason: 'shortage', flex: ['b1'],
  }]);
  await home._queue;
  assert.strictEqual(home.store.getPendingProfit().length, 1, 'kept while it may still work');
  now = at(18) + 7 * 3600 * 1000;
  home._settleProfit();
  assert.strictEqual(home.store.getPendingProfit().length, 0, 'let go after six hours');
  assert.strictEqual(home.getHistory().length, 1, 'the session itself stays');
  await home.onUninit();
});
