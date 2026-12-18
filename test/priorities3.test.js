'use strict';

// The prioritised ideas of 2026-12-01: #52 (network trouble), #55 (the questions),
// #48 (record from the settings page), #42 (backup), #21 (profitability cards),
// #20 (spot price cards) and #15 (a quiet period). All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');
const { TibberAuthError } = require('../lib/TibberAppClient');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const GridRewardDriver = require('../drivers/grid-reward/driver');
const quiet = require('../lib/quiet');
const spot = require('../lib/spot');
const { Anonymizer, anonymize } = require('../lib/anonymize');
const { Recorder, recorderFor, MAX_LINES } = require('../lib/recorder');
const {
  buildBackup, parseBackup, restoreBackup, KINDS,
} = require('../lib/backup');
const api = require('../api');

const HOME_ID = '11111111-2222-3333-4444-555555555555';
const EMAIL = 'someone@example.com';
const PASSWORD = 'hunter2-secret';
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

const status = (typename, month, extra = {}) => ({
  homeId: HOME_ID,
  state: { __typename: typename },
  rewardCurrency: 'SEK',
  rewardCurrentMonth: month,
  rewardAllTime: 900,
  ...extra,
});

/** A home at a time the test can move. `homey` and `store` can be passed on to start it again. */
async function setup(t, {
  at = '2026-11-20T12:00:00Z', settings = {}, homey = makeHomey(), store = null, capabilities = {}, prior = null, token = false,
} = {}) {
  if (prior) await prior.home.onUninit(); // the app is stopped
  subs.length = 0;
  const clock = prior ? prior.clock : { now: Date.parse(at) };
  if (prior) clock.now = Date.parse(at);
  else {
    t.mock.method(Date, 'now', () => clock.now);
    t.mock.timers.enable({ apis: ['Date'], now: clock.now });
  }
  t.mock.timers.setTime(clock.now);
  const move = (iso) => { clock.now = Date.parse(iso); t.mock.timers.setTime(clock.now); };
  const home = new GridRewardDevice({
    homey, data: { id: HOME_ID }, store: store || { email: EMAIL, password: PASSWORD }, settings, capabilities,
  });
  home.getName = () => 'Grid Rewards – Storgatan 1';
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  await home.onInit();
  // What a personal token adds (the test makes no calls to Tibber).
  if (token) for (const cap of ['grid_reward_spot_price', 'grid_reward_net_month', 'grid_reward_profitable_share', 'grid_reward_profitable', 'grid_reward_net_forecast']) await home.addCapability(cap);
  const sub = subs[0] || (prior && prior.sub);
  const send = async (typename, month, extra) => { sub.emit('data', status(typename, month, extra)); await home._queue; };
  const fired = (id) => homey.triggered.filter((x) => x.id === id);
  return {
    homey, home, sub, send, move, fired, clock,
  };
}

// --- #52: network trouble ---

test('#52: the same message twice starts and ends one session', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 14);
  await s.send('GridRewardAvailable', 14);
  s.move('2026-11-20T12:34:00Z');
  await s.send('GridRewardAvailable', 14);
  assert.strictEqual(s.fired('session_started').length, 1);
  assert.strictEqual(s.fired('session_ended').length, 1);
  assert.strictEqual(s.fired('session_ended')[0].tokens.reward, 4);
  assert.strictEqual(s.home.getHistory().length, 1);
});

test('#52: an older month figure after a newer one never gives a negative today or session', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  await s.send('GridRewardDelivering', 13);
  await s.send('GridRewardDelivering', 11); // late: the older figure comes last
  assert.ok(s.home.getCapabilityValue('grid_reward_today') >= 0);
  assert.ok(s.home.getCapabilityValue('grid_reward_session') >= 0);
  await s.send('GridRewardDelivering', 14);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_today'), 4);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_session'), 4);
});

test('#52: a restart between the end of a session and its settlement ends it once', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 14);
  assert.strictEqual(s.fired('session_ended').length, 0, 'waiting for the settlement');
  await new Promise((r) => setImmediate(r));

  // The app is stopped and started again with what the device and the app had saved.
  const again = await setup(t, {
    at: '2026-11-20T12:31:00Z', homey: s.homey, store: s.home.getStore(), capabilities: s.home._caps, prior: s,
  });
  await again.send('GridRewardAvailable', 14.4); // Tibber's settlement arrives after the restart
  assert.strictEqual(again.fired('session_ended').length, 1);
  assert.strictEqual(again.fired('session_ended')[0].tokens.reward, 4.4);
  assert.strictEqual(again.home.getHistory().length, 1);
});

test('#52: no settlement before or after a restart still ends the session, once', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 14);
  await new Promise((r) => setImmediate(r));
  const again = await setup(t, {
    at: '2026-11-20T12:40:00Z', homey: s.homey, store: s.home.getStore(), capabilities: s.home._caps, prior: s,
  });
  await again.home._enqueue(() => again.home._settle());
  assert.strictEqual(again.fired('session_ended').length, 1);
  assert.strictEqual(again.fired('session_ended')[0].tokens.reward, 4);
  await again.home._enqueue(() => again.home._settle());
  assert.strictEqual(again.fired('session_ended').length, 1, 'not twice');
});

test('#52: a session that began and ended during a break in the connection counts what Tibber then shows', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  s.sub.emit('disconnected', { code: 1006, reason: '', at: Date.now(), minutes: 1 });
  s.move('2026-11-20T15:00:00Z');
  // The first update after the break: the month has grown and the session is over.
  await s.send('GridRewardAvailable', 16);
  assert.ok(s.home.getCapabilityValue('grid_reward_today') >= 0);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_month'), 16);
  assert.strictEqual(s.fired('session_ended').length, 0, 'nothing is made up for a session nobody saw');
  assert.strictEqual(s.fired('session_started').length, 0);
});

test('#52: a session during a break in the connection ends with what it had when the data returns', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  await s.send('GridRewardDelivering', 12);
  s.sub.emit('disconnected', { code: 1006, reason: '', at: Date.now(), minutes: 1 });
  s.move('2026-11-20T15:00:00Z');
  await s.send('GridRewardAvailable', 12);
  s.move('2026-11-20T15:05:00Z');
  await s.send('GridRewardAvailable', 12);
  assert.strictEqual(s.fired('session_ended').length, 1);
  assert.strictEqual(s.fired('session_ended')[0].tokens.reward, 2);
});

test('#52: a login that stops working during the settlement does not lose the session', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 14);
  s.sub.emit('error', new TibberAuthError('login failed'));
  await s.home._queue;
  assert.strictEqual(s.home.problem, 'auth');
  s.move('2026-11-20T12:40:00Z');
  await s.home._enqueue(() => s.home._settle()); // the timer
  assert.strictEqual(s.fired('session_ended').length, 1);
  assert.strictEqual(s.fired('session_ended')[0].tokens.reward, 4);
  s.sub.emit('connected'); // a new login works
  await s.send('GridRewardAvailable', 14);
  assert.strictEqual(s.home.problem, null);
  assert.strictEqual(s.fired('session_ended').length, 1);
});

// --- #15: a quiet period ---

const MIN = 60 * 1000;

test('#15: nothing fires before the home has been available', () => {
  let w = quiet.restore({ since: 0 }, 0);
  const fires = [];
  for (let m = 1; m <= 10 * 1440; m += 60) {
    const r = quiet.step(w, { gridState: 'unavailable', now: m * MIN });
    w = r.watch;
    if (r.fire) fires.push(r.fire);
  }
  assert.deepStrictEqual(fires, []);
  // It becomes available on day 10: thresholds already passed run at once, but only once.
  const r = quiet.step(w, { gridState: 'available', now: 10 * 1440 * MIN + MIN });
  // Only the largest threshold that has passed runs after such a catch-up (#69): 10 days, not 7.
  assert.ok(r.fire && quiet.crossed(r.fire, 10));
  assert.ok(!quiet.crossed(r.fire, 7) && !quiet.crossed(r.fire, 1));
  const next = quiet.step(r.watch, { gridState: 'available', now: 10 * 1440 * MIN + 2 * MIN });
  assert.ok(!next.fire || !quiet.crossed(next.fire, 7));
});

test('#15: a flow runs once per period, a session starts a new period, and a broken connection is not a quiet one', () => {
  let w = quiet.restore({ since: 0, seen: true }, 0);
  const days = [];
  let t = 0;
  while (t < 5 * 1440) {
    t += 1;
    const r = quiet.step(w, { gridState: 'available', now: t * MIN });
    w = r.watch;
    if (r.fire && quiet.crossed(r.fire, 2)) days.push(t / 1440);
  }
  assert.deepStrictEqual(days, [2]);
  // A session: the period starts again.
  w = quiet.step(w, { gridState: 'delivering', now: 5 * 1440 * MIN }).watch;
  assert.deepStrictEqual([w.since, w.seen, w.lastMin], [5 * 1440 * MIN, false, 0]);
  // While the connection is down nothing is counted or fired.
  w = quiet.restore({ since: 0, seen: true }, 0);
  const r = quiet.step(w, { gridState: 'available', connected: false, now: 5 * 1440 * MIN });
  assert.strictEqual(r.fire, null);
  assert.ok(quiet.step(r.watch, { gridState: 'available', now: 5 * 1440 * MIN + MIN }).fire, 'and it goes on when the connection is back');
});

test('#15: not run for thresholds that passed while the app was stopped', () => {
  const w = quiet.restore({ since: 0, seen: true }, 9 * DAY);
  assert.strictEqual(w.lastMin, 9 * 1440);
  assert.strictEqual(quiet.step(w, { gridState: 'available', now: 9 * DAY + MIN }).fire.fromMin, 9 * 1440);
});

test('#15: the device fires the card, and its start survives a restart', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  s.sub.emit('connected');
  await s.send('GridRewardAvailable', 10); // first look: a quiet period begins
  await s.home._enqueue(() => s.home._tickDay());
  assert.deepStrictEqual(s.home.getStoreValue('quietWatch'), { since: Date.parse('2026-11-20T12:00:00Z'), seen: true });
  s.move('2026-11-23T12:01:00Z');
  await s.home._enqueue(() => s.home._tickDay());
  assert.strictEqual(s.fired('quiet_for').length, 1);
  assert.strictEqual(s.fired('quiet_for')[0].tokens.days, 3);
  assert.ok(quiet.crossed(s.fired('quiet_for')[0].state, 3));
  assert.ok(!quiet.crossed(s.fired('quiet_for')[0].state, 5));
  await new Promise((r) => setImmediate(r));
  const again = await setup(t, {
    at: '2026-11-23T13:00:00Z', homey: s.homey, store: s.home.getStore(), capabilities: s.home._caps, prior: s,
  });
  again.sub.emit('connected');
  await again.home._enqueue(() => again.home._tickDay());
  assert.strictEqual(again.fired('quiet_for').length, 1, 'not again after the restart');
  again.move('2026-11-25T12:01:00Z');
  await again.send('GridRewardAvailable', 10);
  await again.home._enqueue(() => again.home._tickDay());
  assert.strictEqual(again.fired('quiet_for').length, 2);
  assert.strictEqual(again.fired('quiet_for')[1].tokens.days, 5);
});

test('#15: a new install counts from the last session in the history', async (t) => {
  const homey = makeHomey();
  homey.settings.set(`history:${HOME_ID}`, [{
    startedAt: Date.parse('2026-11-10T10:00:00Z'), endedAt: Date.parse('2026-11-10T11:00:00Z'), reward: 3, minutes: 60,
  }]);
  const s = await setup(t, { homey });
  assert.strictEqual(s.home.quietWatch.since, Date.parse('2026-11-10T11:00:00Z'));
});

test('#15: the card runs for the days chosen', async (t) => {
  const homey = makeHomey();
  const driver = new GridRewardDriver({ homey });
  await driver.onInit();
  const listener = homey.triggerListeners.quiet_for;
  const fire = { fromMin: 2 * 1440, toMin: 3 * 1440 };
  assert.strictEqual(await listener({ days: 3 }, fire), true);
  assert.strictEqual(await listener({ days: 2 }, fire), false);
  assert.strictEqual(await listener({ days: 4 }, fire), false);
});

// --- #20: the spot price ---

/** Prices for local days (UTC+1 in November), hourly or per quarter. */
const day = (date, price, { quarters = false } = {}) => {
  const out = [];
  const from = Date.parse(`${date}T00:00:00+01:00`);
  const step = quarters ? 15 * MIN : HOUR;
  for (let t = from; t < from + DAY; t += step) {
    const hour = Math.floor((t - from) / HOUR);
    out.push({ startsAt: new Date(t).toISOString(), energy: price(hour), total: price(hour) + 0.5 });
  }
  return out;
};

test('#20: the cheapest hours of a day, hourly and per quarter, and a flat day', () => {
  const price = (h) => h + 1; // hour 0 is the cheapest
  const from = Date.parse('2026-11-20T00:00:00+01:00');
  const to = from + DAY;
  for (const quarters of [false, true]) {
    const prices = day('2026-11-20', price, { quarters });
    assert.strictEqual(spot.isAmongCheapest(prices, from + 2 * HOUR + 5 * MIN, 3, from, to), true, 'third of three');
    assert.strictEqual(spot.isAmongCheapest(prices, from + 3 * HOUR, 3, from, to), false);
    assert.strictEqual(spot.hourly(prices, from, to).length, 24);
  }
  const flat = day('2026-11-20', () => 1);
  assert.strictEqual(spot.isAmongCheapest(flat, from + 17 * HOUR, 1, from, to), true, 'equal prices share a place');
  assert.strictEqual(spot.isAmongCheapest(flat, from + DAY + HOUR, 1, from, to), null, 'not covered');
  assert.strictEqual(spot.isAmongCheapest([], from, 1, from, to), null);
});

test('#20: the range of a day', () => {
  const prices = day('2026-11-21', (h) => (h === 4 ? 0.2 : h === 18 ? 3 : 1));
  const from = Date.parse('2026-11-21T00:00:00+01:00');
  const r = spot.rangeOfHours(prices, from, from + DAY);
  assert.deepStrictEqual([r.count, r.min, r.max], [24, 0.2, 3]);
  assert.strictEqual(spot.rangeOfHours([], from, from + DAY), null);
});

test('#20: the conditions answer from the stored prices, and say why when there are none', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:10:00+01:00', token: true });
  const driver = new GridRewardDriver({ homey: s.homey });
  await driver.onInit();
  const below = s.homey.conditions.spot_price_below;
  await assert.rejects(below({ device: s.home, price: 2 }), /No spot price/);
  s.home.prices = day('2026-11-20', (h) => h + 1);
  assert.strictEqual(await below({ device: s.home, price: 14 }), true); // the price now is 13
  assert.strictEqual(await below({ device: s.home, price: 13 }), false);
  assert.strictEqual(await s.homey.conditions.spot_cheapest_hours({ device: s.home, hours: 13 }), true);
  assert.strictEqual(await s.homey.conditions.spot_cheapest_hours({ device: s.home, hours: 12 }), false);
  s.move('2026-11-21T12:10:00+01:00'); // tomorrow: no prices for it
  await assert.rejects(s.homey.conditions.spot_cheapest_hours({ device: s.home, hours: 5 }), /No spot price/);
});

test('#20: tomorrow\'s prices arrive once a day, also across a restart', async (t) => {
  const s = await setup(t, { at: '2026-11-20T10:00:00+01:00', token: true });
  s.home.prices = day('2026-11-20', () => 1);
  await s.home._checkTomorrowPrices();
  assert.strictEqual(s.fired('tomorrow_prices_arrived').length, 0);
  s.home.prices = [...s.home.prices, ...day('2026-11-21', (h) => (h === 3 ? 0.5 : 2))];
  await s.home._checkTomorrowPrices();
  await s.home._checkTomorrowPrices();
  const [event] = s.fired('tomorrow_prices_arrived');
  assert.strictEqual(s.fired('tomorrow_prices_arrived').length, 1);
  assert.deepStrictEqual([event.tokens.lowest, event.tokens.highest], [0.5, 2]);
  assert.strictEqual(event.tokens.average, Math.round(((23 * 2 + 0.5) / 24) * 1000) / 1000);
  await new Promise((r) => setImmediate(r));
  const again = await setup(t, {
    at: '2026-11-20T18:00:00+01:00', homey: s.homey, store: s.home.getStore(), capabilities: s.home._caps, prior: s,
  });
  again.home.prices = s.home.prices;
  await again.home._checkTomorrowPrices();
  assert.strictEqual(again.fired('tomorrow_prices_arrived').length, 1, 'not again after a restart');
  // The next day tomorrow is a new day.
  again.move('2026-11-21T14:00:00+01:00');
  await again.home._checkTomorrowPrices();
  assert.strictEqual(again.fired('tomorrow_prices_arrived').length, 1, 'no prices yet for the day after');
  again.home.prices = [...again.home.prices, ...day('2026-11-22', () => 1)];
  await again.home._checkTomorrowPrices();
  assert.strictEqual(again.fired('tomorrow_prices_arrived').length, 2);
});

// --- #21: profitability ---

test('#3: the net forecast is a sentence with a range, empty before 10 sessions with a net', async (t) => {
  const s = await setup(t, { token: true });
  const month = s.home._monthOf(Date.now());
  const day = Number(s.home._dayKey().slice(8, 10));
  const add = (i, net) => {
    const endedAt = Date.now() - (i + 1) * 3600000;
    s.home.store.addSession({
      startedAt: endedAt - 1800000, endedAt, reward: 10, minutes: 30, reason: 'shortage',
    });
    s.home.store.setSessionNet({ startedAt: endedAt - 1800000, endedAt }, {
      net, cost: 10 - net, calc: { priceCost: 10 - net, wearCost: 0, demandCost: 0, lossCost: 0, discharged: 1, chargeKw: 0 },
    });
    s.home.store.addProfit(month, { home: net });
  };
  for (let i = 0; i < 9; i += 1) add(i, i % 2 ? -2 : 6);
  await s.home._publishProfit();
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_net_forecast') ?? null, null, 'nine sessions: no forecast');
  add(9, 4);
  await s.home._publishProfit();
  const text = s.home.getCapabilityValue('grid_reward_net_forecast');
  if (day >= 2) assert.match(text, /^Net by month end: about -?\d+ to -?\d+ kr\./, text);
});

test('#22: the home counts an error answer from Tibber per day, and the ones that lasted', async (t) => {
  const s = await setup(t);
  s.home.noteQueryError(false);
  s.home.noteQueryError(true);
  s.home.noteQueryError(true);
  const [today] = s.home.getConnectionDays();
  assert.deepStrictEqual([today.errors, today.lasting], [3, 2]);
});

test('#21: the net of the month turns negative once, and again after a rise', async (t) => {
  const s = await setup(t, { token: true });
  const net = async (value) => { s.home.store.addProfit('2026-11', { home: value }); await s.home._publishProfit(); };
  await net(5);
  assert.strictEqual(s.fired('month_net_negative').length, 0);
  await net(-8); // the sum is -3
  assert.deepStrictEqual(s.home.errors, []);
  assert.deepStrictEqual(s.fired('month_net_negative').map((x) => x.tokens.net), [-3]);
  await net(-1);
  assert.strictEqual(s.fired('month_net_negative').length, 1, 'still negative');
  await net(10); // 6
  await net(-20); // -14
  assert.strictEqual(s.fired('month_net_negative').length, 2);
  await new Promise((r) => setImmediate(r));
  const again = await setup(t, {
    homey: s.homey, store: s.home.getStore(), capabilities: s.home._caps, prior: s, token: true,
  });
  await again.home._publishProfit();
  assert.strictEqual(again.fired('month_net_negative').length, 2, 'not again after a restart');
});

test('#21: the conditions say why when the net is not known', async (t) => {
  const s = await setup(t, { token: true });
  const driver = new GridRewardDriver({ homey: s.homey });
  await driver.onInit();
  await assert.rejects(s.homey.conditions.month_profitable({ device: s.home }), /Profitability is not known/);
  s.home.store.addProfit('2026-11', { home: 4 });
  await s.home._publishProfit();
  assert.strictEqual(await s.homey.conditions.month_profitable({ device: s.home }), true);
  assert.strictEqual(await s.homey.conditions.month_net_above({ device: s.home, amount: 3 }), true);
  assert.strictEqual(await s.homey.conditions.month_net_above({ device: s.home, amount: 4 }), false);
  s.home.store.addProfit('2026-11', { home: -9 });
  await s.home._publishProfit();
  assert.strictEqual(await s.homey.conditions.month_profitable({ device: s.home }), false);
});

// --- #48: record from the settings page ---

const tibberStatus = (extra = {}) => ({
  homeId: HOME_ID,
  state: { __typename: 'GridRewardDelivering' },
  rewardCurrentMonth: 12.5,
  flexDevices: [
    {
      vehicleId: 'veh-secret-1', shortName: 'Storgatan 1', imgUrl: 'https://example.com/me.png', state: { __typename: 'GridRewardDelivering' },
    },
    { batteryId: 'bat-secret-1', shortName: 'Hus', state: { __typename: 'GridRewardAvailable' } },
  ],
  ...extra,
});

test('#48: the anonymiser changes ids and names, drops pictures and keeps the figures', () => {
  const a = new Anonymizer();
  const out = a.record({ t: 1, tz: 'Europe/Stockholm', status: tibberStatus() }, [EMAIL, PASSWORD]);
  const text = JSON.stringify(out);
  for (const secret of [HOME_ID, 'veh-secret-1', 'bat-secret-1', 'Storgatan', 'example.com']) assert.ok(!text.includes(secret), secret);
  assert.deepStrictEqual([out.status.homeId, out.status.flexDevices[0].vehicleId, out.status.flexDevices[1].batteryId],
    ['home-1', 'vehicle-1', 'battery-1']);
  assert.strictEqual(out.status.rewardCurrentMonth, 12.5);
  // The same id gets the same name the next time.
  assert.strictEqual(a.record({ t: 2, tz: 'x', status: tibberStatus() }).status.flexDevices[0].vehicleId, 'vehicle-1');
  // Only t, tz and status are copied.
  assert.deepStrictEqual(Object.keys(a.record({ t: 3, tz: 'x', status: {}, extra: EMAIL })), ['t', 'tz', 'status']);
});

test('#48: a record that still holds a secret is refused', () => {
  const a = new Anonymizer();
  assert.throws(() => a.record({ t: 1, tz: 'x', status: tibberStatus({ note: `mail ${EMAIL}` }) }, [EMAIL]), /Anonymisation failed/);
  assert.throws(() => a.record({ t: 1, tz: 'x', status: tibberStatus({ link: `https://x/${HOME_ID}/y` }) }), /Anonymisation failed/);
  assert.throws(() => anonymize([{ t: 1, tz: 'x', status: { homeId: 'abcd-efgh', other: 'abcd-efgh' } }]), /Anonymisation failed/);
  // The message does not name the value.
  try { a.record({ t: 1, tz: 'x', status: { note: EMAIL } }, [EMAIL]); } catch (err) { assert.ok(!err.message.includes(EMAIL)); }
});

test('#48: the recording runs 24 hours, stops, and its text replays', () => {
  const homey = makeHomey();
  const r = new Recorder(homey.settings);
  assert.strictEqual(r.add({ t: 1, tz: 'x', status: tibberStatus() }, [], 1000), false, 'off until it is started');
  r.start(1000);
  assert.strictEqual(r.isActive(1000 + 24 * HOUR - 1), true);
  assert.strictEqual(r.isActive(1000 + 24 * HOUR), false);
  assert.strictEqual(r.add({ t: 1, tz: 'Europe/Stockholm', status: tibberStatus() }, [EMAIL], 2000), true);
  assert.strictEqual(r.add({ t: 2, tz: 'x', status: tibberStatus({ note: EMAIL }) }, [EMAIL], 3000), false);
  assert.strictEqual(r.add({ t: 3, tz: 'x', status: tibberStatus() }, [], 1000 + 25 * HOUR), false, 'after 24 hours');
  const s = r.summary(4000);
  assert.deepStrictEqual([s.count, s.dropped, s.active], [1, 1, true]);
  assert.ok(!s.text.includes(HOME_ID) && !s.text.includes('veh-secret'));
  // The same JSONL as tools/extract-recording.js gives: replay reads it.
  const { replay } = require('../tools/replay');
  assert.strictEqual(replay(s.text.split('\n').map((l) => JSON.parse(l))).violations.length, 0);
  r.stop(5000);
  assert.strictEqual(r.summary(5001).active, false);
  r.clear(6000);
  assert.deepStrictEqual([r.summary(6001).count, r.summary(6001).text], [0, '']);
});

test('#48: the recording and its names survive a restart, and a full one stops', () => {
  const homey = makeHomey();
  const r = new Recorder(homey.settings);
  r.start(1000);
  r.add({ t: 1, tz: 'x', status: tibberStatus() }, [], 2000);
  r.summary(2001); // saves what is waiting
  const again = new Recorder(homey.settings);
  assert.strictEqual(again.isActive(3000), true, 'the end time is kept');
  again.add({ t: 2, tz: 'x', status: tibberStatus({ rewardCurrentMonth: 13 }) }, [], 3000);
  const lines = again.summary(3001).text.split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(lines.map((l) => l.status.flexDevices[0].vehicleId), ['vehicle-1', 'vehicle-1']);
  // A full recording stops.
  const full = new Recorder(makeHomey().settings);
  full.start(0);
  for (let i = 0; i <= MAX_LINES; i += 1) full.add({ t: i, tz: 'x', status: { homeId: HOME_ID } }, [], 1000 + i);
  const summary = full.summary(1e6);
  assert.deepStrictEqual([summary.count, summary.full, summary.active], [MAX_LINES, true, false]);
});

test('#48: writes are rare while recording', () => {
  const homey = makeHomey();
  let writes = 0;
  const set = homey.settings.set.bind(homey.settings);
  homey.settings.set = (k, v) => { writes += 1; set(k, v); };
  const r = new Recorder(homey.settings);
  r.start(0);
  for (let i = 1; i <= 60; i += 1) r.add({ t: i, tz: 'x', status: { homeId: HOME_ID } }, [], i * 10 * 1000); // 10 minutes
  assert.ok(writes <= 7, `${writes} writes`);
});

test('#48: a home records the updates it gets, without its login or ids', async (t) => {
  const s = await setup(t);
  recorderFor(s.homey).start();
  await s.send('GridRewardDelivering', 10, { flexDevices: tibberStatus().flexDevices });
  const { text, count } = recorderFor(s.homey).summary();
  assert.strictEqual(count, 1);
  for (const secret of [HOME_ID, EMAIL, PASSWORD, 'veh-secret-1']) assert.ok(!text.includes(secret), secret);
  assert.strictEqual(JSON.parse(text).tz, 'Europe/Stockholm');
});

// --- #42: backup ---

function homeWithData() {
  const homey = makeHomey();
  const device = { getData: () => ({ id: HOME_ID }) };
  homey.drivers.registry['grid-reward'] = { getDevices: () => [device] };
  homey.settings.set(`history:${HOME_ID}`, [{ startedAt: 1, endedAt: 2, reward: 3, minutes: 4 }]);
  homey.settings.set(`days:${HOME_ID}`, [{ date: '2026-11-19', reward: 7.5, sessions: 2, minutes: 30 }]);
  homey.settings.set(`records:${HOME_ID}`, { home: { bestDay: { value: 9, at: '2026-11-01' } } });
  homey.settings.set('unrelated', 'not saved');
  return homey;
}

test('#42: the backup has the saved kinds of every home, and nothing else', () => {
  const homey = homeWithData();
  const backup = buildBackup(homey, Date.parse('2026-12-01T10:00:00Z'));
  assert.deepStrictEqual(Object.keys(backup.homes[HOME_ID]).sort(), ['days', 'history', 'records']);
  assert.ok(!JSON.stringify(backup).includes('not saved'));
  assert.strictEqual(backup.createdAt, '2026-12-01T10:00:00.000Z');
  assert.ok(Object.keys(KINDS).every((k) => /^[a-z]+$/.test(k)));
});

test('#42: a backup goes back on a new Homey, for the homes that are there', () => {
  const text = JSON.stringify(buildBackup(homeWithData()));
  const fresh = makeHomey();
  fresh.drivers.registry['grid-reward'] = { getDevices: () => [{ getData: () => ({ id: HOME_ID }) }] };
  fresh.settings.set(`days:${HOME_ID}`, [{ date: '2026-11-30', reward: 1, sessions: 1, minutes: 1 }]);
  const parsed = parseBackup(text);
  assert.strictEqual(parsed.ok, true);
  assert.deepStrictEqual(restoreBackup(fresh, parsed.backup), { restored: 1, skipped: 0 });
  assert.strictEqual(fresh.settings.get(`days:${HOME_ID}`)[0].date, '2026-11-19', 'replaced');
  assert.strictEqual(fresh.settings.get(`history:${HOME_ID}`)[0].reward, 3);
  // A home that is not here is not restored.
  const other = makeHomey();
  other.drivers.registry['grid-reward'] = { getDevices: () => [{ getData: () => ({ id: 'another-home' }) }] };
  assert.deepStrictEqual(restoreBackup(other, parsed.backup), { restored: 0, skipped: 1 });
  assert.strictEqual(other.settings.get(`history:${HOME_ID}`), null);
});

test('#42: a bad backup changes nothing', () => {
  const good = buildBackup(homeWithData());
  const bad = [
    'not json', '', '{}', JSON.stringify({ ...good, app: 'other' }), JSON.stringify({ ...good, version: 2 }),
    JSON.stringify({ ...good, homes: [] }),
    JSON.stringify({ ...good, homes: { [HOME_ID]: { history: 'x' } } }),
    JSON.stringify({ ...good, homes: { [HOME_ID]: { password: 'x' } } }),
    JSON.stringify({ ...good, homes: { 'bad id!': {} } }),
    JSON.stringify({ ...good, homes: { [HOME_ID]: { history: [], days: {} } } }), // one good kind, one bad
  ];
  for (const text of bad) assert.deepStrictEqual(parseBackup(text), { ok: false, reason: 'format' }, text.slice(0, 40));
  assert.deepStrictEqual(parseBackup('x'.repeat(5 * 1024 * 1024)), { ok: false, reason: 'size' });
  assert.deepStrictEqual(parseBackup(null), { ok: false, reason: 'size' });
});

test('#42: a full store fits in the backup and comes back the same', () => {
  const homey = homeWithData();
  const days = Array.from({ length: 400 }, (_, i) => ({
    date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), reward: i / 10, sessions: 3, minutes: 90,
  }));
  const history = Array.from({ length: 100 }, (_, i) => ({
    startedAt: i, endedAt: i + 1, reward: i, minutes: 60, reason: 'noVehiclesPluggedIn, x', flex: ['a', 'b'], net: 1, cost: 2,
  }));
  homey.settings.set(`days:${HOME_ID}`, days);
  homey.settings.set(`history:${HOME_ID}`, history);
  const text = JSON.stringify(buildBackup(homey));
  assert.ok(text.length < 1024 * 1024, `${text.length} bytes`);
  const parsed = parseBackup(text);
  assert.strictEqual(parsed.ok, true);
  restoreBackup(homey, parsed.backup);
  assert.deepStrictEqual(homey.settings.get(`days:${HOME_ID}`), days);
});

test('the API gives the recording and the backup, and a bad restore changes nothing', async () => {
  const homey = homeWithData();
  assert.strictEqual((await api.getRecording({ homey })).active, false);
  assert.strictEqual((await api.postRecording({ homey, body: { action: 'start' } })).active, true);
  assert.strictEqual((await api.postRecording({ homey, body: { action: 'stop' } })).active, false);
  assert.strictEqual((await api.postRecording({ homey, body: { action: 'nonsense' } })).active, false);
  recorderFor(homey).start();
  recorderFor(homey).add({ t: 1, tz: 'x', status: { homeId: HOME_ID } }, [], Date.now());
  assert.strictEqual((await api.getRecording({ homey, query: { text: '0' } })).text, '', 'the page asks for the state only');
  assert.match((await api.getRecording({ homey })).text, /home-1/, 'the copy button gets the text');
  assert.strictEqual((await api.postRecording({ homey, body: { action: 'stop' } })).text, '');
  const backup = await api.getBackup({ homey });
  assert.match(backup.filename, /^grid-rewards-backup-\d{4}-\d{2}-\d{2}\.json$/);
  assert.strictEqual(backup.homes, 1);
  assert.deepStrictEqual(await api.postRestore({ homey, body: { text: '{"app":"x"}' } }), { ok: false, reason: 'format' });
  assert.deepStrictEqual(await api.postRestore({ homey, body: {} }), { ok: false, reason: 'size' });
  assert.deepStrictEqual(await api.postRestore({ homey, body: { text: backup.text } }), { ok: true, restored: 1, skipped: 0 });
});

// --- #55: the questions ---

const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const pageScript = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)].map((m) => m[1])
  .find((s) => s.includes('function onHomeyReady'));

test('#55: a tab of questions, with every question and answer in every language', () => {
  const page = vm.createContext({});
  vm.runInContext(pageScript, page);
  const { labels } = require('../lib/history').getHistory({ homey: makeHomey() });
  const tabs = page.visibleTabs({ homes: [], batteries: [] }, labels).map((x) => x.id);
  assert.ok(tabs.includes('faq'), 'also without a home');
  const faq = page.renderTab('faq', { homes: [], batteries: [] }, labels, {});
  assert.strictEqual((faq.match(/<details>/g) || []).length, 34);
  assert.ok(!faq.includes('history.faq'), 'every text exists');
  assert.match(faq, /0 kr/);
  // Nothing from the texts is let through as markup.
  assert.ok(page.renderFaq({ faq_q1: '<b>x</b>', faq_a1: '<i>y</i>' }).includes('&lt;b&gt;'));
  for (const lang of ['en', 'sv', 'no', 'da', 'de', 'nl']) {
    const h = require(`../locales/${lang}.json`).history;
    for (let i = 1; i <= 34; i += 1) assert.ok(h[`faq_q${i}`] && h[`faq_a${i}`], `${lang} ${i}`);
    assert.ok(!('faq_q35' in h), `${lang}: a question past the count would never show`);
  }
});

// --- Found in the review ---

test('review: a session the app did not see still starts a new quiet period', () => {
  const w = { since: 0, lastMin: 0, seen: true };
  const r = quiet.step(w, { gridState: 'available', now: 1.2 * DAY, lastSessionAt: 1.1 * DAY });
  assert.strictEqual(r.watch.since, 1.1 * DAY);
  assert.ok(!r.fire || !quiet.crossed(r.fire, 1), 'the days before it do not count');
  // An older session changes nothing.
  assert.strictEqual(quiet.step(w, { gridState: 'available', now: 1.2 * DAY, lastSessionAt: -5 }).watch.since, 0);
});

test('review: the quiet period is not saved every minute during a session', async (t) => {
  const s = await setup(t);
  s.sub.emit('connected');
  await s.send('GridRewardDelivering', 10);
  await s.home._enqueue(() => s.home._tickDay());
  let writes = 0;
  const set = s.home.setStoreValue.bind(s.home);
  s.home.setStoreValue = (k, v) => { if (k === 'quietWatch') writes += 1; return set(k, v); };
  for (let i = 1; i <= 30; i += 1) {
    s.move(new Date(Date.now() + MIN).toISOString());
    await s.home._enqueue(() => s.home._tickDay());
  }
  assert.strictEqual(writes, 0);
});

test('review: a backup with markup, wrong types or odd keys is refused', () => {
  const good = buildBackup(homeWithData());
  const withHome = (data) => JSON.stringify({ ...good, homes: { [HOME_ID]: data } });
  const bad = [
    { history: [{ endedAt: 1, reward: 1, minutes: '<img src=x onerror=alert(1)>' }] },
    { history: [{ endedAt: 'x', reward: 1, minutes: 1 }] },
    { history: [{ reward: 1, minutes: 1 }] },
    { days: [{ date: 'yesterday', reward: 1 }] },
    { days: [{ date: '2026-11-19', reward: 1, sessions: '<b>' }] },
    { records: { home: { bestDay: { value: 9, at: '<script>' } } } },
    { tibbermonths: JSON.parse('{"__proto__": {"x": 1}}') },
  ];
  for (const data of bad) assert.deepStrictEqual(parseBackup(withHome(data)), { ok: false, reason: 'format' }, JSON.stringify(data).slice(0, 60));
  assert.deepStrictEqual(parseBackup('{"app":"tibber-grid-rewards","version":1,"homes":{"__proto__":{}}}'), { ok: false, reason: 'format' });
  assert.deepStrictEqual(parseBackup(withHome({ toString: 'x' })), { ok: false, reason: 'format' });
  assert.strictEqual(parseBackup(withHome({ days: [{ date: '2026-11-19', reward: 1, sessions: 1, minutes: 2 }] })).ok, true);
});

test('review: an old recording deletes itself', () => {
  const homey = makeHomey();
  const r = new Recorder(homey.settings);
  r.start(Date.now() - 30 * DAY);
  r.add({ t: 1, tz: 'x', status: { homeId: HOME_ID } }, [], Date.now() - 30 * DAY + 1000);
  r.stop(Date.now() - 29 * DAY);
  assert.strictEqual(new Recorder(homey.settings).summary().count, 1, 'kept for a while');
  const again = new Recorder(homey.settings);
  again.expireOld();
  assert.strictEqual(again.summary().count, 0);
  assert.strictEqual(homey.settings.get('recording'), null);
});

test('#69: after a catch-up one flow runs, in an ordinary minute each flow runs at its time', () => {
  const catchUp = { fromMin: 0, toMin: 3 * 1440 + 5 };
  assert.deepStrictEqual([1, 2, 3, 4].map((d) => quiet.crossed(catchUp, d)), [false, false, true, false]);
  // The minute by minute step, one threshold at a time.
  assert.strictEqual(quiet.crossed({ fromMin: 1439, toMin: 1440 }, 1), true);
  assert.strictEqual(quiet.crossed({ fromMin: 1440, toMin: 1441 }, 1), false);
  // A step of two minutes (a missed tick) is no catch-up.
  assert.strictEqual(quiet.crossed({ fromMin: 1438, toMin: 1440 }, 1), true);
  assert.strictEqual(quiet.crossed(null, 1), false);
});

// --- #68: a restore in parts ---

const { receivePart, PART_MAX } = require('../lib/backup');

test('#68: the parts of a restore come together in any order, and only the last answers with the text', () => {
  const uploads = new Map();
  const a = receivePart(uploads, { id: 'u1', part: 1, parts: 3, text: 'BB' }, 1000);
  assert.deepStrictEqual(a, { ok: true, done: false, received: 1 });
  receivePart(uploads, { id: 'u1', part: 0, parts: 3, text: 'AA' }, 2000);
  assert.deepStrictEqual(receivePart(uploads, { id: 'u1', part: 2, parts: 3, text: 'CC' }, 3000), { ok: true, done: true, text: 'AABBCC' });
  assert.strictEqual(uploads.size, 0);
});

test('#68: bad parts are refused, and old or too many unfinished uploads go', () => {
  const uploads = new Map();
  const bad = [
    { id: '', part: 0, parts: 1, text: 'x' }, { id: 'a b', part: 0, parts: 1, text: 'x' },
    { id: 'a', part: 1, parts: 1, text: 'x' }, { id: 'a', part: -1, parts: 2, text: 'x' }, { id: 'a', part: 0, parts: 101, text: 'x' },
    { id: 'a', part: 0, parts: 1, text: 5 }, { id: 'a', part: '0', parts: 1, text: 'x' }, null,
  ];
  for (const body of bad) assert.deepStrictEqual(receivePart(uploads, body, 0), { ok: false, reason: 'format' });
  assert.deepStrictEqual(receivePart(uploads, { id: 'a', part: 0, parts: 1, text: 'x'.repeat(PART_MAX + 1) }, 0), { ok: false, reason: 'size' });
  receivePart(uploads, { id: 'a', part: 0, parts: 2, text: 'x' }, 0);
  assert.strictEqual(receivePart(uploads, { id: 'a', part: 1, parts: 3, text: 'x' }, 1).reason, 'format', 'the number of parts cannot change');
  receivePart(uploads, { id: 'b', part: 0, parts: 2, text: 'x' }, 0);
  receivePart(uploads, { id: 'c', part: 0, parts: 2, text: 'x' }, 0);
  assert.strictEqual(receivePart(uploads, { id: 'd', part: 0, parts: 2, text: 'x' }, 0).reason, 'size');
  // After five minutes the old ones are dropped, so a new one can start.
  assert.strictEqual(receivePart(uploads, { id: 'd', part: 0, parts: 2, text: 'x' }, 6 * 60 * 1000).ok, true);
  assert.strictEqual(uploads.size, 1);
});

test('#68: a whole backup restored through the API in parts', async () => {
  const homey = homeWithData();
  const days = Array.from({ length: 400 }, (_, i) => ({
    date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), reward: i / 10, sessions: 3, minutes: 90,
  }));
  homey.settings.set(`days:${HOME_ID}`, days);
  const { text } = await api.getBackup({ homey });
  const fresh = makeHomey();
  fresh.drivers.registry['grid-reward'] = { getDevices: () => [{ getData: () => ({ id: HOME_ID }) }] };
  const SIZE = 5000;
  const parts = Math.ceil(text.length / SIZE);
  assert.ok(parts > 3);
  let last;
  for (let i = parts - 1; i >= 0; i -= 1) {
    last = await api.postRestore({ homey: fresh, body: { id: 'up1', part: i, parts, text: text.slice(i * SIZE, (i + 1) * SIZE) } });
    if (i > 0) assert.strictEqual(last.waiting, true);
  }
  assert.deepStrictEqual(last, { ok: true, restored: 1, skipped: 0 });
  assert.deepStrictEqual(fresh.settings.get(`days:${HOME_ID}`), days);
  // A bad text in parts changes nothing.
  const other = makeHomey();
  other.drivers.registry['grid-reward'] = { getDevices: () => [{ getData: () => ({ id: HOME_ID }) }] };
  const r = await api.postRestore({ homey: other, body: { id: 'up2', part: 0, parts: 1, text: '{"app":"x"}' } });
  assert.deepStrictEqual(r, { ok: false, reason: 'format' });
  assert.strictEqual(other.settings.get(`days:${HOME_ID}`), null);
});
