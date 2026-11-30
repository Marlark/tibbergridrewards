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
