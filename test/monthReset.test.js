'use strict';

// Idea #4: a correction of last month's total after midnight, before Tibber's
// reset, must not pass for the reset. All figures are made up.

require('./helpers/setup');
const test = require('node:test');
const assert = require('node:assert');

const { applyUpdate } = require('../lib/RewardTracker');
const { isThisMonth } = require('../lib/forecast');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');

/** A tracker fed with [month, allTime, day] updates. */
function tracker() {
  let state = {};
  return {
    send(month, allTime, dayKey, gridState = 'available') {
      const r = applyUpdate(state, {
        month, allTime, gridState, dayKey, now: 0,
      });
      state = r.state;
      return r;
    },
    state: () => state,
  };
}

// The all-time total may or may not follow a correction: both must work.
for (const [name, correctedAllTime] of [['lowered by as much', 3998], ['left alone', 4000]]) {
  test(`correction before the reset, all-time ${name}: "today" is not last month`, () => {
    const t = tracker();
    t.send(1000, 4000, '2026-11-30');
    const fixed = t.send(998, correctedAllTime, '2026-12-01');
    assert.strictEqual(fixed.today, 0);
    assert.strictEqual(fixed.drop.reset, false);
    assert.strictEqual(isThisMonth(t.state(), '2026-12'), false);
    // The real reset still comes through.
    const reset = t.send(0, correctedAllTime, '2026-12-01');
    assert.deepStrictEqual([reset.today, reset.drop.reset], [0, true]);
    assert.strictEqual(isThisMonth(t.state(), '2026-12'), true);
    assert.strictEqual(t.send(2, correctedAllTime + 2, '2026-12-01').today, 2);
  });
}

test('a reset with new earnings in the same update, also after more than the margin', () => {
  for (const earned of [0.3, 6]) {
    const t = tracker();
    t.send(1000, 4000, '2026-11-30');
    const r = t.send(earned, 4000 + earned, '2026-12-01');
    assert.deepStrictEqual([r.today, r.drop.reset, r.state.monthKey], [earned, true, '2026-12']);
  }
});

test('a reset to a little over 0, also when the all-time total lags', () => {
  const t = tracker();
  t.send(1000, 4000, '2026-11-30');
  assert.strictEqual(t.send(0.8, 4000, '2026-12-01').state.monthKey, '2026-12');
});

test('a drop to under half is a reset when the all-time total did not fall', () => {
  const t = tracker();
  t.send(1000, 4000, '2026-11-30');
  assert.strictEqual(t.send(40, 4000, '2026-12-01').state.monthKey, '2026-12');
});

test('large corrections, one or two, that the all-time total follows are not resets', () => {
  const t = tracker();
  t.send(1000, 4000, '2026-11-30');
  for (const [month, allTime] of [[600, 3600], [250, 3250]]) {
    const r = t.send(month, allTime, '2026-12-01');
    assert.deepStrictEqual([r.today, r.drop.reset], [0, false]);
  }
  assert.strictEqual(t.send(0, 3250, '2026-12-01').state.monthKey, '2026-12');
});

test('a small month reset late, then a correction: "today" is never the whole month', () => {
  const t = tracker();
  t.send(2, 3000, '2026-11-30');
  assert.deepStrictEqual([t.send(0, 3000, '2026-12-05').today, t.state().monthKey], [0, '2026-12']);
  t.send(30, 3030, '2026-12-14');
  t.send(30, 3030, '2026-12-15');
  assert.strictEqual(t.send(24, 3024, '2026-12-15').today, 0);
});

test('without an all-time total from before, any drop is a reset', () => {
  const t = tracker();
  t.send(1000, null, '2026-11-30');
  assert.strictEqual(t.send(998, 4000, '2026-12-01').drop.reset, true);
});

test('a missing all-time total counts as unchanged, and the last one is kept', () => {
  const t = tracker();
  t.send(1000, 4000, '2026-11-30');
  assert.strictEqual(t.send(998, null, '2026-12-01').drop.reset, false);
  assert.strictEqual(t.state().lastAllTime, 4000);
  assert.strictEqual(t.send(0, null, '2026-12-01').drop.reset, true);
});

test('a session running over the correction and the reset keeps what it earned', () => {
  const t = tracker();
  t.send(1000, 4000, '2026-11-30', 'delivering');
  assert.strictEqual(t.send(998, 3998, '2026-12-01', 'delivering').sessionReward, 0);
  t.send(0, 3998, '2026-12-01', 'delivering');
  assert.strictEqual(t.send(1.5, 3999.5, '2026-12-01', 'delivering').sessionReward, 1.5);
});

test('#61: a session over the reset keeps what it earned before it', () => {
  const t = tracker();
  t.send(1000, 4000, '2026-11-30', 'delivering');
  t.send(1065, 4065, '2026-11-30', 'delivering');
  assert.strictEqual(t.send(0.3, 4065.3, '2026-12-01', 'delivering').sessionReward, 65.3);
  assert.strictEqual(t.send(2, 4067, '2026-12-01', 'delivering').today, 2);
  t.send(2, 4067, '2026-12-01', 'available');
  const r = t.send(2.1, 4067.1, '2026-12-01', 'available');
  assert.strictEqual(r.events.find((e) => e.type === 'session_ended').reward, 67.1);
});

test('#60: the app was off over the reset and the new month passed the old figure', () => {
  const t = tracker();
  t.send(1000, 4000, '2026-11-30');
  // November's last 20 kr and 1200 kr in December.
  const r = t.send(1200, 5220, '2026-12-10');
  assert.deepStrictEqual([r.drop.reset, r.state.monthKey, r.today], [true, '2026-12', 0]);
  assert.strictEqual(isThisMonth(t.state(), '2026-12'), true);
  assert.strictEqual(t.send(1203, 5223, '2026-12-10').today, 3);
});

test('#60: a late settlement or a lagging all-time total before the reset is no reset', () => {
  for (const [month, allTime] of [[1000.2, 4000.2], [1000, 4005], [1005, 4005], [1000, null]]) {
    const t = tracker();
    t.send(1000, 4000, '2026-11-30');
    const r = t.send(month, allTime, '2026-12-01');
    assert.deepStrictEqual([r.drop, r.state.monthKey], [null, '2026-11'], `${month} ${allTime}`);
  }
});

test('#60: without an all-time total from before, a higher figure is no reset', () => {
  const t = tracker();
  t.send(1000, null, '2026-11-30');
  assert.strictEqual(t.send(1200, 5220, '2026-12-10').state.monthKey, '2026-11');
});

test('#60: earnings in updates without an all-time total are no reset', () => {
  const t = tracker();
  t.send(0.5, 3000, '2026-11-01');
  t.send(1000, null, '2026-11-30');
  const r = t.send(1000, 3999.5, '2026-12-01');
  assert.deepStrictEqual([r.drop, r.state.monthKey], [null, '2026-11']);
});

test('#60/#61: a session saved before the shutdown does not get the whole new month', () => {
  const t = tracker();
  t.send(1000, 4000, '2026-11-30', 'delivering');
  t.send(1010, 4010, '2026-11-30', 'delivering');
  const r = t.send(1200, 5220, '2026-12-10', 'delivering');
  assert.deepStrictEqual([r.today, r.sessionReward], [0, 10]);
});

test('state from an older version also shows a gap, by its saved day', () => {
  const r = applyUpdate({
    dayKey: '2026-11-30', dayStart: 1065, lastMonth: 1065, monthKey: '2026-11', lastAllTime: 4065,
  }, {
    month: 20, allTime: 4085, gridState: 'available', dayKey: '2026-12-04', now: 0,
  });
  assert.deepStrictEqual([r.drop.reset, r.today], [true, 0]);
});

test('midnight rolls without data do not hide a gap before the reset', () => {
  const { rollDay } = require('../lib/RewardTracker');
  let state = applyUpdate({}, {
    month: 1065, allTime: 4065, gridState: 'available', dayKey: '2026-11-30', now: 0,
  }).state;
  for (const day of ['2026-12-01', '2026-12-15']) state = rollDay(state, day);
  const r = applyUpdate(state, {
    month: 300, allTime: 4400, gridState: 'available', dayKey: '2026-12-15', now: 0,
  });
  assert.deepStrictEqual([r.drop.reset, r.today], [true, 0]);
});

test('#62: after days off in the middle of a month, "today" counts from now', () => {
  const t = tracker();
  t.send(100, 4000, '2026-11-10');
  const r = t.send(400, 4300, '2026-11-14');
  assert.deepStrictEqual([r.today, r.drop], [0, null]);
  assert.strictEqual(r.events.find((e) => e.type === 'day_ended').reward, 0);
  assert.strictEqual(t.send(402, 4302, '2026-11-14').today, 2);
  const next = t.send(405, 4305, '2026-11-15');
  assert.strictEqual(next.events.find((e) => e.type === 'day_ended').reward, 2);
  assert.strictEqual(next.today, 3);
});

test('#62: from one day to the next, "today" is what came in since', () => {
  const t = tracker();
  t.send(100, 4000, '2026-11-10');
  assert.strictEqual(t.send(130, 4030, '2026-11-11').today, 30);
});

test('#62: more than a day across one midnight is a break too', () => {
  const send = (state, month, dayKey, iso) => applyUpdate(state, {
    month, allTime: 3000 + month, gridState: 'available', dayKey, now: Date.parse(iso),
  });
  const first = send({}, 500, '2026-11-29', '2026-11-29T08:00:00Z');
  assert.strictEqual(send(first.state, 520, '2026-11-30', '2026-11-30T10:00:00Z').today, 0);
  assert.strictEqual(send(first.state, 520, '2026-11-30', '2026-11-30T07:00:00Z').today, 20);
});

test('#62: the time of the latest figure is kept to the hour', () => {
  const at = (iso) => applyUpdate({}, {
    month: 1, allTime: 1, gridState: 'available', dayKey: '2026-11-29', now: Date.parse(iso),
  }).state.seenAt;
  assert.strictEqual(at('2026-11-29T08:59:59Z'), Date.parse('2026-11-29T08:00:00Z'));
});

test('#62: midnight rolls without data do not hide days off', () => {
  const { rollDay } = require('../lib/RewardTracker');
  let state = applyUpdate({}, {
    month: 100, allTime: 4000, gridState: 'available', dayKey: '2026-11-10', now: 0,
  }).state;
  for (const day of ['2026-11-11', '2026-11-12']) state = rollDay(state, day);
  const r = applyUpdate(state, {
    month: 400, allTime: 4300, gridState: 'available', dayKey: '2026-11-12', now: 0,
  });
  assert.strictEqual(r.today, 0);
});

test('#62: days off after a month that ended on 0', () => {
  for (const [dayKey, today] of [['2026-12-10', 0], ['2026-12-01', 300]]) {
    const t = tracker();
    t.send(0, 4000, '2026-11-25');
    const r = t.send(300, 4300, dayKey);
    assert.deepStrictEqual([r.today, r.state.monthKey], [today, '2026-12'], dayKey);
  }
});

test('#62: on the 1st after days off, last month\'s late earnings are not "today"', () => {
  const t = tracker();
  t.send(100, 4000, '2026-11-28');
  const r = t.send(160, 4060, '2026-12-01');
  assert.deepStrictEqual([r.today, r.drop], [0, null]);
  assert.strictEqual(t.send(0.5, 4060.5, '2026-12-01').today, 0.5);
});

test('home: a correction before the reset runs no threshold card; the reset still counts', async (t) => {
  let now = Date.parse('2026-11-30T20:00:00Z');
  t.mock.method(Date, 'now', () => now);
  t.mock.timers.enable({ apis: ['Date'], now });
  subs.length = 0;
  const homey = makeHomey();
  const device = new GridRewardDevice({ homey, data: { id: 'home-1' }, store: { email: 'a@example.com', password: 'pw' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [device] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  const logs = [];
  device.log = (...args) => logs.push(args.join(' '));
  await device.onInit();
  const send = async (month, allTime) => {
    subs[0].emit('data', {
      state: { __typename: 'GridRewardAvailable' }, rewardCurrency: 'SEK', rewardCurrentMonth: month, rewardAllTime: allTime,
    }, 'home-1');
    await device._queue;
  };
  await send(1000, 4000);
  now = Date.parse('2026-11-30T23:03:00Z'); // 00:03 on 1 Dec in Stockholm
  t.mock.timers.setTime(now);
  const before = homey.triggered.length;
  await send(998, 3998);
  assert.strictEqual(device.getCapabilityValue('grid_reward_today'), 0);
  assert.deepStrictEqual(homey.triggered.slice(before).map((x) => x.id)
    .filter((id) => id.startsWith('reward_')), []);
  assert.strictEqual(device.tracker.monthKey, '2026-11');
  await send(0, 3998);
  assert.strictEqual(device.getCapabilityValue('grid_reward_today'), 0);
  assert.strictEqual(device.tracker.monthKey, '2026-12');
  assert.deepStrictEqual(logs.filter((l) => l.startsWith('Month figure fell')), [
    'Month figure fell from 1000 to 998 (all-time 4000 to 3998): correction',
    'Month figure fell from 998 to 0 (all-time 3998 to 3998): reset',
  ]);
  await device.onUninit();
});
