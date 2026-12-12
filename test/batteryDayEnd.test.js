'use strict';

// The battery's finished day is read again from its own midnight once the last
// quarters are final, so that neither the day nor its loss sample stops at the
// last poll before midnight.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const FlexDevice = require('../drivers/flex-device/device');

const QUARTER = 15 * 60000;
const iso = (ms) => new Date(ms).toISOString();

/** A battery that took 100 Wh every quarter from `from` to `until`, as asked for from `since`. */
function answer(since, until, savings = 5) {
  const items = [];
  const soc = [];
  for (let t = since; t < until; t += QUARTER) items.push({ kind: 'ACTUAL', time: iso(t), charged: 100, discharged: 0 });
  for (let t = since; t <= until; t += QUARTER) soc.push({ kind: 'ACTUAL', time: iso(t), stateOfCharge: 50 });
  return {
    me: {
      home: {
        battery: { aggregatedHistory: { periods: [{ key: 'TODAY', batteryValueItems: savings === null ? [] : [{ value: savings, unit: 'kr', kind: 'TOTAL' }] }] } },
        batteryActivityHistory: { items: [] },
        batteryTimeline: { energyFlow: { items }, stateOfCharge: { items: soc } },
      },
    },
  };
}

async function setup(t, start) {
  const clock = { now: Date.parse(start), fail: false, savings: 5 };
  t.mock.method(Date, 'now', () => clock.now);
  const homey = makeHomey(); // Europe/Stockholm
  const asked = [];
  const home = {
    client: {
      query: async (q, v) => {
        if (!v.timelineFrom) return { me: { home: { battery: null } } }; // the operation mode
        asked.push(v.timelineFrom);
        if (clock.fail && asked.length > 1 && Date.parse(v.timelineFrom) < clock.failBefore) throw new Error('offline');
        if (clock.empty && Date.parse(v.timelineFrom) < clock.failBefore) return answer(clock.now, clock.now - QUARTER, clock.savings);
        return answer(Date.parse(v.timelineFrom), clock.now - (clock.now % QUARTER), clock.savings);
      },
    },
    problem: null,
    getData: () => ({ id: 'h1' }),
    getFlexDevices: () => [],
  };
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  battery.getName = () => 'Battery';
  await battery.onInit();
  t.after(() => battery.onUninit());
  const poll = async (at) => {
    clock.now = Date.parse(at);
    battery.lastPollAt = 0;
    await battery._pollBattery();
  };
  const summaries = () => homey.triggered.filter((x) => x.id === 'battery_daily_summary').map((x) => x.tokens);
  const days = () => homey.settings.get('batterydays:h1:b1') || [];
  return {
    homey, battery, clock, poll, summaries, days, asked,
  };
}

test('a day is finished half an hour after midnight, with all 96 quarters', async (t) => {
  const s = await setup(t, '2026-11-20T21:00:00Z'); // 22:00 in Stockholm
  await s.poll('2026-11-20T21:00:00Z');
  await s.poll('2026-11-20T23:10:00Z'); // 00:10: too early, the last quarters may still change
  assert.deepStrictEqual(s.summaries(), []);
  assert.deepStrictEqual(s.battery.getBatteryDays().days.map((d) => d.date), ['2026-11-20'], 'shown while it waits');
  await s.poll('2026-11-20T23:35:00Z');
  const [summary] = s.summaries();
  assert.deepStrictEqual([summary.date, summary.charged_kwh, summary.savings, summary.savings_known], ['2026-11-20', 9.6, 5, true]);
  assert.strictEqual(s.days()[0].kwh.charged, 9.6);
  const sample = s.battery.getStoreValue('lossSamples').find((x) => x.date === '2026-11-20');
  assert.strictEqual(sample.quarters, 96);
  await s.poll('2026-11-20T23:45:00Z');
  assert.strictEqual(s.summaries().length, 1, 'once');
  assert.strictEqual(s.battery.getStoreValue('batteryPrevDay'), undefined);
});

test('without an answer it tries again, and at 06:00 uses the stored figures', async (t) => {
  const s = await setup(t, '2026-11-20T21:00:00Z');
  await s.poll('2026-11-20T21:00:00Z');
  s.clock.fail = true;
  s.clock.failBefore = Date.parse('2026-11-20T23:00:00Z'); // only the day before cannot be read
  await s.poll('2026-11-21T00:00:00Z');
  assert.deepStrictEqual(s.summaries(), []);
  await s.poll('2026-11-21T05:30:00Z'); // 06:30
  assert.strictEqual(s.summaries()[0].charged_kwh, 8.8, 'as far as 22:00');
});

test('unknown savings are sent as 0 and marked as not known', async (t) => {
  const s = await setup(t, '2026-11-20T21:00:00Z');
  s.clock.savings = null;
  await s.poll('2026-11-20T21:00:00Z');
  await s.poll('2026-11-21T00:00:00Z');
  const [summary] = s.summaries();
  assert.deepStrictEqual([summary.savings, summary.savings_known], [0, false]);
});

test('the day before the clocks go back has 100 quarters', async (t) => {
  const s = await setup(t, '2026-10-25T20:00:00Z'); // 21:00 in Stockholm, winter time again
  await s.poll('2026-10-25T20:00:00Z');
  await s.poll('2026-10-25T23:40:00Z'); // 00:40 on the 26th
  assert.strictEqual(s.summaries()[0].charged_kwh, 10);
});

test('an empty answer about the day before is tried again, at most every half hour', async (t) => {
  const s = await setup(t, '2026-11-20T21:00:00Z');
  await s.poll('2026-11-20T21:00:00Z');
  s.clock.empty = true;
  s.clock.failBefore = Date.parse('2026-11-20T23:00:00Z');
  await s.poll('2026-11-20T23:35:00Z');
  const before = s.asked.length;
  await s.poll('2026-11-20T23:45:00Z');
  assert.strictEqual(s.asked.length, before + 1, 'only the regular poll');
  assert.deepStrictEqual(s.summaries(), []);
  s.clock.empty = false;
  await s.poll('2026-11-21T00:10:00Z');
  assert.strictEqual(s.summaries()[0].charged_kwh, 9.6);
});

test('a day still waiting when the next one ends is read again, not sent as stored', async (t) => {
  const s = await setup(t, '2026-11-20T21:00:00Z');
  await s.poll('2026-11-20T21:00:00Z');
  await s.poll('2026-11-20T23:10:00Z'); // the 21st: the 20th waits
  await s.poll('2026-11-21T23:05:00Z'); // the 22nd, with no poll between
  assert.deepStrictEqual(s.summaries().map((x) => [x.date, x.charged_kwh]), [['2026-11-20', 9.6]]);
});

test('far east of Greenwich the right day is read again', async (t) => {
  const s = await setup(t, '2026-11-20T09:00:00Z');
  s.homey.clock.getTimezone = () => 'Pacific/Auckland'; // UTC+13
  await s.poll('2026-11-20T09:00:00Z'); // 22:00 on the 20th
  await s.poll('2026-11-20T11:40:00Z'); // 00:40 on the 21st
  assert.strictEqual(s.asked[s.asked.length - 1], '2026-11-19T11:00:00Z');
  assert.strictEqual(s.summaries()[0].charged_kwh, 9.6);
});
