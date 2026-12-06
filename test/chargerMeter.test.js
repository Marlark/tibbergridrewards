'use strict';

// The car's energy from the charger's meter (profit estimate of a car's session)

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const { addReading, meterAt, energyBetween } = require('../lib/chargerMeter');
const { estimate } = require('../lib/profit');

const T0 = Date.parse('2026-12-05T14:00:00Z');
const MIN = 60000;
const H = 3600 * 1000;

/** Readings every two minutes: the meter rises 0.1 kWh each. */
const meter = (n = 10, start = 100) => {
  let list = [];
  for (let i = 0; i < n; i += 1) list = addReading(list, T0 + i * 2 * MIN, start + i * 0.1);
  return list;
};

test('the energy is the meter at the end minus the meter at the start', () => {
  assert.strictEqual(energyBetween(meter(), T0 + 2 * MIN, T0 + 16 * MIN), 0.7);
});

test('a continuous charge is counted in full, whatever the pause before it was (a reading every 30 s)', () => {
  let list = addReading([], T0 - 3 * H, 50);
  list = addReading(list, T0 - 3 * H + 5 * MIN, 50); // a car at rest
  list = addReading(list, T0 - 5 * MIN, 50); // still at rest, until just before
  for (let i = 0; i <= 60; i += 1) list = addReading(list, T0 + i * 30000, 50 + i * 0.1);
  assert.ok(list.length > 60, 'every change is kept');
  assert.ok(Math.abs(energyBetween(list, T0, T0 + 30 * MIN) - 6) < 0.001);
});

test('silence is not zero: no value for more than ten minutes means not known', () => {
  const list = addReading([], T0, 100);
  assert.strictEqual(energyBetween(list, T0 + 2 * MIN, T0 + 8 * MIN), 0, 'within the grace: unchanged');
  assert.strictEqual(energyBetween(list, T0 + 2 * MIN, T0 + 2 * H), null, 'a flow that went silent');
  assert.strictEqual(energyBetween(list, T0 + 30 * MIN, T0 + 40 * MIN), null);
  assert.strictEqual(energyBetween([], T0, T0 + H), null);
  assert.strictEqual(energyBetween(undefined, T0, T0 + H), null);
  assert.strictEqual(energyBetween(list, T0 - MIN, T0 + 5 * MIN), null, 'no reading before the start');
});

test('a car at rest that is reported every few minutes gave 0 kWh, for as long as it is reported', () => {
  let list = [];
  for (let i = 0; i <= 12; i += 1) list = addReading(list, T0 + i * 5 * MIN, 200);
  assert.strictEqual(list.length, 1, 'one reading that has held');
  assert.strictEqual(energyBetween(list, T0 + 10 * MIN, T0 + 55 * MIN), 0);
});

test('a charge that starts after a rest is not spread over the rest', () => {
  let list = addReading([], T0, 200);
  list = addReading(list, T0 + 5 * MIN, 200);
  list = addReading(list, T0 + 55 * MIN, 200); // reported until the charge began
  list = addReading(list, T0 + 57 * MIN, 200.2);
  assert.strictEqual(energyBetween(list, T0 + 10 * MIN, T0 + 50 * MIN), 0, 'nothing during the rest');
  assert.strictEqual(energyBetween(list, T0 + 55 * MIN, T0 + 58 * MIN), 0.2);
});

test('a rise after a long silence is counted where it was seen, not spread over the silence', () => {
  let list = addReading([], T0, 100);
  list = addReading(list, T0 + 10 * H, 100.1);
  assert.strictEqual(energyBetween(list, T0 + 1 * H, T0 + 3 * H), null, 'silence');
  assert.strictEqual(energyBetween(list, T0 + 10 * H - MIN, T0 + 10 * H + MIN), null, 'the step lies in the silence');
});

test('a meter that went down (reset or replaced) starts again, and nothing across it is used', () => {
  let list = meter(5, 500);
  list = addReading(list, T0 + 20 * MIN, 3);
  list = addReading(list, T0 + 22 * MIN, 3.1);
  assert.strictEqual(list.length, 2);
  assert.strictEqual(energyBetween(list, T0 + 4 * MIN, T0 + 21 * MIN), null);
  assert.strictEqual(energyBetween(list, T0 + 20 * MIN, T0 + 22 * MIN), 0.1);
  assert.strictEqual(energyBetween(list, T0 + 22 * MIN, T0 + 24 * MIN), 0, 'unchanged after the last reading');
});

test('an impossible rise (over 50 kW) is not used', () => {
  const list = addReading(addReading([], T0, 10), T0 + 10 * MIN, 500);
  assert.strictEqual(energyBetween(list, T0, T0 + 10 * MIN + 1), null);
});

test('values that are no meter value, and readings from the past, change nothing', () => {
  const list = meter(3);
  assert.strictEqual(addReading(list, T0, NaN), list);
  assert.strictEqual(addReading(list, T0, -1), list);
  assert.deepStrictEqual(addReading(list, T0 - H, 5), list);
});

test('a drop of a thousandth of a kWh is the same value, not a reset', () => {
  let list = addReading([], T0, 10);
  list = addReading(list, T0 + MIN, 9.9995);
  assert.strictEqual(list.length, 1);
});

test('the list keeps only 48 hours', () => {
  let list = addReading([], T0, 1);
  list = addReading(list, T0 + 10 * MIN, 1.1);
  list = addReading(list, T0 + 60 * H, 9);
  assert.strictEqual(list.length, 1);
});

test('meterAt before the first reading, and with a damaged list', () => {
  assert.strictEqual(meterAt(meter(), T0 - 1), null);
  assert.strictEqual(meterAt('x', T0), null);
});

// --- in the profit estimate ---

const prices = Array.from({ length: 48 }, (_, h) => ({
  startsAt: new Date(Date.parse('2026-12-05T00:00:00Z') + h * H).toISOString(), energy: h >= 14 && h < 16 ? 3 : 1, total: 4,
}));
const base = {
  kind: 'vehicle',
  reason: 'excess',
  reward: 2,
  startedAt: T0,
  endedAt: T0 + 77 * MIN,
  prices,
  dayStart: Date.parse('2026-12-05T00:00:00Z'),
  dayEnd: Date.parse('2026-12-06T00:00:00Z'),
  carKw: 11,
};

test('a car\'s cost uses the energy of the meter instead of minutes × power', () => {
  const guess = estimate(base);
  const real = estimate({ ...base, carEnergy: () => 5 });
  assert.ok(Math.abs(guess.charged - 14.12) < 0.01, 'the old way: 77 min at 11 kW');
  assert.strictEqual(real.charged, 5);
  assert.strictEqual(real.energyMeasured, true);
  assert.strictEqual(guess.energyMeasured, undefined);
  assert.ok(real.cost < guess.cost);
});

test('a car that charged 0 costs 0, and a meter that tells nothing falls back to the estimate', () => {
  const none = estimate({ ...base, carEnergy: () => 0 });
  assert.strictEqual(none.cost, 0);
  assert.strictEqual(none.net, 2);
  const unknown = estimate({ ...base, carEnergy: () => null });
  assert.strictEqual(unknown.cost, estimate(base).cost);
  assert.strictEqual(unknown.energyMeasured, undefined);
});

test('a battery ignores the car\'s meter', () => {
  const r = estimate({
    ...base, kind: 'battery', actual: [], carEnergy: () => 5,
  });
  assert.ok(r.missing, 'no battery energy: as before');
});

// --- the device ---

const FlexDevice = require('../drivers/flex-device/device');

test('the card stores the readings, and the car\'s profit input counts from them', async () => {
  const homey = makeHomey();
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' }, settings: {} });
  const before = Date.now();
  await car.setChargerMeter(100);
  await car.setChargerMeter('100');
  assert.strictEqual(car.chargerMeter.length, 1);
  assert.strictEqual(typeof car.profitInput().carEnergy, 'function');
  assert.strictEqual(car.chargerEnergy(before - 10 * MIN, before + 1000), null, 'no reading before the start');
  await assert.rejects(car.setChargerMeter(-1));
  await assert.rejects(car.setChargerMeter('abc'));
  for (const bad of [null, undefined, '', false, true, [], {}]) await assert.rejects(car.setChargerMeter(bad), String(bad));
  assert.strictEqual(car.chargerMeter.length, 1, 'bad values wipe nothing');
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, settings: {} });
  assert.strictEqual(battery.profitInput().carEnergy, null);
});

test('the diagnostics of a car say how many readings there are and when the last one came', async () => {
  const homey = makeHomey();
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' }, settings: {} });
  assert.strictEqual(car.getDiagnostics()['charger meter'], 'no readings');
  await car.setChargerMeter(7195.873);
  assert.match(car.getDiagnostics()['charger meter'], /^1 readings, last 7195\.873 kWh at 20\d\d-/);
});
