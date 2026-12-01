'use strict';

// Days that are not whole (#64), a settlement that never came (#65), and a
// car's money in the same day and month as the home's. All figures are made up.

require('./helpers/setup');
const test = require('node:test');
const assert = require('node:assert');

const { applyUpdate, rollDayEvents } = require('../lib/RewardTracker');
const { splitSession, splitCredit, liveShares, earningsOf } = require('../lib/flexEarnings');
const { sameDaysLastMonth, wholeMonth } = require('../lib/comparison');
const { monthTable } = require('../lib/monthlyRewards');
const { rewardPerPluggedHour } = require('../lib/carDays');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');

const at = (iso) => Date.parse(iso);

/** A tracker fed with real times (UTC; the day key is given). */
function tracker() {
  let state = {};
  return {
    send(iso, month, gridState = 'available', extra = {}) {
      const r = applyUpdate(state, {
        month, allTime: 3000 + month, gridState, dayKey: iso.slice(0, 10), now: at(`${iso}Z`), ...extra,
      });
      state = r.state;
      return r;
    },
    roll(dayKey) {
      const r = rollDayEvents(state, dayKey);
      state = r.state;
      return r;
    },
    state: () => state,
  };
}

const of = (events, type) => events.filter((e) => e.type === type);

// --- #65 ---

test('#65: after the wait, an increase is not the ended session\'s', () => {
  const t = tracker();
  t.send('2026-11-10T10:00:00', 100);
  t.send('2026-11-10T10:01:00', 100, 'delivering');
  t.send('2026-11-10T10:30:00', 105, 'delivering');
  t.send('2026-11-10T10:31:00', 105);
  const r = t.send('2026-11-10T12:00:00', 140);
  assert.deepStrictEqual(of(r.events, 'session_ended').map((e) => [e.reward, e.settled]), [[5, undefined]]);
  assert.strictEqual(r.today, 40);
});

test('#65: a settlement in time still counts, also for the next session', () => {
  const t = tracker();
  t.send('2026-11-10T10:00:00', 100, 'delivering');
  t.send('2026-11-10T10:30:00', 105);
  const r = t.send('2026-11-10T10:30:40', 105.2, 'delivering');
  assert.deepStrictEqual(of(r.events, 'session_ended').map((e) => [e.reward, e.settled]), [[5.2, 0.2]]);
  assert.strictEqual(r.sessionReward, 0);
});

// --- #64 ---

test('#64: a day without a single figure is not known', () => {
  const t = tracker();
  t.send('2026-11-10T10:00:00', 100);
  assert.strictEqual(of(t.roll('2026-11-11').events, 'day_ended')[0].noData, undefined);
  assert.strictEqual(of(t.roll('2026-11-12').events, 'day_ended')[0].noData, true);
});

test('#64: after a break, the last day before it and the day it ends are not whole', () => {
  const t = tracker();
  t.send('2026-11-10T10:00:00', 100);
  t.roll('2026-11-11');
  t.roll('2026-11-12');
  const back = t.send('2026-11-12T15:00:00', 130);
  assert.deepStrictEqual(of(back.events, 'day_incomplete').map((e) => e.date), ['2026-11-10']);
  assert.strictEqual(of(t.roll('2026-11-13').events, 'day_ended')[0].incomplete, true);
  t.send('2026-11-13T10:00:00', 131);
  assert.strictEqual(of(t.roll('2026-11-14').events, 'day_ended')[0].incomplete, undefined);
});

test('#64: Homey off over several days marks the day rolled in the same update', () => {
  const t = tracker();
  t.send('2026-11-10T10:00:00', 100);
  const r = t.send('2026-11-14T10:00:00', 130);
  assert.deepStrictEqual(r.events.map((e) => [e.type, e.date]), [
    ['day_ended', '2026-11-10'], ['day_incomplete', '2026-11-10'],
  ]);
  assert.strictEqual(r.state.partialDay, '2026-11-14');
});

test('#64: a day that is not whole counts as missing', () => {
  const month = (key, count) => Array.from({ length: count }, (_, i) => ({
    date: `${key}-${String(i + 1).padStart(2, '0')}`, reward: 10,
  }));
  const days = [...month('2026-11', 30), ...month('2026-12', 31)];
  const marked = days.map((d) => (d.date === '2026-12-02' ? { ...d, incomplete: true } : d));
  assert.ok(sameDaysLastMonth(days, '2026-12-05'));
  assert.strictEqual(sameDaysLastMonth(marked, '2026-12-05'), null);
  assert.strictEqual(wholeMonth(marked, '2026-12'), null);
  const row = monthTable({ days: marked, todayKey: '2027-01-01' }).find((r) => r.month === '2026-12');
  assert.deepStrictEqual([row.app.reward, row.app.partial], [310, true]);
  const plug = ['01', '02', '03'].map((d) => ({
    date: `2026-12-${d}`, pluggedMs: 10 * 3600000, observedMs: 24 * 3600000, reward: 10,
  }));
  assert.strictEqual(rewardPerPluggedHour(plug, '2026-12-04'), 1);
  assert.strictEqual(rewardPerPluggedHour(plug.map((d, i) => ({ ...d, incomplete: i === 0 })), '2026-12-04'), null);
});

// --- a car's money by day and month ---

test('midnight: the cars get what the session earned before it, once', () => {
  const t = tracker();
  const flex = { flexDelivering: ['car'] };
  t.send('2026-11-10T23:00:00', 100, 'delivering', flex);
  t.send('2026-11-10T23:50:00', 110, 'delivering', flex);
  const roll = t.roll('2026-11-11');
  assert.deepStrictEqual(roll.events.map((e) => e.type), ['flex_credit', 'day_ended']);
  assert.deepStrictEqual(roll.events[0], {
    type: 'flex_credit', day: '2026-11-10', flex: ['car'], amount: 10, today: true,
  });
  assert.deepStrictEqual(liveShares(t.state()), { car: 0 });
  t.send('2026-11-11T00:10:00', 113, 'delivering', flex);
  assert.deepStrictEqual(liveShares(t.state()), { car: 3 });
  t.send('2026-11-11T00:20:00', 113, 'available');
  assert.strictEqual(t.state().pending.credited, 10);
  const end = of(t.send('2026-11-11T00:20:40', 113.5, 'available').events, 'session_ended')[0];
  assert.deepStrictEqual([end.reward, end.credited], [13.5, 10]);

  let store = splitCredit({}, roll.events[0]);
  assert.deepStrictEqual([store.car.today, store.car.todaySessions, store.car.total], [10, 0, 10]);
  store = splitSession(store, end, '2026-11-11');
  assert.deepStrictEqual(
    [store.car.today, store.car.todaySessions, store.car.month, store.car.monthSessions, store.car.total],
    [3.5, 1, 13.5, 1, 13.5],
  );
});

test('midnight: a session waiting for its settlement and one running are each credited once', () => {
  const t = tracker();
  t.send('2026-11-10T23:00:00', 100, 'delivering', { flexDelivering: ['a'] });
  t.send('2026-11-10T23:58:00', 104, 'available');
  t.send('2026-11-10T23:59:00', 104, 'delivering', { flexDelivering: ['b'] });
  assert.ok(t.state().pending && t.state().session);
  // The new one has earned nothing yet: only the waiting one is credited.
  const credits = of(t.roll('2026-11-11').events, 'flex_credit');
  assert.deepStrictEqual(credits.map((e) => [e.flex, e.amount]), [[['a'], 4]]);
  assert.deepStrictEqual([t.state().pending.credited, t.state().session.credited], [4, undefined]);
  assert.deepStrictEqual(liveShares(t.state()), { a: 0, b: 0 });
});

for (const [name, corrected, reward] of [['within the session', 105, 6], ['below its start', 95, 1]]) {
  test(`a correction after midnight, ${name}: the car's total follows the session`, () => {
    const t = tracker();
    const flex = { flexDelivering: ['car'] };
    let store = {};
    const take = (events) => {
      for (const e of events) {
        if (e.type === 'flex_credit') store = splitCredit(store, e);
        if (e.type === 'session_ended') store = splitSession(store, e, '2026-11-11');
      }
    };
    t.send('2026-11-10T23:00:00', 100, 'delivering', flex);
    t.send('2026-11-10T23:50:00', 110, 'delivering', flex);
    take(t.roll('2026-11-11').events);
    take(t.send('2026-11-11T08:00:00', corrected, 'delivering', flex).events);
    take(t.send('2026-11-11T08:10:00', corrected + 1, 'delivering', flex).events);
    take(t.send('2026-11-11T08:20:00', corrected + 1).events);
    const done = t.send('2026-11-11T08:30:00', corrected + 1);
    take(done.events);
    assert.strictEqual(of(done.events, 'session_ended')[0].reward, reward);
    assert.deepStrictEqual([store.car.total, store.car.month, store.car.today >= 0], [reward, reward, true]);
  });
}

// --- through the devices ---

async function setup(t, start) {
  const state = { now: at(start) };
  t.mock.method(Date, 'now', () => state.now);
  t.mock.timers.enable({ apis: ['Date'], now: state.now });
  const setNow = (iso) => { state.now = at(iso); t.mock.timers.setTime(state.now); };
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  const car = new FlexDevice({ homey, data: { id: 'f1', homeId: 'h1', kind: 'vehicle' }, store: {} });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  await home.onInit();
  await car.onInit();
  t.after(async () => { await car.onUninit(); await home.onUninit(); });
  const send = async (typename, month) => {
    subs[0].emit('data', {
      homeId: 'h1',
      state: { __typename: typename },
      rewardCurrentMonth: month,
      rewardAllTime: 3000 + month,
      flexDevices: [{ vehicleId: 'f1', state: { __typename: typename } }],
    });
    await home._queue;
  };
  const values = () => [
    car.getCapabilityValue('flex_reward_today'), home.getCapabilityValue('grid_reward_today'),
    car.getCapabilityValue('flex_reward_total'),
  ];
  return {
    homey, home, car, setNow, send, values,
  };
}

test('car and home show the same "today" over midnight', async (t) => {
  const s = await setup(t, '2026-11-17T21:00:00Z'); // 22:00 in Stockholm
  await s.send('GridRewardAvailable', 100);
  await s.send('GridRewardDelivering', 100);
  s.setNow('2026-11-17T22:50:00Z');
  await s.send('GridRewardDelivering', 110);
  s.setNow('2026-11-17T23:01:00Z');
  await s.home._enqueue(() => s.home._tickDay());
  assert.deepStrictEqual(s.values(), [0, 0, 10]);
  assert.strictEqual(s.home.store.flexRewardOn('f1', '2026-11-17'), 10);
  await s.send('GridRewardDelivering', 113);
  assert.deepStrictEqual(s.values(), [3, 3, 13]);
  await s.send('GridRewardAvailable', 113);
  await s.send('GridRewardAvailable', 113.5);
  assert.deepStrictEqual(s.values(), [3.5, 3.5, 13.5]);
  assert.strictEqual(s.car.getCapabilityValue('grid_reward_sessions_today'), 1);
});

test('the settle timer just after midnight rolls the day first', async (t) => {
  const s = await setup(t, '2026-11-17T22:00:00Z');
  await s.send('GridRewardDelivering', 100);
  s.setNow('2026-11-17T22:58:00Z');
  await s.send('GridRewardAvailable', 110);
  s.setNow('2026-11-17T23:01:30Z');
  const days = [];
  s.home.store.addDay = (day) => days.push(day.date);
  await s.home._enqueue(() => s.home._settle());
  assert.deepStrictEqual(days, ['2026-11-17']);
  assert.strictEqual(s.home.store.flexRewardOn('f1', '2026-11-17'), 0, 'the latest day is now the new one');
  assert.deepStrictEqual(s.values(), [0, 0, 10]);
});

test('over the month change, the car\'s new month has only the new month\'s part', async (t) => {
  const s = await setup(t, '2026-11-30T21:00:00Z');
  await s.send('GridRewardDelivering', 1000);
  s.setNow('2026-11-30T22:50:00Z');
  await s.send('GridRewardDelivering', 1060);
  s.setNow('2026-11-30T23:06:00Z');
  await s.home._enqueue(() => s.home._tickDay());
  await s.send('GridRewardDelivering', 0);
  s.setNow('2026-11-30T23:30:00Z');
  await s.send('GridRewardDelivering', 2);
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_month'), 2);
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_share'), 100);
  assert.deepStrictEqual(s.values(), [2, 2, 62]);
  await s.send('GridRewardAvailable', 2);
  await s.send('GridRewardAvailable', 2.1);
  assert.strictEqual(s.car.getCapabilityValue('flex_reward_month'), 2.1);
  assert.deepStrictEqual(s.values(), [2.1, 2.1, 62.1]);
});

for (const [name, stillRunning] of [['running over the reset', true], ['ending at the reset', false]]) {
  test(`what a session ${name} got before it is in the car's total only`, async (t) => {
    const s = await setup(t, '2026-11-30T21:00:00Z');
    await s.send('GridRewardDelivering', 1000);
    s.setNow('2026-11-30T22:50:00Z');
    await s.send('GridRewardDelivering', 1060);
    s.setNow('2026-11-30T23:01:00Z');
    await s.home._enqueue(() => s.home._tickDay());
    await s.send('GridRewardDelivering', 1063);
    if (!stillRunning) await s.send('GridRewardAvailable', 1063);
    s.setNow('2026-11-30T23:03:00Z');
    await s.send(stillRunning ? 'GridRewardDelivering' : 'GridRewardAvailable', 0);
    assert.deepStrictEqual(s.values(), [0, 0, 63]);
    assert.strictEqual(s.car.getCapabilityValue('flex_reward_month'), 0);
  });
}

test('after a break, a running session gives the car no more "today" than the home', async (t) => {
  const s = await setup(t, '2026-11-10T10:00:00Z');
  await s.send('GridRewardDelivering', 100);
  await s.send('GridRewardDelivering', 104);
  s.setNow('2026-11-14T10:00:00Z');
  await s.send('GridRewardDelivering', 150);
  assert.deepStrictEqual(s.values(), [0, 0, 50]);
  await s.send('GridRewardDelivering', 151);
  assert.deepStrictEqual(s.values(), [1, 1, 51]);
});

test('#64: a day without data is not saved and sends no summary; a break marks its edges', async (t) => {
  const s = await setup(t, '2026-11-10T10:00:00Z');
  await s.send('GridRewardAvailable', 100);
  const tick = async (iso) => { s.setNow(iso); await s.home._enqueue(() => s.home._tickDay()); };
  await tick('2026-11-10T23:05:00Z');
  await tick('2026-11-11T23:05:00Z');
  s.setNow('2026-11-12T10:00:00Z');
  await s.send('GridRewardAvailable', 130);
  await tick('2026-11-12T23:05:00Z');
  assert.deepStrictEqual(s.home.getDays().map((d) => [d.date, d.reward, d.incomplete]), [
    ['2026-11-12', 0, true], ['2026-11-10', 0, true],
  ]);
  assert.strictEqual(s.homey.triggered.filter((x) => x.id === 'daily_summary').length, 2);
});
