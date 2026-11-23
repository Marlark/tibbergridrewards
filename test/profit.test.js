'use strict';

// Did the sessions pay off? (#87)

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const {
  sessionNet, averagePrice, extremeAverage, addToMonth, monthValues,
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
const quarters = (fromH, toH, w, field) => {
  const out = [];
  for (let t = at(fromH); t < at(toH); t += H / 4) out.push({ time: new Date(t).toISOString(), charged: 0, discharged: 0, [field]: w });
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
  assert.deepStrictEqual(r, {
    net: 0.6, cost: 4.4, charged: 0, discharged: 4,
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
    net: -3.5, cost: 5.5, charged: 5.5, discharged: 0,
  });
  const shortage = sessionNet({
    ...base, kind: 'vehicle', reason: 'shortage', reward: 2, startedAt: at(10), endedAt: at(10.5),
  });
  assert.deepStrictEqual(shortage, {
    net: 2, cost: 0, charged: 0, discharged: 0,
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
  const send = async (s) => { subs[0].emit('data', s, 'h1'); await home._queue; };
  await send(st('GridRewardAvailable', 10, 'GridRewardAvailable'));
  now = at(17);
  await send(st('GridRewardDelivering', 10, 'GridRewardDelivering'));
  battery.lastActual = quarters(17, 18, 4000, 'discharged');
  now = at(18);
  await send(st('GridRewardAvailable', 14.95, 'GridRewardAvailable'));
  now = at(18) + 40 * 1000;
  await send(st('GridRewardAvailable', 15, 'GridRewardAvailable')); // settlement: reward 5

  const [session] = home.getHistory();
  assert.strictEqual(session.reward, 5);
  assert.strictEqual(session.net, 0.6);
  assert.strictEqual(session.cost, 4.4);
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
