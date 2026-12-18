'use strict';

// The twelfth list: profit and wear made clearer (#22). All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { breakdown, partsOf } = require('../lib/breakdown');
const { recalc } = require('../lib/recalc');
const { estimate, estimateByDay } = require('../lib/profit');
const en = require('../locales/en.json');

const sv = (reward, priceCost, wearCost, demandCost, extra = {}) => ({
  reward,
  net: Math.round((reward - priceCost - wearCost - demandCost) * 100) / 100,
  calc: {
    priceCost, wearCost, demandCost, discharged: 4, chargeKw: 0,
  },
  date: '2026-12-02',
  when: 'Wed 18:00',
  ...extra,
});

test('#22: the estimate keeps the wear and the demand charge as their own parts, and they add up to the cost', () => {
  const H = 3600 * 1000;
  const day = Date.parse('2026-11-23T23:00:00Z');
  const prices = Array.from({ length: 72 }, (_, i) => i - 24).map((h) => ({
    startsAt: new Date(day + h * H).toISOString(), total: 1 + (((h % 24) + 24) % 24) / 10, energy: 1 + (((h % 24) + 24) % 24) / 10,
  }));
  const q = (from, to, field, wh) => {
    const out = [];
    for (let t = day + from * H; t < day + to * H; t += 15 * 60000) out.push({ time: new Date(t).toISOString(), [field]: wh });
    return out;
  };
  const base = {
    kind: 'battery', reward: 5, startedAt: day + 17 * H, endedAt: day + 18 * H, prices, dayStart: day, dayEnd: day + 24 * H, wear: 0.5, demandCharge: 3,
  };
  const d = estimate({ ...base, actual: q(17, 18, 'discharged', 1000) });
  assert.strictEqual(d.wearCost, 2);
  assert.strictEqual(d.demandCost, 0);
  const c = estimate({ ...base, reason: 'excess', actual: q(17, 18, 'charged', 1000) });
  assert.strictEqual(c.wearCost, 0);
  assert.ok(c.demandCost > 0);
  assert.ok(Math.abs(c.cost - (c.priceCost + c.wearCost + c.demandCost)) < 0.011);
  // Across midnight: the demand charge once.
  const x = estimateByDay({ ...base, startedAt: day + 23.5 * H, endedAt: day + 24.5 * H, actual: q(23.5, 24.5, 'charged', 1000) }, (ms) => day + Math.floor((ms - day) / (24 * H)) * 24 * H);
  assert.strictEqual(x.demandCost, Math.round(3 * x.chargeKw * 10000) / 10000);
});

test('#22: the split of the reward: this month, all, per month, and what is left out', () => {
  const list = [
    sv(10, 3, 2, 0), // net 5
    sv(8, 1, 2, 1, { date: '2026-11-20', when: 'Fri' }), // net 4
    sv(2, 1, 2, 0, { when: 'Sat' }), // net -1
    { reward: 3, net: 1, date: '2026-12-03', when: 'old' }, // an older session: no parts
  ];
  const p = breakdown(list, '2026-12-05');
  assert.deepStrictEqual([p.month.reward, p.month.price, p.month.wear, p.month.net, p.month.count], [12, 4, 4, 4, 2]);
  assert.strictEqual(p.month.wearShare, 33);
  assert.strictEqual(p.all.net, 8);
  assert.strictEqual(p.unknown, 1);
  assert.deepStrictEqual(p.months.map((m) => m.month), ['2026-12', '2026-11']);
  assert.strictEqual(p.profitableShare, 75, 'three of four gave a plus');
  assert.strictEqual(p.best.net, 5);
  assert.strictEqual(p.worst.net, -1);
  assert.strictEqual(p.withNet, 4);
  // Per kWh discharged: 3 sessions × 4 kWh.
  assert.deepStrictEqual(p.perKwh, { reward: 1.67, breakEven: 0.92 });
});

test('#22: nothing to split: empty answers, and a session from before the wear was kept apart gets its wear from what is left', () => {
  const p = breakdown([], '2026-12-05');
  assert.strictEqual(p.profitableShare, null);
  assert.strictEqual(p.best, null);
  assert.strictEqual(p.month.count, 0);
  assert.strictEqual(p.month.wearShare, null);
  assert.strictEqual(breakdown(undefined, '2026-12-05').withNet, 0);
  const old = { reward: 10, net: 5, calc: { priceCost: 3, discharged: 4, chargeKw: 0 } };
  assert.strictEqual(partsOf(old).wear, 2);
  assert.strictEqual(partsOf({ reward: 10, net: 5 }), null);
  assert.strictEqual(partsOf({ reward: 10, net: 5, calc: { priceCost: 'x' } }), null);
  // One session only: no "worst".
  assert.strictEqual(breakdown([sv(5, 1, 1, 0)], '2026-12-05').worst, null);
});

test('#22: the recount: with no wear, per kWh, and as saved', () => {
  const list = [sv(10, 3, 2, 0), sv(8, 1, 2, 0)];
  const r = recalc(list, { wear: 1, demandCharge: 0 });
  assert.strictEqual(r.saved, 10);
  assert.strictEqual(r.noWear, 14);
  assert.strictEqual(r.net, 6, '18 − 4 of prices − 1 × 8 kWh');
  assert.deepStrictEqual(r.perKwh, { reward: 2.25, breakEven: 1.5 }, 'prices 4 + wear 8 over 8 kWh');
  assert.strictEqual(recalc(list, { wear: 0.5, demandCharge: 0 }).net, r.saved, 'the saved wear gives the saved net');
});

// --- The page ---

const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const pageScript = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)].map((m) => m[1])
  .find((s) => s.includes('function onHomeyReady'));
const pageFns = () => {
  const context = { console };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(pageScript, context);
  return context;
};
const L = { ...en.history, battery: en.widget.battery };

test('#22: a session has a button for its net, and a row of its own with the parts of the cost', () => {
  const f = pageFns();
  const button = f.netCell(sv(10, 3, 2, 1), L, 's-h-0');
  assert.ok(button.includes('class="net-toggle"') && button.includes('aria-expanded="false"') && button.includes('aria-controls="s-h-0"'));
  assert.ok(!button.includes('<details'), 'the text is not opened inside the narrow cell');
  const detail = f.netDetail(sv(10, 3, 2, 1), L);
  assert.ok(detail.includes('<dl class="chain-list">'));
  for (const label of [L.p_reward, L.p_price, L.p_wear, L.p_demand, L.p_net]) assert.ok(detail.includes(label), label);
  assert.ok(!f.netDetail(sv(10, 3, 2, 0), L).includes(`>${L.p_demand}<`), 'no demand charge, no line');
  const old = f.netCell({ reward: 5, net: 3 }, L);
  assert.ok(!old.includes('<button') && old.includes(L.sess_no_parts), 'a star that says why there is nothing to open');
  assert.strictEqual(f.netDetail({ reward: 5, net: 3 }, L), '');
  assert.strictEqual(f.netCell({ reward: 5 }, L), '–');
});

test('#22: the profit block: the table, the share, the best and the worst, and the escaped text', () => {
  const f = pageFns();
  const profit = breakdown([sv(10, 3, 2, 0), sv(2, 1, 2, 0, { when: '<b>Sat</b>' })], '2026-12-05');
  const out = f.renderProfit({ profit }, L);
  assert.ok(out.includes(L.profit_title) && out.includes(L.profit_certainty));
  assert.ok(out.includes('pbar') && out.includes('seg-wear'));
  assert.ok(out.includes(L.profit_share) && out.includes('50 %'));
  assert.ok(!out.includes('<b>Sat</b>'), 'the text of a session is escaped');
  assert.strictEqual(f.renderProfit({}, L), '');
  assert.strictEqual(f.renderProfit({ profit: breakdown([], '2026-12-05') }, L), '');
  // Sessions with no saved parts: said, not hidden.
  const old = f.renderProfit({ profit: breakdown([{ reward: 3, net: 1, date: '2026-12-01' }], '2026-12-05') }, L);
  assert.ok(old.includes('1 older sessions'));
});

test('#22: the recount shows three nets, the per kWh figures, and warns about a wear of 0 or a very high one', () => {
  const f = pageFns();
  const base = {
    wear: 0.5, count: 2, total: 2, net: 10, saved: 10, noWear: 14, perKwh: { reward: 2.25, breakEven: 1.5 },
  };
  const ok = f.recalcResult(base, L);
  assert.ok(ok.includes(L.recalc_nowear) && ok.includes(L.recalc_breakeven) && ok.includes(L.recalc_avg));
  assert.ok(!ok.includes('class="warn"'));
  const dev = (wear) => [{ id: 'b1', kind: 'battery', name: 'B', wear, demandCharge: 0 }];
  assert.ok(f.recalcResult({ ...base, devices: dev(0) }, L).includes(L.recalc_warn_zero));
  assert.ok(f.recalcResult({ ...base, devices: dev(6) }, L).includes(L.recalc_warn_high));
  assert.ok(!f.recalcResult({ ...base, perKwh: null }, L).includes(L.recalc_breakeven));
  assert.ok(f.renderRecalc({ id: 'h1' }, L).includes('calc-price'));
});

test('#22: the new texts exist in every language, with the same placeholder', () => {
  for (const lang of ['sv', 'en', 'no', 'da', 'de', 'nl']) {
    const h = require(`../locales/${lang}.json`).history;
    for (const k of ['profit_title', 'p_wear', 'approx', 'profit_unknown', 'recalc_nowear', 'calc_use']) assert.ok(h[k], `${lang} ${k}`);
    assert.ok(h.profit_unknown.includes('{n}'), `${lang} placeholder`);
  }
});

test('#22: the history of a home carries the split, and the labels of the page exist', () => {
  const { getHistory } = require('../lib/history');
  const { makeHomey } = require('./helpers/homey-stub');
  const { labels } = getHistory({ homey: makeHomey() });
  for (const k of ['profit_title', 'p_wear', 'approx', 'calc_title', 'recalc_nowear', 'profit_bar_note']) assert.ok(labels[k] && !labels[k].startsWith('history.'), k);
});

// --- The limits of the first build: a part for each device, only a battery's own per kWh, a month in the red, and the limit ---

const part = (id, kind, over = {}) => ({
  id, name: id, kind, reward: 5, priceCost: 2, wearCost: 1, demandCost: 0, discharged: 2, chargeKw: 0, wear: 0.5, demandCharge: 0, ...over,
});
const withParts = (parts, over = {}) => ({
  reward: parts.reduce((x, p) => x + p.reward, 0),
  net: Math.round(parts.reduce((x, p) => x + p.reward - p.priceCost - p.wearCost - p.demandCost, 0) * 100) / 100,
  calc: {
    priceCost: 0, discharged: parts.reduce((x, p) => x + p.discharged, 0), chargeKw: 0, parts,
  },
  date: '2026-12-02',
  when: 'x',
  ...over,
});

test('#22: two batteries with another wear each: the recount with nothing changed is the saved net', () => {
  const s = withParts([part('a', 'battery'), part('b', 'battery', { wearCost: 3, wear: 1.5 })]);
  assert.strictEqual(s.net, 2);
  const same = recalc([s], { wear: 0.5, demandCharge: 0, wears: {}, demands: {} });
  assert.strictEqual(same.net, same.saved, 'the saved wear of each battery');
  // Only battery b gets a new wear: a keeps its own.
  assert.strictEqual(recalc([s], { wear: 0.5, wears: { b: 0.5 } }).net, 4);
  // The demand charge of a car is its own, and counted on its own power.
  const car = withParts([part('c', 'vehicle', { discharged: 0, wearCost: 0, chargeKw: 10, demandCost: 5, demandCharge: 0.5, priceCost: 1 })]);
  assert.strictEqual(car.net, -1);
  assert.strictEqual(recalc([car], { demands: { c: 0 } }).net, 4);
  assert.strictEqual(recalc([car], { demands: { c: 1 } }).net, -6);
});

test('#22: per kWh counts only a battery, not the car that shared the session', () => {
  const s = withParts([part('a', 'battery'), part('c', 'vehicle', { reward: 100, priceCost: 50, wearCost: 0, discharged: 0 })]);
  const r = recalc([s], { wears: { a: 0.5 } });
  assert.deepStrictEqual(r.perKwh, { reward: 2.5, breakEven: 1.5 });
  const b = breakdown([s], '2026-12-05');
  assert.deepStrictEqual(b.perKwh, { reward: 2.5, breakEven: 1.5 });
});

test('#22: the limit: what the discharges needed, how many sat close to it and how many were below', () => {
  const list = [
    withParts([part('a', 'battery', { reward: 6 })]), // got 3, needed 1.5
    withParts([part('a', 'battery', { reward: 3.2 })]), // got 1.6, needed 1.5: close
    withParts([part('a', 'battery', { reward: 2 })]), // got 1, needed 1.5: below
  ];
  const l = breakdown(list, '2026-12-05').limit;
  assert.deepStrictEqual([l.count, l.near, l.below, l.low, l.high], [3, 1, 1, 1.5, 1.5]);
  assert.strictEqual(breakdown([], '2026-12-05').limit, null);
});

test('#22: a month in the red: a striped end, and a line that says how much', () => {
  const f = pageFns();
  const red = { month: '2026-12', reward: 2, price: 2, wear: 2, demand: 0, net: -2, count: 1, wearShare: 100 };
  const bar = f.profitBar(red, L);
  assert.ok(bar.includes('seg-loss'));
  assert.ok(!f.profitBar({ ...red, net: 3 }, L).includes('seg-loss'));
  assert.ok(bar.includes('role="img"') && bar.includes('aria-label'), 'the bar has a text for a screen reader');
  const profit = breakdown([withParts([part('a', 'battery', { reward: 2 })])], '2026-12-05');
  const out = f.renderProfit({ profit }, L);
  assert.ok(out.includes('The costs were'));
  assert.ok(out.includes(L.profit_need_range));
});

test('#22: a session shows each device behind the fold, and whether a discharge was close to the limit', () => {
  const f = pageFns();
  const s = withParts([part('a', 'battery', { reward: 3.2, name: 'Garage <b>' }), part('c', 'vehicle', { discharged: 0, wearCost: 0 })]);
  const cell = f.netDetail(s, L);
  assert.ok(cell.includes('Garage &lt;b&gt;'), 'escaped');
  assert.ok(cell.includes(L.sess_near));
  assert.ok(cell.includes(L.sess_got) && cell.includes(L.sess_need), 'per kWh, got and needed');
});

test('tab: the list gives each session a hidden row, the button opens and closes it, and the zebra goes by session', () => {
  const f = pageFns();
  const home = { ...tabHome(), id: 'h-15' };
  vm.runInContext('SESSION_STATE["h-15"] = { view: "list", sort: "new" };', f);
  const out = f.renderSessions(home, L, '');
  assert.strictEqual((out.match(/<tbody>/g) || []).length, 3, 'a body for each session');
  assert.strictEqual((out.match(/<tr class="detail" id="s-h15-\d+" hidden>/g) || []).length, 2, 'only for those with parts');
  assert.ok(out.includes('colspan="3"'));
  // The button: a click opens the row and a second click closes it.
  const row = { hidden: true };
  const toggle = { dataset: { row: 's-h15-0' }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const el = (extra = {}) => ({
    attrs: {}, listeners: {}, hidden: false, innerHTML: '', dataset: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, fn) { this.listeners[t] = fn; }, ...extra,
  });
  const bar = el({ hidden: true, scrollLeft: 0, clientWidth: 200, offsetLeft: 16 });
  Object.defineProperty(bar, 'children', { get: () => [] });
  const root = el({ querySelectorAll: () => [] });
  f.document = { getElementById: (id) => (id === 's-h15-0' ? row : ({ tabs: bar, root, export: el({ hidden: true }) }[id])) };
  f.localStorage = { getItem: () => 'sessions', setItem() {} };
  f.setupTabs({ homes: [home], batteries: [] }, L);
  const click = () => root.listeners.click({ target: { closest: (sel) => (sel === '.net-toggle' ? toggle : null) } });
  click();
  assert.strictEqual(row.hidden, false);
  assert.strictEqual(toggle.attrs['aria-expanded'], 'true');
  click();
  assert.strictEqual(row.hidden, true);
  assert.strictEqual(toggle.attrs['aria-expanded'], 'false');
});

test('#22: the home offers a field for each device, and a recount asks for each battery by id', () => {
  const { getRecalc } = require('../lib/history');
  const { makeHomey } = require('./helpers/homey-stub');
  const homey = makeHomey();
  const mk = (id, kind, settings) => ({
    getData: () => ({ id, kind, homeId: 'h1' }), getName: () => id, getSetting: (k) => settings[k],
  });
  const devs = [mk('a', 'battery', { battery_wear: 0.5 }), mk('b', 'battery', { battery_wear: 1.5, demand_charge: 2 }), mk('c', 'vehicle', {})];
  const s = withParts([part('a', 'battery'), part('b', 'battery', { wearCost: 3, wear: 1.5 })]);
  const home = { getData: () => ({ id: 'h1' }), getHistory: () => [s] };
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => devs };
  const r = getRecalc({ homey, query: { homeId: 'h1' } });
  assert.deepStrictEqual(r.devices.map((d) => [d.id, d.wear, d.demandCharge]), [['a', 0.5, 0], ['b', 1.5, 2], ['c', 0, 0]]);
  assert.strictEqual(r.saved, 2);
  assert.strictEqual(r.net, 2, 'the settings are the wear the session was saved with');
  const q = getRecalc({ homey, query: { homeId: 'h1', wears: JSON.stringify({ b: 0.5 }), demands: '{"b":0}' } });
  assert.strictEqual(q.net, 4);
  assert.deepStrictEqual(q.devices.map((d) => d.wear), [0.5, 0.5, 0]);
  // Rubbish in the query is the settings, not a crash.
  assert.strictEqual(getRecalc({ homey, query: { homeId: 'h1', wears: '{broken', demands: '[1]' } }).net, 2);
  assert.strictEqual(getRecalc({ homey, query: { homeId: 'h1', wears: '{"a":-5,"b":"x"}' } }).net, 2);
});

test('review: a setting that changed since the session does not change a recount that asks for nothing', () => {
  const { getRecalc } = require('../lib/history');
  const { makeHomey } = require('./helpers/homey-stub');
  const homey = makeHomey();
  const battery = { getData: () => ({ id: 'a', kind: 'battery', homeId: 'h1' }), getName: () => 'a', getSetting: (k) => ({ battery_wear: 0.8, demand_charge: 3 }[k]) };
  const s = withParts([part('a', 'battery')]); // saved with wear 0.5: net 2
  homey.drivers.registry['grid-reward'] = { getDevices: () => [{ getData: () => ({ id: 'h1' }), getHistory: () => [s] }] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [battery] };
  const r = getRecalc({ homey, query: { homeId: 'h1' } });
  assert.strictEqual(r.net, r.saved, 'nothing asked: the saved net');
  assert.strictEqual(r.devices[0].wear, 0.8, 'the field shows the setting of today');
  assert.strictEqual(getRecalc({ homey, query: { homeId: 'h1', wears: '{"a":0.8}' } }).net, 1.4, 'asked: counted with it');
});

test('review: the recount is the saved net plus the change, also with rounded parts; damaged parts do not break it', () => {
  const s = withParts([part('a', 'battery', { discharged: 3.337, priceCost: 1.23456 })]);
  s.net = 1.77; // as the estimate saved it, not what the rounded parts add up to
  assert.strictEqual(recalc([s], {}).net, 1.77);
  assert.strictEqual(recalc([s], { wears: { a: 0.5 } }).net, 1.77, 'asking for the saved wear changes nothing');
  const damaged = withParts([part('a', 'battery')]);
  damaged.calc.parts.push(null);
  assert.doesNotThrow(() => recalc([damaged], {}));
  const f = pageFns();
  assert.doesNotThrow(() => f.netCell({ ...damaged, calc: { ...damaged.calc, parts: [null, part('a', 'battery')] } }, L));
  const noWear = withParts([part('a', 'battery')]);
  delete noWear.calc.parts[0].wearCost;
  assert.strictEqual(breakdown([noWear], '2026-12-05').perKwh.breakEven > 0, true, 'a part without wearCost falls back to the sums');
});

test('retry: a first answer that fails shows a button, and the button builds the fields', async () => {
  const f = pageFns();
  let calls = 0;
  const answers = [new Error('offline'), {
    wear: 0.5, demandCharge: 0, count: 0, total: 0, devices: [{ id: 'a', kind: 'battery', name: 'A', wear: 0.5, demandCharge: 0 }],
  }];
  vm.runInContext('HOMEY = { api(method, path, body, cb) { this.go(cb); } };', f);
  vm.runInContext('HOMEY.go = (cb) => cb(null);', f);
  f.HOMEY_TEST = (cb) => { const a = answers[Math.min(calls, 1)]; calls += 1; if (a instanceof Error) cb(a); else cb(null, a); };
  vm.runInContext('HOMEY.go = HOMEY_TEST;', f);
  const el = (extra = {}) => ({
    innerHTML: '', listeners: {}, dataset: {}, addEventListener(t, fn) { this.listeners[t] = fn; }, querySelector: () => null, querySelectorAll: () => [], ...extra,
  });
  const fields = el();
  const out = el();
  const stub = el({ addEventListener() {}, hidden: false });
  const block = el({
    dataset: { home: 'h1' },
    querySelector: (s) => ({ '.recalc-fields': fields, '.recalc-result': out }[s] || stub),
  });
  f.wireRecalc({ querySelectorAll: () => [block] }, L);
  await new Promise((r) => setImmediate(r));
  assert.ok(out.innerHTML.includes('recalc-retry'), 'the button is there');
  assert.strictEqual(fields.innerHTML, '');
  out.listeners.click({ target: { classList: { contains: (c) => c === 'recalc-retry' } } });
  await new Promise((r) => setImmediate(r));
  assert.ok(fields.innerHTML.includes('recalc-wear'), 'the fields are built after the retry');
  assert.ok(!out.innerHTML.includes('recalc-retry'));
});

test('narrow page: the profit table has one row for each figure and only two columns of numbers', () => {
  const f = pageFns();
  const profit = breakdown([sv(10, 3, 2, 0)], '2026-12-05');
  const out = f.renderProfit({ profit }, L);
  const head = /<table class="profit-table"><thead>([\s\S]*?)<\/thead>/.exec(out)[1];
  assert.strictEqual((head.match(/<th/g) || []).length, 3, 'a blank corner and two columns');
  assert.strictEqual((out.match(/<th scope="row">/g) || []).length, 6);
});

// --- The Sessions tab: the archive of the months, the three parts, the filter, the order, and the scroll ---

const { foldSessions } = require('../lib/breakdown');
const HomeStoreClass = require('../lib/HomeStore');
const { parseBackup } = require('../lib/backup');

test('tab: a session that leaves the history is folded into its month, and the months and "all" stay true', () => {
  const s = sv(10, 3, 2, 0, { endedAt: Date.UTC(2026, 8, 5), date: '2026-09-05' });
  const archive = foldSessions({}, [s, { reward: 3, net: 1, endedAt: Date.UTC(2026, 8, 6) }, { reward: 1 }], () => '2026-09');
  assert.deepStrictEqual(Object.keys(archive), ['2026-09']);
  assert.strictEqual(archive['2026-09'].withNet, 2, 'a session with no net is not counted');
  assert.strictEqual(archive['2026-09'].unknown, 1, 'one with no parts');
  // Together with the sessions that are still there.
  const live = [sv(8, 1, 2, 1, { date: '2026-12-02' })];
  const p = breakdown(live, '2026-12-05', archive);
  assert.deepStrictEqual(p.months.map((m) => m.month), ['2026-12', '2026-09']);
  assert.strictEqual(p.all.reward, 18);
  assert.strictEqual(p.archived, 2);
  assert.strictEqual(p.since, '2026-09');
  assert.strictEqual(p.withNet, 3);
  assert.strictEqual(p.profitableShare, 100);
  assert.ok(p.perKwh && p.perKwh.reward > 0, 'the discharges of the archive count too');
  // A month that is both in the archive and in the list adds up.
  const both = breakdown([sv(1, 0, 0, 0, { date: '2026-09-20' })], '2026-12-05', archive);
  assert.strictEqual(both.months.find((m) => m.month === '2026-09').reward, 11);
});

test('tab: the store folds the 101st session away, and a backup of the archive is checked', () => {
  const values = {};
  const settings = { get: (k) => (k in values ? values[k] : null), set: (k, v) => { values[k] = v; } };
  const store = new HomeStoreClass({ settings, homeId: 'h', monthOf: () => '2026-11' });
  for (let i = 0; i < 101; i += 1) {
    const ev = { startedAt: i, endedAt: i + 1, reward: 2, minutes: 1, reason: 'shortage' };
    store.addSession(ev);
    store.setSessionNet(ev, {
      net: 1, cost: 1, calc: { priceCost: 0.5, wearCost: 0.5, demandCost: 0, discharged: 1, chargeKw: 0 },
    });
  }
  assert.strictEqual(store.getHistory().length, 100);
  const a = store.getProfitArchive();
  assert.strictEqual(a['2026-11'].reward, 2, 'the first session, with its net');
  assert.strictEqual(a['2026-11'].withNet, 1);
  const make = (v) => JSON.stringify({ app: 'tibber-grid-rewards', version: 1, homes: { 'home-1': { profitmonths: v } } });
  assert.strictEqual(parseBackup(make(a)).ok, true);
  assert.strictEqual(parseBackup(make({ '2026-11': { ...a['2026-11'], reward: '2' } })).ok, false, 'text, not a number');
  assert.strictEqual(parseBackup(make({ '2026-1': a['2026-11'] })).ok, false, 'not a month');
  assert.strictEqual(parseBackup(make({ '2026-11': { ...a['2026-11'], count: -1 } })).ok, false);
  assert.strictEqual(parseBackup(make({ '2026-11': { ...a['2026-11'], net: -4 } })).ok, true, 'a month can be in the red');
});

const tabHome = (over = {}) => {
  const sessions = [
    { ...sv(10, 3, 2, 0), devices: ['Garage'], reasonText: 'Shortage', minutes: 30, reward: 10 },
    { ...sv(3.2, 1, 0.5, 0, { date: '2026-12-03' }), devices: ['Car'], reasonText: 'Excess <i>', minutes: 20 },
    { reward: 1, net: 0.5, date: '2026-12-01', when: 'old', minutes: 5, devices: ['Garage'], reasonText: '' },
  ];
  sessions[1].calc.parts = [part('a', 'battery', { reward: 1.7, priceCost: 1, wearCost: 0.5, discharged: 2 })]; // got 0.85 per kWh, needed 0.75
  return {
    id: 'h1', name: 'Villa', unit: 'kr', devices: ['Car', 'Garage'], days: [], sessions, profit: breakdown(sessions, '2026-12-05'), profitBy: {}, ...over,
  };
};

test('tab: three parts, the figures first when there are some, and the list when there are none', () => {
  const f = pageFns();
  const home = tabHome();
  const out = f.renderSessions(home, L, '');
  assert.strictEqual((out.match(/role="tab"/g) || []).length, 3);
  assert.ok(out.includes('class="profit"') && !out.includes('sort-select'), 'the overview, not the list');
  assert.ok(!out.includes('recalc-fields'), 'the recount is in its own part');
  // Sessions with a net but nothing to split: the list opens.
  const none = tabHome({ profit: breakdown([{ reward: 1, net: 0.5, date: '2026-12-01' }], '2026-12-05') });
  assert.ok(!f.renderSessions({ ...none, id: 'h2' }, L, '').includes('class="profit"'));
  // No net at all: no parts, only the list.
  const plain = f.renderSessions({ ...tabHome(), id: 'h3', sessions: [{ reward: 1, minutes: 5, when: 'x', date: '2026-12-01', devices: [], reasonText: '' }] }, L, '');
  assert.ok(!plain.includes('role="tab"'));
});

test('tab: the list has three columns, the length, the device and the reason under the time, a star for old sessions, and its own scroll', () => {
  const f = pageFns();
  const home = { ...tabHome(), id: 'h4' };
  vm.runInContext('SESSION_STATE["h4"] = { view: "list", sort: "new" };', f);
  const out = f.renderSessions(home, L, '');
  const head = /<thead>([\s\S]*?)<\/thead>/.exec(out)[1];
  assert.strictEqual((head.match(/<th/g) || []).length, 3);
  assert.ok(out.includes('class="scroll"'));
  assert.ok(out.includes('class="muted small">Garage · 30 min · Shortage</td>'), 'the text on a row of its own across the whole width');
  assert.ok(out.includes('Excess &lt;i&gt;'), 'escaped');
  assert.ok(out.includes(`* ${L.sess_no_parts}`), 'the star is explained');
});

test('tab: the order: best, worst and only those close to the limit', () => {
  const f = pageFns();
  const list = tabHome().sessions;
  const best = plainArray(f.sortedSessions(list, 'best')).map((x) => x.net);
  assert.deepStrictEqual(best, [5, 1.7, 0.5].map((v) => v), 'best net first');
  assert.deepStrictEqual(plainArray(f.sortedSessions(list, 'worst')).map((x) => x.net), [0.5, 1.7, 5]);
  assert.strictEqual(plainArray(f.sortedSessions(list, 'near')).length, 1, 'the one that got within a fifth of what it needed');
  assert.deepStrictEqual(plainArray(f.sortedSessions(list, 'new')).length, 3);
});
function plainArray(x) { return JSON.parse(JSON.stringify(x)); }

test('tab: a filter on a car or battery gives its own figures, and says that only saved sessions count', () => {
  const f = pageFns();
  const sessions = tabHome().sessions;
  const home = { ...tabHome(), id: 'h5', profitBy: { Garage: breakdown(sessions.filter((s) => s.devices.includes('Garage')), '2026-12-05') } };
  const all = f.renderProfit(home, L, '');
  const one = f.renderProfit(home, L, 'Garage');
  assert.ok(!all.includes(L.profit_filter_note) && one.includes(L.profit_filter_note));
  assert.notStrictEqual(all, one);
  assert.strictEqual(f.renderProfit(home, L, 'Nobody'), '', 'nothing for a device with no sessions');
});

test('tab: sessions that are in sums only are said, with how many and since when', () => {
  const f = pageFns();
  const archive = foldSessions({}, [sv(5, 1, 1, 0)], () => '2026-08');
  const home = { ...tabHome(), profit: breakdown(tabHome().sessions, '2026-12-05', archive) };
  const out = f.renderProfit(home, L, '');
  assert.ok(out.includes('1 older sessions (since 2026-08)'));
  assert.ok(out.includes('All sessions since 2026-08'));
});

test('tab: a click on a part opens it, the order is kept, and the focus goes to the same button', () => {
  const f = pageFns();
  const el = (extra = {}) => ({
    attrs: {}, listeners: {}, hidden: false, innerHTML: '', dataset: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, fn) { this.listeners[t] = fn; }, ...extra,
  });
  const bar = el({ hidden: true, scrollLeft: 0, clientWidth: 200, offsetLeft: 16 });
  Object.defineProperty(bar, 'children', { get: () => [] });
  const focused = [];
  let drawn = '';
  const root = el({ querySelectorAll: (sel) => (sel === '.subtab' ? ['overview', 'list', 'recalc'].map((v) => ({ dataset: { view: v, home: 'h1' }, focus() { focused.push(v); } })) : []) });
  Object.defineProperty(root, 'innerHTML', { get: () => drawn, set(v) { drawn = v; } });
  f.document = { getElementById: (id) => ({ tabs: bar, root, export: el({ hidden: true }) }[id]) };
  f.localStorage = { getItem: () => 'sessions', setItem() {} };
  const home = { ...tabHome(), id: 'h1' };
  f.setupTabs({ homes: [home], batteries: [] }, L);
  assert.ok(drawn.includes('class="profit"'));
  const button = { dataset: { home: 'h1', view: 'list' } };
  root.listeners.click({ target: { closest: (sel) => (sel === '.subtab' ? button : null) } });
  assert.ok(drawn.includes('class="scroll"') && !drawn.includes('class="profit"'), 'the list is open');
  assert.deepStrictEqual(focused, ['list']);
  root.listeners.change({ target: { classList: { contains: (c) => c === 'sort-select' }, dataset: { home: 'h1' }, value: 'best' } });
  assert.ok(drawn.includes('<option value="best" selected>'), 'the order stays after the page is drawn again');
  root.listeners.click({ target: { closest: () => null } }); // a click elsewhere does nothing
  assert.ok(drawn.includes('class="scroll"'));
});

test('review: a session whose net comes after it left the history is folded in with its net, and an archive that does not fit itself is refused', () => {
  const values = {};
  const settings = { get: (k) => (k in values ? values[k] : null), set: (k, v) => { values[k] = v; } };
  const store = new HomeStoreClass({ settings, homeId: 'h', monthOf: () => '2026-11' });
  const first = { startedAt: 1, endedAt: 2, reward: 4, minutes: 1, reason: 'shortage' };
  store.addSession(first); // no net yet
  for (let i = 10; i < 111; i += 1) store.addSession({ startedAt: i, endedAt: i + 1, reward: 1, minutes: 1, reason: 'shortage' });
  assert.deepStrictEqual(store.getProfitArchive(), {}, 'a session with no net is not counted');
  store.setSessionNet(first, { net: 3, cost: 1, calc: { priceCost: 0.5, wearCost: 0.5, demandCost: 0, discharged: 1, chargeKw: 0 } });
  assert.strictEqual(store.getProfitArchive()['2026-11'].reward, 4);
  assert.strictEqual(store.getHistory().length, 100);
  const make = (e, key = '2026-11') => JSON.stringify({ app: 'tibber-grid-rewards', version: 1, homes: { 'home-1': { profitmonths: { [key]: e } } } });
  const good = store.getProfitArchive()['2026-11'];
  assert.strictEqual(parseBackup(make(good)).ok, true);
  assert.strictEqual(parseBackup(make({ ...good, plus: 9 })).ok, false, 'more that gave a plus than sessions');
  assert.strictEqual(parseBackup(make({ ...good, count: 1.5 })).ok, false, 'a part of a session');
  assert.strictEqual(parseBackup(make({ ...good, bCount: 2, low: null })).ok, false, 'discharges with no limit');
  assert.strictEqual(parseBackup(make({ ...good, bBelow: 5, bCount: 1, low: 1, high: 1 })).ok, false);
  assert.strictEqual(parseBackup(make(good, '2026-13')).ok, false);
  assert.strictEqual(parseBackup(make(good, '0000-00')).ok, false);
});

test('review: the order keeps the focus on its own select', () => {
  const f = pageFns();
  const el = (extra = {}) => ({
    attrs: {}, listeners: {}, hidden: false, innerHTML: '', dataset: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, fn) { this.listeners[t] = fn; }, ...extra,
  });
  const bar = el({ hidden: true, scrollLeft: 0, clientWidth: 200, offsetLeft: 16 });
  Object.defineProperty(bar, 'children', { get: () => [] });
  const focused = [];
  const root = el({ querySelectorAll: (sel) => (sel === '.sort-select' ? [{ dataset: { home: 'h1' }, focus() { focused.push('sort'); } }] : []) });
  f.document = { getElementById: (id) => ({ tabs: bar, root, export: el({ hidden: true }) }[id]) };
  f.localStorage = { getItem: () => 'sessions', setItem() {} };
  f.setupTabs({ homes: [{ ...tabHome(), id: 'h1' }], batteries: [] }, L);
  root.listeners.change({ target: { classList: { contains: (c) => c === 'sort-select' }, dataset: { home: 'h1' }, value: 'worst' } });
  assert.deepStrictEqual(focused, ['sort']);
});

test('narrow page: the connection table wraps its headers and has its own scroll', () => {
  const f = pageFns();
  const out = f.renderConnection({ connection: [{ date: '2026-12-01', reconnects: 2, abnormal: 0, longestMin: 3, downMin: 5 }] }, L);
  assert.ok(out.includes('class="scroll"'));
  assert.strictEqual((out.match(/<th class="num wrap">/g) || []).length, 6, 'four columns, and the two for errors (#22)');
  assert.match(out, /<td class="num">–<\/td>\s*<td class="num">–<\/td>/, 'a day from before the errors were counted shows –');
  const counted = f.renderConnection({ connection: [{ date: '2026-12-01', reconnects: 0, abnormal: 0, longestMin: 0, downMin: 0, errors: 7, lasting: 3 }] }, L);
  assert.match(counted, /<td class="num">7<\/td>\s*<td class="num">3<\/td>/);
  assert.strictEqual(f.renderConnection({ connection: [] }, L), '');
});

test('months: two rows for each month, the sum of the app and sessions on their own row, wrapped headers and its own scroll', () => {
  const f = pageFns();
  const home = { months: [{ label: 'Nov 2026', tibber: { total: 10, battery: 6, vehicle: 4 }, app: { reward: 9, sessions: 3, minutes: 90, partial: true } }, { label: 'Oct 2026', tibber: null, app: null }] };
  const out = f.renderMonths(home, L);
  assert.ok(out.includes('class="scroll"'));
  assert.strictEqual(((/<thead>([\s\S]*?)<\/thead>/.exec(out)[1]).match(/<th/g) || []).length, 4, 'the month and the three sums of Tibber');
  assert.strictEqual((out.match(/<tbody>/g) || []).length, 2, 'a body for each month');
  assert.strictEqual((out.match(/class="sub"/g) || []).length, 2);
  const sub = /<tr class="sub">([\s\S]*?)<\/tr>/.exec(out)[1];
  assert.ok(sub.includes('The app') && sub.includes(L.sessions) && sub.includes('90 min') && sub.includes('*'), 'the figures of the app on their own row');
  assert.ok(!/<th[^>]*>[^<]*Sessions/.test(out), 'no column for them any more');
  assert.ok(out.includes('Nov 2026') && out.includes('Oct 2026'));
});

test('tidy: the fields of the recount are in groups, one row for each device, and the calculator is folded away', () => {
  const f = pageFns();
  const out = f.recalcFields([
    { id: 'a', kind: 'battery', name: 'Garage <b>', wear: 0.5, demandCharge: 0 },
    { id: 'c', kind: 'vehicle', name: 'Car', wear: 0, demandCharge: 2 },
  ], L);
  assert.strictEqual((out.match(/class="field-group"/g) || []).length, 2, 'wear and demand charge');
  assert.strictEqual((out.match(/class="recalc-wear"/g) || []).length, 1, 'a car has no wear');
  assert.strictEqual((out.match(/class="recalc-demand"/g) || []).length, 2);
  assert.ok(out.includes('Garage &lt;b&gt;') && !out.includes('Garage <b>'));
  assert.ok(out.includes(L.recalc_wear) && out.includes(L.recalc_demand), 'the unit is in the heading, not in each row');
  // A home with only a car: no group for the wear.
  assert.strictEqual((f.recalcFields([{ id: 'c', kind: 'vehicle', name: 'Car', wear: 0, demandCharge: 0 }], L).match(/field-group/g) || []).length, 1);
  assert.strictEqual(f.recalcFields([], L), '');
  const block = f.renderRecalc({ id: 'h1' }, L);
  assert.ok(block.includes('<details class="calc">') && block.includes('recalc-fields'));
});

test('tidy: the overview has the figures as tiles, the notes folded away, a header on the months, and no second total line', () => {
  const f = pageFns();
  const home = { ...tabHome(), id: 'h9' };
  const out = f.renderProfit(home, L, '');
  assert.ok(out.includes('class="tiles"') && (out.match(/class="tile"/g) || []).length >= 3);
  assert.ok(out.includes(`<details class="notes"><summary>${L.profit_about}</summary>`));
  assert.ok(out.indexOf(L.profit_certainty) > out.indexOf('class="notes"'), 'the notes are inside the fold');
  assert.ok(!out.includes('<ul>'));
  assert.ok(/<thead><tr><th>Month<\/th>/.test(out), 'the months have a header');
  const page = f.renderSessions(home, L, '');
  assert.ok(!page.includes(L.total), 'the totals are in the table, not in a second line');
  // The list still has its total line.
  vm.runInContext('SESSION_STATE["h9"] = { view: "list", sort: "new" };', f);
  assert.ok(f.renderSessions(home, L, '').includes(L.total));
  // Text from a session in a tile is escaped.
  const sneaky = { ...home, profit: breakdown([sv(5, 1, 1, 0, { when: '<img>' })], '2026-12-05') };
  assert.ok(!f.renderProfit(sneaky, L, '').includes('<img>'));
});

test('tables: every table is in a box of its own, once, and the box has a header row, stripes and a row that lights up', () => {
  const f = pageFns();
  assert.strictEqual(f.wrapTables('<p>a</p>'), '<p>a</p>');
  assert.strictEqual(f.wrapTables('<table><tr></tr></table>'), '<div class="scroll"><table><tr></tr></table></div>');
  const once = f.wrapTables('<div class="scroll"><table>x</table></div><table>y</table>');
  assert.strictEqual((once.match(/class="scroll"/g) || []).length, 2, 'one box for each, not two for the first');
  assert.strictEqual(f.wrapTables(once), once, 'wrapping again changes nothing');
  // Whole tabs: no table is left outside a box.
  const home = { ...tabHome(), id: 'h11', connection: [{ date: '2026-12-01', reconnects: 1, abnormal: 0, longestMin: 1, downMin: 1 }] };
  for (const id of ['sessions', 'days', 'connection']) {
    const html = f.renderTab(id, { homes: [home] }, L, {});
    assert.strictEqual((html.match(/<table/g) || []).length, (html.match(/<div class="scroll"><table/g) || []).length, id);
  }
  const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8'))[1];
  for (const part of ['.scroll thead th', '.scroll tbody tr:nth-child(even)', '.scroll tbody tr:hover']) assert.ok(css.includes(part), part);
});

test('overview: the month table has three columns, with the reward and the wear under the month, and neither table is stretched', () => {
  const f = pageFns();
  const out = f.renderProfit({ ...tabHome(), id: 'h12' }, L, '');
  const months = /<thead><tr><th>Month<\/th>([\s\S]*?)<\/thead>/.exec(out)[1];
  assert.strictEqual(((`<th>Month</th>${months}`).match(/<th/g) || []).length, 3);
  assert.ok(out.includes(`${L.p_reward} `) && out.includes(`${L.p_wear} −`));
  const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8'))[1];
  assert.match(css, /\.profit \.scroll \{ max-width: 38em; \}/);
});

test('reasons: three columns, the shares and the minutes under the figures, and the reason may wrap', () => {
  const f = pageFns();
  const home = { reasons: [{ label: 'December 2026', rows: [{ text: 'Shortage <b>', sessions: 4, sessionShare: 50, reward: 12.5, rewardShare: 60, minutes: 340 }] }] };
  const out = f.renderReasons(home, L);
  assert.strictEqual(((/<thead>([\s\S]*?)<\/thead>/.exec(out)[1]).match(/<th/g) || []).length, 3);
  assert.ok(out.includes('50 % · 340 min') && out.includes('60 %'));
  assert.ok(out.includes('Shortage &lt;b&gt;') && !out.includes('Shortage <b>'));
  assert.strictEqual(f.renderReasons({}, L), '');
});

test('narrow page: the headings of the profit table break and the cells are tight', () => {
  const f = pageFns();
  const out = f.renderProfit({ ...tabHome(), id: 'h13' }, L, '');
  const head = /<table class="profit-table"><thead>([\s\S]*?)<\/thead>/.exec(out)[1];
  assert.strictEqual((head.match(/<th class="num wrap">/g) || []).length, 2, 'both number headings may break');
  const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8'))[1];
  assert.match(css, /\.scroll \.profit-table th, \.scroll \.profit-table td \{ padding: 8px 6px; \}/);
});

test('narrow page: the net cell may break, and the fold has no fixed minimum width', () => {
  const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8'))[1];
  assert.match(css, /td\.net \{ white-space: normal; \}/);
  assert.doesNotMatch(css, /details\.chain \{[^}]*min-width/);
  const f = pageFns();
  const out = f.renderSessionList({ ...tabHome(), id: 'h14' }, L, '', f.filtered({ ...tabHome(), id: 'h14' }, ''), 'new');
  assert.ok(out.includes('class="num net"'));
  assert.ok(!out.includes(`<th class="num">${L.duration}`), 'no column for the length');
});

test('tab: a damaged part does not break the row that opens', () => {
  const f = pageFns();
  const s = withParts([part('a', 'battery')]);
  s.calc.parts = [null, 7, part('a', 'battery')];
  assert.doesNotThrow(() => f.netDetail(s, L));
  s.calc.parts = 'broken';
  assert.ok(f.netDetail(s, L).includes('chain-list'), 'the totals stay');
});

test('looks: the button for the net is a rounded pill with a drawn arrow that turns, and no text arrow', () => {
  const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8'))[1];
  assert.match(css, /\.net-toggle \{[^}]*border-radius: 999px/);
  assert.match(css, /\.net-toggle::after \{[^}]*border-right: 2px solid currentColor/);
  assert.match(css, /\.net-toggle\[aria-expanded="true"\]::after \{[^}]*rotate\(45deg\)/);
  assert.doesNotMatch(css, /content: "[▸▾]/, 'no arrow letters, they look different in every font');
  assert.match(css, /\.net-toggle:focus-visible/);
});

test('looks: the button for the net does not break its figure, and the buttons follow the theme over Homey\'s own style', () => {
  const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8'))[1];
  assert.match(css, /\.net-toggle \{[^}]*white-space: nowrap/);
  assert.match(css, /:root\[data-theme\] body \.net-toggle, :root\[data-theme\] body \.subtab \{[^}]*background: var\(--control\)/);
  assert.match(css, /:root\[data-theme\] body \.subtab\[aria-selected="true"\] \{[^}]*border-color: var\(--accent\)/);
});

test('looks: the buttons and the tabs take the colours of the theme with !important, so that Homey\'s own button colours do not win', () => {
  const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8'))[1];
  assert.match(css, /body \.net-toggle, :root\[data-theme\] body \.subtab \{[^}]*background: var\(--control\) !important; color: var\(--text\) !important/);
  assert.match(css, /body \.subtab\[aria-selected="true"\] \{[^}]*border-color: var\(--accent\) !important/);
  assert.match(css, /body \.tab \{ background: transparent !important; color: var\(--text\) !important; \}/);
});

test('looks: a session without devices has no empty line, and the text has a row of its own', () => {
  const f = pageFns();
  const home = { ...tabHome(), id: 'h16', sessions: [{ reward: 1, net: 0.5, minutes: 5, when: 'x', date: '2026-12-01', devices: [], reasonText: 'Excess' }] };
  vm.runInContext('SESSION_STATE["h16"] = { view: "list", sort: "new" };', f);
  const out = f.renderSessions(home, L, '');
  assert.ok(!out.includes('class="muted small"> · ') && !out.includes('class="muted small"></td>'));
  assert.ok(out.includes('5 min · Excess'));
  const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8'))[1];
  assert.ok(css.includes('.scroll table.sessions tbody { border-bottom: 1px solid var(--border); }'));
  assert.ok(css.includes('.scroll table.sessions tr.info td { padding-top: 0; }'));
  assert.match(css, /\.small \{[^}]*line-height: 1\.5/);
});

test('#12: a car part says how much energy it had and where the figure came from', () => {
  const f = pageFns();
  const row = (p) => f.netDetail(withParts([part('c', 'vehicle', { discharged: 0, wearCost: 0, ...p })]), L);
  const measured = row({ charged: 12.34, energyMeasured: true });
  assert.ok(measured.includes(L.sess_energy) && /12[.,]3 kWh/.test(measured) && measured.includes(L.sess_energy_measured.split('{kwh}')[1]), 'measured');
  const guessed = row({ charged: 23 });
  assert.ok(guessed.includes(L.sess_energy_est.split('{kwh}')[1]), 'estimated says so');
  assert.ok(!guessed.includes(L.sess_energy_measured.split('{kwh}')[1]));
  const zero = row({ charged: 0, energyMeasured: true });
  assert.ok(zero.includes(L.sess_energy_zero), 'a meter that saw nothing: the car did not charge');
  assert.ok(!row({}).includes(L.sess_energy), 'an older session has no energy row');
  assert.ok(!f.netDetail(withParts([part('a', 'battery', { charged: 5 })]), L).includes(L.sess_energy), 'a battery shows no car energy');
});

test('#12: every language has the four texts for the car energy, with {kwh} where the figure goes', () => {
  for (const lang of ['en', 'sv', 'no', 'da', 'de', 'nl']) {
    const h = require(`../locales/${lang}.json`).history;
    for (const k of ['sess_energy', 'sess_energy_measured', 'sess_energy_est', 'sess_energy_zero']) assert.ok(typeof h[k] === 'string' && h[k].length, `${lang} ${k}`);
    assert.ok(h.sess_energy_measured.includes('{kwh}') && h.sess_energy_est.includes('{kwh}'), lang);
  }
});

test('#17: the Battery tab shows the observing stage per day, and nothing when it is off', () => {
  const f = pageFns();
  const pause = {
    paused: false, reference: 0.56, sessions: 10,
    days: [{ date: '2026-12-07', hours: 0, high: 0.3, ref: 0.56 }, { date: '2026-12-06', hours: 1.6, high: 1.42, ref: null }],
  };
  const out = f.renderPause({ unit: 'kr', pause }, L);
  assert.ok(out.includes(L.pause_title) && out.includes(L.pause_note.slice(0, 20)));
  assert.ok(out.includes(L.pause_now_running), 'what it would do now');
  assert.ok(out.includes(L.pause_ref_now.split('{ref}')[0]), 'the reference now');
  assert.ok(out.includes('12-06') && /1[.,]6/.test(out), 'the hours of a day');
  assert.strictEqual((out.match(/class="bar"/g) || []).length, 1, 'a bar only for a day with hours');
  assert.ok(out.includes('–'), 'a day without a reference shows a dash');
  assert.ok(f.renderPause({ unit: 'kr', pause: { ...pause, reference: null, sessions: 3 } }, L).includes(L.pause_no_ref.split('{n}')[0]));
  assert.strictEqual(f.renderPause({ unit: 'kr', pause: null }, L), '');
  assert.strictEqual(f.renderPause({ unit: 'kr' }, L), '');
});

test('#17: every language has the texts for the pause table, with their placeholders', () => {
  for (const lang of ['en', 'sv', 'no', 'da', 'de', 'nl']) {
    const h = require(`../locales/${lang}.json`).history;
    for (const k of ['pause_title', 'pause_note', 'pause_hours', 'pause_high', 'pause_ref', 'pause_now_paused', 'pause_now_running', 'pause_ref_now', 'pause_no_ref']) assert.ok(typeof h[k] === 'string' && h[k].length, `${lang} ${k}`);
    assert.ok(h.pause_ref_now.includes('{ref}') && h.pause_ref_now.includes('{n}') && h.pause_no_ref.includes('{n}'), lang);
  }
});
