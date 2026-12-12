'use strict';

// Group 3 of the code review: the day's charging power stays, a damaged backup is
// rejected, and a list that Tibber leaves out writes nothing.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { keepPeaks } = require('../lib/chargerMeter');
const { buildBackup, parseBackup } = require('../lib/backup');
const HomeStore = require('../lib/HomeStore');
const { parseBattery } = require('../lib/battery');
const { makeHomey } = require('./helpers/homey-stub');
const FlexDevice = require('../drivers/flex-device/device');

test('an older day keeps its charging power, today and yesterday are updated', () => {
  const kept = { '2026-12-10': 8.1, '2026-12-11': 7 };
  const next = keepPeaks(kept, [{ date: '2026-12-10', kw: 3 }, { date: '2026-12-11', kw: 7.5 }, { date: '2026-12-09', kw: 6 }], '2026-12-11');
  assert.deepStrictEqual(next, { '2026-12-11': 7.5, '2026-12-10': 8.1, '2026-12-09': 6 });
});

const make = (kind, value) => JSON.stringify({ app: 'tibber-grid-rewards', version: 1, homes: { h1: { [kind]: value } } });
const session = {
  startedAt: 1, endedAt: 2, reward: 1, minutes: 1,
};

test('values the history page or a day end cannot read are rejected', () => {
  const bad = [
    ['days', [{ date: '2026-13-45', reward: 1 }]],
    ['history', [{ ...session, endedAt: 1e17 }]],
    ['history', [{ ...session, flex: 'abc' }]],
    ['reasons', { zz: { excess: {} } }],
    ['tibbermonths', { months: { bad: {} } }],
    ['records', { home: { bestDay: { value: 1, at: 'x' } } }],
    ['plugdays', { 'car-1': 5 }],
    ['flexearn', { 'car-1': null }],
  ];
  for (const [kind, value] of bad) assert.strictEqual(parseBackup(make(kind, value)).ok, false, `${kind} ${JSON.stringify(value)}`);
});

test('what the app itself has written still passes', () => {
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = { getDevices: () => [{ getData: () => ({ id: 'h1' }) }] };
  const store = new HomeStore({ settings: homey.settings, homeId: 'h1', monthOf: (ms) => new Date(ms).toISOString().slice(0, 7) });
  const now = Date.parse('2026-12-12T10:00:00Z');
  const ev = {
    startedAt: now - 60000, endedAt: now, reward: 2, minutes: 1, reason: 'excess', flex: ['car-1'],
  };
  store.addSession(ev);
  store.recordSession(ev);
  store.addDay({
    date: '2026-12-11', reward: 2, sessions: 1, minutes: 1,
  });
  store.addPlugDay('car-1', {
    date: '2026-12-11', pluggedMs: 1, observedMs: 1, reward: 1,
  });
  store.creditFlex(ev, '2026-12-12');
  const parsed = parseBackup(JSON.stringify(buildBackup(homey)));
  assert.strictEqual(parsed.ok, true);
  assert.ok(['history', 'days', 'reasons', 'records', 'plugdays', 'flexearn'].every((k) => k in parsed.backup.homes.h1));
});

test('a list that Tibber leaves out is told apart from an empty one', () => {
  const data = (activity, flow) => ({
    me: { home: { battery: null, batteryActivityHistory: activity, batteryTimeline: flow } },
  });
  const none = parseBattery(data(null, { energyFlow: { items: null } }));
  assert.deepStrictEqual([none.hasActivity, none.hasTimeline], [false, false]);
  const empty = parseBattery(data({ items: [] }, { energyFlow: { items: [] } }));
  assert.deepStrictEqual([empty.hasActivity, empty.hasTimeline], [true, true]);
});

test('a poll without the lists keeps the loss sample and the quarters read before', async (t) => {
  const now = Date.parse('2026-12-12T10:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const QUARTER = 15 * 60000;
  const times = Array.from({ length: 9 }, (_, i) => new Date(now - 4 * 3600000 + i * QUARTER).toISOString());
  let flow = { items: times.map((time) => ({ kind: 'ACTUAL', time, charged: 100, discharged: 0 })) };
  let soc = { items: times.map((time) => ({ kind: 'ACTUAL', time, stateOfCharge: 50 })) };
  const homey = makeHomey();
  const home = {
    client: {
      query: async (q, v) => ({
        me: {
          home: {
            battery: null,
            ...(v.timelineFrom ? { batteryActivityHistory: { items: [] }, batteryTimeline: { energyFlow: flow, stateOfCharge: soc } } : {}),
          },
        },
      }),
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
  await battery._pollBattery();
  const sample = battery.getStoreValue('lossSamples');
  const actual = battery.lastActual;
  assert.strictEqual(sample[0].quarters, 8);
  flow = { items: null };
  soc = { items: null };
  battery.lastPollAt = 0;
  await battery._pollBattery();
  assert.deepStrictEqual(battery.getStoreValue('lossSamples'), sample);
  assert.deepStrictEqual(battery.lastActual, actual);
});
