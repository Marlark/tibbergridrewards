'use strict';

/**
 * Two real battery answers from Tibber, 2026-12-05 (a 20.7 kWh Huawei battery), as `homey app run`
 * logged them ([REC-BATTERY]): at 07:21 and at 07:30 UTC. Nothing was changed except that the log
 * prefix, which has the device id, is left out. The answers hold no ids or names (checked when the
 * file was made).
 *
 * They showed two things the app had guessed wrong: the quarters that have happened are kind
 * HISTORICAL (not ACTUAL), and the energy of a quarter is in Wh (not W). The day's charged sum,
 * 7030 Wh, is exactly what the inverter's own counter said (7.03 kWh), and the planned 2625 per
 * quarter is the battery's 10.5 kW.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parseBattery } = require('../lib/battery');
const { dayStats, ENERGY_PER_QUARTER } = require('../lib/batteryDay');
const { batteryEnergy } = require('../lib/profit');
const energyCheck = require('../lib/energyCheck');

const polls = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'battery-real-2026-12-05.json'), 'utf8'));
const [first, second] = polls;
const DAY_START = Date.parse('2026-12-04T23:00:00Z'); // local midnight in Stockholm
const DAY_END = DAY_START + 24 * 3600 * 1000;
// The Grid Rewards session that the app could not give a net (it saw no energy at all).
const SESSION = [Date.parse('2026-12-05T02:58:22.023Z'), Date.parse('2026-12-05T04:30:02.459Z')];

const parse = (poll) => parseBattery(poll.data, { now: poll.t });

test('real answers: the quarters that have happened are read, kind HISTORICAL', () => {
  for (const poll of polls) {
    const parsed = parse(poll);
    assert.strictEqual(parsed.actual.length, 33);
    assert.strictEqual(parsed.actualSoc.length, 34);
    const kinds = new Set(poll.data.me.home.batteryTimeline.energyFlow.items.map((i) => i.kind));
    assert.deepStrictEqual([...kinds].sort(), ['FORECAST', 'HISTORICAL'], 'Tibber has no ACTUAL here');
  }
});

test('real answers: the day adds up to the inverter\'s own counter (7.03 kWh in)', () => {
  for (const poll of polls) {
    const parsed = parse(poll);
    const stats = dayStats({
      intervals: parsed.intervals, flow: parsed.actual, dayStart: DAY_START, dayEnd: DAY_END, now: poll.t,
    });
    assert.strictEqual(stats.kwh.charged, 7.03);
    assert.strictEqual(stats.kwh.discharged, 0.66);
  }
});

test('real answers: the energy check says Wh, and that it fits', () => {
  for (const poll of polls) {
    const parsed = parse(poll);
    const sample = energyCheck.sampleOf({ flow: parsed.actual, soc: parsed.actualSoc, now: poll.t });
    const v = energyCheck.verdict({ ...sample, date: '2026-12-05' }, 20.5);
    assert.strictEqual(v.unit, 'Wh');
    assert.strictEqual(v.fits, true);
  }
});

test('real answers: a quarter that was there at 07:21 has the same figures at 07:30', () => {
  const seen = (poll) => new Map(parse(poll).actual.map((q) => [q.time, [q.charged, q.discharged]]));
  const early = seen(first);
  const late = seen(second);
  assert.ok(early.size > 0);
  for (const [time, figures] of early) assert.deepStrictEqual(late.get(time), figures, time);
});

test('real answers: the Grid Rewards session of the night has its energy, and so a net can be made', () => {
  const energy = batteryEnergy(parse(second).actual, SESSION[0], SESSION[1], ENERGY_PER_QUARTER, second.t);
  assert.strictEqual(energy.missing, undefined);
  assert.strictEqual(Math.round(energy.charged * 100) / 100, 7.03);
  assert.strictEqual(energy.discharged, 0);
  // 2470 Wh in a quarter is 9.88 kW: near the battery's 10.5 kW limit, not a fourth of it.
  assert.strictEqual(Math.round(energy.peakKw * 100) / 100, 9.88);
});

test('real answers: planned power is read as power (1372 Wh in a quarter is 5.5 kW)', () => {
  const parsed = parse(first);
  assert.deepStrictEqual(
    [parsed.nextPlanned.time, parsed.nextPlanned.action, parsed.nextPlanned.powerW],
    ['2026-12-05T12:00:00.000+00:00', 'charge', 5488],
  );
  const tomorrow = parsed.plan.find((p) => p.time === '2026-12-06T02:00:00.000+00:00');
  assert.deepStrictEqual([tomorrow.forecast, tomorrow.powerW], [true, 10500]);
  assert.strictEqual(parsed.plan.find((p) => p.time === '2026-12-05T07:00:00.000+00:00'), undefined,
    'a quarter that has passed is not part of the plan');
});

// --- Five real answers around midnight 2026-11-30 → 12-01 (#21), as `homey app run` logged them ([REC-BATTERY]). ---
// They hold no ids or names (only Tibber's words, figures and times; checked when the file was made).

const midnight = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'battery-real-2026-12-01-midnight.json'), 'utf8'));
const NOV30 = Date.parse('2026-11-29T23:00:00Z');
const DEC1 = Date.parse('2026-11-30T23:00:00Z');

test('real midnight: Tibber sends periods without figures, and the app shows them as empty, not as 0', () => {
  const before = midnight.filter((p) => p.t < DEC1).map(parse);
  const after = midnight.filter((p) => p.t >= DEC1).map(parse);
  assert.strictEqual(before.length, 3);
  assert.strictEqual(after.length, 2);
  for (const p of before) {
    assert.deepStrictEqual(p.savingsEmpty, ['today', 'week'], 'at 23:50 Tibber already had no figures for today and the week');
    assert.strictEqual(p.savingsToday, null);
    assert.strictEqual(Math.round(p.savingsMonth * 100) / 100, 1249.26);
  }
  for (const p of after) {
    assert.deepStrictEqual(p.savingsEmpty, ['today', 'week', 'month'], 'after midnight: not even the month');
    assert.strictEqual(p.savingsMonth, null);
    assert.deepStrictEqual(p.unknownKinds, []);
  }
});

test('real midnight: the day before adds up, and just after midnight the new day has no quarters yet', () => {
  const last = midnight.filter((p) => p.t < DEC1).at(-1);
  const parsed = parse(last);
  const day = dayStats({ intervals: parsed.intervals, flow: parsed.actual, dayStart: NOV30, dayEnd: DEC1, now: last.t });
  assert.deepStrictEqual(day.kwh, { charged: 16.44, discharged: 21.53, gridRewardsCharged: 7.5, gridRewardsDischarged: 17.79 });
  for (const p of midnight.filter((x) => x.t >= DEC1)) {
    const q = parse(p);
    assert.ok(q.actual.every((x) => Date.parse(x.time) < DEC1), 'only quarters of the day before');
    const today = dayStats({ intervals: q.intervals, flow: q.actual, dayStart: DEC1, dayEnd: DEC1 + 24 * 3600 * 1000, now: p.t });
    assert.strictEqual(today.kwh.charged, 0);
  }
});

test('real midnight: the measured loss of the day (#16) is believable, and the energy check says Wh', () => {
  const batteryLoss = require('../lib/batteryLoss');
  const last = midnight.filter((p) => p.t < DEC1).at(-1);
  const parsed = parse(last);
  const s = batteryLoss.sampleOf({
    flow: parsed.actual, soc: parsed.actualSoc, now: last.t, from: NOV30, to: DEC1,
  });
  assert.deepStrictEqual(s, { charged: 16.44, discharged: 21.51, socChange: -28, quarters: 93 });
  // 20.7 kWh battery: 28 % points less stored is 5.8 kWh that came out without going in today.
  const loss = 1 - (s.discharged + (s.socChange / 100) * 20.7) / s.charged;
  assert.ok(loss > 0.02 && loss < 0.08, String(loss));
  const v = energyCheck.verdict({ ...energyCheck.sampleOf({ flow: parsed.actual, soc: parsed.actualSoc, now: last.t }), date: '2026-11-30' }, 20.7);
  assert.strictEqual(v.unit, 'Wh');
  assert.strictEqual(v.fits, true);
});
