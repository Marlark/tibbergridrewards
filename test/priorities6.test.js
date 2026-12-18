'use strict';

// The prioritised ideas of 2026-12-02 (the fourth list): #14 (yearly summary), #10 (refresh now),
// #19 (the session has lasted X minutes), #12 (weekly summary), #27 (the car's charging window and
// card), #5 (best times of the day) and #6 (the calendar). All figures are made up.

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
const GridRewardDriver = require('../drivers/grid-reward/driver');
const FlexDevice = require('../drivers/flex-device/device');
const FlexDeviceDriver = require('../drivers/flex-device/driver');
const periods = require('../lib/periods');
const sessionRun = require('../lib/sessionRun');
const planFlow = require('../lib/batteryPlanFlow');
const { chargeWindow, nextChargeStart } = require('../lib/carPlan');
const { weekMessage, yearMessage } = require('../lib/notifyText');
const { rangeOf, rangeGap } = require('../lib/breakdown');

const HOME_ID = 'home-1';
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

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
  });
  const send = async (typename, month) => { sub.emit('data', status(typename, month)); await home._queue; };
  const tick = () => home._enqueue(() => home._tickDay());
  const fired = (id) => homey.triggered.filter((x) => x.id === id);
  return {
    homey, home, car, battery, sub, send, move, tick, fired,
  };
}

const day = (date, reward, over = {}) => ({
  date, reward, sessions: 2, minutes: 60, ...over,
});

// --- the pure functions ---

test('periods: dates, weekdays and ranges', () => {
  assert.strictEqual(periods.shiftDay('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(periods.shiftDay('2026-03-01', -1), '2026-02-28');
  assert.strictEqual(periods.weekdayOf('2026-12-06'), 0, '6 December 2026 is a Sunday');
  assert.strictEqual(periods.weekdayOf('2026-12-07'), 1);
  assert.deepStrictEqual(periods.daysEnding('2026-12-06', 3), ['2026-12-04', '2026-12-05', '2026-12-06']);
  assert.strictEqual(periods.daysOfYear(2026).length, 365);
  assert.strictEqual(periods.daysOfYear(2028).length, 366);
});

test('#12: the week is the 7 days to the Sunday, with the week before beside it', () => {
  const days = [];
  for (let i = 0; i < 14; i += 1) days.push(day(periods.shiftDay('2026-11-23', i), i < 7 ? 10 : 12));
  const w = periods.weekSummary(days, '2026-12-06');
  assert.deepStrictEqual([w.from, w.to, w.reward, w.sessions, w.minutes, w.whole], ['2026-11-30', '2026-12-06', 84, 14, 420, true]);
  assert.deepStrictEqual(w.comparison, { percent: 20, previous: 70 });
});

test('#12: no comparison when a day is missing or not whole; the sum still counts what there is', () => {
  const days = [];
  for (let i = 0; i < 14; i += 1) days.push(day(periods.shiftDay('2026-11-23', i), 10));
  const missing = days.filter((d) => d.date !== '2026-11-25');
  assert.strictEqual(periods.weekSummary(missing, '2026-12-06').comparison, null);
  const partial = days.map((d) => (d.date === '2026-12-02' ? { ...d, incomplete: true } : d));
  const w = periods.weekSummary(partial, '2026-12-06');
  assert.strictEqual(w.comparison, null);
  assert.strictEqual(w.reward, 70, 'a partial day is still in the sum');
  assert.strictEqual(periods.weekSummary([], '2026-12-06').comparison, null);
});

test('#14: the year sums its saved days, and compares only when both years are whole', () => {
  const days = periods.daysOfYear(2026).map((d) => day(d, 1));
  const y = periods.yearSummary(days, 2026);
  assert.deepStrictEqual([y.reward, y.sessions, y.known, y.whole], [365, 730, 365, true]);
  assert.strictEqual(y.comparison, null, 'no year before');
  const both = [...days, ...periods.daysOfYear(2025).map((d) => day(d, 0.5))];
  assert.deepStrictEqual(periods.yearSummary(both, 2026).comparison, { percent: 100, previous: 182.5, previousYear: 2025 });
  const shortYear = periods.yearSummary(days.slice(0, 100), 2026);
  assert.deepStrictEqual([shortYear.known, shortYear.whole], [100, false]);
});

test('#5: sessions are counted in the hour they ended in', () => {
  const at = (iso) => Date.parse(iso);
  const sessions = [
    { endedAt: at('2026-11-20T22:10:00Z'), reward: 2, minutes: 30 },
    { endedAt: at('2026-11-21T22:50:00Z'), reward: 1.5, minutes: 20 },
    { endedAt: at('2026-11-21T03:00:00Z'), reward: 4, minutes: 60 },
    { reward: 9, minutes: 9 }, // no end: left out
  ];
  const rows = periods.byHour(sessions, (ms) => new Date(ms).getUTCHours());
  assert.strictEqual(rows.length, 24);
  assert.deepStrictEqual(rows[22], {
    hour: 22, sessions: 2, reward: 3.5, minutes: 50,
  });
  assert.strictEqual(rows[3].reward, 4);
  assert.strictEqual(rows.reduce((n, r) => n + r.sessions, 0), 3);
});

test('#6: the calendar has whole weeks, Monday first, and levels against the best day', () => {
  // 2026-11-25 is a Wednesday.
  const days = [day('2026-11-25', 10), day('2026-11-26', 5), day('2026-11-27', 0), day('2026-12-02', 2.5, { incomplete: true })];
  const c = periods.calendar(days);
  assert.strictEqual(c.max, 10);
  assert.strictEqual(c.weeks.length, 2);
  assert.deepStrictEqual(c.weeks.map((w) => w.length), [7, 7]);
  assert.strictEqual(c.weeks[0][0].date, '2026-11-23', 'Monday');
  assert.strictEqual(c.weeks[0][6].date, '2026-11-29', 'Sunday');
  assert.strictEqual(c.weeks[0][0].reward, undefined, 'no saved total');
  assert.deepStrictEqual([c.weeks[0][2].level, c.weeks[0][3].level, c.weeks[0][4].level], [4, 2, 0]);
  const wed = c.weeks[1][2];
  assert.deepStrictEqual([wed.date, wed.level, wed.incomplete], ['2026-12-02', 1, true]);
  assert.deepStrictEqual(periods.calendar([]), { weeks: [], max: 0 });
});

test('#19: the minutes of a running session; a restart does not run what passed meanwhile', () => {
  const start = 1000000;
  let r = sessionRun.step(null, { startedAt: start }, start + 5000);
  assert.deepStrictEqual(r, { watch: { startedAt: start, lastMin: 0 }, fire: null });
  r = sessionRun.step(r.watch, { startedAt: start }, start + 11 * MIN);
  assert.deepStrictEqual(r.fire, { fromMin: 0, toMin: 11 });
  assert.ok(sessionRun.crossed(r.fire, 10));
  assert.ok(!sessionRun.crossed(r.fire, 11 + 1));
  assert.ok(sessionRun.crossed(r.fire, 0), 'a threshold under 1 is 1 minute');
  assert.strictEqual(sessionRun.step(r.watch, { startedAt: start }, start + 11 * MIN + 5000).fire, null, 'not twice');
  // The app starts in the middle of a session.
  const late = sessionRun.step(null, { startedAt: start }, start + 30 * MIN);
  assert.strictEqual(late.fire, null);
  assert.strictEqual(late.watch.lastMin, 30);
  assert.strictEqual(sessionRun.step(late.watch, { startedAt: start }, start + 31 * MIN).fire.toMin, 31);
  // Over; a new session starts again from 0.
  assert.deepStrictEqual(sessionRun.step(r.watch, null, start + 12 * MIN), { watch: null, fire: null });
  assert.strictEqual(sessionRun.step(r.watch, { startedAt: start + HOUR }, start + HOUR + 1000).watch.lastMin, 0);
});

test('#27: the next stretch of charging joins periods that follow each other', () => {
  const t = Date.parse('2026-11-20T20:00:00Z');
  const p = (a, b, from, to) => ({
    start: t + a * MIN, stop: t + b * MIN, from, to, energy: 5, cost: 1,
  });
  const plan = [p(60, 120, 20, 40), p(120, 180, 40, 60), p(400, 460, 60, 80)];
  const w = chargeWindow(plan, t);
  assert.deepStrictEqual([w.start, w.stop, w.from, w.to, w.active, w.more], [t + 60 * MIN, t + 180 * MIN, 20, 60, false, 1]);
  const active = chargeWindow(plan, t + 90 * MIN);
  assert.deepStrictEqual([active.active, active.stop, active.more], [true, t + 180 * MIN, 1]);
  assert.strictEqual(chargeWindow(plan, t + 500 * MIN), null);
  assert.strictEqual(chargeWindow([], t), null);
  // The next start: what is on now is no start.
  assert.deepStrictEqual(nextChargeStart(plan, t), {
    minutes: 60, at: t + 60 * MIN, stop: t + 180 * MIN, level: 60,
  });
  assert.deepStrictEqual(nextChargeStart(plan, t + 90 * MIN), {
    minutes: 310, at: t + 400 * MIN, stop: t + 460 * MIN, level: 80,
  });
  assert.strictEqual(nextChargeStart(plan, t + 420 * MIN), null);
});

test('#12, #14: the notification texts', () => {
  const homey = makeHomey();
  const week = {
    from: '2026-11-30', to: '2026-12-06', reward: 84, sessions: 14, minutes: 420, comparison: { percent: 20, previous: 70 },
  };
  assert.strictEqual(weekMessage(homey, { summary: week, unit: 'kr' }),
    'Grid Rewards 2026-11-30 – 2026-12-06: 84.00 kr, sessions: 14, 420 min. +20 % compared with the week before');
  assert.ok(!weekMessage(homey, { summary: { ...week, comparison: null }, unit: 'kr' }).includes('%'));
  const year = {
    year: 2026, reward: 4210.5, sessions: 812, minutes: 38400, comparison: { percent: -5, previous: 4432, previousYear: 2025 },
  };
  assert.strictEqual(yearMessage(homey, { summary: year, unit: 'kr' }),
    'Grid Rewards 2026: 4,210.50 kr, sessions: 812, 38400 min. −5 % compared with 2025');
});

// --- the home device ---

test('#12: Sunday ends: the weekly summary, with the week before', async (t) => {
  const s = await setup(t, { at: '2026-12-06T20:00:00Z' });
  for (let i = 0; i < 14; i += 1) {
    const date = periods.shiftDay('2026-11-23', i);
    if (date < '2026-12-06') s.home.store.addDay({ date, reward: i < 7 ? 10 : 12, sessions: 1, minutes: 30 });
  }
  await s.send('GridRewardAvailable', 100);
  s.move('2026-12-06T23:00:30Z'); // 00:00:30 on Monday 7 December in Stockholm
  await s.tick();
  assert.strictEqual(s.fired('daily_summary').length, 1);
  const [week] = s.fired('weekly_summary');
  assert.ok(week, 'the weekly summary ran');
  assert.deepStrictEqual([week.tokens.from, week.tokens.to], ['2026-11-30', '2026-12-06']);
  assert.strictEqual(week.tokens.reward, 72, 'six saved days of 12, and Sunday with nothing');
  assert.strictEqual(week.tokens.change, 3, '72 against 70: both weeks are whole');
  assert.match(week.tokens.message, /^Grid Rewards 2026-11-30 – 2026-12-06: 72\.00 kr, sessions: 6, 180 min\. \+3 % compared with the week before$/);
});

test('#12: another day ending gives no weekly summary', async (t) => {
  const s = await setup(t, { at: '2026-12-05T20:00:00Z' });
  await s.send('GridRewardAvailable', 100);
  s.move('2026-12-05T23:00:30Z'); // Sunday 6 December starts
  await s.tick();
  assert.strictEqual(s.fired('daily_summary').length, 1);
  assert.strictEqual(s.fired('weekly_summary').length, 0);
});

test('#14: December ends: the yearly summary from the saved days, once', async (t) => {
  const s = await setup(t, { at: '2026-12-31T20:00:00Z' });
  for (const date of periods.daysOfYear(2026)) if (date < '2026-12-31') s.home.store.addDay(day(date, 2));
  await s.send('GridRewardAvailable', 60);
  s.move('2026-12-31T23:00:30Z'); // 00:00:30 on 1 January 2027 in Stockholm
  await s.tick();
  const [year] = s.fired('yearly_summary');
  assert.ok(year, 'the yearly summary ran');
  assert.strictEqual(year.tokens.year, 2026);
  assert.strictEqual(year.tokens.days, 365);
  assert.strictEqual(year.tokens.reward, 728, '364 saved days of 2 kr; the last day is saved with what it earned');
  assert.match(year.tokens.message, /^Grid Rewards 2026: 728\.00 kr/);
  assert.strictEqual(s.fired('monthly_summary').length, 1);
  await s.tick();
  assert.strictEqual(s.fired('yearly_summary').length, 1, 'not again');
});

test('#14: another month ending gives no yearly summary', async (t) => {
  const s = await setup(t, { at: '2026-11-30T20:00:00Z' });
  await s.send('GridRewardAvailable', 60);
  s.move('2026-11-30T23:00:30Z');
  await s.tick();
  assert.strictEqual(s.fired('monthly_summary').length, 1);
  assert.strictEqual(s.fired('yearly_summary').length, 0);
});

test('#19: the card runs once when the session has lasted its minutes', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  await s.tick(); // the first look
  s.move('2026-11-20T12:10:30Z');
  await s.tick();
  assert.strictEqual(s.fired('session_running').length, 1);
  const { tokens, state } = s.fired('session_running')[0];
  assert.strictEqual(tokens.minutes, 10);
  const driver = new GridRewardDriver({ homey: s.homey });
  await driver.onInit();
  const run = s.homey.triggerListeners.session_running;
  assert.strictEqual(await run({ minutes: 10 }, state), true);
  assert.strictEqual(await run({ minutes: 15 }, state), false);
  s.move('2026-11-20T12:11:30Z');
  await s.tick();
  assert.strictEqual(s.fired('session_running').length, 2, 'it is called every minute; each flow runs when its minutes pass');
  assert.strictEqual(await run({ minutes: 10 }, s.fired('session_running')[1].state), false, 'not again for 10');
  // The session ends: nothing more.
  await s.send('GridRewardAvailable', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.tick();
  assert.strictEqual(s.fired('session_running').length, 2);
});

test('#10: Refresh now connects again, reads batteries and cars, and waits 30 seconds between', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  const driver = new GridRewardDriver({ homey: s.homey });
  await driver.onInit();
  const calls = [];
  s.sub.connected = false;
  s.sub.reconnectNow = () => { calls.push('reconnect'); return true; };
  s.car._pollCarPlan = async () => { calls.push('car plan'); };
  s.battery._pollBattery = async () => { calls.push('battery'); };
  const action = s.homey.conditions['action:refresh_now'];
  assert.ok(action, 'the card is registered');
  await action({ device: s.home });
  assert.deepStrictEqual(calls.sort(), ['battery', 'car plan', 'reconnect']);
  await assert.rejects(action({ device: s.home }), /Updated a moment ago/);
  s.move('2026-11-20T12:00:31Z');
  await action({ device: s.home });
  assert.strictEqual(calls.length, 6);
  s.home.problem = 'auth';
  s.move('2026-11-20T12:05:00Z');
  await assert.rejects(action({ device: s.home }), /login failed/i);
});

test('#10: the subscription connects again at once only when it is down and not already trying', () => {
  const homey = makeHomey();
  const sub = new GridRewardSubscription({ homey, client: {}, log: () => {} });
  sub._stopped = false;
  const scheduled = [];
  sub._scheduleReconnect = (ms) => scheduled.push(ms);
  sub.connected = true;
  assert.strictEqual(sub.reconnectNow(), false, 'up: left alone');
  sub.connected = false;
  sub._connecting = true;
  assert.strictEqual(sub.reconnectNow(), false, 'a login is on its way');
  sub._connecting = false;
  assert.strictEqual(sub.reconnectNow(), true);
  assert.deepStrictEqual(scheduled, [1000]);
  let terminated = 0;
  sub._ws = { terminate: () => { terminated += 1; } };
  assert.strictEqual(sub.reconnectNow(), true);
  assert.strictEqual(terminated, 1, 'a socket that hangs is closed');
  assert.strictEqual(sub._ws, null, 'and let go of, so its events are ignored');
  assert.deepStrictEqual(scheduled, [1000, 1000], 'a new attempt after the short first delay');
  sub._stopped = true;
  assert.strictEqual(sub.reconnectNow(), false);
});

// --- the car ---

const plan = (now, list) => ({
  target: 80,
  departure: now + 10 * HOUR,
  currency: 'SEK',
  periods: list.map(([a, b, from, to]) => ({
    start: now + a * MIN, stop: now + b * MIN, from, to, energy: 5, cost: 1,
  })),
});

test('#27: the car shows its next stretch of charging', async (t) => {
  const s = await setup(t, { at: '2026-11-20T20:00:00Z' }); // 21:00 in Stockholm
  const now = Date.now();
  assert.ok(s.car.hasCapability('flex_charge_window'));
  s.car.carPlanReadAt = Date.now();
  await s.car._showChargeWindow();
  assert.strictEqual(s.car.getCapabilityValue('flex_charge_window'), null, 'not before the plan is read');
  s.car.carPlan = plan(now, [[105, 225, 30, 60], [225, 330, 60, 80], [900, 960, 80, 90]]); // 22:45 to 02:30, and 12:00
  s.car.carPlanReadAt = Date.now();
  await s.car._showChargeWindow();
  assert.strictEqual(s.car.getCapabilityValue('flex_charge_window'), 'Charging 22:45–02:30 (+1 more)');
  s.move('2026-11-20T22:00:00Z'); // 23:00: it is on
  s.car.carPlanReadAt = Date.now();
  await s.car._showChargeWindow();
  assert.strictEqual(s.car.getCapabilityValue('flex_charge_window'), 'Charging until 02:30 (+1 more)');
  s.car.carPlan = plan(Date.now(), []);
  s.car.carPlanReadAt = Date.now();
  await s.car._showChargeWindow();
  assert.strictEqual(s.car.getCapabilityValue('flex_charge_window'), '-');
  // Another day: the weekday is in front.
  s.car.carPlan = plan(Date.now(), [[24 * 60 + 60, 24 * 60 + 120, 30, 60]]);
  s.car.carPlanReadAt = Date.now();
  await s.car._showChargeWindow();
  // The start has its weekday; the end is on the same day, so it has none.
  assert.strictEqual(s.car.getCapabilityValue('flex_charge_window'), 'Charging Sun 00:00–01:00');
});

test('#27: the card for planned charging runs once per start, when its minutes pass', async (t) => {
  const s = await setup(t, { at: '2026-11-20T20:00:00Z' });
  const driver = new FlexDeviceDriver({ homey: s.homey });
  await driver.onInit();
  const run = s.homey.triggerListeners.flex_car_charging_soon;
  const start = Date.now() + 90 * MIN;
  s.car.carPlan = { ...plan(Date.now(), []), periods: [{
    start, stop: start + 120 * MIN, from: 30, to: 72.4, energy: 8, cost: 2,
  }] };
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon(); // the first look only remembers
  assert.strictEqual(s.fired('flex_car_charging_soon').length, 0);
  s.move('2026-11-20T20:50:00Z'); // 40 minutes left
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  const [first] = s.fired('flex_car_charging_soon');
  assert.deepStrictEqual([first.tokens.minutes, first.tokens.level], [40, 72]);
  assert.match(first.tokens.start, /^\d\d:\d\d$/);
  assert.ok(planFlow.passed(first.state, 60));
  assert.ok(planFlow.passed(first.state, 41));
  assert.ok(!planFlow.passed(first.state, 30));
  assert.ok(!planFlow.passed(first.state, 90));
  assert.strictEqual(await run({ minutes: 60 }, first.state), true);
  s.move('2026-11-20T20:50:20Z'); // the same minute again: nothing
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  assert.strictEqual(s.fired('flex_car_charging_soon').length, 1);
  s.move('2026-11-20T21:25:00Z'); // 5 minutes left
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  assert.strictEqual(s.fired('flex_car_charging_soon').length, 2);
  s.move('2026-11-20T21:31:00Z'); // it has begun: no start
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  assert.strictEqual(s.fired('flex_car_charging_soon').length, 2);
});

test('#27: a failed read keeps what was known; an empty plan forgets', async (t) => {
  const s = await setup(t, { at: '2026-11-20T20:00:00Z' });
  const start = Date.now() + 90 * MIN;
  s.car.carPlan = { ...plan(Date.now(), []), periods: [{
    start, stop: start + 60 * MIN, from: 30, to: 50, energy: 8, cost: 2,
  }] };
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  assert.ok(s.car.carSoonSeen);
  s.car.carPlan = null; // not read yet
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  assert.ok(s.car.carSoonSeen, 'kept');
  s.car.carPlan = plan(Date.now(), []);
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  assert.strictEqual(s.car.carSoonSeen, null);
});

test('#27: a car plan that was not read for a long time is not trusted', async (t) => {
  const s = await setup(t, { at: '2026-11-20T20:00:00Z' });
  const start = Date.now() + 90 * MIN;
  s.car.carPlan = { ...plan(Date.now(), []), periods: [{
    start, stop: start + 120 * MIN, from: 30, to: 72.4, energy: 8, cost: 2,
  }] };
  s.car.carPlanReadAt = Date.now();
  await s.car._showChargeWindow();
  assert.match(s.car.getCapabilityValue('flex_charge_window'), /^Charging/);
  s.move('2026-11-20T20:40:00Z'); // 40 minutes since the read
  await s.car._showChargeWindow();
  assert.strictEqual(s.car.getCapabilityValue('flex_charge_window'), '-');
  await s.car._checkCarChargingSoon();
  assert.strictEqual(s.fired('flex_car_charging_soon').length, 0);
});

test('#27: a start that Tibber moves closer still runs the card for the threshold it crossed', async (t) => {
  const s = await setup(t, { at: '2026-11-20T20:00:00Z' });
  const driver = new FlexDeviceDriver({ homey: s.homey });
  await driver.onInit();
  const at = (min) => ({ ...plan(Date.now(), []), periods: [{
    start: Date.now() + min * MIN, stop: Date.now() + (min + 60) * MIN, from: 30, to: 70, energy: 8, cost: 2,
  }] });
  s.car.carPlan = at(45);
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon(); // remembers 45 minutes
  s.move('2026-11-20T20:10:00Z');
  s.car.carPlan = at(25); // the start moved from 35 minutes away to 25
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  const fired = s.fired('flex_car_charging_soon');
  assert.strictEqual(fired.length, 1);
  assert.deepStrictEqual([fired[0].state.from, fired[0].state.to], [45, 25]);
  // A start that moves away does not run it.
  s.car.carPlan = at(120);
  s.car.carPlanReadAt = Date.now();
  await s.car._checkCarChargingSoon();
  assert.strictEqual(s.fired('flex_car_charging_soon').length, 1);
});

test('#10: "Refresh now" does not read a car plan again within a minute', async (t) => {
  const s = await setup(t, { at: '2026-11-20T20:00:00Z' });
  let polls = 0;
  s.car._pollCarPlan = async () => { polls += 1; };
  s.car.carPlanPolledAt = Date.now() - 10 * 1000;
  await s.car.refreshNow();
  assert.strictEqual(polls, 0);
  s.car.carPlanPolledAt = Date.now() - 2 * MIN;
  await s.car.refreshNow();
  assert.strictEqual(polls, 1);
});

// --- the history page ---

test('#5, #6: the history page has the two tabs, only when there is something to show', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const script = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]).find((x) => x.includes('function onHomeyReady'));
  const context = { console };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(script, context);
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const en = require('../locales/en.json');
  const L = { ...en.history, battery: en.widget.battery };
  const base = {
    id: 'h1', name: 'Villa', unit: 'kr', devices: [], days: [], sessions: [{ date: '2026-11-25', reward: 1 }], records: [], reasons: [],
  };
  const ids = (data) => plain(context.visibleTabs(data, L)).map((x) => x.id);
  assert.deepStrictEqual(ids({ homes: [base] }), ['sessions', 'days', 'check', 'export', 'faq']);
  const hours = periods.byHour([{ endedAt: Date.parse('2026-11-25T08:10:00Z'), reward: 3.2, minutes: 30 }], (ms) => new Date(ms).getUTCHours());
  const calendar = { ...periods.calendar([day('2026-11-25', 4), day('2026-11-26', 2, { incomplete: true })]), weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] };
  assert.deepStrictEqual(ids({ homes: [{ ...base, hours, calendar }] }), ['sessions', 'days', 'hours', 'calendar', 'period', 'check', 'export', 'faq']);
  assert.deepStrictEqual(ids({ homes: [{ ...base, hours: [], calendar: { weeks: [], max: 0, weekdays: [] } }] }), ['sessions', 'days', 'check', 'export', 'faq']);

  const out = context.renderTab('hours', { homes: [{ ...base, hours }] }, L, {});
  assert.match(out, /08:00–09:00/);
  assert.match(out, /3[.,]20 kr/);
  assert.match(out, new RegExp(L.hours_note));
  assert.match(context.renderTab('calendar', { homes: [{ ...base, calendar }] }, L, {}), /class="cal"/);
  const cal = context.renderTab('calendar', { homes: [{ ...base, calendar }] }, L, {});
  assert.match(cal, /cell lv4/, 'the best day is the darkest');
  assert.match(cal, /cell lv2 inc/, 'a day that is not whole');
  assert.match(cal, /cell none/, 'a day without a saved total');
  assert.match(cal, /<div class="dow">Mon<\/div>/);
  assert.match(cal, /2026-11-25 · 4[.,]00 kr · 2 sessions/);
  assert.match(context.renderTab('calendar', { homes: [{ ...base, calendar: { weeks: [], max: 0 } }] }, L, {}), new RegExp(L.calendar_empty));
});

test('#5, #6: the server gives each home its hours and calendar, in the home\'s time zone', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  s.home.getName = () => 'Villa';
  s.home.store.addDay(day('2026-11-19', 8));
  s.home.store.addDay(day('2026-11-20', 2));
  // 23:30 UTC is 00:30 in Stockholm: the next hour and day.
  s.home.store.addSession({
    startedAt: Date.parse('2026-11-19T23:00:00Z'), endedAt: Date.parse('2026-11-19T23:30:00Z'), reward: 2, minutes: 30,
  });
  const { getHistory } = require('../lib/history');
  const { homes, labels } = getHistory({ homey: s.homey });
  const home = homes.find((h) => h.id === HOME_ID);
  assert.strictEqual(home.hours.length, 24);
  assert.strictEqual(home.hours[0].sessions, 1, '00:30 in Stockholm');
  assert.strictEqual(home.hours[23].sessions, 0);
  assert.strictEqual(home.calendar.weeks.length, 1);
  assert.deepStrictEqual(home.calendar.weekdays.length, 7);
  assert.strictEqual(home.calendar.max, 8);
  for (const k of ['hours_title', 'hours_note', 'hours_hour', 'hours_empty', 'calendar_title', 'calendar_note', 'calendar_empty', 'calendar_best']) {
    assert.ok(labels[k] && !labels[k].includes('history.'), k);
  }
});

// --- #25 after a long gap ---

test('#25: after a gap, one weekly summary (the latest week with saved days) and one for each year with days', async (t) => {
  const s = await setup(t, { at: '2027-01-20T12:00:00Z' });
  for (const date of periods.daysOfYear(2025)) s.home.store.addDay(day(date, 1));
  for (const date of periods.daysOfYear(2026)) if (date < '2026-12-01') s.home.store.addDay(day(date, 2));
  await s.home._fireMissedPeriods('2026-11-30');
  const weeks = s.fired('weekly_summary');
  assert.strictEqual(weeks.length, 1, 'not one for every Sunday of the gap');
  assert.strictEqual(weeks[0].tokens.to, '2026-12-06', 'the latest week that has a saved day: 30 November is in it');
  const years = s.fired('yearly_summary');
  assert.deepStrictEqual(years.map((y) => y.tokens.year), [2026], 'the year of the gap; 2025 was before it');
});

test('#25: a gap over several years: a summary for each year that has days, none for one without', async (t) => {
  const s = await setup(t, { at: '2028-02-10T12:00:00Z' });
  for (const date of periods.daysOfYear(2025)) if (date < '2025-12-01') s.home.store.addDay(day(date, 1));
  await s.home._fireMissedPeriods('2025-11-30');
  assert.deepStrictEqual(s.fired('yearly_summary').map((y) => y.tokens.year), [2025], '2026 and 2027 have no saved days');
  assert.strictEqual(s.fired('weekly_summary').length, 0, 'the week ending 7 December has no saved day');
});

test('#25: a gap without any saved day gives no summary at all', async (t) => {
  const s = await setup(t, { at: '2027-01-20T12:00:00Z' });
  await s.home._fireMissedPeriods('2026-11-30');
  assert.strictEqual(s.fired('weekly_summary').length, 0);
  assert.strictEqual(s.fired('yearly_summary').length, 0);
});

// --- #26 refresh now ---

test('#26: refresh now tells when a battery or car was read a moment ago', async (t) => {
  const s = await setup(t);
  s.car.carPlanPolledAt = Date.now();
  assert.strictEqual(await s.car.refreshNow(), false);
  s.battery.lastPollAt = Date.now();
  assert.strictEqual(await s.battery.refreshNow(), false);
});

test('#25: a very long gap still gets the week that follows the last saved day', async (t) => {
  const s = await setup(t, { at: '2028-02-10T12:00:00Z' });
  for (const date of periods.daysOfYear(2025)) if (date < '2025-11-27') s.home.store.addDay(day(date, 1));
  await s.home._fireMissedPeriods('2025-11-26'); // a Wednesday
  assert.deepStrictEqual(s.fired('weekly_summary').map((w) => w.tokens.to), ['2025-11-30']);
});

// --- #32 at the end of a month ---

test('#32: the month card text has the share of the electricity cost, with a token and a known cost', async (t) => {
  const s = await setup(t, { at: '2026-11-30T20:00:00Z' });
  for (const date of periods.daysOfMonth('2026-11')) if (date < '2026-11-30') s.home.store.addDay(day(date, 2));
  s.home.costDays = periods.daysOfMonth('2026-11').map((date) => ({ date, cost: 20 }));
  await s.send('GridRewardAvailable', 60);
  s.move('2026-11-30T23:00:30Z');
  await s.tick();
  const [month] = s.fired('monthly_summary');
  assert.ok(month, 'the monthly summary ran');
  assert.match(month.tokens.message, /Grid Rewards covered \d+ % of the electricity cost excl\. grid fee \(30 days with a known cost\)/);
});

test('#32: without a known cost the month text is as before', async (t) => {
  const s = await setup(t, { at: '2026-11-30T20:00:00Z' });
  await s.send('GridRewardAvailable', 60);
  s.move('2026-11-30T23:00:30Z');
  await s.tick();
  const [month] = s.fired('monthly_summary');
  assert.ok(month && !month.tokens.message.includes('electricity cost'));
});

// --- #13: the net of the year and its parts ---

const { yearOf } = require('../lib/breakdown');

const monthOf = (month, over = {}) => ({
  month, reward: 10, price: 2, wear: 3, demand: 1, loss: 0.5, net: 3.5, count: 2, ...over,
});

test('#13: the net of a year is the sum of its months, and other years and empty months are left out', () => {
  const months = [monthOf('2027-01'), monthOf('2026-12'), monthOf('2026-11', { net: -1, count: 1 }), monthOf('2026-10', { count: 0 }), monthOf('2025-12')];
  assert.deepStrictEqual(yearOf(months, 2026), {
    year: 2026, net: 2.5, reward: 20, price: 4, wear: 6, demand: 2, loss: 1, count: 3,
  });
  assert.strictEqual(yearOf(months, 2024), null);
  assert.strictEqual(yearOf(undefined, 2026), null);
});

test('#13: the notification says the net and its parts, only when there are some', () => {
  const homey = makeHomey();
  const year = {
    year: 2026, reward: 100, sessions: 5, minutes: 200, comparison: null,
  };
  const plain = yearMessage(homey, { summary: year, unit: 'kr' });
  assert.ok(!/Net /.test(plain));
  assert.strictEqual(yearMessage(homey, { summary: year, unit: 'kr', profit: { count: 0 } }), plain);
  const text = yearMessage(homey, {
    summary: year, unit: 'kr', profit: { net: 40, price: 20, wear: 30, demand: 5, loss: 5, count: 4 },
  });
  assert.strictEqual(text, `${plain}. Net 40.00 kr after the price difference 20.00 kr, battery wear 30.00 kr, demand charge 5.00 kr and loss 5.00 kr (4 sessions with figures)`);
});

test('#13: the yearly card has the net and its parts as tokens, 0 when no session saved its figures', async (t) => {
  const s = await setup(t, { at: '2026-12-31T20:00:00Z' });
  for (const date of periods.daysOfYear(2026)) if (date < '2026-12-31') s.home.store.addDay(day(date, 2));
  const at = Date.parse('2026-06-10T10:00:00Z');
  s.home.store.addSession({
    startedAt: at, endedAt: at + 1800000, reward: 10, minutes: 30, reason: 'shortage',
  });
  s.home.store.setSessionNet({ startedAt: at, endedAt: at + 1800000 }, {
    net: 6, cost: 4, calc: { priceCost: 1, wearCost: 2, demandCost: 0.5, lossCost: 0.5, discharged: 4, chargeKw: 0 },
  });
  await s.send('GridRewardAvailable', 60);
  s.move('2026-12-31T23:00:30Z');
  await s.tick();
  const [year] = s.fired('yearly_summary');
  assert.deepStrictEqual(
    [year.tokens.net, year.tokens.price_cost, year.tokens.wear_cost, year.tokens.demand_cost, year.tokens.loss_cost],
    [6, 1, 2, 0.5, 0.5],
  );
  assert.match(year.tokens.message, /Net 6\.00 kr after the price difference 1\.00 kr/);
});

// --- #32: the yearly summary waits for the net of the year's last sessions ---

const NET_CALC = {
  priceCost: 1, wearCost: 2, demandCost: 0.5, lossCost: 0.5, discharged: 4, chargeKw: 0,
};

/** A year with a saved session that has its net, and one session that ended at 22:50 on 31 December and waits for its. */
async function yearWithWaitingSession(t) {
  const s = await setup(t, { at: '2026-12-31T20:00:00Z' });
  for (const date of periods.daysOfYear(2026)) if (date < '2026-12-31') s.home.store.addDay(day(date, 2));
  const waiting = {
    startedAt: Date.parse('2026-12-31T21:30:00Z'), endedAt: Date.parse('2026-12-31T21:50:00Z'), reward: 10, reason: 'shortage', flex: ['bat-1'],
  };
  s.home.store.setPendingProfit([waiting]);
  s.home._sessionProfit = () => ({ missing: 'prices not fetched' }); // the net is not known yet
  await s.send('GridRewardAvailable', 60);
  s.move('2026-12-31T23:00:30Z'); // 00:00:30 on 1 January 2027
  await s.tick();
  return { s, waiting };
}

test('#32: a session of the year still waits for its net: the yearly summary waits, and goes with the net once it is known', async (t) => {
  const { s, waiting } = await yearWithWaitingSession(t);
  assert.strictEqual(s.fired('yearly_summary').length, 0, 'not yet');
  assert.strictEqual(s.fired('monthly_summary').length, 1, 'the monthly summary is not held back');
  assert.strictEqual(s.home.store.getYearWaiting().year, 2026);
  s.move('2027-01-01T01:00:00Z');
  await s.tick();
  assert.strictEqual(s.fired('yearly_summary').length, 0, 'still waiting an hour later');
  // The net becomes known: the session leaves the waiting list with its figures.
  s.home.store.setPendingProfit([]);
  s.home.store.addSession(waiting);
  s.home.store.setSessionNet(waiting, { net: 6, cost: 4, calc: NET_CALC });
  s.move('2027-01-01T01:01:00Z');
  await s.tick();
  const [year] = s.fired('yearly_summary');
  assert.ok(year, 'the yearly summary ran');
  assert.strictEqual(year.tokens.year, 2026);
  assert.strictEqual(year.tokens.net, 6);
  assert.strictEqual(s.home.store.getYearWaiting(), null);
  await s.tick();
  assert.strictEqual(s.fired('yearly_summary').length, 1, 'once');
});

test('#32: a session that is let go ends the wait too, and the summary goes without its net', async (t) => {
  const { s } = await yearWithWaitingSession(t);
  s.move('2027-01-01T05:00:00Z'); // more than the 3 hours that a net for prices is waited for
  await s.tick();
  await s.tick(); // the minute after the session was let go
  assert.deepStrictEqual(s.home.store.getPendingProfit(), []);
  assert.strictEqual(s.fired('yearly_summary').length, 1);
  assert.strictEqual(s.fired('yearly_summary')[0].tokens.net, 0);
});

test('#32: the wait has an end even if the session cannot be settled', async (t) => {
  const { s } = await yearWithWaitingSession(t);
  s.home.retryProfit = () => {}; // nothing settles and nothing is let go
  s.move('2027-01-01T06:30:00Z'); // 7 h 30 min after the card began to wait: less than 8 h
  await s.tick();
  assert.strictEqual(s.fired('yearly_summary').length, 0);
  s.move('2027-01-01T07:30:00Z'); // 8 h 30 min
  await s.tick();
  assert.strictEqual(s.fired('yearly_summary').length, 1);
});

test('#32: a waiting session of the new year does not hold the summary of the old one', async (t) => {
  const s = await setup(t, { at: '2026-12-31T20:00:00Z' });
  for (const date of periods.daysOfYear(2026)) if (date < '2026-12-31') s.home.store.addDay(day(date, 2));
  await s.send('GridRewardAvailable', 60);
  s.move('2026-12-31T23:00:30Z');
  s.home.store.setPendingProfit([{
    startedAt: Date.parse('2026-12-31T23:00:10Z'), endedAt: Date.parse('2026-12-31T23:00:20Z'), reward: 1, reason: 'shortage', flex: ['bat-1'],
  }]); // 00:00:20 on 1 January: a session of 2027
  await s.tick();
  assert.strictEqual(s.fired('yearly_summary').length, 1);
});

test('#32: the wait is kept over a restart of the home', async (t) => {
  const { s } = await yearWithWaitingSession(t);
  assert.deepStrictEqual(Object.keys(s.home.store.getYearWaiting()).sort(), ['since', 'year']);
  s.home.store.setPendingProfit([]);
  s.move('2027-01-01T01:00:00Z');
  await s.tick();
  assert.strictEqual(s.fired('yearly_summary').length, 1, 'read from the settings, not from memory');
});

test('#32: a year that a gap hid also waits for a session of it that waits for its net', async (t) => {
  const s = await setup(t, { at: '2026-12-31T20:00:00Z' });
  for (const date of periods.daysOfYear(2026)) if (date < '2026-12-31') s.home.store.addDay(day(date, 2));
  s.home.store.setPendingProfit([{
    startedAt: Date.parse('2026-12-31T21:30:00Z'), endedAt: Date.parse('2026-12-31T21:50:00Z'), reward: 10, reason: 'shortage', flex: ['bat-1'],
  }]);
  s.home._sessionProfit = () => ({ missing: 'prices not fetched' });
  s.move('2027-01-01T01:00:00Z');
  await s.home._fireMissedPeriods('2026-11-20'); // the app was off from November over the new year
  assert.strictEqual(s.fired('yearly_summary').length, 0, 'it waits');
  assert.strictEqual(s.home.store.getYearWaiting().year, 2026);
});

// --- #8, #9: the daily and weekly cards have the net and its parts ---

/** A session of a saved day, with its net. endIso: when it ended. */
function netSession(home, endIso, over = {}) {
  const endedAt = Date.parse(endIso);
  home.store.addSession({
    startedAt: endedAt - 1800000, endedAt, reward: 10, minutes: 30, reason: 'shortage', ...over,
  });
  home.store.setSessionNet({ startedAt: endedAt - 1800000, endedAt }, { net: 6, cost: 4, calc: NET_CALC });
}

test('#8, #9: rangeOf sums the sessions of the days, leaves out other days and sessions without figures', () => {
  const ok = (date, net) => ({
    date, reward: 10, net, calc: { priceCost: 1, wearCost: 2, demandCost: 0.5, lossCost: 0.5 },
  });
  const r = rangeOf([ok('2026-12-05', 6), ok('2026-12-06', 4), ok('2026-12-07', 9), { date: '2026-12-05', reward: 3, net: 1 }], '2026-12-05', '2026-12-06');
  assert.deepStrictEqual([r.net, r.price, r.wear, r.demand, r.loss, r.count], [10, 2, 4, 1, 1, 2]);
  assert.strictEqual(rangeOf([ok('2026-12-07', 6)], '2026-12-05', '2026-12-06'), null);
  assert.strictEqual(rangeOf([], '2026-12-05', '2026-12-06'), null);
});

test('#9: the daily card has the net of the day\'s sessions, and the text says it', async (t) => {
  const s = await setup(t, { at: '2026-12-05T20:00:00Z' });
  netSession(s.home, '2026-12-05T10:00:00Z');
  netSession(s.home, '2026-12-04T10:00:00Z'); // another day: not counted
  await s.send('GridRewardAvailable', 100);
  s.move('2026-12-05T23:00:30Z'); // 00:00:30 on 6 December
  await s.tick();
  const [d] = s.fired('daily_summary');
  assert.deepStrictEqual([d.tokens.net, d.tokens.price_cost, d.tokens.wear_cost, d.tokens.demand_cost, d.tokens.loss_cost], [6, 1, 2, 0.5, 0.5]);
  assert.match(d.tokens.message, /Net 6\.00 kr after the price difference 1\.00 kr/);
});

test('#9: with no session that saved its figures the daily net is 0 and the text is as before', async (t) => {
  const s = await setup(t, { at: '2026-12-05T20:00:00Z' });
  await s.send('GridRewardAvailable', 100);
  s.move('2026-12-05T23:00:30Z');
  await s.tick();
  const [d] = s.fired('daily_summary');
  assert.deepStrictEqual([d.tokens.net, d.tokens.price_cost, d.tokens.wear_cost, d.tokens.demand_cost, d.tokens.loss_cost], [0, 0, 0, 0, 0]);
  assert.doesNotMatch(d.tokens.message, /Net /);
});

test('#8: the weekly card has the net of the week\'s sessions (Monday to Sunday)', async (t) => {
  const s = await setup(t, { at: '2026-12-06T20:00:00Z' });
  netSession(s.home, '2026-12-02T10:00:00Z');
  netSession(s.home, '2026-12-05T10:00:00Z');
  netSession(s.home, '2026-11-29T10:00:00Z'); // the week before: not counted
  await s.send('GridRewardAvailable', 100);
  s.move('2026-12-06T23:00:30Z'); // Monday 7 December
  await s.tick();
  const [w] = s.fired('weekly_summary');
  assert.deepStrictEqual([w.tokens.net, w.tokens.price_cost, w.tokens.wear_cost, w.tokens.demand_cost, w.tokens.loss_cost], [12, 2, 4, 1, 1]);
  assert.match(w.tokens.message, /Net 12\.00 kr after the price difference 2\.00 kr.*\(2 sessions with figures\)/);
});

test('#34: rangeGap says when a net over a range would be too low', () => {
  const at = (date) => ({ date });
  const full = Array.from({ length: 100 }, (_, i) => at(i < 50 ? '2026-12-06' : '2026-12-03')); // newest first
  assert.strictEqual(rangeGap([at('2026-12-05')], [], '2026-12-01', '2026-12-06', 100), null, 'room left in the list');
  assert.strictEqual(rangeGap(full, [], '2026-12-01', '2026-12-06', 100), 'trimmed', 'full list reaching into the week');
  assert.strictEqual(rangeGap(full, [], '2026-12-04', '2026-12-06', 100), null, 'full list, but its oldest session is before the range');
  assert.strictEqual(rangeGap([], [at('2026-12-06')], '2026-12-01', '2026-12-06', 100), 'pending');
  assert.strictEqual(rangeGap([], [at('2026-12-07')], '2026-12-01', '2026-12-06', 100), null, 'a waiting session of another day');
});

test('#34: a session of the day that still waits for its net keeps the daily net out, instead of a sum that is too low', async (t) => {
  const s = await setup(t, { at: '2026-12-05T20:00:00Z' });
  netSession(s.home, '2026-12-05T10:00:00Z');
  s.home.store.setPendingProfit([{
    startedAt: Date.parse('2026-12-05T22:40:00Z'), endedAt: Date.parse('2026-12-05T22:55:00Z'), reward: 5, reason: 'shortage', flex: ['bat-1'],
  }]);
  s.home._sessionProfit = () => ({ missing: 'prices not fetched' });
  await s.send('GridRewardAvailable', 100);
  s.move('2026-12-05T23:00:30Z');
  await s.tick();
  const [d] = s.fired('daily_summary');
  assert.strictEqual(d.tokens.net, 0);
  assert.doesNotMatch(d.tokens.message, /Net /);
});

test('#8, #9: both cards declare the net tokens', () => {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'drivers', 'grid-reward', 'driver.flow.compose.json'), 'utf8'));
  for (const id of ['daily_summary', 'weekly_summary']) {
    const names = flow.triggers.find((c) => c.id === id).tokens.map((x) => x.name);
    for (const n of ['net', 'price_cost', 'wear_cost', 'demand_cost', 'loss_cost']) assert.ok(names.includes(n), id + ' has ' + n);
  }
});
