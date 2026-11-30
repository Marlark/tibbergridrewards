'use strict';

// A car's planned charging (IDEBANK #27). The data is made up, shaped like Tibber's.

require('./helpers/setup');
const test = require('node:test');
const assert = require('node:assert');

const { parseCarPlan, planPoints } = require('../lib/carPlan');
const { makeHomey } = require('./helpers/homey-stub');
const FlexDevice = require('../drivers/flex-device/device');
const { getPlan } = require('../widgets/grid-rewards-car-plan/api');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
// 29 Nov 21:00 in Stockholm.
const NOW = Date.parse('2026-11-29T20:00:00Z');

const period = (over = {}) => ({
  startAt: '2026-11-29T23:00:00+01:00',
  stopAt: '2026-11-30T05:00:00+01:00',
  fromStateOfCharge: 40,
  toStateOfCharge: 100,
  energy: 48,
  cost: 96.5,
  ...over,
});

const answer = (periods = [period()], over = {}) => ({
  me: {
    vehicle: {
      charging: {
        targetedStateOfCharge: 100,
        targetedDepartureTime: '2026-11-30T07:30:00.000+01:00',
        currency: 'SEK',
        days: [{ periods }, { periods: [] }],
        ...over,
      },
    },
  },
});

test('parse: broken and repeated periods are left out, the rest in order', () => {
  const later = period({ startAt: '2026-11-30T23:00:00+01:00', stopAt: '2026-12-01T01:00:00+01:00' });
  const plan = parseCarPlan(answer([
    later, period(), period(), null,
    period({ startAt: 'nonsense' }),
    period({ stopAt: '2026-11-29T22:00:00+01:00' }),
    period({ startAt: '2026-11-30T01:00:00+01:00', toStateOfCharge: null }),
  ]));
  assert.deepStrictEqual(plan.periods.map((p) => p.start),
    [Date.parse('2026-11-29T22:00:00Z'), Date.parse('2026-11-30T22:00:00Z')]);
  assert.strictEqual(plan.target, 100);
});

test('parse: no plan is an empty plan; no car is no answer', () => {
  for (const charging of [null, { days: null }, { days: [] }, { days: [{ periods: null }, null] }]) {
    assert.deepStrictEqual(parseCarPlan({ me: { vehicle: { charging } } }).periods, []);
  }
  assert.strictEqual(parseCarPlan({ me: { vehicle: null } }), null);
  assert.strictEqual(parseCarPlan(null), null);
});

test('points: level held before, a straight line during, held after; average power', () => {
  const { periods, departure } = parseCarPlan(answer());
  const points = planPoints(periods, { now: NOW + 5 * MIN, departure, maxEnd: NOW + 40 * HOUR });
  const at = (iso) => points.find((p) => p.time === Date.parse(iso));
  assert.strictEqual(points[0].time, NOW, 'from the quarter now');
  assert.deepStrictEqual([at('2026-11-29T21:00:00Z').soc, at('2026-11-29T21:00:00Z').powerW], [40, 0]);
  assert.deepStrictEqual([at('2026-11-30T01:00:00Z').soc, at('2026-11-30T01:00:00Z').powerW], [70, 8000]);
  assert.deepStrictEqual([at('2026-11-30T04:00:00Z').soc, at('2026-11-30T04:00:00Z').powerW], [100, 0]);
  // At least 12 hours.
  assert.strictEqual(points[points.length - 1].time, NOW + 12 * HOUR - 15 * MIN);
});

test('points: a period under way starts at the level by now; ended ones are gone', () => {
  const { periods } = parseCarPlan(answer());
  const now = Date.parse('2026-11-30T01:00:00Z');
  assert.strictEqual(planPoints(periods, { now, maxEnd: now + 40 * HOUR })[0].soc, 70);
  const after = Date.parse('2026-11-30T05:00:00Z');
  assert.deepStrictEqual(planPoints(periods, { now: after, maxEnd: after + 40 * HOUR }), []);
});

test('points: not past maxEnd; part of a quarter gives part of the power', () => {
  const { periods } = parseCarPlan(answer([period({
    startAt: '2026-11-29T21:10:00+01:00', stopAt: '2026-11-29T22:10:00+01:00', energy: 6,
  })]));
  const points = planPoints(periods, { now: NOW, maxEnd: NOW + HOUR });
  assert.strictEqual(points.length, 4);
  assert.strictEqual(points[0].powerW, 2000); // 5 of 15 minutes at 6 kW
});

/** A car whose home answers queries with what `reply` returns. */
async function setup(t, reply, { pluggedIn = true, smartEnabled = true } = {}) {
  let now = NOW;
  t.mock.method(Date, 'now', () => now);
  const homey = makeHomey();
  const calls = [];
  const home = {
    getData: () => ({ id: 'home-1' }),
    client: {
      query: async (query, variables) => {
        calls.push(variables);
        return reply();
      },
    },
    problem: null,
    getFlexDevices: () => [{
      id: 'vehicle-1', kind: 'vehicle', gridState: 'available', reasonCodes: [], pluggedIn, smartEnabled,
    }],
    syncVehicles: () => {},
  };
  const car = new FlexDevice({ homey, data: { id: 'vehicle-1', homeId: 'home-1', kind: 'vehicle' } });
  car.getId = () => 'dev-1';
  car.getName = () => 'EV3';
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  await car.onInit();
  return {
    homey, home, car, calls, tick: (ms) => { now += ms; },
  };
}

test('widget: the plan as a curve, with its periods, target and departure', async (t) => {
  const { homey, car, calls } = await setup(t, () => answer());
  await car._pollCarPlan();
  assert.deepStrictEqual(calls, [{ deviceId: 'vehicle-1' }]);
  const w = await getPlan({ homey, query: { deviceId: 'dev-1' } });
  assert.strictEqual(w.name, 'EV3');
  assert.strictEqual(w.soc, 40);
  assert.strictEqual(w.target, 'Target 100 %');
  assert.match(w.departure, /^Departure .*07:30$/);
  assert.strictEqual(w.periods.length, 1);
  assert.match(w.periods[0], /23:00–.*05:00 · 40 → 100 % · 48 kWh · 96\.50 kr$/);
  assert.match(w.svg, /<polyline class="soc"/);
  assert.match(w.svg, /<rect class="charge"/);
  assert.strictEqual(w.message, null);
  assert.strictEqual(w.stale, null);
  await car.onUninit();
});

test('widget: says why there is no plan', async (t) => {
  for (const [options, text] of [
    [{}, 'Tibber has no charging planned.'],
    [{ pluggedIn: false }, 'Tibber has no charging planned. The car is not plugged in.'],
    [{ smartEnabled: false, pluggedIn: false }, 'Tibber has no charging planned. Smart charging is off.'],
  ]) {
    const { homey, car } = await setup(t, () => answer([]), options);
    assert.strictEqual((await getPlan({ homey })).message, 'No plan fetched from Tibber yet.');
    await car._pollCarPlan();
    const w = await getPlan({ homey });
    assert.strictEqual(w.message, text);
    assert.strictEqual(w.svg, '');
    assert.strictEqual(w.target, null);
    await car.onUninit();
    t.mock.restoreAll();
  }
});

test('a failed read keeps the last plan, says so, and sets no warning', async (t) => {
  let fail = false;
  const {
    homey, car, tick,
  } = await setup(t, () => {
    if (fail) throw new Error('Circuit breaker open');
    return answer();
  });
  let warned = false;
  car.setWarning = async () => { warned = true; };
  await car._pollCarPlan();
  fail = true;
  tick(10 * MIN);
  await car._pollCarPlan();
  const w = await getPlan({ homey });
  assert.strictEqual(w.periods.length, 1);
  assert.match(w.stale, /^Could not read Tibber\. Last read 21:00\.$/);
  assert.strictEqual(warned, false);
  await car.onUninit();
});

test('a plan that is no longer read is marked old, and its ended periods go', async (t) => {
  const early = period({ startAt: '2026-11-29T21:05:00+01:00', stopAt: '2026-11-29T21:20:00+01:00' });
  const {
    homey, home, car, tick,
  } = await setup(t, () => answer([early, period()]));
  await car._pollCarPlan();
  assert.strictEqual((await getPlan({ homey })).periods.length, 2);
  home.problem = 'auth'; // the car is not asked any more
  tick(24 * MIN);
  await car._pollCarPlan();
  let w = await getPlan({ homey });
  assert.deepStrictEqual([w.periods.length, w.stale], [1, null]);
  tick(2 * MIN);
  w = await getPlan({ homey });
  assert.match(w.stale, /Last read 21:00/);
  await car.onUninit();
});

test('a car removed while it starts gets no plan timers', async (t) => {
  const original = FlexDevice.prototype._restoreTibberLevel;
  t.mock.method(FlexDevice.prototype, '_restoreTibberLevel', async function restore() {
    this.stopped = true;
    return original.call(this);
  });
  const { homey, car } = await setup(t, () => answer());
  assert.strictEqual(car.carPlanTimer, undefined);
  assert.strictEqual(homey.timers.filter((x) => x.ms === 10 * MIN).length, 0);
  await car.onUninit();
});

test('no read without a working home, and nothing after the car is removed', async (t) => {
  const {
    homey, home, car, calls,
  } = await setup(t, () => answer());
  home.problem = 'auth';
  await car._pollCarPlan();
  home.problem = null;
  await car.onUninit();
  car.carPlanSoon();
  await car._pollCarPlan();
  assert.strictEqual(calls.length, 0);
  assert.ok(homey.timers.filter((x) => x.ms === 10 * MIN).every((x) => x.cleared));
});

test('plugging in reads the plan again soon, once', async (t) => {
  const { homey, car } = await setup(t, () => answer([]), { pluggedIn: false });
  const status = (pluggedIn) => ({
    id: 'vehicle-1', kind: 'vehicle', gridState: 'available', reasonCodes: [], pluggedIn, smartEnabled: true,
  });
  const soon = () => homey.timers.filter((x) => x.ms === 30 * 1000 && !x.cleared).length;
  const before = soon();
  await car.onFlexStatus(status(true));
  await car.onFlexStatus(status(false));
  assert.strictEqual(soon(), before + 1);
  await car.onUninit();
});

test('widget: without a car it says what to do', async () => {
  const w = await getPlan({ homey: makeHomey() });
  assert.match(w.error, /Add a car from Tibber/);
});
