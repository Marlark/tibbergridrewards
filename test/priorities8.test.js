'use strict';

// The tenth list (2026-12-05): #2 (the time zone check as a value), #3 (the break-even as flow
// cards), #5 (longer history), #6 (compare two periods) and #7 (the break-even as a curve).
// All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');
const FlexDeviceDriver = require('../drivers/flex-device/driver');
const { passedPrice } = require('../lib/profit');
const { checkupOf } = require('../lib/checkup');

const HOME_ID = 'home-1';
const NOW = Date.parse('2026-11-17T10:07:00Z');

async function homeSetup(t, settings = { tibber_token: 'secret-token' }) {
  const homey = makeHomey();
  const home = new GridRewardDevice({
    homey, data: { id: HOME_ID }, store: { email: 'a@b.se', password: 'pw' }, settings,
  });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  homey.notifications = { createNotification: async () => {} };
  await home.onInit();
  t.after(async () => { await home.onUninit(); });
  return { homey, home };
}

test('#2: the time zone check is a value on the home, with a token only', async (t) => {
  const s = await homeSetup(t);
  assert.ok(s.home.hasCapability('grid_reward_time_zone'), 'with a token the home has the value');
  const ask = async (zone) => {
    s.home.timeZoneCheckedAt = 0;
    await s.home._checkTimeZone({ getTimeZone: async () => zone }).catch(() => {});
    return s.home.getCapabilityValue('grid_reward_time_zone');
  };
  assert.strictEqual(await ask('Europe/Oslo'), 'Same as Tibber');
  assert.strictEqual(await ask('Europe/London'), 'Differs from Tibber');
  assert.strictEqual(await ask(null), 'Cannot be compared');
  s.home.timeZoneCheckedAt = 0;
  await s.home._checkTimeZone({ getTimeZone: async () => { throw new Error('no'); } }).catch(() => {});
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_time_zone'), 'Check failed');
  // The check tab lists it.
  const rows = checkupOf(s.homey, s.home, 'en');
  assert.ok(rows.some((r) => r.group === 'values' && r.detail === 'Check failed'));
});

test('#2: without a token the home has no such value', async (t) => {
  const s = await homeSetup(t, {});
  assert.strictEqual(s.home.hasCapability('grid_reward_time_zone'), false);
  await s.home._showTimeZone(); // nothing to write, and no error
});

test('#3: passing a price is told in both directions, and not from nothing', () => {
  assert.strictEqual(passedPrice(1, 2, 1.5, 'above'), true);
  assert.strictEqual(passedPrice(2, 1, 1.5, 'above'), false);
  assert.strictEqual(passedPrice(2, 1, 1.5, 'below'), true);
  assert.strictEqual(passedPrice(1, 2, 1.5, 'below'), false);
  assert.strictEqual(passedPrice(1.5, 2, 1.5, 'above'), true, 'from exactly the price counts as below it');
  assert.strictEqual(passedPrice(2, 2.5, 1.5, 'above'), false, 'already above: not a pass');
  assert.strictEqual(passedPrice(null, 2, 1.5, 'above'), false);
  assert.strictEqual(passedPrice(1, null, 1.5, 'above'), false);
  assert.strictEqual(passedPrice(1, 2, 'x', 'above'), false);
  assert.strictEqual(passedPrice(1, 2, 1.5, 'sideways'), false);
});

async function batterySetup(t) {
  const homey = makeHomey();
  const home = {
    client: { query: async () => ({}) }, problem: null, getData: () => ({ id: 'h1' }), getFlexDevices: () => [],
  };
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  const device = new FlexDevice({
    homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, capabilityList: ['grid_reward_state', 'grid_reward_reason', 'flex_smart_enabled'],
  });
  await device.onInit();
  const driver = new FlexDeviceDriver({ homey });
  await driver.onInit();
  t.mock.method(Date, 'now', () => NOW);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const hourStart = Math.floor(NOW / 3600000) * 3600000;
  // The dearest hour left today (16:00 UTC) costs `dear`; every other hour costs 1.
  const prices = (dear) => Array.from({ length: 48 }, (_, i) => ({
    startsAt: new Date(hourStart - 12 * 3600000 + i * 3600000).toISOString(),
    energy: Date.parse(new Date(hourStart - 12 * 3600000 + i * 3600000).toISOString()) === hourStart + 6 * 3600000 ? dear : 1,
    total: 2,
  }));
  home.getCurrencyUnit = () => 'kr';
  home.priceClient = {};
  return { homey, device, home, prices };
}

test('#3: the trigger fires when the break-even passes a price, and the card decides which flow runs', async (t) => {
  const s = await batterySetup(t);
  const { triggered } = s.homey;
  const listener = s.homey.triggerListeners.battery_break_even_crossed;
  assert.ok(listener, 'the card is registered');

  s.home.getPrices = () => s.prices(3); // dear 3, now 1, wear 0.5: 2.5
  await s.device._showBreakEven(s.home, NOW);
  assert.strictEqual(triggered.length, 0, 'the first value fires nothing');
  s.home.getPrices = () => s.prices(2); // 1.5
  await s.device._showBreakEven(s.home, NOW);
  assert.strictEqual(triggered.length, 1);
  assert.strictEqual(triggered[0].tokens.break_even, 1.5);
  assert.deepStrictEqual(triggered[0].state, { previous: 2.5, value: 1.5 });
  assert.strictEqual(await listener({ direction: 'below', price: 2 }, triggered[0].state), true);
  assert.strictEqual(await listener({ direction: 'above', price: 2 }, triggered[0].state), false);
  assert.strictEqual(await listener({ direction: 'below', price: 1 }, triggered[0].state), false, 'price not between the values');

  await s.device._showBreakEven(s.home, NOW);
  assert.strictEqual(triggered.length, 1, 'the same value fires nothing');

  // The token goes: the next value after it comes back is a first value again.
  s.home.priceClient = null;
  await s.device._showBreakEven(s.home, NOW);
  s.home.priceClient = {};
  s.home.getPrices = () => s.prices(3);
  await s.device._showBreakEven(s.home, NOW);
  assert.strictEqual(triggered.length, 1);
});

test('#3: the condition compares the value with the price, and says no without a value', async (t) => {
  const s = await batterySetup(t);
  const cond = s.homey.conditions.battery_break_even_below;
  assert.ok(cond, 'the card is registered');
  assert.strictEqual(await cond({ device: s.device, price: 3 }), false, 'no value yet');
  s.home.getPrices = () => s.prices(3);
  await s.device._showBreakEven(s.home, NOW); // 2.5
  assert.strictEqual(await cond({ device: s.device, price: 3 }), true);
  assert.strictEqual(await cond({ device: s.device, price: 2.5 }), false, 'not below itself');
  assert.strictEqual(await cond({ device: s.device, price: 2 }), false);
});

// --- #5: days that fall out of the daily totals are kept as a total per month ---

const HomeStore = require('../lib/HomeStore');
const periods = require('../lib/periods');
const { buildBackup } = require('../lib/backup');

const memorySettings = () => {
  const values = {};
  return { get: (k) => (k in values ? values[k] : null), set: (k, v) => { values[k] = v; }, values };
};

test('#5: a day that does not fit is folded into its month, and the year is compared from both', () => {
  const settings = memorySettings();
  const store = new HomeStore({ settings, homeId: 'h', monthOf: () => '2026-01' });
  // 2025 and 2026 whole (730 days) plus 70 more days of 2027: 800 fit, the oldest 0 so far.
  const start = Date.UTC(2025, 0, 1);
  const dateOf = (n) => new Date(start + n * 86400000).toISOString().slice(0, 10);
  for (let n = 0; n < 800; n += 1) store.addDay({ date: dateOf(n), reward: 1, sessions: 1, minutes: 10 });
  assert.strictEqual(store.getDays().length, 800);
  assert.deepStrictEqual(store.getDayArchive(), {}, 'nothing dropped yet');
  // Ten more days push the ten oldest (1-10 January 2025) out.
  for (let n = 800; n < 810; n += 1) store.addDay({ date: dateOf(n), reward: 1, sessions: 1, minutes: 10 });
  assert.strictEqual(store.getDays().length, 800);
  assert.deepStrictEqual(store.getDayArchive()['2025-01'], {
    reward: 10, sessions: 10, minutes: 100, days: 10, incomplete: 0,
  });
  // 2026 against 2025: 2025 is whole only with the folded days.
  const withArchive = periods.yearSummary(store.getDays(), 2026, store.getDayArchive());
  assert.strictEqual(withArchive.known, 365);
  assert.deepStrictEqual(withArchive.comparison, { percent: 0, previous: 365, previousYear: 2025 });
  const without = periods.yearSummary(store.getDays(), 2026);
  assert.strictEqual(without.comparison, null, 'without the archive the old year is not whole');
  assert.strictEqual(periods.yearSummary(store.getDays(), 2025, store.getDayArchive()).reward, 365);
});

test('#5: an incomplete day stays incomplete in the archive', () => {
  const archive = periods.foldDays({}, [
    { date: '2024-03-01', reward: 2, sessions: 1, minutes: 5, incomplete: true },
    { date: '2024-03-02', reward: 3, sessions: 1, minutes: 5 },
    { date: 'bad', reward: 9 },
  ]);
  assert.deepStrictEqual(archive['2024-03'], {
    reward: 5, sessions: 2, minutes: 10, days: 2, incomplete: 1,
  });
  const year = periods.yearTotals([], 2024, archive);
  assert.strictEqual(year.whole, false);
  assert.strictEqual(year.known, 2);
  assert.strictEqual(periods.foldDays(null, null) && Object.keys(periods.foldDays(null, null)).length, 0);
});

test('#5: the backup holds the archive', async (t) => {
  const s = await homeSetup(t);
  s.home.store.addDay({ date: '2026-11-01', reward: 1, sessions: 1, minutes: 1 });
  s.homey.settings.set('daymonths:home-1', { '2024-01': { reward: 5, sessions: 1, minutes: 1, days: 31, incomplete: 0 } });
  const backup = buildBackup(s.homey, NOW);
  assert.deepStrictEqual(Object.keys(backup.homes['home-1'].daymonths), ['2024-01']);
});

// --- #6: a second period to compare with ---

test('#6: a chosen period is compared with another one, per saved day', () => {
  const days = [];
  for (let n = 1; n <= 30; n += 1) {
    const d = String(n).padStart(2, '0');
    days.push({ date: `2026-11-${d}`, reward: 2, sessions: 1, minutes: 10 });
    if (n <= 15) days.push({ date: `2025-11-${d}`, reward: 1, sessions: 1, minutes: 5 });
  }
  const r = periods.rangeSummary(days, '2026-11-01', '2026-11-30', '2025-11-01', '2025-11-15');
  assert.strictEqual(r.comparison, null, 'the days just before are not shown when a period is chosen');
  assert.deepStrictEqual(
    [r.other.from, r.other.to, r.other.dayCount, r.other.known, r.other.reward, r.other.average, r.other.percent],
    ['2025-11-01', '2025-11-15', 15, 15, 15, 1, 100],
  );
  // Without a second period the days just before are used as before.
  const plain = periods.rangeSummary(days, '2026-11-01', '2026-11-30');
  assert.strictEqual(plain.other, null);
  // No saved day in the other period: no percent, but the figures are there.
  const empty = periods.rangeSummary(days, '2026-11-01', '2026-11-30', '2020-01-01', '2020-01-10');
  assert.deepStrictEqual([empty.other.known, empty.other.average, empty.other.percent], [0, null, null]);
});

test('#6: the second period is checked, and a half-filled one is an error', () => {
  const days = [{ date: '2026-11-01', reward: 1, sessions: 1, minutes: 1 }];
  assert.deepStrictEqual(periods.rangeSummary(days, '2026-11-01', '2026-11-02', 'x', '2025-11-02'), { error: 'compare_dates' });
  assert.deepStrictEqual(periods.rangeSummary(days, '2026-11-01', '2026-11-02', '2025-11-01', null), { error: 'compare_dates' });
  assert.deepStrictEqual(periods.rangeSummary(days, '2026-11-01', '2026-11-02', '2025-11-03', '2025-11-02'), { error: 'compare_order' });
  assert.deepStrictEqual(periods.rangeSummary(days, '2026-11-01', '2026-11-02', '2020-01-01', '2026-11-02'), { error: 'long' });
});

test('#6: the page asks with the dates of both periods', async (t) => {
  const s = await homeSetup(t);
  s.home.store.addDay({ date: '2026-11-01', reward: 4, sessions: 1, minutes: 1 });
  s.home.store.addDay({ date: '2025-11-01', reward: 2, sessions: 1, minutes: 1 });
  const { getPeriod } = require('../lib/history');
  const r = getPeriod({
    homey: s.homey,
    query: {
      homeId: HOME_ID, from: '2026-11-01', to: '2026-11-01', compareFrom: '2025-11-01', compareTo: '2025-11-01',
    },
  });
  assert.strictEqual(r.other.percent, 100);
});

// --- #7: the break-even for each hour ---

const { breakEvenCurve } = require('../lib/profit');
const { planSvg } = require('../lib/planChart');

const hourly = (energies, from = NOW - (NOW % 3600000)) => energies.map((e, i) => ({
  startsAt: new Date(from + i * 3600000).toISOString(), energy: e, total: e + 1,
}));

test('#7: the break-even is given for each hour left, with the rule of the single value', () => {
  const hour = NOW - (NOW % 3600000);
  const prices = hourly([1, 1, 3, 2, 1]); // the dearest hour is the third, from now
  const dayEnd = hour + 5 * 3600000;
  const curve = breakEvenCurve({
    prices, now: NOW, dayEnd, wear: 0.5, hours: 1,
  });
  assert.deepStrictEqual(curve.map((c) => c.value), [2.5, 2.5, 0.5, 0.5, 0.5].map((v, i) => {
    // price of the hour itself: the dearest later hour minus it, never below 0, plus the wear
    const energies = [1, 1, 3, 2, 1];
    const later = energies.slice(i);
    return Math.round((Math.max(0, Math.max(...later) - energies[i]) + 0.5) * 100) / 100;
  }));
  assert.strictEqual(curve.length, 5);
  assert.ok(curve.every((c) => c.to - c.from === 3600000));
  assert.deepStrictEqual(breakEvenCurve({
    prices: [], now: NOW, dayEnd, wear: 0, hours: 1,
  }), []);
  // The value of the current hour is the single value of breakEven.
  const { breakEven } = require('../lib/profit');
  assert.strictEqual(curve[0].value, breakEven({
    prices, now: NOW, dayEnd, wear: 0.5, hours: 1,
  }));
});

test('#7: the battery keeps the curve, and it goes with the token', async (t) => {
  const s = await batterySetup(t);
  assert.deepStrictEqual(s.device.getBreakEvenCurve(), []);
  s.home.getPrices = () => s.prices(3);
  await s.device._showBreakEven(s.home, NOW);
  const curve = s.device.getBreakEvenCurve();
  assert.ok(curve.length > 3);
  assert.strictEqual(curve[0].value, s.device.getCapabilityValue('battery_break_even'));
  s.home.priceClient = null;
  await s.device._showBreakEven(s.home, NOW);
  assert.deepStrictEqual(s.device.getBreakEvenCurve(), []);
});

test('#7: the chart draws the break-even as its own line, only with two or more hours', () => {
  const point = (i, breakEven) => ({
    label: `${String(i).padStart(2, '0')}:00`, day: 'Tue', dayKey: '2026-11-17', soc: 50, powerW: 0, breakEven,
  });
  const withLine = planSvg([point(10, 1), point(11, 2), point(12, 1.5)]);
  assert.match(withLine, /<polyline class="breakeven"/);
  assert.doesNotMatch(planSvg([point(10, null), point(11, null)]), /breakeven/);
  assert.doesNotMatch(planSvg([point(10, 1), point(11, null)]), /breakeven/, 'one value is no line');
  assert.doesNotMatch(planSvg([point(10, undefined), point(11, undefined)]), /breakeven/);
});

// --- Found in the review: the restore and the archive, and the gap in the break-even ---

const { parseBackup, restoreBackup } = require('../lib/backup');

test('review: a backup of the months is checked, and figures that are text are refused', () => {
  const make = (months) => JSON.stringify({
    app: 'tibber-grid-rewards', version: 1, homes: { 'home-1': { daymonths: months } },
  });
  const good = { '2025-01': { reward: 5, sessions: 1, minutes: 1, days: 1, incomplete: 0 } };
  assert.strictEqual(parseBackup(make(good)).ok, true);
  assert.strictEqual(parseBackup(make({ '2025-01': { ...good['2025-01'], reward: '5' } })).ok, false, 'text, not a number');
  assert.strictEqual(parseBackup(make({ '2025-1': good['2025-01'] })).ok, false, 'not a month');
  assert.strictEqual(parseBackup(make({ '2025-01': { ...good['2025-01'], days: 40 } })).ok, false, 'a month has at most 31 days');
  assert.strictEqual(parseBackup(make({ '2025-01': { ...good['2025-01'], reward: -1 } })).ok, false);
  assert.strictEqual(parseBackup(make({ '2025-01': { ...good['2025-01'], incomplete: 2 } })).ok, false, 'more incomplete than days');
});

test('review: an older backup with days but no months does not leave the old months to count twice', async (t) => {
  const s = await homeSetup(t);
  s.homey.settings.set('daymonths:home-1', { '2025-01': { reward: 10, sessions: 10, minutes: 100, days: 10, incomplete: 0 } });
  const old = JSON.stringify({
    app: 'tibber-grid-rewards', version: 1,
    homes: { 'home-1': { days: [{ date: '2025-01-01', reward: 1, sessions: 1, minutes: 10 }] } },
  });
  restoreBackup(s.homey, parseBackup(old).backup);
  assert.deepStrictEqual(s.home.store.getDayArchive(), {});
  // A backup that has the months restores them.
  const withMonths = JSON.stringify({
    app: 'tibber-grid-rewards', version: 1,
    homes: { 'home-1': { days: [], daymonths: { '2025-02': { reward: 1, sessions: 1, minutes: 1, days: 1, incomplete: 0 } } } },
  });
  restoreBackup(s.homey, parseBackup(withMonths).backup);
  assert.deepStrictEqual(Object.keys(s.home.store.getDayArchive()), ['2025-02']);
});

test('review: a break-even pass over a gap without a value is not missed', async (t) => {
  const s = await batterySetup(t);
  const listener = s.homey.triggerListeners.battery_break_even_crossed;
  s.home.getPrices = () => s.prices(3); // 2.5
  await s.device._showBreakEven(s.home, NOW);
  await s.device._fireBreakEven(null); // no price for the hour
  assert.strictEqual(s.homey.triggered.length, 0);
  s.home.getPrices = () => s.prices(2); // 1.5
  await s.device._showBreakEven(s.home, NOW);
  assert.strictEqual(s.homey.triggered.length, 1);
  assert.strictEqual(await listener({ direction: 'below', price: 2 }, s.homey.triggered[0].state), true);
});
