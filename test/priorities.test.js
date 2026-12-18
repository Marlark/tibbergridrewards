'use strict';

// The prioritised ideas of 2026-11-29: #36, #48, #47, #29, #7, #11, #1 and #4.
// (#66 is tested in battery.test.js.) Battery responses and Tibber's monthly
// figures below are SYNTHETIC.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');
const energyCheck = require('../lib/energyCheck');
const { forecastMonth, goalShare, isThisMonth } = require('../lib/forecast');
const { applyUpdate } = require('../lib/RewardTracker');
const { sessionMessage, dayMessage } = require('../lib/notifyText');
const monthly = require('../lib/monthlyRewards');
const { scrub, buildDiagnostics } = require('../lib/diagnostics');
const { getHistory } = require('../lib/history');
const { getStatus } = require('../widgets/grid-rewards/api');

const HOME_ID = '11111111-2222-3333-4444-555555555555';
const CAR_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const EMAIL = 'someone@example.com';

const status = (typename, month, extra = {}) => ({
  homeId: HOME_ID,
  state: { __typename: typename, ...extra },
  rewardCurrency: 'SEK',
  rewardCurrentMonth: month,
  rewardAllTime: 900,
});

/** A home with a car, at a time the test can move. */
async function setup(t, { at = '2026-11-20T12:00:00Z', settings = {}, query = null } = {}) {
  subs.length = 0;
  const clock = { now: Date.parse(at) };
  t.mock.method(Date, 'now', () => clock.now);
  t.mock.timers.enable({ apis: ['Date'], now: clock.now });
  const move = (iso) => { clock.now = Date.parse(iso); t.mock.timers.setTime(clock.now); };
  const homey = makeHomey();
  homey.manifest = { version: '9.9.9' };
  homey.version = '12.9.0';
  const home = new GridRewardDevice({
    homey, data: { id: HOME_ID }, store: { email: EMAIL, password: 'hunter2-secret' }, settings,
  });
  const car = new FlexDevice({ homey, data: { id: CAR_ID, homeId: HOME_ID, kind: 'vehicle' } });
  car.getName = () => 'Volvo EX30';
  home.getName = () => 'Grid Rewards – Storgatan 1';
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  await home.onInit();
  await car.onInit();
  if (query) home.client.query = query;
  const sub = subs[0];
  const send = async (s) => { sub.emit('data', s); await home._queue; };
  const fired = (id) => homey.triggered.filter((x) => x.id === id);
  return {
    homey, home, car, sub, send, move, fired,
  };
}

// --- #36: the unit of the battery's energy ---

const quarter = (i) => new Date(Date.parse('2026-11-20T00:00:00Z') + i * 15 * 60000).toISOString();

/** Four hours of charging at 2000 W: 8 kWh, or 80 % points of a 10 kWh battery. */
const charging = (value) => ({
  flow: Array.from({ length: 17 }, (_, i) => ({ time: quarter(i), charged: value, discharged: 0 })),
  soc: Array.from({ length: 17 }, (_, i) => ({ time: quarter(i), soc: 10 + i * 5 })),
});

test('#36: the unit is the one that matches how the charge level moved', () => {
  const now = Date.parse(quarter(40));
  for (const [value, unit] of [[2000, 'W'], [500, 'Wh'], [0.5, 'kWh']]) {
    const sample = { ...energyCheck.sampleOf({ ...charging(value), now }), date: '2026-11-20' };
    assert.strictEqual(sample.swing, 80);
    const v = energyCheck.verdict(sample, 10);
    assert.deepStrictEqual([v.unit, v.fits, v.percent], [unit, true, 100]);
  }
  // Twice the capacity: no unit fits.
  const sample = { ...energyCheck.sampleOf({ ...charging(2000), now }), date: '2026-11-20' };
  assert.strictEqual(energyCheck.verdict(sample, 20).fits, false);
  assert.strictEqual(energyCheck.verdict(sample, 0), null);
});

test('#36: quarters that may still change, and gaps, are left out; the best sample is kept', () => {
  // The last pair ends at quarter 16: final 30 minutes after that.
  assert.strictEqual(energyCheck.sampleOf({ ...charging(2000), now: Date.parse(quarter(16)) }).swing, 70);
  const gap = charging(2000);
  gap.soc.splice(5, 1);
  assert.strictEqual(energyCheck.sampleOf({ ...gap, now: Date.parse(quarter(40)) }).swing, 70);

  const best = energyCheck.keepBest(null, { swing: 60, raw: 1 }, '2026-11-01');
  assert.strictEqual(energyCheck.keepBest(best, { swing: 10, raw: 1 }, '2026-11-02'), best);
  assert.strictEqual(energyCheck.keepBest(best, { swing: 40, raw: 1 }, '2026-11-02'), best);
  assert.strictEqual(energyCheck.keepBest(best, { swing: 40, raw: 1 }, '2026-12-15').swing, 40, 'old: replaced');
  assert.strictEqual(energyCheck.keepBest(null, { swing: 19, raw: 1 }, '2026-11-02'), null);
});

test('#36: the battery shows the result in its settings and changes no kWh', async (t) => {
  const now = Date.parse('2026-11-20T12:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const homey = makeHomey();
  const { flow, soc } = charging(2000);
  const response = {
    me: {
      home: {
        battery: { aggregatedHistory: { periods: [] } },
        batteryTimeline: {
          energyFlow: { items: flow.map((q) => ({ kind: 'ACTUAL', ...q })) },
          stateOfCharge: { items: soc.map((p) => ({ kind: 'ACTUAL', time: p.time, stateOfCharge: p.soc })) },
        },
      },
    },
  };
  homey.drivers.registry['grid-reward'] = {
    getDevices: () => [{
      client: { query: async () => response }, problem: null, getData: () => ({ id: 'h1' }), getFlexDevices: () => [],
    }],
  };
  const device = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  await device.onInit();
  assert.strictEqual(device.getSetting('kwh_check'), 'Off: enter the battery\'s capacity');
  await device._pollBattery();
  const charged = device.getCapabilityValue('battery_charged_today');

  // The capacity is entered: shown shortly after the settings are saved.
  device._settings.battery_capacity = 10;
  await device.onSettings({ newSettings: { battery_capacity: 10 }, changedKeys: ['battery_capacity'] });
  await homey.timers.filter((x) => x.ms === 1000).pop().fn();
  await new Promise((r) => setImmediate(r));
  assert.match(device.getSetting('kwh_check'), /fit W: 100 %/);
  await device._pollBattery();
  assert.strictEqual(device.getCapabilityValue('battery_charged_today'), charged);
  assert.strictEqual(device.getDiagnostics()['kWh check'].unit, 'W');
});

// --- #48: the latest error and connection close ---

test('#48: the home\'s settings show the latest error and why the connection closed', async (t) => {
  const { home, sub } = await setup(t);
  sub.emit('error', new Error(`Circuit breaker open for ${HOME_ID}`));
  sub.emit('disconnected', {
    code: 1001, reason: '', at: Date.parse('2026-11-20T09:42:00Z'), minutes: 11,
  });
  await home._queue;
  assert.match(home.getSetting('conn_last_error'), /^Error: Circuit breaker open for <(id|hidden)> \(.+\)$/);
  assert.match(home.getSetting('conn_last_close'), /^1001 .*server.*after 11 min \(.*10:42.*\)$/i);
  sub.emit('disconnected', {
    code: 4999, reason: 'Bye', at: Date.parse('2026-11-20T09:43:00Z'), minutes: null,
  });
  assert.match(home.getSetting('conn_last_close'), /^4999 .*"Bye", before the connection was ready/i);
  // Kept over a restart.
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(home.getStoreValue('lastClose').code, 4999);
});

// --- #47: diagnostics ---

test('#47: scrub removes e-mail addresses, ids, tokens and given secrets', () => {
  const text = scrub(`user ${EMAIL} car ${CAR_ID} Bearer abc.def eyJhbGciOi.eyJzdWIi.sig key 9f8e7d6c5b4a39281706 Storgatan`, ['Storgatan']);
  for (const secret of [EMAIL, CAR_ID, 'abc.def', 'eyJhbGciOi', '9f8e7d6c5b4a39281706', 'Storgatan']) {
    assert.ok(!text.includes(secret), secret);
  }
  assert.strictEqual(scrub('Circuit breaker open'), 'Circuit breaker open');
});

test('#47: a device that fails does not stop the report', () => {
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = {
    getDevices: () => [{ getData: () => ({ id: HOME_ID }), getDiagnostics: () => { throw new Error(`broke ${HOME_ID}`); } }],
  };
  const text = buildDiagnostics(homey);
  assert.match(text, /could not be read: broke <hidden>/);
});

test('#47: the report has the version, status and codes, but no names, ids or e-mail', async (t) => {
  const {
    homey, home, car, sub, send,
  } = await setup(t);
  await send(status('GridRewardAvailable', 10));
  sub.emit('error', new Error(`Login failed for ${EMAIL}, Volvo EX30 ${CAR_ID} in Grid Rewards – Storgatan 1`));
  sub.emit('vehicle', { isAlive: false, chargingStatus: 'brand_new_status' }, CAR_ID);
  await home._queue;
  const text = buildDiagnostics(homey);
  assert.match(text, /App version: 9\.9\.9/);
  assert.match(text, /home-1/);
  assert.match(text, /car-1 \(home-1\)/);
  assert.match(text, /latest error: .*Login failed/);
  assert.match(text, /unknown codes: charging_status: brand_new_status/);
  for (const secret of [EMAIL, 'hunter2-secret', HOME_ID, CAR_ID, 'Volvo EX30', 'Storgatan']) {
    assert.ok(!text.includes(secret), secret);
  }
  assert.ok(car.getStoreValue('unknownCodes').length === 1);
});

// --- #29: the car's charging status ---

test('#29: the car shows its status; the card runs when it changes, not at the first one', async (t) => {
  const {
    home, car, sub, fired,
  } = await setup(t);
  const report = async (state) => {
    sub.emit('vehicle', { isAlive: false, ...state }, CAR_ID);
    await home._queue;
  };
  await report({ chargingStatus: 'not_charging', smartChargingStatus: 'on' });
  assert.strictEqual(car.getCapabilityValue('flex_charging_status'), 'Not charging');
  assert.strictEqual(car.getCapabilityValue('flex_smart_charging_status'), 'On');
  assert.strictEqual(fired('flex_charging_status_changed').length, 0);

  await report({ chargingStatus: 'charging', smartChargingStatus: 'on' });
  await report({ chargingStatus: 'charging', smartChargingStatus: 'on' });
  assert.deepStrictEqual(fired('flex_charging_status_changed').map((x) => x.tokens), [{ status: 'Charging', status_code: 'charging' }]);

  // No status: "-", not the old one, and the same status afterwards is not a change.
  await report({ chargingStatus: null });
  assert.strictEqual(car.getCapabilityValue('flex_charging_status'), '-');
  await report({ chargingStatus: 'charging' });
  assert.strictEqual(fired('flex_charging_status_changed').length, 1);

  await report({ chargingStatus: 'waiting_for_grid' });
  assert.strictEqual(car.getCapabilityValue('flex_charging_status'), 'Waiting for grid');
});

// --- #11: ready notification texts ---

test('#11: the texts name the car or battery and the reason', () => {
  const homey = makeHomey();
  assert.strictEqual(sessionMessage(homey, {
    reward: 2.5, minutes: 50, names: ['Volvo', 'Battery'], reason: 'excess', unit: 'kr',
  }), 'Grid Rewards: 2.50 kr in 50 min from Volvo + Battery (Excess power in the grid)');
  assert.strictEqual(sessionMessage(homey, { reward: 1, minutes: 5, unit: '€' }), 'Grid Rewards: €1.00 in 5 min');
  assert.strictEqual(dayMessage(homey, {
    date: '2026-11-28', reward: 16.64, sessions: 5, minutes: 190, names: ['Volvo'], unit: 'kr',
  }), 'Grid Rewards 2026-11-28: 16.64 kr, sessions: 5, 190 min from Volvo');
});

test('#11: the session and day cards carry the text, for the home and the car', async (t) => {
  const {
    homey, home, send, move, fired,
  } = await setup(t);
  const flex = (typename) => ({
    flexDevices: [{
      __typename: 'GridRewardVehicle', kind: 'vehicle', vehicleId: CAR_ID, shortName: 'EX30', state: { __typename: typename },
    }],
  });
  await send({ ...status('GridRewardAvailable', 40), ...flex('GridRewardAvailable') });
  await send({ ...status('GridRewardDelivering', 40, { reason: 'excess' }), ...flex('GridRewardDelivering') });
  move('2026-11-20T12:30:00Z');
  await send({ ...status('GridRewardAvailable', 41), ...flex('GridRewardAvailable') });
  move('2026-11-20T12:31:00Z');
  await send({ ...status('GridRewardAvailable', 42), ...flex('GridRewardAvailable') });
  const expected = 'Grid Rewards: 2.00 kr in 30 min from Volvo EX30 (Excess power in the grid)';
  assert.strictEqual(fired('session_ended')[0].tokens.message, expected);
  assert.strictEqual(fired('flex_session_ended')[0].tokens.message, expected);

  move('2026-11-20T23:00:30Z'); // just after midnight in Stockholm
  homey.timers.find((x) => x.ms === 60 * 1000 && !x.cleared).fn();
  await home._queue;
  assert.strictEqual(fired('daily_summary')[0].tokens.message,
    'Grid Rewards 2026-11-20: 2.00 kr, sessions: 1, 30 min from Volvo EX30');
});

// --- #1 and #4: forecast and monthly goal ---

test('#1: the average per day, today counted whole; not on the first two days', () => {
  assert.strictEqual(forecastMonth(400, '2026-11-20'), 600);
  assert.strictEqual(forecastMonth(100, '2026-02-10'), 280);
  assert.strictEqual(forecastMonth(50, '2026-11-02'), null);
  assert.strictEqual(forecastMonth(null, '2026-11-20'), null);
  assert.deepStrictEqual([goalShare(450, 600), goalShare(599.9, 600), goalShare(700, 600), goalShare(5, 0)], [75, 99, 116, null]);
});

test('#1: last month\'s total is not this month\'s until Tibber has reset it', () => {
  const apply = (state, month, dayKey) => applyUpdate(state, {
    month, gridState: 'available', dayKey, now: 0,
  }).state;
  let s = apply({}, 500, '2026-11-30');
  s = apply(s, 500, '2026-12-01');
  assert.strictEqual(isThisMonth(s, '2026-12'), false);
  s = apply(s, 0, '2026-12-01');
  assert.strictEqual(isThisMonth(s, '2026-12'), true);
  // A month that ended on 0 has nothing to reset.
  let zero = apply({}, 0, '2026-11-30');
  zero = apply(zero, 0, '2026-12-01');
  zero = apply(zero, 12, '2026-12-03');
  assert.strictEqual(isThisMonth(zero, '2026-12'), true);
});

test('#1: the new code leaves "today" alone at a late reset and at a later correction', () => {
  let state = {};
  const today = (month, dayKey) => {
    const r = applyUpdate(state, {
      month, gridState: 'available', dayKey, now: 0,
    });
    state = r.state;
    return r.today;
  };
  today(20, '2026-11-30');
  today(18.5, '2026-12-01'); // the reset, late, after a session
  assert.strictEqual(isThisMonth(state, '2026-12'), true);
  today(30, '2026-12-14');
  today(30, '2026-12-15');
  assert.strictEqual(today(24, '2026-12-15'), 0, 'a correction is not the whole month');
  // A month that ended on 0 has nothing to reset.
  state = {};
  today(0, '2026-11-30');
  today(5, '2026-12-03');
  assert.strictEqual(isThisMonth(state, '2026-12'), true);
});

test('#4: no goal value or card on the first days, even if Tibber corrects the old total', async (t) => {
  const {
    home, send, move, fired,
  } = await setup(t, { at: '2026-11-30T12:00:00Z', settings: { month_goal: 500 } });
  await send(status('GridRewardAvailable', 510));
  assert.strictEqual(fired('month_goal_reached').length, 1);
  move('2026-12-01T08:00:00Z');
  await send(status('GridRewardAvailable', 509.8)); // looks like the reset
  assert.strictEqual(home.getCapabilityValue('grid_reward_goal_share'), null);
  assert.strictEqual(fired('month_goal_reached').length, 1);
  await send(status('GridRewardAvailable', 0));
  move('2026-12-03T08:00:00Z');
  await send(status('GridRewardAvailable', 505));
  assert.strictEqual(fired('month_goal_reached').length, 2, "December's own card");
});

test('#1 and #4: values, the goal card once a month, and nothing at the change of month', async (t) => {
  const {
    homey, home, send, move, fired,
  } = await setup(t, { settings: { month_goal: 600 } });
  await send(status('GridRewardAvailable', 400));
  assert.strictEqual(home.getCapabilityValue('grid_reward_forecast_month'), 600);
  assert.strictEqual(home.getCapabilityValue('grid_reward_goal_share'), 66);
  assert.strictEqual(fired('month_goal_reached').length, 0);

  await send(status('GridRewardAvailable', 610));
  await send(status('GridRewardAvailable', 620));
  assert.deepStrictEqual(fired('month_goal_reached').map((x) => x.tokens), [{ month: 610, goal: 600, basis: 'reward' }]);

  const widget = await getStatus({ homey });
  assert.deepStrictEqual([widget.forecast, widget.goal, widget.goalShare, widget.forecastShare], [930, 600, 103, 155]);

  // 1 December, before Tibber's reset.
  move('2026-12-01T08:00:00Z');
  await send(status('GridRewardAvailable', 620));
  assert.strictEqual(home.getCapabilityValue('grid_reward_forecast_month'), null);
  assert.strictEqual(home.getCapabilityValue('grid_reward_goal_share'), null);
  assert.strictEqual(fired('month_goal_reached').length, 1);

  await send(status('GridRewardAvailable', 0));
  move('2026-12-05T08:00:00Z');
  await send(status('GridRewardAvailable', 601));
  assert.strictEqual(fired('month_goal_reached').length, 2, 'a new month');
});

test('#10: a goal for the net counts the net, not the reward; one card a month, with the basis in a token', async (t) => {
  const {
    home, send, fired,
  } = await setup(t, { settings: { month_goal: 40, month_goal_basis: 'net' } });
  const month = home._monthOf(Date.now());
  const net = async (value) => { home.store.addProfit(month, { home: value }); await home._publishOutlook(); };
  await send(status('GridRewardAvailable', 900)); // a big reward does not reach a goal of 40 net
  assert.strictEqual(fired('month_goal_reached').length, 0);
  assert.strictEqual(home.getCapabilityValue('grid_reward_goal_share'), null, 'no session with a net yet');
  await net(20);
  assert.strictEqual(home.getCapabilityValue('grid_reward_goal_share'), 50);
  assert.strictEqual(fired('month_goal_reached').length, 0);
  await net(25);
  await net(5);
  assert.deepStrictEqual(fired('month_goal_reached').map((x) => x.tokens), [{ month: 45, goal: 40, basis: 'net' }]);
});

test('#10: switching the basis counts as a new goal: no card for a net that is already over it', async (t) => {
  const { home, send, fired } = await setup(t, { settings: { month_goal: 40 } });
  await send(status('GridRewardAvailable', 10));
  home.store.addProfit(home._monthOf(Date.now()), { home: 60 });
  await home.onSettings({ newSettings: { month_goal: 40, month_goal_basis: 'net' }, changedKeys: ['month_goal_basis'] });
  await home._queue;
  assert.strictEqual(home.goalBasis, 'net');
  assert.strictEqual(home.getCapabilityValue('grid_reward_goal_share'), 150);
  assert.strictEqual(fired('month_goal_reached').length, 0);
});

test('#4: a goal already passed when it is set runs no card; 0 removes the value', async (t) => {
  const { home, send, fired } = await setup(t);
  await send(status('GridRewardAvailable', 400));
  await home.onSettings({ newSettings: { month_goal: 300 }, changedKeys: ['month_goal'] });
  await home._queue;
  assert.strictEqual(home.getCapabilityValue('grid_reward_goal_share'), 133);
  assert.strictEqual(fired('month_goal_reached').length, 0);

  await home.onSettings({ newSettings: { month_goal: 500 }, changedKeys: ['month_goal'] });
  await home._queue;
  await send(status('GridRewardAvailable', 505));
  assert.strictEqual(fired('month_goal_reached').length, 1);

  await home.onSettings({ newSettings: { month_goal: 0 }, changedKeys: ['month_goal'] });
  await home._queue;
  assert.strictEqual(home.hasCapability('grid_reward_goal_share'), false);
});

// --- #7: months, Tibber's and the app's ---

/** Tibber's two queries, with one total per month. */
function tibber(totals, { calls = [], failOn = null, wrongMonth = null } = {}) {
  return async (query, vars) => {
    if (query === monthly.HISTORY_QUERY) {
      return { me: { home: { gridRewardsHistory: { valuesFrom: `${Object.keys(totals)[0]}-28T07:58:14+01:00` } } } };
    }
    const key = vars.from.slice(0, 7);
    calls.push(key);
    if (key === failOn) throw new Error('GraphQL: broke');
    return {
      me: {
        home: {
          gridRewardsHistoryPeriod: {
            from: `${key === wrongMonth ? '2020-01' : key}-01T00:00:00+01:00`, totalReward: totals[key], batteryRewards: totals[key] - 1, vehicleRewards: null, currency: 'SEK',
          },
        },
      },
    };
  };
}

const TOTALS = {
  '2026-09': 100, '2026-10': 200, '2026-11': 300,
};

test('#7: one request per month; old months only once more, this and last month daily', async () => {
  const calls = [];
  const run = async (cache, at, currentMonth = '2026-11') => monthly.refreshMonths({
    query: tibber(TOTALS, { calls }), homeId: 'h1', cache, currentMonth, now: Date.parse(at),
  });
  const first = await run(null, '2026-11-20T10:00:00Z');
  assert.deepStrictEqual(calls.splice(0), ['2026-09', '2026-10', '2026-11']);
  assert.deepStrictEqual(first.cache.months['2026-10'].battery, 199);
  assert.strictEqual(first.cache.months['2026-10'].vehicle, null);

  await run(first.cache, '2026-11-20T16:00:00Z');
  assert.deepStrictEqual(calls.splice(0), [], 'fresh enough; September is final');
  await run(first.cache, '2026-11-21T10:00:00Z');
  assert.deepStrictEqual(calls.splice(0), ['2026-10', '2026-11']);

  assert.strictEqual(monthly.monthsBetween('2020-01', '2026-11').length, monthly.MONTHS_MAX);
});

test('#7: an error keeps what was read; an answer for another month is not saved', async () => {
  const broken = await monthly.refreshMonths({
    query: tibber(TOTALS, { failOn: '2026-10' }), homeId: 'h1', cache: null, currentMonth: '2026-11', now: 1e12,
  });
  assert.match(broken.error.message, /broke/);
  assert.deepStrictEqual(Object.keys(broken.cache.months), ['2026-09', '2026-11'], 'one month does not hold up the rest');
  const wrong = await monthly.refreshMonths({
    query: tibber(TOTALS, { wrongMonth: '2026-10' }), homeId: 'h1', cache: null, currentMonth: '2026-11', now: 1e12,
  });
  assert.deepStrictEqual(Object.keys(wrong.cache.months), ['2026-09', '2026-11']);
});

test('#7: the app\'s total per month with today, and a mark when days are missing', () => {
  const day = (date, reward) => ({
    date, reward, sessions: 1, minutes: 10,
  });
  const days = [day('2026-11-02', 5), day('2026-11-01', 4), day('2026-10-31', 3)];
  const rows = monthly.monthTable({
    days, today: day('2026-11-03', 1), cache: { months: { '2026-09': { total: 100, battery: 90, vehicle: 10 } } }, todayKey: '2026-11-03',
  });
  assert.deepStrictEqual(rows.map((r) => [r.month, r.app && r.app.reward, r.app && r.app.partial, r.tibber && r.tibber.total]), [
    ['2026-11', 10, false, null], ['2026-10', 3, true, null], ['2026-09', null, null, 100],
  ]);
});

test('#7: the home fetches the months and the history page shows them', async (t) => {
  const {
    homey, home, send,
  } = await setup(t, { query: tibber(TOTALS) });
  await send(status('GridRewardAvailable', 40));
  await send(status('GridRewardAvailable', 43));
  await home._refreshMonths();
  const data = getHistory({ homey });
  const rows = data.homes[0].months;
  assert.deepStrictEqual(rows.map((r) => r.month), ['2026-11', '2026-10', '2026-09']);
  assert.strictEqual(rows[0].tibber.total, 300);
  assert.strictEqual(rows[0].app.reward, 3);

  // The page's own code.
  const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8');
  const script = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)].map((m) => m[1])
    .find((s) => s.includes('function onHomeyReady'));
  const page = vm.createContext({});
  vm.runInContext(script, page);
  const tabs = page.visibleTabs(data, data.labels).map((x) => x.id);
  assert.ok(tabs.includes('months'));
  const table = page.renderTab('months', data, data.labels, {});
  assert.match(table, /Tibber&#39;s total|Tibber's total/);
  assert.match(table, /300\.00|300,00/);
});

test('#7: Tibber\'s errors never make the home unavailable', async (t) => {
  const { home } = await setup(t, { query: async () => { throw new Error('Circuit breaker open'); } });
  await home._refreshMonths();
  assert.strictEqual(home.available, true);
  assert.ok(home.logs.some((l) => /Monthly totals from Tibber: Circuit breaker open/.test(l)));
});

// --- #1: does the app's month fit Tibber's? ---

test('#1: a finished month is judged by its difference; the month in progress and partial months are not', () => {
  const app = (reward, partial = false) => ({ reward, sessions: 1, minutes: 1, partial });
  const cmp = (a, total, current = false) => monthly.compareMonth({ app: a, tibber: total === null ? null : { total }, current });
  assert.deepStrictEqual(cmp(app(100.4), 100), { state: 'match', diff: 0.4 });
  assert.deepStrictEqual(cmp(app(99.5), 100), { state: 'match', diff: -0.5 }, 'half a krona either way');
  assert.deepStrictEqual(cmp(app(101), 100), { state: 'check', diff: 1 });
  assert.strictEqual(cmp(app(5001), 5000).state, 'match', '0.1 % of a large total');
  assert.strictEqual(cmp(app(5006), 5000).state, 'check');
  assert.deepStrictEqual(cmp(app(101), 100, true), { state: 'running', diff: 1 });
  assert.deepStrictEqual(cmp(app(50, true), 100), { state: 'partial', diff: -50 });
  assert.deepStrictEqual(cmp(null, 100), { state: 'none', diff: null });
  assert.deepStrictEqual(cmp(app(10), null), { state: 'none', diff: null });
});

test('#35: just after midnight the tracker\'s day counts as today, so the month is not "days missing"', () => {
  assert.strictEqual(monthly.tableToday('2026-11-30', '2026-12-01'), '2026-11-30', 'one day behind');
  assert.strictEqual(monthly.tableToday('2026-12-01', '2026-12-01'), '2026-12-01', 'rolled');
  assert.strictEqual(monthly.tableToday('2026-11-28', '2026-12-01'), '2026-12-01', 'more than one day behind');
  assert.strictEqual(monthly.tableToday(null, '2026-12-01'), '2026-12-01', 'no tracker day');
  assert.strictEqual(monthly.tableToday('2026-12-31', '2027-01-01'), '2026-12-31', 'over New Year');
  const day = (date, reward) => ({
    date, reward, sessions: 1, minutes: 10,
  });
  const days = [];
  for (let d = 1; d <= 29; d += 1) days.push(day(`2026-11-${String(d).padStart(2, '0')}`, 10));
  const cache = { months: { '2026-11': { total: 300, battery: 300, vehicle: 0 } } };
  const state = (todayKey, today) => monthly.monthTable({
    days, today, cache, todayKey,
  }).find((r) => r.month === '2026-11').check.state;
  assert.strictEqual(state('2026-12-01', null), 'partial', 'the old way: 30 November dropped');
  assert.strictEqual(state(monthly.tableToday('2026-11-30', '2026-12-01'), day('2026-11-30', 10)), 'running', 'the new way');
});

test('#1: monthTable gives each row its check, and the page writes one sentence for it', () => {
  const day = (date, reward) => ({
    date, reward, sessions: 1, minutes: 10,
  });
  const rows = monthly.monthTable({
    days: [day('2026-10-01', 60), day('2026-10-02', 40.4), day('2026-11-01', 3)],
    today: day('2026-11-02', 1),
    cache: { months: { '2026-10': { total: 100, battery: 90, vehicle: 10 }, '2026-11': { total: 4.5, battery: 4, vehicle: 0.5 } } },
    todayKey: '2026-11-02',
  });
  const by = Object.fromEntries(rows.map((r) => [r.month, r.check]));
  assert.strictEqual(by['2026-11'].state, 'running');
  assert.strictEqual(by['2026-10'].state, 'partial', 'only 2 of 31 days saved');
  const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8');
  const script = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('function onHomeyReady'));
  const page = vm.createContext({});
  vm.runInContext(script, page);
  const L = {
    month_match: 'Matches ({diff})', month_check: 'Check {diff}', month_running: 'Running {diff}', month_partial: 'Partial',
  };
  assert.match(vm.runInContext('checkText', page)({ state: 'check', diff: 1.25 }, L), /month-bad.*Check \+1[.,]25/);
  assert.match(vm.runInContext('checkText', page)({ state: 'match', diff: -0.2 }, L), /Matches \([-\u2212]0[.,]20/);
  assert.strictEqual(vm.runInContext('checkText', page)({ state: 'none', diff: null }, L), '');
});

// --- #5: the session list can be filtered on the reason ---

test('#5: the list shows only the sessions of the chosen reason, with their own total, and says when there are none', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8');
  const script = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('function onHomeyReady'));
  const page = vm.createContext({});
  vm.runInContext(script, page);
  const session = (reason, reward, devices) => ({
    when: 'x', reward, minutes: 5, reason, reasonText: reason, devices, net: null,
  });
  const home = {
    id: 'h1',
    devices: ['My car', 'My battery'],
    days: [],
    sessions: [session('excess', 1, ['My car']), session('shortage', 4, ['My battery']), session('excess', 2, ['My battery']), session('excess, other', 8, ['My car'])],
  };
  const L = new Proxy({}, { get: (o, k) => String(k) });
  const f = vm.runInContext('filtered', page);
  assert.deepStrictEqual([f(home, '').list.length, f(home, '', 'excess').list.length, f(home, '', 'shortage').list.length], [4, 3, 1]);
  assert.strictEqual(f(home, '', 'excess').total, 11);
  assert.strictEqual(f(home, 'My car', 'excess').total, 9, 'the car and the reason together');
  assert.strictEqual(f(home, 'My car', 'shortage').list.length, 0);
  const render = vm.runInContext('renderSessionList', page);
  const out = render(home, L, '', f(home, '', 'shortage'), 'new', 'shortage');
  assert.match(out, /class="reason-filter"/);
  assert.match(out, /<option value="shortage" selected>/);
  assert.doesNotMatch(render(home, L, 'My car', f(home, 'My car', 'shortage'), 'new', 'shortage'), /<tbody>/);
  assert.match(render(home, L, 'My car', f(home, 'My car', 'shortage'), 'new', 'shortage'), /<p class="muted">empty<\/p>/);
});
