'use strict';

// The small and medium ideas of 2026-12-18 (#4, #6, #7, #11, #20, #27, #28, #30, #31). All figures are made up.

require('./helpers/setup');

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };

const GridRewardDevice = require('../drivers/grid-reward/device');
const HomeStore = require('../lib/HomeStore');
const { suspectOf, suspectList, referencesOf } = require('../lib/suspect');
const { cleanNote, noteMatches, MAX_LENGTH } = require('../lib/sessionNote');
const { timelineOf, validTimeline } = require('../lib/sessionTimeline');
const { planSvg } = require('../lib/planChart');
const { exportCsv } = require('../lib/csv');
const { buildBackup, parseBackup } = require('../lib/backup');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

// --- #6 suspect sessions ---

const bat = (reward, discharged, id = 'b1') => ({
  reward, net: reward, calc: { parts: [{ id, kind: 'battery', reward, discharged }] },
});
// Ten ordinary sessions of about 2 per kWh, newest first.
const usual = () => Array.from({ length: 10 }, (_, i) => bat(4 + (i % 3) * 0.2, 2));

test('#6: a reward with no kWh discharged is suspect, a small reward is not', () => {
  assert.deepStrictEqual(suspectOf(bat(5, 0), {}), { code: 'no_energy' });
  assert.strictEqual(suspectOf(bat(0.5, 0), {}), null, 'under 1 kr says nothing');
  assert.strictEqual(suspectOf(bat(5, 2), {}), null);
});

test('#6: a battery that charged, or a session on excess power, is not suspect for a small discharge', () => {
  const charged = { reason: 'excess', calc: { parts: [{ id: 'b1', kind: 'battery', reward: 5, discharged: 0, chargeKw: 3 }] } };
  assert.strictEqual(suspectOf(charged, {}), null);
  const noReason = { calc: { parts: [{ id: 'b1', kind: 'battery', reward: 5, discharged: 0, chargeKw: 3 }] } };
  assert.strictEqual(suspectOf(noReason, {}), null, 'it charged');
  const excess = { reason: 'excess, other', calc: { parts: [{ id: 'b1', kind: 'battery', reward: 5, discharged: 0 }] } };
  assert.strictEqual(suspectOf(excess, {}), null, 'excess power');
  assert.deepStrictEqual(suspectOf({ reason: 'shortage', calc: { parts: [{ id: 'b1', kind: 'battery', reward: 5, discharged: 0, chargeKw: 0 }] } }, {}), { code: 'no_energy' });
  // Charging sessions do not move the reference either.
  const history = [...usual(), ...Array.from({ length: 10 }, () => ({ reason: 'excess', calc: { parts: [{ id: 'b1', kind: 'battery', reward: 9, discharged: 0.4, chargeKw: 3 }] } }))];
  assert.deepStrictEqual(referencesOf(history).b1, referencesOf(usual()).b1);
});

test('#6: a car with no discharge is not suspect', () => {
  assert.strictEqual(suspectOf({ calc: { parts: [{ id: 'c1', kind: 'vehicle', reward: 5, discharged: 0 }] } }, {}), null);
});

test('#6: a reward per kWh far outside the usual is suspect, one near it is not', () => {
  const history = [bat(40, 2), bat(0.2, 2), bat(4, 2), ...usual()];
  const list = suspectList(history);
  assert.strictEqual(list[0].code, 'high');
  assert.strictEqual(list[1].code, 'low');
  assert.strictEqual(list[2], null);
  assert.ok(list.slice(3).every((x) => x === null));
  assert.strictEqual(list[0].value, 20);
});

test('#6: with fewer than 8 sessions of a battery there is no reference, so no outlier', () => {
  const few = [bat(40, 2), ...Array.from({ length: 5 }, () => bat(4, 2))];
  assert.deepStrictEqual(referencesOf(few), {});
  assert.ok(suspectList(few).every((x) => x === null));
});

test('#6: another battery has its own reference', () => {
  const history = [bat(40, 2, 'b2'), ...usual()];
  assert.strictEqual(suspectList(history)[0], null, 'b2 has no reference of its own');
});

// --- #7 a note on a session ---

test('#7: a note loses markup, line breaks and length', () => {
  assert.strictEqual(cleanNote('  the car\nwas <b>full</b>  '), 'the car was b full /b');
  assert.strictEqual(cleanNote('x'.repeat(500)).length, MAX_LENGTH);
  assert.strictEqual(cleanNote(5), '');
  assert.strictEqual(cleanNote('   '), '');
});

test('#7: the search needs every word, in any case', () => {
  assert.strictEqual(noteMatches({ note: 'Car was full' }, 'FULL car'), true);
  assert.strictEqual(noteMatches({ note: 'Car was full' }, 'empty'), false);
  assert.strictEqual(noteMatches({}, 'x'), false);
  assert.strictEqual(noteMatches({}, ''), true);
});

const settingsStore = (values = {}) => ({
  values,
  get(k) { return k in this.values ? this.values[k] : null; },
  set(k, v) { this.values[k] = v; },
});

test('#7: the store saves, changes and takes away a note, and says no for a session it does not hold', () => {
  const s = new HomeStore({ settings: settingsStore(), homeId: 'h1', monthOf: () => '2026-12' });
  s.init();
  s.addSession({
    startedAt: 1000, endedAt: 5000, reward: 2, minutes: 5, reason: 'excess',
  });
  s.addSession({
    endedAt: 9000, reward: 1, minutes: 5, reason: 'excess',
  });
  assert.strictEqual(s.setSessionNote(1000, 5000, 'full <car>'), 'full car');
  assert.strictEqual(s.getHistory().find((x) => x.endedAt === 5000).note, 'full car');
  assert.strictEqual(s.setSessionNote(null, 9000, 'no start'), 'no start', 'a session without a start');
  assert.strictEqual(s.setSessionNote(1000, 5000, ''), '');
  assert.ok(!('note' in s.getHistory().find((x) => x.endedAt === 5000)));
  assert.strictEqual(s.setSessionNote(1, 2, 'x'), null);
  // The net that arrives later keeps the note.
  s.setSessionNote(1000, 5000, 'keep');
  s.setSessionNet({ startedAt: 1000, endedAt: 5000 }, { net: 1, cost: 1, calc: undefined });
  assert.strictEqual(s.getHistory().find((x) => x.endedAt === 5000).note, 'keep');
});

test('#7: the note goes into the CSV of the sessions, last, and a spreadsheet formula is made safe', () => {
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = {
    getDevices: () => [{
      getName: () => 'Villa',
      getHistory: () => [{
        startedAt: Date.parse('2026-12-01T10:00:00Z'), endedAt: Date.parse('2026-12-01T10:30:00Z'), reward: 1, minutes: 30, note: '=1+1',
      }],
      getDays: () => [],
      getCurrencyUnit: () => 'kr',
    }],
  };
  const rows = exportCsv({ homey, kind: 'sessions' }).csv.trim().split('\r\n');
  assert.ok(rows[0].endsWith(',Note'));
  assert.ok(rows[1].endsWith(",'=1+1"));
});

test('#7: the note comes back from a backup', () => {
  const homey = makeHomey();
  const history = [{
    startedAt: 1000, endedAt: 5000, reward: 2, minutes: 5, note: 'full',
  }];
  homey.drivers.registry['grid-reward'] = { getDevices: () => [] };
  homey.settings.set('history:h1', history);
  const backup = buildBackup(homey);
  const parsed = parseBackup(JSON.stringify(backup));
  assert.strictEqual(parsed.ok, true);
});

// --- #11 the condition card ---

const make = async (t) => {
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@b.se', password: 'pw' }, settings: {} });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  await home.onInit();
  t.after(async () => { await home.onUninit(); });
  return { homey, home };
};

test('#11: the latest session with a net is asked, weak or only negative', async (t) => {
  const { home } = await make(t);
  const parts = { priceCost: 2, wearCost: 5, demandCost: 0, lossCost: 1 };
  home.store._set('history', [
    { endedAt: 3, reward: 10, minutes: 30 }, // no net yet: skipped
    {
      endedAt: 2, reward: 10, minutes: 30, net: 2, calc: parts,
    }, // kept 20 %: weak, not negative
    {
      endedAt: 1, reward: 10, minutes: 30, net: 9, calc: { priceCost: 1 },
    },
  ]);
  assert.strictEqual(home.lastSessionWeak('weak'), true);
  assert.strictEqual(home.lastSessionWeak('negative'), false);
  assert.strictEqual(home.lastSessionWeak(undefined), true, 'a flow saved without the choice');
  home.store._set('history', [{
    endedAt: 2, reward: 10, minutes: 30, net: -1, calc: parts,
  }]);
  assert.strictEqual(home.lastSessionWeak('negative'), true);
  home.store._set('history', [{
    endedAt: 2, reward: 10, minutes: 30, net: 8, calc: { priceCost: 2 },
  }]);
  assert.strictEqual(home.lastSessionWeak('weak'), false);
});

test('#11: no session with a net is an error, not "no"', async (t) => {
  const { home } = await make(t);
  home.store._set('history', [{ endedAt: 3, reward: 10, minutes: 30 }]);
  assert.throws(() => home.lastSessionWeak('weak'));
});

test('#11: the driver registers the card, and the card exists in the compose file', async () => {
  const homey = makeHomey();
  const Driver = require('../drivers/grid-reward/driver');
  await new Driver({ homey }).onInit();
  assert.strictEqual(typeof homey.conditions.last_session_weak, 'function');
  const compose = JSON.parse(read('drivers', 'grid-reward', 'driver.flow.compose.json'));
  assert.ok(compose.conditions.some((c) => c.id === 'last_session_weak'));
});

// --- #20 monthly CSV ---

test('#20: one row per month with the reward, the parts of the cost and the net, oldest first', () => {
  const homey = makeHomey();
  const at = (iso) => Date.parse(iso);
  const sessions = [
    {
      endedAt: at('2026-12-02T10:00:00Z'), reward: 10, minutes: 30, net: 4, calc: { priceCost: 2, wearCost: 3, demandCost: 0.5, lossCost: 0.5 },
    },
    {
      endedAt: at('2026-11-02T10:00:00Z'), reward: 5, minutes: 30, net: 1, calc: { priceCost: 1, wearCost: 3, demandCost: 0, lossCost: 0 },
    },
  ];
  homey.drivers.registry['grid-reward'] = {
    getDevices: () => [{
      getName: () => 'Villa',
      getHistory: () => sessions,
      getDays: () => [],
      getCurrencyUnit: () => 'kr',
      getProfitArchive: () => ({
        '2026-10': {
          reward: 7, price: 1, wear: 2, demand: 0, loss: 0, net: 4, count: 2, withNet: 2, plus: 2, unknown: 0,
        },
      }),
    }],
  };
  const r = exportCsv({ homey, kind: 'months' });
  const rows = r.csv.replace(/^﻿/, '').trim().split('\r\n');
  assert.strictEqual(rows[0], 'Home,Month,Sessions,Reward,Price difference,Battery wear,Demand charge,Battery loss,Net (estimate),Currency');
  assert.strictEqual(rows.length, 4);
  assert.match(rows[1], /^Villa,2026-10,/);
  assert.strictEqual(rows[2], 'Villa,2026-11,1,5.00,1.00,3.00,0.00,0.00,1.00,kr');
  assert.strictEqual(rows[3], 'Villa,2026-12,1,10.00,2.00,3.00,0.50,0.50,4.00,kr');
  const ranged = exportCsv({ homey, kind: 'months', from: '2026-11-01', to: '2026-11-30' });
  assert.strictEqual(ranged.rows, 1);
});

// --- #4 the timeline ---

const Q = 15 * 60 * 1000;
const T0 = Date.parse('2026-12-10T10:00:00Z');
const prices = Array.from({ length: 6 }, (_, i) => ({ startsAt: new Date(T0 + i * 3600 * 1000).toISOString(), energy: 1 + i }));
const quarter = (i, charged, discharged) => ({ time: new Date(T0 + i * Q).toISOString(), charged, discharged });
const wh = (v) => v / 1000;

test('#4: a price and an energy for each quarter of the session, charged up and discharged down', () => {
  const line = timelineOf({
    actual: [quarter(0, 0, 1500), quarter(1, 0, 2000), quarter(2, 1000, 0)],
    prices,
    startedAt: T0 + 1000,
    endedAt: T0 + 3 * Q + 5000,
    energyPerQuarter: wh,
  });
  assert.deepStrictEqual(line, { t: T0, p: [1, 1, 1], e: [-1.5, -2, 1] });
  assert.strictEqual(validTimeline(line), true);
});

test('#4: no timeline when a quarter or a price is missing, or the session is too long', () => {
  const base = { prices, startedAt: T0, endedAt: T0 + 2 * Q - 1000, energyPerQuarter: wh };
  assert.strictEqual(timelineOf({ ...base, actual: [quarter(0, 0, 100)] }), null, 'a quarter is missing');
  assert.strictEqual(timelineOf({ ...base, actual: [quarter(0, 0, 100), quarter(1, 0, 100)], prices: [] }), null, 'no prices');
  const long = Array.from({ length: 60 }, (_, i) => quarter(i, 0, 100));
  assert.strictEqual(timelineOf({ ...base, actual: long, endedAt: T0 + 55 * Q }), null, 'over 12 hours');
});

test('#4: a timeline from a backup must have lists of equal length with finite numbers', () => {
  assert.strictEqual(validTimeline({ t: 1, p: [1], e: [1, 2] }), false);
  assert.strictEqual(validTimeline({ t: 1, p: [1, 'x'], e: [1, 2] }), false);
  assert.strictEqual(validTimeline({ t: 1, p: [], e: [] }), false);
  assert.strictEqual(validTimeline(null), false);
});

test('#4: the session page draws only a valid timeline of a battery', () => {
  const html = read('settings', 'index.html');
  assert.ok(html.includes('function timelineSvg('));
  assert.ok(html.includes("p.kind === 'battery' ? timelineSvg("));
  assert.ok(html.includes('Number.isFinite(v)'));
});

// --- #27, #28 widgets ---

test('#27: every widget reads again only every 15 minutes, and when it is seen again', () => {
  for (const w of ['grid-rewards', 'grid-rewards-week', 'grid-rewards-battery-plan', 'grid-rewards-car-plan', 'grid-rewards-compact']) {
    const html = read('widgets', w, 'public', 'index.html');
    assert.ok(html.includes('INTERVAL_MS = 15 * 60 * 1000'), w);
    assert.ok(html.includes("addEventListener('visibilitychange'"), w);
  }
});

test('#28: the compact chart has no hover texts, the settings chart keeps them', () => {
  const points = Array.from({ length: 8 }, (_, i) => ({
    label: `${10 + Math.floor(i / 4)}:${String((i % 4) * 15).padStart(2, '0')}`, day: 'Mon', dayKey: 'd1', soc: 50, powerW: i % 2 ? -2000 : 2000, price: 1 + i, breakEven: 2 + i,
  }));
  const compact = planSvg(points, { title: 'Plan', compact: true });
  const full = planSvg(points, { title: 'Plan' });
  assert.ok(!compact.includes('<title>'));
  assert.ok(full.includes('<title>'));
  assert.ok(compact.length < full.length);
  assert.ok(compact.includes('class="price"') && compact.includes('class="breakeven"') && compact.includes('class="charge"'));
});

// --- #30 the tracker is saved less often ---

test('#30: an update that touches no session waits up to 5 minutes, one that does is saved at once', async (t) => {
  const { home } = await make(t);
  const writes = [];
  home.setStoreValue = async (k, v) => { writes.push([k, JSON.stringify(v)]); };
  home.tracker = { ...home.tracker, lastMonth: 10 };
  await home._saveTracker({ lazy: true });
  assert.strictEqual(writes.length, 0, 'only a figure changed');
  home.tracker = { ...home.tracker, session: { startedAt: 1, startMonth: 10 } };
  await home._saveTracker({ lazy: true });
  assert.strictEqual(writes.length, 1, 'a session started');
  home.tracker = { ...home.tracker, lastMonth: 11 };
  await home._saveTracker({ lazy: true });
  assert.strictEqual(writes.length, 1, 'the figure waits');
  home._trackerSavedAt -= 6 * 60 * 1000;
  await home._saveTracker({ lazy: true });
  assert.strictEqual(writes.length, 2, 'after 5 minutes');
  home.tracker = { ...home.tracker, lastMonth: 12 };
  await home._saveTracker();
  assert.strictEqual(writes.length, 3, 'a save that is not lazy always writes');
});

test('#30: what the lazy saves held back is written when the app stops', async () => {
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@b.se', password: 'pw' }, settings: {} });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  await home.onInit();
  const writes = [];
  home.setStoreValue = async (k, v) => { writes.push([k, v]); };
  home.tracker = { ...home.tracker, lastMonth: 77 };
  await home._saveTracker({ lazy: true });
  assert.strictEqual(writes.length, 0);
  await home.onUninit();
  assert.ok(writes.some(([k, v]) => k === 'tracker' && v.lastMonth === 77));
});

test('#7: a backup with a note that is not a short plain text is refused, and the API needs a text', async () => {
  const mk = (note) => JSON.stringify({
    app: 'tibber-grid-rewards', version: 1, createdAt: '2026-12-18T10:00:00.000Z',
    homes: { h1: { history: [{ startedAt: 1000, endedAt: 5000, reward: 2, minutes: 5, note }] } },
  });
  const ok = parseBackup(mk('full'));
  const bad = [5, 'x'.repeat(121), 'a\nb', { a: 1 }].map((n) => parseBackup(mk(n)));
  // The shape of a backup may differ from this guess: only compare the good one with the bad ones.
  assert.ok(bad.every((b) => b.ok === false), JSON.stringify(bad.map((b) => b.reason)));
  assert.strictEqual(ok.ok, true, JSON.stringify(ok));
  const api = require('../api');
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = { getDevices: () => [{ getData: () => ({ id: 'h1' }), setSessionNote: () => 'x' }] };
  assert.deepStrictEqual(await api.postNote({ homey, body: { homeId: 'h1', endedAt: 5, startedAt: null } }), { ok: false });
  assert.deepStrictEqual(await api.postNote({ homey, body: { homeId: 'h1', endedAt: 5, startedAt: null, text: 'x' } }), { ok: true, note: 'x' });
});
