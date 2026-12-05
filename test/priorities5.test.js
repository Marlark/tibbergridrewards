'use strict';

// The prioritised ideas of 2026-12-02 (the third list): #50 (reset the counters), #26 (the charger's
// power), #34 (the spot price in the battery plan), #3 (benefit today) and #29 (the battery's
// plan in Flow). (#69, #45 and #68 are tested in priorities3.test.js and GridRewardSubscription.test.js.)
// All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const GridRewardDriver = require('../drivers/grid-reward/driver');
const FlexDevice = require('../drivers/flex-device/device');
const FlexDeviceDriver = require('../drivers/flex-device/driver');
const planFlow = require('../lib/batteryPlanFlow');
const { receivePart } = require('../lib/backup');
const { resetCounters } = require('../lib/RewardTracker');
const { resetEarnings, splitSession, earningsOf } = require('../lib/flexEarnings');
const { planSvg } = require('../lib/planChart');
const { getHistory, batteryPlans } = require('../lib/history');

const HOME_ID = 'home-1';
const HOUR = 3600 * 1000;
const MIN = 60 * 1000;

/** A home with a car and a battery, at a time the test can move. */
async function setup(t, { at = '2026-11-20T12:00:00Z', settings = {} } = {}) {
  subs.length = 0;
  const clock = { now: Date.parse(at) };
  t.mock.method(Date, 'now', () => clock.now);
  t.mock.timers.enable({ apis: ['Date'], now: clock.now });
  const move = (iso) => { clock.now = Date.parse(iso); t.mock.timers.setTime(clock.now); };
  const homey = makeHomey();
  const home = new GridRewardDevice({
    homey, data: { id: HOME_ID }, store: { email: 'a@b.se', password: 'pw' }, settings,
  });
  const car = new FlexDevice({ homey, data: { id: 'car-1', homeId: HOME_ID, kind: 'vehicle' } });
  const battery = new FlexDevice({ homey, data: { id: 'bat-1', homeId: HOME_ID, kind: 'battery' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car, battery] };
  await home.onInit();
  await car.onInit();
  await battery.onInit();
  t.after(async () => { await car.onUninit(); await battery.onUninit(); await home.onUninit(); });
  const sub = subs[0];
  const status = (typename, month) => ({
    homeId: HOME_ID, state: { __typename: typename }, rewardCurrency: 'SEK', rewardCurrentMonth: month, rewardAllTime: 900,
    flexDevices: [{
      kind: 'vehicle', vehicleId: 'car-1', shortName: 'Car', isPluggedIn: true, state: { __typename: typename },
    }],
  });
  const send = async (typename, month) => { sub.emit('data', status(typename, month)); await home._queue; };
  const fired = (id) => homey.triggered.filter((x) => x.id === id);
  return {
    homey, home, car, battery, send, move, fired,
  };
}

// --- #50: reset the counters ---

test('#50: today starts from 0 and the sessions of the day too; history, records and the month stay', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 14);
  s.move('2026-11-20T12:34:00Z');
  await s.send('GridRewardAvailable', 14);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_today'), 4);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_sessions_today'), 1);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_sessions_month'), 1);
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_today'), 4, 'the car delivered');

  await s.home.resetCounters('today');
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_today'), 0);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_sessions_today'), 0);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_sessions_month'), 1, 'the month is not touched by "today"');
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_month'), 14, "Tibber's month total stays");
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_today'), 0, 'the car has no earnings today after it');
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_total'), 4, 'but not its total');
  assert.strictEqual(s.home.getHistory().length, 1);
  // New earnings count from the reset.
  await s.send('GridRewardAvailable', 15);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_today'), 1);
  // And it survives a restart: it is in the saved tracker.
  assert.strictEqual(s.home.getStoreValue('tracker').dayStart, 14);
});

test('#50: this month\'s sessions start from 0', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 14);
  s.move('2026-11-20T12:34:00Z');
  await s.send('GridRewardAvailable', 14);
  await s.home.resetCounters('month');
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_sessions_month'), 0);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_sessions_today'), 1);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_today'), 4);
});

test('#50: a car\'s figures: today, or this month, from 0, and the total stays', () => {
  let store = splitSession({}, { reward: 4, flex: ['a'], minutes: 30 }, '2026-11-20');
  store = splitSession(store, { reward: 2, flex: ['a'], minutes: 10 }, '2026-11-20');
  const today = resetEarnings(store, 'today', '2026-11-20');
  assert.deepStrictEqual(
    [today.a.today, today.a.todaySessions, today.a.month, today.a.total],
    [0, 0, 6, 6],
  );
  const month = resetEarnings(store, 'month', '2026-11-20');
  assert.deepStrictEqual(
    [month.a.today, month.a.month, month.a.monthSessions, month.a.total],
    [6, 0, 0, 6],
  );
  // Another day's or month's figures are not today's: left as they are.
  assert.deepStrictEqual(resetEarnings(store, 'today', '2026-11-21'), store);
  assert.strictEqual(earningsOf(today, 'a', '2026-11-20').today, 0);
  assert.deepStrictEqual(resetEarnings(null, 'today', '2026-11-20'), {});
});

test('#50: the tracker is not changed in other ways, and a wrong scope is refused', async (t) => {
  const before = { lastMonth: 14, dayStart: 10, dayStats: { sessions: 2, minutes: 5 }, monthStats: { month: '2026-11', sessions: 3, minutes: 9 }, session: { startedAt: 1, startMonth: 12 } };
  const after = resetCounters(before, 'today');
  assert.deepStrictEqual([after.dayStart, after.dayStats, after.session], [14, { sessions: 0, minutes: 0 }, before.session]);
  assert.strictEqual(before.dayStart, 10, 'the old state is not changed');
  assert.deepStrictEqual(resetCounters({}, 'today').dayStats, { sessions: 0, minutes: 0 });
  assert.strictEqual(resetCounters(before, 'month').monthStats, undefined);
  const s = await setup(t);
  await assert.rejects(s.home.resetCounters('year'), /Unknown scope/);
  const driver = new GridRewardDriver({ homey: s.homey });
  await driver.onInit();
  assert.ok(s.homey.conditions['action:reset_counters']);
  await s.homey.conditions['action:reset_counters']({ device: s.home, scope: 'today' });
});

// --- #26: the charger's power ---

test('#26: the profit estimate uses the charger\'s power for a day, then the setting', async (t) => {
  const s = await setup(t);
  assert.strictEqual(s.car.profitInput().carKw, 11, 'the default');
  await s.car.setChargerPower(7400);
  assert.strictEqual(s.car.profitInput().carKw, 7.4);
  s.move('2026-11-20T23:00:00Z'); // 11 hours later
  assert.strictEqual(s.car.profitInput().carKw, 7.4);
  s.move('2026-11-21T12:01:00Z'); // more than a day
  assert.strictEqual(s.car.profitInput().carKw, 11, 'too old: the setting again');
  await s.car._settings && 0;
});

test('#26: a setting is used when there is no power from a flow', async (t) => {
  const s = await setup(t);
  s.car._settings.car_kw = 3.7;
  assert.strictEqual(s.car.profitInput().carKw, 3.7);
  await s.car.setChargerPower(11000);
  assert.strictEqual(s.car.profitInput().carKw, 11);
});

test('#26: a bad power is refused, and a power that changes all the time is saved every 10 minutes', async (t) => {
  const s = await setup(t);
  for (const bad of [0, -5, 'x', NaN, 60000, null, undefined]) {
    await assert.rejects(s.car.setChargerPower(bad), /power must be a number/);
  }
  let writes = 0;
  const set = s.car.setStoreValue.bind(s.car);
  s.car.setStoreValue = (k, v) => { if (k === 'chargerPower') writes += 1; return set(k, v); };
  await s.car.setChargerPower(7400);
  assert.strictEqual(writes, 1);
  await s.car.setChargerPower(3700);
  assert.strictEqual(s.car.profitInput().carKw, 3.7, 'the latest value counts at once');
  s.move('2026-11-20T12:05:00Z');
  await s.car.setChargerPower(2300);
  assert.strictEqual(writes, 1, 'but is not written each time');
  assert.strictEqual(s.car.profitInput().carKw, 2.3);
  s.move('2026-11-20T12:11:00Z');
  await s.car.setChargerPower(2300);
  assert.strictEqual(writes, 2);
  assert.strictEqual(s.car.getStoreValue('chargerPower').watts, 2300);
  const driver = new FlexDeviceDriver({ homey: s.homey });
  await driver.onInit();
  await s.homey.conditions['action:flex_set_charger_power']({ device: s.car, watts: 1800 });
  assert.strictEqual(s.car.profitInput().carKw, 1.8);
});

// --- #34: the spot price in the battery plan ---

const planPoint = (iso, soc, powerW) => ({
  time: iso, soc, powerW, forecast: true,
});
const quarters = (from, n, fn) => Array.from({ length: n }, (_, i) => {
  const iso = new Date(Date.parse(from) + i * 15 * MIN).toISOString();
  return planPoint(iso, ...fn(i));
});

test('#34: the price is a dashed line over the curve, and only with two or more prices', () => {
  const points = quarters('2026-11-20T12:00:00Z', 8, (i) => [50 + i, 0]).map((p, i) => ({
    ...p, label: '12:00', day: 'Fri', dayKey: '2026-11-20', price: i < 4 ? 1 : 3,
  }));
  const svg = planSvg(points, { title: 'Plan' });
  assert.match(svg, /<polyline class="price" points="[\d. ,]+"><title>1\.00 – 3\.00<\/title><\/polyline>/);
  assert.ok(svg.indexOf('class="price"') < svg.indexOf('class="soc"'), 'under the charge level');
  const one = planSvg(points.map((p, i) => ({ ...p, price: i === 0 ? 1 : null })), { title: 'Plan' });
  assert.ok(!one.includes('class="price"'));
  assert.ok(!planSvg(points.map((p) => ({ ...p, price: undefined })), {}).includes('class="price"'));
  // A flat price is a line in the middle, not a division by zero.
  const flat = planSvg(points.map((p) => ({ ...p, price: 2 })), {});
  assert.ok(!flat.includes('NaN') && flat.includes('class="price"'));
});

test('#34: the plan on the page and in the widget has each quarter\'s price when the home has the token', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  s.battery.plan = quarters('2026-11-20T12:00:00Z', 8, () => [60, 0]);
  s.battery.planAt = Date.now();
  // Without a token: no prices.
  assert.ok(batteryPlans(s.homey, 'Europe/Stockholm', 'en-GB')[0].points.every((p) => p.price === null));
  await s.home.addCapability('grid_reward_spot_price');
  s.home.prices = [
    { startsAt: '2026-11-20T12:00:00Z', energy: 1.5, total: 2 },
    { startsAt: '2026-11-20T13:00:00Z', energy: 0.5, total: 1 },
  ];
  const [b] = batteryPlans(s.homey, 'Europe/Stockholm', 'en-GB');
  assert.deepStrictEqual(b.points.map((p) => p.price), [1.5, 1.5, 1.5, 1.5, 0.5, 0.5, 0.5, 0.5]);
  assert.match(b.svg, /class="price"/);
  const data = getHistory({ homey: s.homey });
  assert.ok(data.labels.plan_price && data.labels.plan_price !== 'history.plan_price');
  const { getPlan } = require('../widgets/grid-rewards-battery-plan/api');
  const w = await getPlan({ homey: s.homey, query: {} });
  assert.strictEqual(w.hasPrice, true);
  assert.ok(w.labels.plan_price && !w.labels.plan_price.startsWith('history.'));
});

// --- #3: benefit today ---

test('#3: the reward today plus what the batteries saved on their own', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  await s.send('GridRewardDelivering', 14);
  await s.home.refreshBenefit({ force: true });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 4, 'without a battery value: the reward');
  await s.battery.setCapabilityValue('battery_savings_own_today', 3.21);
  await s.home.refreshBenefit({ force: true });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 7.21);
  // The battery's Grid Rewards are in the reward already: not added once more.
  await s.battery.setCapabilityValue('battery_savings_gridrewards_today', 99);
  await s.battery.setCapabilityValue('battery_savings_today', 102.21);
  await s.home.refreshBenefit({ force: true });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 7.21);
  await s.send('GridRewardDelivering', 15);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 7.21, 'not written at every update');
  s.move('2026-11-20T12:16:00Z');
  await s.send('GridRewardDelivering', 15);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 8.21, 'follows the reward every 15 minutes');
});

test('#3: the car adds nothing, and a battery that has no figure is skipped', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 12);
  await s.home.refreshBenefit({ force: true });
  await s.car.setCapabilityValue('battery_savings_own_today', 50);
  await s.home.refreshBenefit({ force: true });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 2);
  await s.battery.setCapabilityValue('battery_savings_own_today', null);
  await s.home.refreshBenefit({ force: true });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 2);
});

test('#3: the unit follows the currency, and the value is in the home\'s capabilities', () => {
  const compose = require('../drivers/grid-reward/driver.compose.json');
  assert.ok(compose.capabilities.includes('grid_reward_benefit_today'));
  assert.ok(require('../.homeycompose/capabilities/grid_reward_benefit_today.json').units);
});

// --- #29: the battery's plan in Flow ---

const NOW = Date.parse('2026-11-20T12:00:00Z');
// Quarters from 12:00: idle until 12:30, charging 12:30-13:30, idle, discharging from 15:00.
const plan = () => quarters('2026-11-20T12:00:00Z', 16, (i) => {
  if (i >= 2 && i < 6) return [40 + (i - 2) * 10, 3000];
  if (i >= 12) return [80 - (i - 12) * 10, -2500];
  return [i < 2 ? 40 : 80, 0];
});

test('#29: the minutes to the next planned start of charging and discharging, and the level then', () => {
  assert.deepStrictEqual(planFlow.nextStart(plan(), NOW, 'charge'), { minutes: 30, level: 40, at: NOW + 30 * MIN });
  assert.deepStrictEqual(planFlow.nextStart(plan(), NOW, 'discharge'), { minutes: 180, level: 80, at: NOW + 180 * MIN });
  // Rounded up: 10 minutes and 30 seconds is 11.
  assert.strictEqual(planFlow.nextStart(plan(), NOW + 19 * MIN + 30000, 'charge').minutes, 11);
  // In the middle of charging, the next start is not this one: there is none.
  assert.strictEqual(planFlow.nextStart(plan(), NOW + 45 * MIN, 'charge'), null);
  assert.deepStrictEqual(planFlow.nextStart([], NOW, 'charge'), null);
});

test('#29: the planned level at an hour: the next time the clock shows it', () => {
  const hourOf = (ms) => new Date(ms).getUTCHours(); // the clock of UTC in this test
  assert.strictEqual(planFlow.plannedLevelAtHour(plan(), 13, NOW, hourOf), 60);
  assert.strictEqual(planFlow.plannedLevelAtHour(plan(), 12, NOW, hourOf), 40, 'this hour, from now on');
  assert.strictEqual(planFlow.plannedLevelAtHour(plan(), 20, NOW, hourOf), null, 'the plan does not reach it');
  assert.strictEqual(planFlow.plannedLevelAtHour([], 12, NOW, hourOf), null);
});

test('#29: a flow runs once, when the time passes its minutes', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  s.battery.plan = plan();
  s.battery.planAt = NOW;
  const driver = new FlexDeviceDriver({ homey: s.homey });
  await driver.onInit();
  const listener = s.homey.triggerListeners.battery_plan_soon;
  await s.battery._checkPlanSoon(); // the first look only remembers
  assert.strictEqual(s.fired('battery_plan_soon').length, 0);
  for (let m = 1; m <= 40; m += 1) {
    s.move(new Date(NOW + m * MIN).toISOString());
    await s.battery._checkPlanSoon();
  }
  const events = s.fired('battery_plan_soon');
  assert.ok(events.length > 0);
  const runs = async (kind, minutes) => (await Promise.all(events.map((e) => listener({ kind, minutes }, e.state)))).filter(Boolean).length;
  assert.strictEqual(await runs('charge', 20), 1, 'once, 20 minutes before');
  assert.strictEqual(await runs('charge', 5), 1);
  assert.strictEqual(await runs('discharge', 20), 0, 'the other kind');
  assert.strictEqual(await runs('charge', 31), 0, 'it was 30 minutes away when first seen');
  const first = events.find((e) => e.state.to === 20);
  assert.deepStrictEqual([first.tokens.minutes, first.tokens.level], [20, 40]);
});

test('#29: nothing runs for a battery without a plan, or for a car, and a restart only remembers', async (t) => {
  const s = await setup(t);
  await s.battery._checkPlanSoon();
  await s.car._checkPlanSoon();
  assert.strictEqual(s.fired('battery_plan_soon').length, 0);
  s.battery.plan = plan();
  s.battery.planAt = NOW;
  await s.battery._checkPlanSoon();
  assert.strictEqual(s.fired('battery_plan_soon').length, 0);
});

test('#29: the condition gives the planned level, and says why when there is none', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  const driver = new FlexDeviceDriver({ homey: s.homey });
  await driver.onInit();
  const cond = s.homey.conditions.battery_planned_level_above;
  await assert.rejects(cond({ device: s.battery, hour: 13, level: 50 }), /plan is not known/);
  s.battery.plan = plan();
  s.battery.planAt = NOW;
  // 13:00 UTC is 14:00 in Stockholm: the level then is 70 (the quarter at 13:00 UTC is 60, so ask for local 13:00).
  const local13 = s.battery.plannedLevelAtHour(13); // 12:00 UTC
  assert.strictEqual(local13, 40);
  assert.strictEqual(await cond({ device: s.battery, hour: 14, level: 50 }), true);
  assert.strictEqual(await cond({ device: s.battery, hour: 14, level: 60 }), false);
});

// --- Found in the review ---

test('review #50: the saved total of today only has what comes after the reset, as the card says', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 12);
  s.move('2026-11-20T12:34:00Z');
  await s.send('GridRewardAvailable', 12);
  await s.home.resetCounters('today');
  await s.send('GridRewardDelivering', 12);
  s.move('2026-11-20T13:00:00Z');
  await s.send('GridRewardAvailable', 13);
  s.move('2026-11-20T13:04:00Z');
  await s.send('GridRewardAvailable', 13);
  s.move('2026-11-21T00:00:30+01:00');
  await s.home._enqueue(() => s.home._tickDay());
  const day = s.home.getDays()[0];
  assert.deepStrictEqual([day.date, day.reward], ['2026-11-20', 1]);
  assert.strictEqual(s.home.getHistory().length, 2, 'the sessions stay in the history');
});

test('review #50: a running session keeps its reward, and its car gets only what comes after the reset', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  await s.send('GridRewardDelivering', 12);
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_today'), 2);
  await s.home.resetCounters('today');
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_today'), 0, 'not the 2 kr from before');
  await s.send('GridRewardDelivering', 13);
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_today'), 1);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 13);
  s.move('2026-11-20T12:34:00Z');
  await s.send('GridRewardAvailable', 13);
  assert.strictEqual(s.home.getHistory()[0].reward, 3, 'the whole session');
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_today'), 1, 'the car and the home agree on today');
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_today'), 1);
});

test('review #50: a flow for "today passed X" can run again after a reset, and the benefit follows', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  const driver = new GridRewardDriver({ homey: s.homey });
  await driver.onInit();
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardAvailable', 16);
  const passes = () => s.fired('reward_today_passed');
  assert.strictEqual(passes().length, 1);
  await s.home.refreshBenefit({ force: true });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 6);
  await s.home.resetCounters('today');
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_benefit_today'), 0);
  await s.send('GridRewardAvailable', 22);
  assert.strictEqual(passes().length, 2, 'the new count passed the same amounts again');
});

test('review #68: an upload that grows past the limit is stopped on the way', () => {
  const uploads = new Map();
  const big = 'x'.repeat(200 * 1024);
  let r = { ok: true };
  let parts = 0;
  while (r.ok && parts < 100) {
    r = receivePart(uploads, { id: 'big', part: parts, parts: 100, text: big }, 0);
    parts += 1;
  }
  assert.deepStrictEqual(r, { ok: false, reason: 'size' });
  assert.ok(parts <= 22, 'stopped at about 4 MB, not at 20');
  assert.strictEqual(uploads.size, 0, 'and what came is dropped');
  // The same part sent again does not count twice.
  receivePart(uploads, { id: 'a', part: 0, parts: 3, text: 'x'.repeat(100) }, 0);
  receivePart(uploads, { id: 'a', part: 0, parts: 3, text: 'y'.repeat(100) }, 0);
  assert.strictEqual(uploads.get('a').chunks.size, 1);
});

test('review #29: the plan card runs once for a start, also when the plan moves it away and back', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  const driver = new FlexDeviceDriver({ homey: s.homey });
  await driver.onInit();
  const listener = s.homey.triggerListeners.battery_plan_soon;
  const withStartIn = (minutes) => {
    // A plan where charging starts `minutes` from now (a whole number of quarters).
    s.battery.plan = quarters(new Date(Date.now()).toISOString(), 24, (i) => (i >= minutes / 15 ? [50, 3000] : [50, 0]));
  };
  const look = async (minutes) => { withStartIn(minutes); await s.battery._checkPlanSoon(); };
  await look(45);
  await look(30);
  await look(45);
  await look(30);
  const runs = async (x) => (await Promise.all(s.fired('battery_plan_soon').map((e) => listener({ kind: 'charge', minutes: x }, e.state)))).filter(Boolean).length;
  // Two starts: 45 and 30 minutes away. The closer one passed 30 once; seeing them again does not run it twice.
  assert.strictEqual(await runs(30), 1);
});

test('review #29: the same start seen with fewer minutes runs the flows once each', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  const driver = new FlexDeviceDriver({ homey: s.homey });
  await driver.onInit();
  const listener = s.homey.triggerListeners.battery_plan_soon;
  s.battery.plan = plan(); // charging starts at 12:30
  s.battery.planAt = NOW;
  const look = async (iso) => { s.move(iso); await s.battery._checkPlanSoon(); };
  await look('2026-11-20T11:59:00Z'); // 31 min: only remembered
  await look('2026-11-20T12:00:00Z'); // 30: the flow for 30 runs
  // The plan is read again and says the same start; the time does not go back for one start.
  await look('2026-11-20T11:59:30Z');
  await look('2026-11-20T12:00:00Z');
  const runs = async (x) => (await Promise.all(s.fired('battery_plan_soon').map((e) => listener({ kind: 'charge', minutes: x }, e.state)))).filter(Boolean).length;
  assert.strictEqual(await runs(30), 1);
  assert.strictEqual(await runs(20), 0);
  assert.strictEqual(s.fired('battery_plan_soon').filter((e) => e.state.kind === 'charge').length, 1);
});

// --- #7 (tenth list): the break-even of each hour in the battery plan ---

test('#7: the plan on the page and in the widget has the break-even of each hour', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  s.battery.plan = quarters('2026-11-20T12:00:00Z', 8, () => [60, 0]);
  s.battery.planAt = Date.now();
  assert.ok(batteryPlans(s.homey, 'Europe/Stockholm', 'en-GB')[0].points.every((p) => p.breakEven === null), 'no curve, no values');
  const from = Date.parse('2026-11-20T12:00:00Z');
  s.battery.breakEvenCurve = [
    { from, to: from + HOUR, value: 2 },
    { from: from + HOUR, to: from + 2 * HOUR, value: 1 },
  ];
  const [b] = batteryPlans(s.homey, 'Europe/Stockholm', 'en-GB');
  assert.deepStrictEqual(b.points.map((p) => p.breakEven), [2, 2, 2, 2, 1, 1, 1, 1]);
  assert.match(b.svg, /class="breakeven"/);
  const data = getHistory({ homey: s.homey });
  assert.ok(data.labels.plan_break_even && data.labels.plan_break_even !== 'history.plan_break_even');
  const { getPlan } = require('../widgets/grid-rewards-battery-plan/api');
  const w = await getPlan({ homey: s.homey, query: {} });
  assert.strictEqual(w.hasBreakEven, true);
  assert.ok(w.labels.plan_break_even && !w.labels.plan_break_even.startsWith('history.'));
});
