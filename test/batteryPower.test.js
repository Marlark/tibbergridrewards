'use strict';

// The discharge power that the break-even's hours are counted with (#15)

const test = require('node:test');
const assert = require('node:assert');
const {
  dischargePeakKw, recordPeak, powerOf, hoursFor, DEFAULT_KW,
} = require('../lib/batteryPower');
const { breakEven } = require('../lib/profit');
const { ENERGY_PER_QUARTER } = require('../lib/batteryDay');

const quarter = (discharged, charged = 0) => ({ time: '2026-12-05T20:00:00Z', discharged, charged });

test('the discharge power is the energy of the quarter × 4: 750 Wh in a quarter is 3 kW', () => {
  assert.strictEqual(dischargePeakKw([quarter(750)], ENERGY_PER_QUARTER), 3);
});

test('the highest quarter counts, and charging does not', () => {
  const actual = [quarter(0, 2000), quarter(475), quarter(250), quarter(0)];
  assert.strictEqual(dischargePeakKw(actual, ENERGY_PER_QUARTER), 1.9);
});

test('nothing, empty values and impossible readings give 0', () => {
  assert.strictEqual(dischargePeakKw(null, ENERGY_PER_QUARTER), 0);
  assert.strictEqual(dischargePeakKw([quarter(0), { time: 'x' }, quarter(null), quarter(-5)], ENERGY_PER_QUARTER), 0);
  assert.strictEqual(dischargePeakKw([quarter(9000)], ENERGY_PER_QUARTER), 0, '36 kW is a faulty reading');
});

test('the unit is changed in one place: with kWh per quarter the answer follows', () => {
  assert.strictEqual(dischargePeakKw([quarter(0.75)], (v) => v), 3);
});

test('the highest value of each day is kept, and only the newest 14 days', () => {
  let days = {};
  days = recordPeak(days, '2026-12-01', 2);
  days = recordPeak(days, '2026-12-01', 1); // lower the same day: no change
  assert.deepStrictEqual(days, { '2026-12-01': 2 });
  days = recordPeak(days, '2026-12-01', 3.5);
  assert.strictEqual(days['2026-12-01'], 3.5);
  for (let d = 2; d <= 16; d += 1) days = recordPeak(days, `2026-12-${String(d).padStart(2, '0')}`, 1);
  assert.strictEqual(Object.keys(days).length, 14);
  assert.ok(!('2026-12-01' in days), 'the oldest days go first');
});

test('recording nothing, or a faulty value, leaves the days as they were', () => {
  const days = { '2026-12-01': 2 };
  assert.deepStrictEqual(recordPeak(days, '2026-12-02', 0), days);
  assert.deepStrictEqual(recordPeak(days, '2026-12-02', NaN), days);
  assert.deepStrictEqual(recordPeak(days, '2026-12-02', 40), days);
  assert.deepStrictEqual(recordPeak(undefined, '2026-12-02', 0), {});
});

test('the power is the highest of the days, but never below 5 kW', () => {
  assert.deepStrictEqual(powerOf({ a: 6.5, b: 3.1 }), { kw: 6.5, measured: true });
  assert.deepStrictEqual(powerOf({ a: 3.1 }), { kw: DEFAULT_KW, measured: false });
  assert.deepStrictEqual(powerOf({}), { kw: 5, measured: false });
  assert.deepStrictEqual(powerOf(undefined), { kw: 5, measured: false });
  assert.deepStrictEqual(powerOf('x'), { kw: 5, measured: false });
});

test('no jump at the edge: values on each side of 5 kW, or of the old 2 kW, give nearly the same hours', () => {
  const h = (kw) => hoursFor(10, powerOf({ a: kw }).kw);
  assert.ok(Math.abs(h(4.99) - h(5.01)) < 0.01);
  assert.ok(Math.abs(h(1.9) - h(2.0)) < 0.01);
});

test('the hours that the capacity lasts', () => {
  assert.strictEqual(hoursFor(10, 5), 2);
  assert.strictEqual(hoursFor(10, 2), 5);
  assert.strictEqual(hoursFor(0, 5), 1, 'no capacity: one hour');
  assert.strictEqual(hoursFor(10, 0), 1);
});

test('a lower power spreads the energy over more hours, and the break-even falls', () => {
  // Prices for one day: cheap at night, dear in the evening (one slot per hour from 00 to 23).
  const day = Date.parse('2026-12-06T00:00:00Z');
  const prices = Array.from({ length: 24 }, (_, h) => ({
    startsAt: new Date(day + h * 3600000).toISOString(),
    energy: h >= 16 && h <= 19 ? [4, 3, 2, 1][h - 16] : 0.5,
  }));
  const common = {
    prices, now: day + 14 * 3600000, dayEnd: day + 24 * 3600000, wear: 0,
  };
  const at5 = breakEven({ ...common, hours: hoursFor(10, 5) });
  const at2 = breakEven({ ...common, hours: hoursFor(10, 2) });
  assert.ok(at5 > at2, `${at5} should be above ${at2}`);
});
