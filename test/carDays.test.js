'use strict';

require('./helpers/setup');
const test = require('node:test');
const assert = require('node:assert');

const { step, DayMeter } = require('../lib/dayMeter');
const {
  missedReward, rewardPerPluggedHour, homeCarFlags,
} = require('../lib/carDays');
const { dayMessage } = require('../lib/notifyText');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const T0 = Date.parse('2026-11-20T10:00:00Z');

test('meter: counts only after a known observation, and not over long gaps', () => {
  let { state } = step(null, { flags: { a: true }, now: T0, dayKey: 'd1' });
  ({ state } = step(state, { flags: { a: false }, now: T0 + MIN, dayKey: 'd1' }));
  ({ state } = step(state, { flags: null, now: T0 + 2 * MIN, dayKey: 'd1' }));
  ({ state } = step(state, { flags: { a: true }, now: T0 + 3 * MIN, dayKey: 'd1' })); // after unknown
  ({ state } = step(state, { flags: { a: true }, now: T0 + 30 * MIN, dayKey: 'd1' })); // too long
  assert.strictEqual(state.observedMs, 2 * MIN);
  assert.strictEqual(state.ms.a, MIN);
});

test('meter: the ended day is kept, also days later after a restart', async (t) => {
  let now = T0;
  t.mock.method(Date, 'now', () => now);
  const store = {};
  const device = {
    getStoreValue: (k) => store[k],
    setStoreValue: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    error: () => {},
  };
  const meter = new DayMeter(device, 'm');
  await meter.update({ a: true }, '2026-11-20');
  now += MIN;
  await meter.update({ a: true }, '2026-11-20');
  await meter.save(); // the app stops
  now += 50 * HOUR;
  const quick = new DayMeter(device, 'm');
  now += 2 * MIN; // a short restart is not counted with the old state
  await quick.update({ a: true }, '2026-11-20');
  assert.strictEqual(quick.totals('2026-11-20').observedMs, MIN);
  const again = new DayMeter(device, 'm');
  now += 50 * HOUR;
  await again.update({ a: true }, '2026-11-22');
  assert.deepStrictEqual(again.totals('2026-11-20'), { dayKey: '2026-11-20', observedMs: MIN, ms: { a: MIN } });
  assert.strictEqual(again.totals('2026-11-21'), null);
  assert.strictEqual(again.totals('2026-11-22').observedMs, 0);
});

test('home: a miss only when no car is plugged in; batteries are left out', () => {
  const car = (pluggedIn, gridState) => ({ kind: 'vehicle', pluggedIn, gridState });
  const battery = { kind: 'battery', pluggedIn: null, gridState: 'delivering' };
  // Two cars on one charger: the other one reads unplugged all the time.
  assert.deepStrictEqual(homeCarFlags([car(true, 'available'), car(false, 'unavailable'), battery]),
    { carAvailable: true, noCarPlugged: false });
  assert.deepStrictEqual(homeCarFlags([car(false, 'unavailable'), battery]),
    { carAvailable: false, noCarPlugged: true });
  assert.deepStrictEqual(homeCarFlags([car(true, 'available'), car(null, 'unknown')]),
    { carAvailable: true, noCarPlugged: false });
  assert.strictEqual(homeCarFlags([car(false, 'unavailable'), car(null, 'unknown')]), null, 'the other may be plugged in');
  assert.strictEqual(homeCarFlags([battery]), null, 'no car');
  assert.strictEqual(homeCarFlags(null), null);
});

const homeDay = (date, carReward, availableH, observedH = 24) => ({
  date, carReward, carAvailableMs: availableH * HOUR, carObservedMs: observedH * HOUR,
});

test('missed: reward per hour a car was available, over the recent ended days', () => {
  const days = [homeDay('2026-11-17', 10, 10), homeDay('2026-11-18', 2, 5), homeDay('2026-11-19', 0, 5)];
  // 12 kr over 20 h = 0.60 kr/h; 7 h without a car.
  assert.strictEqual(missedReward(days, '2026-11-20', 7 * HOUR), 4.2);
});

test('missed: not known on too little; the day itself, old days and half days are left out', () => {
  const three = [homeDay('2026-11-17', 6, 8), homeDay('2026-11-18', 6, 8), homeDay('2026-11-19', 6, 8)];
  assert.strictEqual(missedReward(three.slice(1), '2026-11-20', HOUR), null, 'two days');
  assert.strictEqual(missedReward(three.map((d) => ({ ...d, carAvailableMs: 3 * HOUR })), '2026-11-20', HOUR), null, '9 h');
  const noise = [
    homeDay('2026-11-20', 999, 24), homeDay('2026-11-01', 999, 24), homeDay('2026-11-16', 999, 1, 6),
    { date: '2026-11-15', reward: 999 }, // saved by an older version
  ];
  assert.strictEqual(missedReward([...three, ...noise], '2026-11-20', 4 * HOUR), 3);
});

test('per plugged-in hour: over 30 days', () => {
  const day = (date, reward, pluggedH) => ({
    date, reward, pluggedMs: pluggedH * HOUR, observedMs: 24 * HOUR,
  });
  const days = [day('2026-10-25', 6, 10), day('2026-11-10', 3, 10), day('2026-11-19', 3, 4)];
  assert.strictEqual(rewardPerPluggedHour(days, '2026-11-20'), 0.5);
  assert.strictEqual(rewardPerPluggedHour(days, '2026-11-26'), null, 'the oldest fell out');
});

test('day message: plugged-in cars and the missed amount, when there is one', () => {
  const homey = makeHomey();
  const base = { date: '2026-11-19', reward: 5, sessions: 1, minutes: 20 };
  assert.strictEqual(
    dayMessage(homey, { ...base, plugged: [{ name: 'EV3', hours: 14.5 }], missed: 4.2 }),
    'Grid Rewards 2026-11-19: 5.00 kr, sessions: 1, 20 min. EV3 plugged in 14.5 h. Missed about 4.20 kr (estimate)',
  );
  assert.strictEqual(dayMessage(homey, { ...base, missed: 0.04 }), 'Grid Rewards 2026-11-19: 5.00 kr, sessions: 1, 20 min');
});

const status = (month, car) => ({
  state: { __typename: 'GridRewardAvailable' },
  rewardCurrency: 'SEK',
  rewardCurrentMonth: month,
  rewardAllTime: month,
  flexDevices: [{
    kind: 'vehicle',
    vehicleId: 'vehicle-1',
    shortName: 'EV3',
    isPluggedIn: car,
    isSmartChargingEnabled: true,
    state: car ? { __typename: 'GridRewardAvailable' }
      : { __typename: 'GridRewardUnavailable', reasons: ['vehicleNotPluggedIn'] },
  }],
});

/** Home and car from startIso: 30 min plugged in, then unplugged until past midnight. */
async function runToMidnight(t, startIso, unpluggedMinutes) {
  let now = Date.parse(startIso);
  t.mock.method(Date, 'now', () => now);
  t.mock.timers.enable({ apis: ['Date'], now });
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'home-1' }, store: { email: 'a@example.com', password: 'pw' } });
  const car = new FlexDevice({ homey, data: { id: 'vehicle-1', homeId: 'home-1', kind: 'vehicle' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  // Earlier days: 24 kr over 40 hours with a car available = 0.60 kr/h.
  homey.settings.set('days:home-1', ['2026-11-13', '2026-11-14', '2026-11-15'].map((date, i) => ({
    date, reward: 8, sessions: 1, minutes: 10, ...homeDay(date, 8, [10, 14, 16][i]),
  })));
  await home.onInit();
  const homeTick = homey.timers.filter((x) => x.ms === MIN && !x.cleared).pop();
  await car.onInit();
  const carTick = homey.timers.filter((x) => x.ms === MIN && !x.cleared).pop();

  const send = async (s) => {
    subs[0].emit('data', s, 'home-1');
    await home._queue;
  };
  const minute = async () => {
    now += MIN;
    t.mock.timers.setTime(now);
    homeTick.fn();
    await home._queue;
    await carTick.fn();
  };
  await send(status(40, true));
  for (let i = 0; i < 30; i += 1) await minute(); // plugged in for half an hour
  await send(status(40, false));
  for (let i = 0; i < unpluggedMinutes; i += 1) await minute();
  const before = {
    plugged: car.getCapabilityValue('flex_plugged_hours_today'),
    missed: home.getCapabilityValue('grid_reward_missed_today'),
  };
  for (let i = 0; i < 31; i += 1) await minute(); // past midnight
  return {
    homey, home, car, before,
  };
}

test('midnight: the day card gets the plugged hours and the missed amount', async (t) => {
  // From 16 Nov 02:00 in Stockholm: 22 h observed. Unplugged until 23:30.
  const {
    homey, home, car, before,
  } = await runToMidnight(t, '2026-11-16T01:00:00Z', 21 * 60);
  assert.strictEqual(before.plugged, 0.5);
  assert.strictEqual(before.missed, 12.6); // 21 h at 0.60 kr/h

  const summary = homey.triggered.find((x) => x.id === 'daily_summary');
  assert.strictEqual(summary.tokens.plugged_hours, 0.5);
  assert.strictEqual(summary.tokens.missed, 12.89); // 21 h 29 min before midnight
  assert.match(summary.tokens.message, /vehicle-1 plugged in 0\.5 h\. Missed about 12\.89 kr \(estimate\)$/);
  const saved = home.getDays().find((d) => d.date === '2026-11-16');
  assert.strictEqual(saved.noCarPluggedMs, (21 * 60 + 29) * MIN);
  assert.strictEqual(saved.carAvailableMs, 30 * MIN);
  assert.strictEqual(saved.carReward, 0);
  assert.deepStrictEqual(home.store.getPlugDays('vehicle-1'), [{
    date: '2026-11-16', pluggedMs: 30 * MIN, observedMs: (22 * 60 - 1) * MIN, reward: 0,
  }]);
  assert.strictEqual(car.getCapabilityValue('flex_plugged_hours_today'), 0, 'a new day');
  await home.onUninit();
  await car.onUninit();
});

test('midnight after half a day: no figures on the card, but the day is saved', async (t) => {
  // From 22:00: only two hours observed.
  const {
    homey, home, car,
  } = await runToMidnight(t, '2026-11-16T21:00:00Z', 60);
  const summary = homey.triggered.find((x) => x.id === 'daily_summary');
  assert.strictEqual(summary.tokens.plugged_hours, 0);
  assert.strictEqual(summary.tokens.missed, 0);
  assert.doesNotMatch(summary.tokens.message, /plugged in|Missed/);
  assert.strictEqual(home.store.getPlugDays('vehicle-1').length, 1);
  assert.ok(home.getDays().find((d) => d.date === '2026-11-16').carObservedMs > 0);
  await home.onUninit();
  await car.onUninit();
});

test('without the connection nothing is counted', async (t) => {
  let now = T0;
  t.mock.method(Date, 'now', () => now);
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'home-1' }, store: { email: 'a@example.com', password: 'pw' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  await home.onInit();
  subs[0].emit('data', status(40, false), 'home-1');
  await home._queue;
  home.conn.state = 'reconnecting';
  for (let i = 0; i < 10; i += 1) {
    now += MIN;
    await home._updateCarDay();
  }
  // The first minute follows the last real observation.
  assert.strictEqual(home.carMeter.state.observedMs, MIN);
  await home.onUninit();
});
