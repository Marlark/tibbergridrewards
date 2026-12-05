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

test('#22: a session shows its net as an estimate with the cost behind a fold', () => {
  const f = pageFns();
  const withParts = f.netCell(sv(10, 3, 2, 1), L);
  assert.ok(withParts.includes('<details'));
  assert.ok(withParts.includes(L.approx));
  for (const label of [L.p_reward, L.p_price, L.p_wear, L.p_demand]) assert.ok(withParts.includes(label), label);
  const noDemand = f.netCell(sv(10, 3, 2, 0), L);
  assert.ok(!noDemand.includes(`${L.p_demand}:`), 'no demand charge, no line');
  const old = f.netCell({ reward: 5, net: 3 }, L);
  assert.ok(!old.includes('<details') && old.includes(L.approx));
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
  const bar = f.profitBar(red);
  assert.ok(bar.includes('seg-loss'));
  assert.ok(!f.profitBar({ ...red, net: 3 }).includes('seg-loss'));
  const profit = breakdown([withParts([part('a', 'battery', { reward: 2 })])], '2026-12-05');
  const out = f.renderProfit({ profit }, L);
  assert.ok(out.includes('The costs were'));
  assert.ok(out.includes(L.profit_need_range));
});

test('#22: a session shows each device behind the fold, and whether a discharge was close to the limit', () => {
  const f = pageFns();
  const s = withParts([part('a', 'battery', { reward: 3.2, name: 'Garage <b>' }), part('c', 'vehicle', { discharged: 0, wearCost: 0 })]);
  const cell = f.netCell(s, L);
  assert.ok(cell.includes('Garage &lt;b&gt;'), 'escaped');
  assert.ok(cell.includes(L.sess_near));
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
