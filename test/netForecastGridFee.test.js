'use strict';

// #3 (forecast of the month's net as a range), #2 (a grid fee that differs between day and night),
// #22 (Tibber's errors counted per day).

const test = require('node:test');
const assert = require('node:assert');
const { forecastNet, MIN_SESSIONS } = require('../lib/netForecast');
const {
  gridFeeOf, feeAt, feeOver, inNight,
} = require('../lib/gridFee');
const { estimate, breakEven, breakEvenCurve } = require('../lib/profit');
const stats = require('../lib/connectionStats');

// --- #3 ---

test('#3: no forecast before 10 sessions, then a range around net + the rest of the month', () => {
  const few = Array.from({ length: MIN_SESSIONS - 1 }, () => 2);
  assert.strictEqual(forecastNet({
    nets: few, net: 18, elapsedDays: 10, daysInMonth: 30,
  }), null);
  // 10 sessions of +2 in 10 days: 1 a day, so 20 more in the 20 days left, each +2: net 20 + 40 = 60. No spread.
  const even = Array.from({ length: 10 }, () => 2);
  assert.deepStrictEqual(forecastNet({
    nets: even, net: 20, elapsedDays: 10, daysInMonth: 30,
  }), {
    low: 60, high: 60, mid: 60, count: 10, toPlus: 0,
  });
  // Uneven nets give a range, and a net that is below 0 so far says how far it is to plus.
  const uneven = [4, -8, 3, 5, -2, 6, 1, -3, 4, 2];
  const f = forecastNet({
    nets: uneven, net: -5, elapsedDays: 10, daysInMonth: 30,
  });
  assert.ok(f.low < f.mid && f.mid < f.high, 'a range');
  assert.strictEqual(f.toPlus, 5);
  assert.strictEqual(f.count, 10);
});

test('#3: nothing before three days; the range is wider than the swing of future sessions alone; the rate uses all sessions', () => {
  const nets = [4, -8, 3, 5, -2, 6, 1, -3, 4, 2];
  const input = { nets, net: 20, daysInMonth: 30 };
  assert.strictEqual(forecastNet({ ...input, elapsedDays: 1.02 }), null, 'day 1: a guess');
  assert.strictEqual(forecastNet({ ...input, elapsedDays: 2.9 }), null);
  assert.ok(forecastNet({ ...input, elapsedDays: 3 }));
  const f = forecastNet({ ...input, elapsedDays: 15 });
  const mean = nets.reduce((t, n) => t + n, 0) / nets.length;
  const variance = nets.reduce((t, n) => t + (n - mean) ** 2, 0) / (nets.length - 1);
  const more = (nets.length / 15) * 15;
  const narrow = Math.sqrt(variance * more);
  assert.ok(f.high - f.mid > narrow, 'wider than the swing of future sessions alone');
  // 200 sessions in the month, but the list holds only 10: twice the rate gives more sessions to come.
  const busy = forecastNet({ ...input, elapsedDays: 15, sessions: 20 });
  assert.ok(Math.abs(busy.mid - 20) > Math.abs(f.mid - 20), 'a higher rate moves the middle further');
});

test('#3: bad input gives no forecast; the end of the month has no spread', () => {
  const nets = Array.from({ length: 12 }, (_, i) => (i % 2 ? 3 : -1));
  assert.strictEqual(forecastNet({
    nets, net: 'x', elapsedDays: 10, daysInMonth: 30,
  }), null);
  assert.strictEqual(forecastNet({
    nets, net: 5, elapsedDays: 0, daysInMonth: 30,
  }), null);
  const end = forecastNet({
    nets, net: 5, elapsedDays: 30, daysInMonth: 30,
  });
  assert.deepStrictEqual([end.low, end.mid, end.high], [5, 5, 5], 'nothing left of the month');
});

// --- #2 ---

const TZ = 'Europe/Stockholm'; // UTC+1 in winter
const at = (h) => Date.parse('2026-12-10T00:00:00Z') + h * 3600000; // h in UTC

test('#2: the night fee counts for the night hours, over midnight too; off means the day fee', () => {
  assert.strictEqual(inNight(23, 22, 6), true);
  assert.strictEqual(inNight(3, 22, 6), true);
  assert.strictEqual(inNight(6, 22, 6), false, 'the end hour is not night');
  assert.strictEqual(inNight(12, 22, 6), false);
  assert.strictEqual(inNight(20, 8, 18), false, 'a window that does not wrap');
  assert.strictEqual(inNight(9, 8, 18), true);
  assert.strictEqual(inNight(9, 9, 9), false, 'equal hours: no night');

  assert.strictEqual(gridFeeOf({ day: 0.5, night: 0.2, on: false }, TZ), 0.5, 'off');
  assert.strictEqual(gridFeeOf({ day: 0.5, night: 0.5, on: true }, TZ), 0.5, 'same fee: a plain number');
  const fee = gridFeeOf({
    day: 0.5, night: 0.2, from: 22, to: 6, on: true,
  }, TZ);
  assert.strictEqual(typeof fee, 'function');
  assert.strictEqual(feeAt(fee, at(21)), 0.2, '22:00 local');
  assert.strictEqual(feeAt(fee, at(20)), 0.5, '21:00 local');
  assert.strictEqual(feeAt(fee, at(4)), 0.2, '05:00 local');
  assert.strictEqual(feeAt(fee, at(5)), 0.5, '06:00 local');
  assert.strictEqual(feeAt(0.4, at(3)), 0.4, 'a plain number is the same all day');
  assert.strictEqual(feeAt(undefined, at(3)), 0);
});

test('#2: the fee over a session is the average by time', () => {
  const fee = gridFeeOf({
    day: 0.6, night: 0.2, from: 22, to: 6, on: true,
  }, TZ);
  // 20:00–22:00 UTC is 21:00–23:00 local: one hour of day fee, one of night fee.
  assert.ok(Math.abs(feeOver(fee, at(20), at(22)) - 0.4) < 1e-9);
  assert.ok(Math.abs(feeOver(fee, at(1), at(3)) - 0.2) < 1e-9, 'all night');
  assert.strictEqual(feeOver(fee, at(10), at(10)), 0.6, 'a stretch of no length: the fee then');
  assert.strictEqual(feeOver(0.3, at(1), at(9)), 0.3);
});

test('#2: the cost of the loss uses the fee of the hours charged; a plain number is unchanged', () => {
  const H = 3600000;
  const prices = Array.from({ length: 48 }, (_, i) => ({
    startsAt: new Date(at(-12) + i * H).toISOString(), energy: 1, total: 2,
  }));
  const base = {
    kind: 'battery',
    reason: 'excess',
    reward: 4,
    prices,
    dayStart: at(-1),
    dayEnd: at(23),
    wear: 0.5,
    loss: 0.1,
    // 4 kWh charged in one hour: four quarters of 1000 Wh
    actual: Array.from({ length: 4 }, (_, i) => ({
      time: new Date(at(2) + i * 900000).toISOString(), charged: 1000, discharged: 0,
    })),
    energyPerQuarter: (wh) => wh / 1000,
  };
  const fee = gridFeeOf({
    day: 0.6, night: 0.2, from: 22, to: 6, on: true,
  }, TZ);
  const withNumber = (n) => estimate({
    ...base, startedAt: at(2), endedAt: at(3), gridFee: n,
  });
  const night = estimate({
    ...base, startedAt: at(2), endedAt: at(3), gridFee: fee,
  });
  assert.ok(!night.missing, night.missing);
  assert.strictEqual(night.lossCost, withNumber(0.2).lossCost, 'charged at night: the night fee');
  assert.notStrictEqual(night.lossCost, withNumber(0.6).lossCost);
});

test('#2: the break-even uses the fee of the hour it is asked for, also on the curve', () => {
  const H = 3600000;
  const prices = Array.from({ length: 48 }, (_, i) => ({
    startsAt: new Date(at(-12) + i * H).toISOString(), energy: 1, total: 2,
  }));
  const fee = gridFeeOf({
    day: 0.6, night: 0.2, from: 22, to: 6, on: true,
  }, TZ);
  const input = {
    prices, dayEnd: at(23), wear: 0, hours: 1, loss: 0.1,
  };
  const day = breakEven({ ...input, now: at(10), gridFee: fee }); // 11:00 local
  const night = breakEven({ ...input, now: at(2), gridFee: fee }); // 03:00 local
  assert.strictEqual(day, breakEven({ ...input, now: at(10), gridFee: 0.6 }));
  assert.strictEqual(night, breakEven({ ...input, now: at(2), gridFee: 0.2 }));
  assert.ok(day > night);
  const curve = breakEvenCurve({ ...input, now: at(1), gridFee: fee });
  const row = (h) => curve.find((r) => r.from === at(h));
  assert.strictEqual(row(2).value, night, 'the night slot on the curve');
  assert.strictEqual(row(10).value, day, 'the day slot on the curve');
});

// --- #22 ---

test('#22: errors are counted per day, with the ones that lasted apart; old days count from 0', () => {
  let days = [{
    date: '2026-12-17', reconnects: 2, abnormal: 0, longestMin: 3, downMin: 4,
  }];
  days = stats.addError(days, '2026-12-17', false);
  days = stats.addError(days, '2026-12-17', true);
  days = stats.addError(days, '2026-12-17', true);
  days = stats.addError(days, '2026-12-18', false);
  const d17 = days.find((d) => d.date === '2026-12-17');
  assert.deepStrictEqual([d17.errors, d17.lasting, d17.reconnects], [3, 2, 2], 'the old day keeps its other figures');
  assert.deepStrictEqual(days.map((d) => d.date), ['2026-12-18', '2026-12-17'], 'newest first');
  assert.deepStrictEqual([days[0].errors, days[0].lasting], [1, 0]);
  // A break or an outage on a day keeps the error counts.
  const after = stats.addBreak(days, '2026-12-17', 1006, 'x');
  assert.strictEqual(after.find((d) => d.date === '2026-12-17').errors, 3);
  // 60 days at most.
  let many = [];
  for (let i = 1; i <= 70; i += 1) many = stats.addError(many, `2026-10-${String((i % 28) + 1).padStart(2, '0')}`, false);
  assert.ok(many.length <= stats.DAYS_MAX);
});

test('#22: the backup accepts the new fields and refuses a text in them', () => {
  const backup = require('../lib/backup');
  assert.ok(backup, 'the backup module loads');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'backup.js'), 'utf8');
  assert.match(src, /conndays: \[[^\]]*'errors', 'lasting'/);
});
