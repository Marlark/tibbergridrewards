'use strict';

// CSV export of the history (#10)

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const { exportCsv, field, localTime } = require('../lib/csv');
const appApi = require('../api');

const NOW = Date.parse('2026-11-20T12:00:00Z');

function home(name, {
  sessions = [], days = [], unit = 'kr', flexName,
} = {}) {
  return {
    flexName,
    getName: () => name,
    getHistory: () => sessions,
    getDays: () => days,
    getCurrencyUnit: () => unit,
  };
}

function setup(homes, language = 'en') {
  const homey = makeHomey();
  homey.i18n.getLanguage = () => language;
  homey.drivers.registry['grid-reward'] = { getDevices: () => homes };
  return homey;
}

const lines = (csv) => csv.replace(/^﻿/, '').trimEnd().split('\r\n');

test('sessions: all homes, oldest first, local times, translated reasons', (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const homey = setup([
    home('Villa', {
      sessions: [{
        startedAt: Date.parse('2026-11-19T07:00:00Z'), endedAt: Date.parse('2026-11-19T07:30:00Z'), reward: 1.5, minutes: 30, reason: 'excess', flex: ['v1'], settled: 0.12, settledAfter: 40, net: 1.31, cost: 0.19,
      }],
      flexName: (id) => (id === 'v1' ? 'Car' : id),
    }),
    home('Cabin', {
      sessions: [{
        startedAt: Date.parse('2026-11-18T22:45:00Z'), endedAt: Date.parse('2026-11-18T23:15:00Z'), reward: 0.456, minutes: 30, reason: 'shortage, other',
      }],
    }),
  ]);
  const r = exportCsv({ homey, kind: 'sessions' });
  assert.strictEqual(r.filename, 'grid-rewards-sessions-2026-11-20.csv');
  assert.strictEqual(r.rows, 2);
  assert.ok(r.csv.startsWith('﻿'), 'BOM so Excel reads UTF-8');
  const [head, first, second] = lines(r.csv);
  assert.strictEqual(head, 'Home,Device,Started,Ended,Minutes,Reward,Settlement,Net (estimate),Currency,Reason,Price difference,Battery wear,Demand charge,Battery loss,Note');
  assert.match(first, /^Cabin,,2026-11-18 23:45,2026-11-19 00:15,30,0\.46,,,kr,"/); // Stockholm, crosses midnight
  // No saved parts of the cost: the four last columns are empty.
  assert.strictEqual(second, 'Villa,Car,2026-11-19 08:00,2026-11-19 08:30,30,1.50,0.12,1.31,kr,Excess power in the grid,,,,,');
});

test('sessions: the parts of the cost are the last columns, and an old session gets its wear from what is left (#11)', (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const base = {
    startedAt: Date.parse('2026-11-19T07:00:00Z'), endedAt: Date.parse('2026-11-19T07:30:00Z'), minutes: 30, reason: 'excess',
  };
  const homey = setup([home('Villa', {
    sessions: [
      {
        ...base, endedAt: base.endedAt + 60000, reward: 10, net: 4, cost: 6, calc: { priceCost: 2, wearCost: 3, demandCost: 0.5, lossCost: 0.5 },
      },
      {
        ...base, reward: 10, net: -4, cost: 14, calc: { priceCost: 2 }, // before the wear was kept apart
      },
    ],
  })], 'sv');
  const rows = lines(exportCsv({ homey, kind: 'sessions' }).csv).slice(1).map((l) => l.split(';'));
  // oldest end first: the old session, then the full one
  assert.deepStrictEqual(rows[0].slice(10), ['2,00', '12,00', '0,00', '0,00', ''], 'wear = 10 − 2 + 4');
  assert.deepStrictEqual(rows[1].slice(10), ['2,00', '3,00', '0,50', '0,50', '']);
  assert.strictEqual(rows[1][7], '4,00', 'the net stays where it was');
});

test('daily totals: Swedish uses ";" and a decimal comma', (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const homey = setup([home('Villa', {
    days: [
      { date: '2026-11-19', reward: 12.3, sessions: 4, minutes: 75 },
      { date: '2026-11-18', reward: 9, sessions: 3, minutes: 45 },
    ],
  })], 'sv');
  const r = exportCsv({ homey, kind: 'days' });
  assert.deepStrictEqual(lines(r.csv), [
    'Home;Date;Sessions;Minutes;Reward;Currency',
    'Villa;2026-11-18;3;45;9,00;kr',
    'Villa;2026-11-19;4;75;12,30;kr',
  ]);
});

test('nothing to export gives only the header', () => {
  const r = exportCsv({ homey: setup([]), kind: 'days' });
  assert.strictEqual(r.rows, 0);
  assert.strictEqual(lines(r.csv).length, 1);
});

test('unknown export kind is refused', () => {
  assert.throws(() => exportCsv({ homey: setup([]), kind: 'passwords' }), /Unknown export/);
});

test('fields with separators, quotes or line breaks are quoted', () => {
  assert.strictEqual(field('Villa, Ö', ','), '"Villa, Ö"');
  assert.strictEqual(field('Villa, Ö', ';'), 'Villa, Ö');
  assert.strictEqual(field('a "b"', ';'), '"a ""b"""');
  assert.strictEqual(field('a\nb', ';'), '"a\nb"');
  assert.strictEqual(field(null, ';'), '');
  assert.strictEqual(localTime(null, 'Europe/Stockholm'), '');
});

test('app API: getExport', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const homey = setup([home('Villa', { days: [{ date: '2026-11-19', reward: 1, sessions: 1, minutes: 15 }] })]);
  const r = await appApi.getExport({ homey, query: { kind: 'days' } });
  assert.strictEqual(r.rows, 1);
});

test('#28: a period keeps the days, and the sessions that ended on them, from the first to the last date', (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const homey = setup([home('Villa', {
    days: ['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18'].map((date) => ({
      date, reward: 1, sessions: 1, minutes: 10,
    })),
    sessions: [
      { startedAt: Date.parse('2026-11-15T10:00:00Z'), endedAt: Date.parse('2026-11-15T10:30:00Z'), reward: 1, minutes: 30 },
      { startedAt: Date.parse('2026-11-17T10:00:00Z'), endedAt: Date.parse('2026-11-17T10:30:00Z'), reward: 2, minutes: 30 },
    ],
  })]);
  const days = exportCsv({ homey, kind: 'days', from: '2026-11-16', to: '2026-11-17' });
  assert.strictEqual(days.rows, 2);
  assert.strictEqual(days.filename, 'grid-rewards-days-2026-11-16-2026-11-17.csv');
  assert.ok(!days.csv.includes('2026-11-15') && !days.csv.includes('2026-11-18'));
  assert.strictEqual(exportCsv({ homey, kind: 'sessions', from: '2026-11-17', to: '2026-11-17' }).rows, 1);
  assert.strictEqual(exportCsv({ homey, kind: 'days' }).rows, 4, 'without dates: everything');
  assert.throws(() => exportCsv({ homey, kind: 'days', from: '2026-11-17' }), /period/);
  assert.throws(() => exportCsv({ homey, kind: 'days', from: '2026-11-18', to: '2026-11-17' }), /period/);
  assert.throws(() => exportCsv({ homey, kind: 'days', from: 'x', to: 'y' }), /period/);
});
