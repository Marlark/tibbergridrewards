'use strict';

// The tenth list (2026-12-05): #11 (a card when the session's net is known), #12 (the battery's
// energy must be seen twice), #10 (the demand charge), #13 (a session across midnight is split per
// day), #18 (one shared minute tick) and #14 (demo mode). All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');
const {
  estimate, estimateByDay, batteryEnergy,
} = require('../lib/profit');

const H = 3600 * 1000;
const Q = 15 * 60 * 1000;
const DAY = Date.parse('2026-11-23T23:00:00Z'); // local midnight in Stockholm, 24 Nov
const at = (h) => DAY + h * H;
const dayOf = (ms) => DAY + Math.floor((ms - DAY) / (24 * H)) * 24 * H;

/** Hourly prices over three local days; `energy(h)` gives the price of the hour h counted from DAY. */
const prices = (energy) => Array.from({ length: 72 }, (_, i) => i - 24).map((h) => ({
  startsAt: new Date(at(h)).toISOString(), energy: energy(h), total: energy(h) + 1,
}));

/** Quarters between two hours, each with `wh` of `field`. */
const quarters = (fromH, toH, wh, field) => {
  const out = [];
  for (let t = at(fromH); t < at(toH); t += Q) out.push({ time: new Date(t).toISOString(), charged: 0, discharged: 0, [field]: wh });
  return out;
};

// --- #12: energy seen in one fetch only is not final ---

test('#12: a quarter seen only in the latest fetch is not final, one seen before is', () => {
  const ener = (wh) => wh / 1000;
  const q = (since) => ({
    time: new Date(at(10)).toISOString(), charged: 0, discharged: 1000, since,
  });
  const fetched = at(10.5);
  const first = batteryEnergy([q(fetched)], at(10), at(10.25) + 3000, ener, fetched);
  assert.match(first.missing, /seen only once/);
  const second = batteryEnergy([q(fetched - 300000)], at(10), at(10.25) + 3000, ener, fetched);
  assert.strictEqual(second.discharged, 1);
  // Without the mark (an older caller) nothing changes.
  const plain = batteryEnergy([{ ...q(undefined), since: undefined }], at(10), at(10.25) + 3000, ener, fetched);
  assert.strictEqual(plain.discharged, 1);
});

test('#12: the battery marks when each quarter was first seen with its values, and a change starts again', async () => {
  const homey = makeHomey();
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  const a = [{ time: new Date(at(10)).toISOString(), charged: 0, discharged: 1000 }];
  assert.strictEqual(battery._markSeen(a, at(11))[0].since, at(11));
  assert.strictEqual(battery._markSeen(a, at(11.1))[0].since, at(11), 'the same values: the first time stays');
  const changed = [{ ...a[0], discharged: 1100 }];
  assert.strictEqual(battery._markSeen(changed, at(11.2))[0].since, at(11.2), 'a change starts again');
  // Quarters a day old are forgotten.
  battery._markSeen([], at(11 + 25));
  assert.strictEqual(battery._quarterSeen.size, 0);
});

// --- #10: the demand charge ---

test('#10: a charge from the grid costs the demand charge times its power, a discharge does not', () => {
  const input = {
    kind: 'battery', reason: 'excess', reward: 5, startedAt: at(10), endedAt: at(11), prices: prices(() => 1), dayStart: DAY, dayEnd: DAY + 24 * H,
    actual: quarters(10, 11, 2000, 'charged'), wear: 0,
  };
  const off = estimate(input);
  const on = estimate({ ...input, demandCharge: 10 });
  // 2 kWh in a quarter is 8 kW of charging power.
  assert.strictEqual(Math.round((on.cost - off.cost) * 100) / 100, 80);
  assert.strictEqual(Math.round((off.net - on.net) * 100) / 100, 80);
  const discharge = {
    ...input, reason: 'shortage', actual: quarters(10, 11, 2000, 'discharged'),
  };
  assert.strictEqual(estimate({ ...discharge, demandCharge: 10 }).cost, estimate(discharge).cost);
  // A car is charged at its own power.
  const car = {
    kind: 'vehicle', reason: 'excess', reward: 5, startedAt: at(10), endedAt: at(11), prices: prices(() => 1), dayStart: DAY, dayEnd: DAY + 24 * H, carKw: 7,
  };
  assert.strictEqual(Math.round((estimate({ ...car, demandCharge: 2 }).cost - estimate(car).cost) * 100) / 100, 14);
});

// --- #13: a session across midnight ---

test('#13: a session across midnight is split, each part against its own day', () => {
  // Today is cheap in the evening, tomorrow's evening is dear; the session discharges from 23:30 to 00:30.
  const energy = (h) => (h < 24 ? 1 : 3);
  const input = {
    kind: 'battery', reason: 'shortage', reward: 4, startedAt: at(23.5), endedAt: at(24.5), prices: prices(energy), actual: quarters(23.5, 24.5, 1000, 'discharged'), wear: 0,
  };
  const split = estimateByDay(input, dayOf);
  assert.strictEqual(split.discharged, 4);
  // Both halves are in a day whose dearest hour is later than the price now: 23:30 day 0, 00:30 day 1.
  const whole = estimate({ ...input, dayStart: DAY, dayEnd: DAY + 26 * H });
  assert.ok(Number.isFinite(split.net) && Number.isFinite(whole.net));
  assert.notStrictEqual(split.net, whole.net, 'not the same as one window for the whole session');
  // The two parts add up to the whole reward.
  const half = (a, b, reward) => estimate({
    ...input, startedAt: a, endedAt: b, reward, dayStart: dayOf(a), dayEnd: dayOf(a) + 24 * H,
  });
  const parts = half(at(23.5), at(24), 2).net + half(at(24), at(24.5), 2).net;
  assert.strictEqual(Math.round(split.net * 100) / 100, Math.round(parts * 100) / 100);
});

test('#13: a session within one day is the same as before, and a part under a minute is not split off', () => {
  const input = {
    kind: 'battery', reason: 'shortage', reward: 4, startedAt: at(17), endedAt: at(18), prices: prices((h) => (h % 24) / 10), actual: quarters(17, 18, 1000, 'discharged'), wear: 0.5,
  };
  assert.deepStrictEqual(
    estimateByDay(input, dayOf),
    estimate({ ...input, dayStart: DAY, dayEnd: DAY + 26 * H }),
  );
  // 30 seconds after midnight: one window, as before.
  const edge = {
    ...input, startedAt: at(23.5), endedAt: at(24) + 30000, actual: quarters(23.5, 24.5, 1000, 'discharged'),
  };
  assert.deepStrictEqual(estimateByDay(edge, dayOf), estimate({ ...edge, dayStart: DAY, dayEnd: DAY + 26 * H }));
  // A missing part makes the whole one missing.
  const gap = {
    ...input, startedAt: at(23.5), endedAt: at(24.5), actual: quarters(23.5, 24, 1000, 'discharged'),
  };
  assert.ok(estimateByDay(gap, dayOf).missing);
});

// --- #11: the card when the net is known ---

test('#11: the home and each device get a card when the net is known', async (t) => {
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@b.se', password: 'pw' }, settings: {} });
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [battery] };
  await home.onInit();
  await battery.onInit();
  t.after(async () => { await battery.onUninit(); await home.onUninit(); });
  const ev = {
    startedAt: at(10), endedAt: at(10.5), reward: 4, flex: ['b1'],
  };
  home._fireSessionNet(ev, { net: 1.5, cost: 2.5, nets: { b1: 1.5, home: 1.5 } });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const home1 = homey.triggered.find((x) => x.id === 'session_net_ready');
  assert.deepStrictEqual(home1.tokens, {
    net: 1.5, cost: 2.5, reward: 4, minutes: 30,
  });
  const dev = homey.triggered.find((x) => x.id === 'flex_session_net_ready');
  assert.deepStrictEqual(dev.tokens, { net: 1.5, reward: 4, minutes: 30 });
  assert.strictEqual(dev.device, battery);
});

test('#11: a device that is gone, or a failing card, does not stop the other card', async (t) => {
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@b.se', password: 'pw' }, settings: {} });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  await home.onInit();
  t.after(async () => { await home.onUninit(); });
  home._fireSessionNet({
    startedAt: at(10), endedAt: at(10.5), reward: 4, flex: ['gone'],
  }, { net: 1, cost: 1, nets: { gone: 1 } });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(homey.triggered.filter((x) => x.id === 'session_net_ready').length, 1);
  assert.strictEqual(homey.triggered.filter((x) => x.id === 'flex_session_net_ready').length, 0);
});

// --- #18: one shared minute tick ---

const { MinuteTick, tickFor } = require('../lib/minuteTick');

test('#18: all jobs share one timer, which goes with the last job', async () => {
  const homey = makeHomey();
  const tick = new MinuteTick(homey);
  const ran = [];
  const stopA = tick.add('a', () => ran.push('a'));
  const stopB = tick.add('b', async () => { ran.push('b'); });
  assert.strictEqual(homey.timers.filter((x) => !x.cleared).length, 1, 'one timer for two jobs');
  assert.strictEqual(homey.timers[0].ms, 60000);
  await homey.timers[0].fn();
  assert.deepStrictEqual(ran.sort(), ['a', 'b']);
  stopA();
  assert.strictEqual(homey.timers[0].cleared, false, 'a job is left');
  stopB();
  assert.strictEqual(homey.timers[0].cleared, true, 'the last job is gone: no timer');
  tick.add('c', () => {});
  assert.strictEqual(homey.timers.filter((x) => !x.cleared).length, 1, 'a new job starts a new timer');
});

test('#18: a failing job is reported and does not stop the others; a slow one is not started twice', async () => {
  const homey = makeHomey();
  const tick = new MinuteTick(homey);
  const errors = [];
  let slowRuns = 0;
  let release;
  let good = 0;
  tick.add('bad', () => { throw new Error('boom'); }, (err) => errors.push(err.message));
  tick.add('slow', () => { slowRuns += 1; return new Promise((r) => { release = r; }); });
  tick.add('good', () => { good += 1; });
  tick.add('bad handler', () => { throw new Error('x'); }, () => { throw new Error('handler'); });
  const first = tick.run();
  await new Promise((r) => setImmediate(r));
  await tick.run(); // the slow job is still running
  assert.strictEqual(slowRuns, 1);
  assert.strictEqual(good, 2);
  assert.deepStrictEqual(errors, ['boom', 'boom']);
  release();
  await first;
  const again = tick.run();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(slowRuns, 2, 'started again when the last run is over');
  release();
  await again;
});

test('#18: the home and its devices use the tick of the app, and leave it when removed', async (t) => {
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@b.se', password: 'pw' }, settings: {} });
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [battery, car] };
  await home.onInit();
  await battery.onInit();
  await car.onInit();
  assert.strictEqual(tickFor(homey).size, 3);
  assert.strictEqual(homey.timers.filter((x) => x.ms === 60000 && !x.cleared).length, 1, 'one minute timer, not three');
  await car.onUninit();
  await battery.onUninit();
  assert.strictEqual(tickFor(homey).size, 1);
  await home.onUninit();
  assert.strictEqual(tickFor(homey).size, 0);
  t.after(() => {});
});

// --- #14: demo mode ---

const {
  isDemoLogin, isDemoStore, demoHomes, demoStatus, DemoSubscription, ROUND, DEMO_HOME_ID,
} = require('../lib/demo');
const GridRewardDriver = require('../drivers/grid-reward/driver');
const { parseStatus, parseFlex } = require('../lib/RewardTracker');

test('#14: only the user name demo asks for the demo', () => {
  assert.strictEqual(isDemoLogin('demo'), true);
  assert.strictEqual(isDemoLogin('  Demo '), true);
  assert.strictEqual(isDemoLogin('demo@example.com'), false);
  assert.strictEqual(isDemoLogin(''), false);
  assert.strictEqual(isDemoLogin(undefined), false);
  assert.strictEqual(isDemoStore({ email: 'demo' }), true);
  assert.strictEqual(isDemoStore({ email: 'a@b.se' }), false);
  assert.strictEqual(isDemoStore(null), false);
  assert.deepStrictEqual(demoHomes().map((h) => h.id), [DEMO_HOME_ID]);
});

test('#14: the made-up updates are read by the app, and the month and the total only go up', () => {
  let month = 0;
  let total = 0;
  let delivered = 0;
  for (let n = 0; n < ROUND.length * 3; n += 1) {
    const s = demoStatus(n);
    const p = parseStatus(s);
    assert.ok(['available', 'delivering'].includes(p.gridState), p.gridState);
    assert.ok(p.month >= month && p.allTime >= total, 'only up');
    month = p.month;
    total = p.allTime;
    if (p.gridState === 'delivering') delivered += 1;
    const flex = s.flexDevices.map(parseFlex);
    assert.deepStrictEqual(flex.map((f) => f.kind).sort(), ['battery', 'vehicle']);
    assert.ok(flex.every((f) => f.id && f.id.startsWith('demo-')));
  }
  assert.strictEqual(delivered, 18, 'six steps of a session in each of three rounds');
  assert.strictEqual(ROUND.length, 120, 'a round is an hour of 30-second steps');
  assert.ok(month > 120);
});

test('#14: the demo subscription plays the script and stops', () => {
  const homey = makeHomey();
  const sub = new DemoSubscription({ homey });
  const seen = [];
  sub.on('data', (s, id) => seen.push([s.homeId, id]));
  let connected = 0;
  sub.on('connected', () => { connected += 1; });
  sub.start();
  sub.start(); // twice: no second timer
  assert.strictEqual(connected, 1);
  assert.strictEqual(seen.length, 1, 'the first update comes at once');
  assert.strictEqual(homey.timers.filter((x) => !x.cleared).length, 1);
  homey.timers[0].fn();
  assert.strictEqual(seen.length, 2);
  assert.deepStrictEqual(seen[0], [DEMO_HOME_ID, DEMO_HOME_ID]);
  sub.stop();
  assert.strictEqual(sub.connected, false);
  assert.strictEqual(homey.timers.filter((x) => !x.cleared).length, 0);
});

test('#14: a demo home is paired with the user name demo, and nothing goes to Tibber', async () => {
  const homey = makeHomey();
  const driver = new GridRewardDriver({ homey });
  const handlers = {};
  await driver.onPair({ setHandler: (name, fn) => { handlers[name] = fn; } });
  assert.strictEqual(await handlers.login({ username: 'demo', password: 'x' }), true);
  assert.deepStrictEqual(await handlers.checklist(), { ok: true, homes: [] });
  const list = await handlers.list_devices();
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].data.id, DEMO_HOME_ID);
  assert.strictEqual(list[0].store.email, 'demo');
  assert.strictEqual('pairCheck' in list[0].store, false);
});

test('#14: a demo home shows the updates, has no client, and leaves nothing running', async (t) => {
  t.mock.method(Date, 'now', () => Date.UTC(2026, 11, 1)); // the start of a month: the script starts at its first step
  const homey = makeHomey();
  const home = new GridRewardDevice({
    homey, data: { id: DEMO_HOME_ID }, store: { email: 'demo', password: 'demo' }, settings: {},
  });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  await home.onInit();
  await home._queue;
  assert.strictEqual(home.client, null, 'no connection to Tibber');
  assert.strictEqual(home.getCapabilityValue('grid_reward_state'), 'available');
  assert.strictEqual(home.getCapabilityValue('grid_reward_month'), 120);
  // Step through a session: the state changes and the month rises.
  for (let i = 0; i < 4; i += 1) {
    homey.timers.filter((x) => x.ms === 30000 && !x.cleared)[0].fn();
    await home._queue;
  }
  assert.strictEqual(home.getCapabilityValue('grid_reward_state'), 'delivering');
  assert.ok(home.getCapabilityValue('grid_reward_month') > 120);
  await home.onUninit();
  assert.strictEqual(homey.timers.filter((x) => x.ms === 30000 && !x.cleared).length, 0, 'the demo timer is gone');
  t.after(() => {});
});

// --- The eleventh list: #9 (the reward grew), #21 (the period tab and the month archive), #8 (recalculate) ---

const GridRewardDriverClass = require('../drivers/grid-reward/driver');
const periodsLib = require('../lib/periods');
const HomeStoreClass = require('../lib/HomeStore');
const { recalc } = require('../lib/recalc');
const historyLib = require('../lib/history');

async function growthHome(t, amounts) {
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@b.se', password: 'pw' }, settings: {} });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  homey.argumentValues.reward_increased = amounts.map((amount) => ({ amount }));
  await home.onInit();
  const driver = new GridRewardDriverClass({ homey });
  await driver.onInit();
  t.after(async () => { await home.onUninit(); });
  const fired = () => homey.triggered.filter((x) => x.id === 'reward_increased');
  return { homey, home, fired };
}

test('#9: the card runs when the increases add up to the amount, once for each amount a flow uses', async (t) => {
  const s = await growthHome(t, [1, 5]);
  await s.home._rewardGrowth(10, 10.4);
  await s.home._rewardGrowth(10.4, 10.9);
  assert.strictEqual(s.fired().length, 0, '0.9 is under 1');
  await s.home._rewardGrowth(10.9, 11.2);
  assert.strictEqual(s.fired().length, 1);
  assert.deepStrictEqual(s.fired()[0].state, { amount: 1 });
  assert.deepStrictEqual(s.fired()[0].tokens, { increase: 1.2, month: 11.2 });
  // The sum starts again after the run.
  await s.home._rewardGrowth(11.2, 11.7);
  assert.strictEqual(s.fired().length, 1);
  // 5 kr: the card runs for that amount when the five have come in.
  await s.home._rewardGrowth(11.7, 16);
  const five = s.fired().filter((x) => x.state.amount === 5);
  assert.strictEqual(five.length, 1);
  assert.strictEqual(five[0].tokens.increase, 6, '0.4 + 0.5 + 0.3 + 0.5 + 4.3');
});

test('#9: the flow that uses an amount is the one that runs; a fall, an odd value or no flows add nothing', async (t) => {
  const s = await growthHome(t, [1]);
  const listener = s.homey.triggerListeners.reward_increased;
  assert.strictEqual(await listener({ amount: 1 }, { amount: 1 }), true);
  assert.strictEqual(await listener({ amount: 5 }, { amount: 1 }), false);
  await s.home._rewardGrowth(10, 9); // a correction downwards
  await s.home._rewardGrowth(NaN, 9);
  await s.home._rewardGrowth(null, 9);
  assert.strictEqual(s.fired().length, 0);
  s.homey.argumentValues.reward_increased = [];
  await s.home._rewardGrowth(10, 20);
  assert.strictEqual(s.fired().length, 0, 'no flow uses the card');
  s.homey.argumentValues.reward_increased = [{ amount: 'x' }, { amount: 0 }, { amount: -1 }, null];
  await s.home._rewardGrowth(20, 30);
  assert.strictEqual(s.fired().length, 0, 'amounts that are not a positive number are left out');
});

test('#9: a new month starts the sums again', async (t) => {
  const s = await growthHome(t, [5]);
  await s.home._rewardGrowth(10, 13);
  assert.strictEqual(s.home._growth.get(5), 3);
  s.home.high = { ...s.home.high, monthKey: 'old', month: 13 };
  s.home.tracker = { ...s.home.tracker, monthKey: 'new' };
  await s.home._checkThresholds(null, 1);
  assert.strictEqual(s.home._growth.size, 0);
});

test('#21: a whole month that is no longer saved day by day is counted from the archive', () => {
  const archive = { '2025-01': { reward: 31, sessions: 31, minutes: 310, days: 31, incomplete: 0 } };
  const whole = periodsLib.rangeSummary([], '2025-01-01', '2025-01-31', null, null, archive);
  assert.deepStrictEqual([whole.reward, whole.known, whole.whole, whole.archived], [31, 31, true, 31]);
  assert.strictEqual(whole.average, 1);
  // A part of the month cannot be counted from a total.
  const part = periodsLib.rangeSummary([], '2025-01-05', '2025-01-20', null, null, archive);
  assert.deepStrictEqual([part.reward, part.known, part.archived], [0, 0, 0]);
  // Days that are still saved are added to the archive's part of the same month.
  const mixed = periodsLib.rangeSummary(
    [{ date: '2025-01-31', reward: 2, sessions: 1, minutes: 5 }],
    '2025-01-01',
    '2025-01-31',
    null,
    null,
    { '2025-01': { reward: 30, sessions: 30, minutes: 300, days: 30, incomplete: 0 } },
  );
  assert.deepStrictEqual([mixed.reward, mixed.known, mixed.whole], [32, 31, true]);
  // The other period and the comparison use it too.
  const days = [];
  for (let n = 1; n <= 28; n += 1) days.push({ date: `2025-02-${String(n).padStart(2, '0')}`, reward: 2, sessions: 1, minutes: 1 });
  const cmp = periodsLib.rangeSummary(days, '2025-02-01', '2025-02-28', '2025-01-01', '2025-01-31', archive);
  assert.strictEqual(cmp.other.reward, 31);
  assert.strictEqual(cmp.other.archived, 31);
  assert.strictEqual(cmp.other.percent, 100, '2 per day against 1 per day');
  const before = periodsLib.rangeSummary(days, '2025-02-01', '2025-02-28', null, null, { '2025-01': { ...archive['2025-01'], days: 31 } });
  assert.strictEqual(before.comparison, null, 'the days just before are Jan 4 to Jan 31: not a whole month in the archive');
  // An incomplete day in the archive keeps the period from being whole.
  const flawed = periodsLib.rangeSummary([], '2025-01-01', '2025-01-31', null, null, { '2025-01': { ...archive['2025-01'], incomplete: 1 } });
  assert.strictEqual(flawed.whole, false);
});

test('#21: the period of the page gets the archive of the home', async (t) => {
  const s = await growthHome(t, []);
  s.homey.settings.set('daymonths:h1', { '2025-01': { reward: 31, sessions: 31, minutes: 310, days: 31, incomplete: 0 } });
  const r = historyLib.getPeriod({ homey: s.homey, query: { homeId: 'h1', from: '2025-01-01', to: '2025-01-31' } });
  assert.deepStrictEqual([r.reward, r.archived], [31, 31]);
});

// --- #8 ---

test('#8: the net with other values is the saved one when the values are the same, and exact when they are not', () => {
  const input = {
    kind: 'battery', reason: 'shortage', reward: 5, startedAt: at(17), endedAt: at(18), prices: prices((h) => ((h % 24) < 18 ? (h % 24) / 10 : 2.3)),
    dayStart: DAY, dayEnd: DAY + 24 * H, actual: quarters(17, 18, 4000, 'discharged'),
  };
  const withWear = (wear, demandCharge = 0) => estimate({ ...input, wear, demandCharge });
  const saved = withWear(0.5);
  const history = [{
    reward: 5, net: saved.net, calc: { priceCost: saved.priceCost, discharged: saved.discharged, chargeKw: saved.chargeKw },
  }];
  assert.strictEqual(recalc(history, { wear: 0.5, demandCharge: 0 }).net, saved.net);
  assert.strictEqual(recalc(history, { wear: 1.25, demandCharge: 0 }).net, withWear(1.25).net);
  // A charging session: the demand charge counts, the wear does not.
  const charge = estimate({
    ...input, reason: 'excess', actual: quarters(17, 18, 2000, 'charged'), wear: 0, demandCharge: 0,
  });
  const chargeHistory = [{
    reward: 5, net: charge.net, calc: { priceCost: charge.priceCost, discharged: charge.discharged, chargeKw: charge.chargeKw },
  }];
  assert.strictEqual(recalc(chargeHistory, { wear: 3, demandCharge: 2 }).net, estimate({
    ...input, reason: 'excess', actual: quarters(17, 18, 2000, 'charged'), wear: 3, demandCharge: 2,
  }).net);
});

test('#8: sessions without their parts or a net are left out and counted as such', () => {
  const calc = { priceCost: 1, discharged: 2, chargeKw: 0 };
  const list = [
    { reward: 5, net: 3, calc },
    { reward: 5 }, // no net
    { reward: 5, net: 3 }, // no parts: a session from before this version
    { reward: 5, net: 3, calc: { priceCost: 'x', discharged: 2, chargeKw: 0 } },
    null,
  ];
  const r = recalc(list, { wear: 1, demandCharge: 0 });
  assert.deepStrictEqual([r.count, r.total, r.saved, r.net], [1, 5, 3, 2]);
  assert.deepStrictEqual(recalc([], { wear: 1, demandCharge: 0 }), {
    count: 0, net: 0, saved: 0, noWear: 0, maxWear: null, perKwh: null, total: 0,
  });
  assert.strictEqual(recalc(undefined, { wear: 1, demandCharge: 0 }).count, 0);
});

test('#8: the store keeps the parts with the session, and the page asks with its own values', async (t) => {
  const values = {};
  const settings = { get: (k) => (k in values ? values[k] : null), set: (k, v) => { values[k] = v; } };
  const store = new HomeStoreClass({ settings, homeId: 'h', monthOf: () => '2026-11' });
  const ev = { startedAt: 1, endedAt: 2, reward: 5, minutes: 1, reason: 'shortage' };
  store.addSession(ev);
  store.setSessionNet(ev, { net: 3, cost: 2, calc: { priceCost: 1.5, discharged: 1, chargeKw: 0 } });
  assert.deepStrictEqual(store.getHistory()[0].calc, { priceCost: 1.5, discharged: 1, chargeKw: 0 });
  store.setSessionNet(ev, { net: 3, cost: 2 });
  assert.deepStrictEqual(store.getHistory()[0].calc, { priceCost: 1.5, discharged: 1, chargeKw: 0 }, 'a call without parts keeps them');

  const s = await growthHome(t, []);
  s.homey.settings.set('history:h1', [
    { startedAt: 1, endedAt: 2, reward: 5, minutes: 1, net: 3, cost: 2, calc: { priceCost: 1, discharged: 2, chargeKw: 4 } },
  ]);
  const battery = new FlexDevice({ homey: s.homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, settings: { battery_wear: 0.5, demand_charge: 0.25 } });
  s.homey.drivers.registry['flex-device'] = { getDevices: () => [battery] };
  const base = historyLib.getRecalc({ homey: s.homey, query: { homeId: 'h1' } });
  assert.deepStrictEqual([base.wear, base.demandCharge], [0.5, 0.25], 'the values of the battery settings');
  assert.strictEqual(base.net, 5 - 1 - 0.5 * 2 - 0.25 * 4);
  const own = historyLib.getRecalc({ homey: s.homey, query: { homeId: 'h1', wear: '1', demandCharge: '0' } });
  assert.strictEqual(own.net, 5 - 1 - 2);
  const bad = historyLib.getRecalc({ homey: s.homey, query: { homeId: 'h1', wear: '-3', demandCharge: 'abc' } });
  assert.deepStrictEqual([bad.wear, bad.demandCharge], [0.5, 0.25], 'a value that is not allowed is the setting');
  assert.deepStrictEqual(historyLib.getRecalc({ homey: s.homey, query: { homeId: 'nope' } }), { error: 'home' });
});

test('#14: the demo follows the clock, never backwards, and a session comes about once an hour', () => {
  const { clockStep, STEP_MS: stepMs } = require('../lib/demo');
  assert.strictEqual(clockStep(Date.UTC(2026, 11, 1), stepMs), 0);
  assert.strictEqual(clockStep(Date.UTC(2026, 11, 1, 1), stepMs), 120, 'one round an hour');
  const homey = makeHomey();
  const sub = new DemoSubscription({ homey });
  const steps = [];
  sub.on('data', (s) => steps.push(s.rewardCurrentMonth));
  sub.start();
  sub._send();
  sub._send();
  assert.ok(steps[1] >= steps[0] && steps[2] >= steps[1], 'only up');
  sub.stop();
});

// --- The review of the tenth and eleventh lists ---

test('review: the demand charge is counted once for a session across midnight, on the highest power', () => {
  const input = {
    kind: 'battery', reason: 'excess', reward: 4, startedAt: at(23.5), endedAt: at(24.5), prices: prices(() => 1), actual: quarters(23.5, 24.5, 1000, 'charged'), wear: 0,
  };
  const without = estimateByDay(input, dayOf);
  const withCharge = estimateByDay({ ...input, demandCharge: 10 }, dayOf);
  assert.ok(without.chargeKw > 0);
  const extra = Math.round((without.net - withCharge.net) * 100) / 100;
  assert.strictEqual(extra, Math.round(10 * without.chargeKw * 100) / 100, 'once, not once per day');
  assert.strictEqual(Math.round((withCharge.cost - without.cost) * 100) / 100, extra);
});

test('review: a part of a few seconds before midnight takes the day it mostly belongs to', () => {
  const input = {
    kind: 'battery', reason: 'shortage', reward: 4, startedAt: at(23.5), endedAt: at(24) - 30000, prices: prices((h) => (h % 24) / 10), actual: quarters(23.5, 24.5, 1000, 'discharged'), wear: 0,
  };
  assert.deepStrictEqual(estimateByDay(input, dayOf), estimate({ ...input, dayStart: DAY, dayEnd: DAY + 26 * H }));
});

test('review: the demo has nothing to repair', async () => {
  const homey = makeHomey();
  const driver = new GridRewardDriver({ homey });
  const handlers = {};
  await driver.onRepair({ setHandler: (name, fn) => { handlers[name] = fn; } }, { getStoreValue: () => null });
  assert.strictEqual(await handlers.login({ username: 'demo', password: 'x' }), false);
});
