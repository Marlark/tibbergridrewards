'use strict';

// Automatic pause (#14), the observing stage: it says what it would do and never changes anything on the Tibber account.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const {
  rewardPerKwh, reference, decide, MIN_SESSIONS, HOLD_MS, MAX_CHANGES,
} = require('../lib/autoPause');
const FlexDevice = require('../drivers/flex-device/device');

const MIN = 60000;
const H = 3600 * 1000;
const NOW = Date.parse('2026-12-06T10:00:00Z');

const session = (reward, discharged, id = 'b1', kind = 'battery') => ({
  reward, calc: { parts: [{ id, kind, reward, discharged }] },
});

test('the reward per kWh of the battery\'s own sessions: only its discharges of at least 0.3 kWh', () => {
  const history = [session(3, 1), session(1, 0.1), session(2, 1, 'other'), session(2, 1, 'b1', 'car'), { reward: 2 }, null, session(6, 2)];
  assert.deepStrictEqual(rewardPerKwh(history, 'b1'), [3, 3]);
  assert.deepStrictEqual(rewardPerKwh(undefined, 'b1'), []);
});

test('the reference is the lower quartile, and needs at least eight sessions', () => {
  assert.deepStrictEqual(reference([1, 2, 3]), { value: null, count: 3 });
  const eight = [8, 7, 6, 5, 4, 3, 2, 1];
  assert.strictEqual(MIN_SESSIONS, 8);
  assert.deepStrictEqual(reference(eight), { value: 2, count: 8 });
  assert.strictEqual(reference([NaN, ...eight]).count, 8);
  // One weak session among strong ones moves the reference less than the average would hide it.
  assert.strictEqual(reference([0.5, 5, 5, 5, 5, 5, 5, 5]).value, 5);
});

test('pause above the band, resume below it, nothing inside it', () => {
  const base = { reference: 2, now: NOW };
  assert.strictEqual(decide({ ...base, breakEven: 2.3 }).action, 'pause');
  assert.strictEqual(decide({ ...base, breakEven: 2.1 }).action, 'keep');
  assert.strictEqual(decide({ ...base, breakEven: 1.9, paused: true }).action, 'keep');
  assert.strictEqual(decide({ ...base, breakEven: 1.7, paused: true }).action, 'resume');
  assert.strictEqual(decide({ ...base, breakEven: 1.7 }).action, 'keep', 'already running');
  assert.strictEqual(decide({ ...base, breakEven: 5, paused: true }).action, 'keep', 'already paused');
});

test('no break-even or no reference: keep, with the reason', () => {
  assert.deepStrictEqual(decide({ breakEven: null, reference: 2, now: NOW }), { action: 'keep', reason: 'no_break_even' });
  assert.deepStrictEqual(decide({ breakEven: 3, reference: null, now: NOW }), { action: 'keep', reason: 'no_reference' });
  assert.strictEqual(decide({ breakEven: 3, reference: -1, now: NOW }).reason, 'no_reference');
  assert.strictEqual(decide({ breakEven: 3, reference: 0, now: NOW }).action, 'pause', 'weak sessions that gave nothing: a real answer');
});

test('a change holds for an hour, and at most six changes in a day', () => {
  assert.strictEqual(decide({ breakEven: 3, reference: 2, now: NOW, since: NOW - HOLD_MS + MIN }).reason, 'hold');
  assert.strictEqual(decide({ breakEven: 3, reference: 2, now: NOW, since: NOW - HOLD_MS - MIN }).action, 'pause');
  const six = Array.from({ length: MAX_CHANGES }, (_, i) => NOW - (2 + i) * H);
  assert.strictEqual(decide({ breakEven: 3, reference: 2, now: NOW, changes: six }).reason, 'limit');
  const old = six.map((t) => t - 24 * H);
  assert.strictEqual(decide({ breakEven: 3, reference: 2, now: NOW, changes: old }).action, 'pause', 'changes older than a day do not count');
});

// --- the device ---

const history = (n, rewardPerKwhValue) => Array.from({ length: n }, () => session(rewardPerKwhValue, 1));

function battery(settings = { auto_pause: 'observe' }) {
  const homey = makeHomey();
  const device = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, settings });
  const calls = [];
  device.setOperationMode = async () => { calls.push('setOperationMode'); };
  device._switchMode = async () => { calls.push('_switchMode'); };
  return { homey, device, calls };
}

test('observing: it says what it would do, counts the hours, and NEVER changes the mode', async () => {
  const { homey, device, calls } = battery();
  const home = { getHistory: () => history(10, 2) };
  const advice = () => homey.triggered.filter((x) => x.id === 'battery_pause_advice');
  await device._autoPauseObserve(home, 3, NOW);
  assert.strictEqual(advice().length, 1);
  assert.deepStrictEqual(advice()[0].tokens, { advice: 'pause', break_even: 3, reference: 2 });
  assert.match(device._autoPauseText(), /would be paused/);
  // Half an hour later: still paused, inside the hold, nothing new; the time counts.
  await device._autoPauseObserve(home, 3, NOW + 15 * MIN);
  await device._autoPauseObserve(home, 3, NOW + 30 * MIN);
  assert.strictEqual(advice().length, 1);
  assert.match(device._autoPauseText(NOW + 30 * MIN), /today 0\.5/);
  // After the hold, and below the band: it would resume.
  await device._autoPauseObserve(home, 1, NOW + 2 * H);
  assert.deepStrictEqual(advice().map((x) => x.tokens.advice), ['pause', 'resume']);
  assert.deepStrictEqual(calls, [], 'nothing was ever set');
});

test('observing: the same state is kept across a restart (the store), and a gap in time counts at most 15 minutes', async () => {
  const { device } = battery();
  const home = { getHistory: () => history(10, 2) };
  await device._autoPauseObserve(home, 3, NOW);
  const again = battery();
  await again.device.setStoreValue('autoPause', device.getStoreValue('autoPause'));
  await again.device._autoPauseObserve(home, 3, NOW + 10 * H); // the app was off for ten hours
  assert.match(again.device._autoPauseText(NOW + 10 * H), /today 0\.3/, '15 minutes, not ten hours');
});

test('off (the default), or a car: nothing is looked at, nothing is kept', async () => {
  for (const settings of [{ auto_pause: 'off' }, {}]) {
    const { homey, device, calls } = battery(settings);
    await device._autoPauseObserve({ getHistory: () => history(10, 2) }, 9, NOW);
    assert.strictEqual(homey.triggered.length, 0);
    assert.strictEqual(device._autoPauseText(), 'off');
    assert.deepStrictEqual(calls, []);
  }
  const homey = makeHomey();
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' }, settings: { auto_pause: 'observe' } });
  await car._autoPauseObserve({ getHistory: () => history(10, 2) }, 9, NOW);
  assert.strictEqual(homey.triggered.length, 0);
});

test('too few sessions: no advice, and the diagnostics say how many there are', async () => {
  const { homey, device } = battery();
  await device._autoPauseObserve({ getHistory: () => history(3, 2) }, 9, NOW);
  assert.strictEqual(homey.triggered.length, 0);
  assert.match(device._autoPauseText(), /reference none \(3 sessions\)/);
});

test('the diagnostics: today means today, the time of the last look is there, a damaged store is not used, a car says off', async () => {
  const { device } = battery();
  const home = { getHistory: () => history(10, 2) };
  await device._autoPauseObserve(home, 3, NOW);
  device.autoPause.minutes = { '2026-12-05': 120 }; // minutes on another day only
  assert.match(device._autoPauseText(NOW), /today 0,/);
  assert.match(device._autoPauseText(), /last look 2026-12-06T10:00:00/);
  // A store of the wrong shape: ignored, no throw.
  const odd = battery();
  await odd.device.setStoreValue('autoPause', { paused: true });
  await odd.device._autoPauseObserve(home, 1, NOW);
  assert.match(odd.device._autoPauseText(), /would run/);
  const homey = makeHomey();
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' }, settings: { auto_pause: 'observe' } });
  assert.strictEqual(car._autoPauseText(), 'off');
});

test('a failing save does not keep the advice back, and the state is saved when the device stops', async () => {
  const { homey, device } = battery();
  device.setStoreValue = async () => { throw new Error('store full'); };
  device.error = () => {};
  await device._autoPauseObserve({ getHistory: () => history(10, 2) }, 3, NOW);
  assert.strictEqual(homey.triggered.filter((x) => x.id === 'battery_pause_advice').length, 1);
  let saved = null;
  device.setStoreValue = async (k, v) => { if (k === 'autoPause') saved = v; };
  await device.onUninit();
  assert.strictEqual(saved.paused, true);
});

test('#17: the days for the Battery tab: hours, the day\'s highest break-even and its reference, newest first', async () => {
  const { device } = battery();
  const home = { getHistory: () => history(10, 2) };
  assert.strictEqual(device.getAutoPauseDays(), null, 'nothing seen yet');
  await device._autoPauseObserve(home, 3, NOW);
  await device._autoPauseObserve(home, 3.4, NOW + 15 * MIN);
  await device._autoPauseObserve(home, 2.5, NOW + 30 * MIN);
  await device._autoPauseObserve(home, null, NOW + 24 * H); // the next day, no break-even
  const p = device.getAutoPauseDays();
  assert.strictEqual(p.paused, true);
  assert.strictEqual(p.reference, 2);
  assert.strictEqual(p.sessions, 10);
  assert.deepStrictEqual(p.days.map((d) => d.date), ['2026-12-07', '2026-12-06']);
  assert.deepStrictEqual(p.days[1], { date: '2026-12-06', hours: 0.5, high: 3.4, ref: 2 });
  assert.strictEqual(p.days[0].high, null, 'a day with no break-even has none');
});

test('#17: at most 14 days are kept, an old store without levels works, and off or a car gives nothing', async () => {
  const { device } = battery();
  const home = { getHistory: () => history(10, 2) };
  for (let i = 0; i < 20; i += 1) await device._autoPauseObserve(home, 3, NOW + i * 24 * H);
  assert.strictEqual(device.getAutoPauseDays().days.length, 14);
  assert.strictEqual(Object.keys(device.autoPause.levels).length, 14);
  const old = battery();
  old.device.autoPause = {
    paused: false, since: 0, changes: [], minutes: { '2026-12-05': 30 }, tickAt: 0, last: { reference: 2, sessions: 9, at: NOW },
  };
  assert.deepStrictEqual(old.device.getAutoPauseDays().days, [{ date: '2026-12-05', hours: 0.5, high: null, ref: null }]);
  await old.device._autoPauseObserve(home, 3, NOW);
  assert.strictEqual(old.device.getAutoPauseDays().days[0].high, 3, 'levels start on the old store');
  assert.strictEqual(battery({ auto_pause: 'off' }).device.getAutoPauseDays(), null);
});

test('review #17: a damaged store (odd levels, minutes as text, no time of the last look) neither throws nor loses the advice', async () => {
  const { homey, device } = battery();
  const home = { getHistory: () => history(10, 2) };
  device.autoPause = {
    paused: false, since: 0, changes: [], minutes: { '2026-12-06': '30' }, tickAt: 0, last: null, levels: { '2026-12-06': 5 },
  };
  await device._autoPauseObserve(home, 3, NOW);
  assert.strictEqual(homey.triggered.filter((x) => x.id === 'battery_pause_advice').length, 1, 'the card fired');
  assert.deepStrictEqual(device.autoPause.levels['2026-12-06'], { high: 3, ref: 2 });
  await device._autoPauseObserve(home, 3, NOW + 15 * MIN);
  assert.strictEqual(device.autoPause.minutes['2026-12-06'], 45, 'text minutes count as a number, not glued to it (3015)');
  const arr = battery();
  arr.device.autoPause = { paused: false, since: 0, changes: [], minutes: {}, tickAt: 0, last: null, levels: [] };
  await arr.device._autoPauseObserve(home, 3, NOW);
  assert.ok(!Array.isArray(arr.device.autoPause.levels));
  const odd = battery();
  odd.device.autoPause = { paused: true, since: 0, changes: [], minutes: {}, tickAt: 0, last: { action: 'keep' } };
  assert.doesNotThrow(() => odd.device._autoPauseText(NOW));
});

test('review #17: turning the setting off or on starts the observation again', async () => {
  const { device } = battery();
  const home = { getHistory: () => history(10, 2) };
  await device._autoPauseObserve(home, 3, NOW);
  assert.ok(device.getAutoPauseDays());
  await device.onSettings({ newSettings: { auto_pause: 'observe' }, changedKeys: ['auto_pause'] });
  assert.strictEqual(device.autoPause, null);
  assert.strictEqual(device.getStoreValue('autoPause'), null);
  assert.strictEqual(device.getAutoPauseDays(), null, 'no days from the earlier period');
});
