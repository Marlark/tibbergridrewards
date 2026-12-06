'use strict';

// Why a session has no net (#9): the code from lib/profit.js, kept on the session, said by lib/explain.js

const test = require('node:test');
const assert = require('node:assert');
const HomeStore = require('../lib/HomeStore');
const { estimate, estimateByDay, batteryEnergy } = require('../lib/profit');
const { explainSession } = require('../lib/explain');

const H = 3600 * 1000;
const T0 = Date.parse('2026-12-05T10:00:00Z');
const prices = (hours = 24) => Array.from({ length: hours }, (_, h) => ({
  startsAt: new Date(Date.parse('2026-12-05T00:00:00Z') + h * H).toISOString(), energy: 1 + h / 10,
}));
const dayOf = (ms) => Math.floor(ms / (24 * H)) * 24 * H;

test('no prices: the code is "prices"', () => {
  const r = estimate({
    kind: 'vehicle', reason: 'excess', reward: 5, startedAt: T0, endedAt: T0 + H, prices: [], dayStart: dayOf(T0), dayEnd: dayOf(T0) + 24 * H,
  });
  assert.strictEqual(r.code, 'prices');
});

test('the battery\'s energy missing, not fetched or not final: the code is "energy"', () => {
  assert.strictEqual(batteryEnergy([], T0, T0 + H, (wh) => wh / 1000).code, 'energy');
  const q = (t) => ({ time: new Date(t).toISOString(), charged: 0, discharged: 100 });
  const known = [0, 1, 2, 3].map((i) => q(Math.floor(T0 / 900000) * 900000 + i * 900000));
  assert.strictEqual(batteryEnergy(known, T0, T0 + H, (wh) => wh / 1000, T0 + 1000).code, 'energy', 'not fetched since the quarter was complete');
  assert.strictEqual(batteryEnergy(known.slice(1), T0, T0 + H, (wh) => wh / 1000).code, 'energy', 'a quarter is missing');
});

test('a session across midnight keeps the code of the part that failed', () => {
  const start = Date.parse('2026-12-05T22:30:00Z');
  const r = estimateByDay({
    kind: 'battery', reward: 5, startedAt: start, endedAt: start + 2 * H, prices: prices(24), actual: [], energyPerQuarter: (wh) => wh / 1000,
  }, dayOf);
  assert.ok(r.missing);
  assert.ok(['energy', 'prices'].includes(r.code), r.code);
});

const store = () => {
  const values = {};
  const s = new HomeStore({
    settings: { get: (k) => (k in values ? values[k] : null), set: (k, v) => { values[k] = v; } },
    homeId: 'h1',
    monthOf: () => '2026-12',
  });
  s.init();
  return s;
};
const ev = { startedAt: T0, endedAt: T0 + H, reward: 3, minutes: 60, reason: 'shortage' };

test('the code is kept on the session in the history', () => {
  const s = store();
  s.addSession(ev);
  s.setSessionNetMissing(ev, 'energy');
  assert.strictEqual(s.getHistory()[0].netMissing, 'energy');
});

test('a code that is not one of the four, or a session that is not there, writes nothing', () => {
  const s = store();
  s.addSession(ev);
  s.setSessionNetMissing(ev, 'because');
  s.setSessionNetMissing({ ...ev, endedAt: ev.endedAt + 1 }, 'prices');
  assert.strictEqual(s.getHistory()[0].netMissing, undefined);
});

test('a net that is there is never replaced by a code', () => {
  const s = store();
  s.addSession(ev);
  s.setSessionNet(ev, { net: 1.5, cost: 1.5, calc: { priceCost: 1.5 } });
  s.setSessionNetMissing(ev, 'prices');
  const [x] = s.getHistory();
  assert.strictEqual(x.net, 1.5);
  assert.strictEqual(x.netMissing, undefined);
});

test('explain: a session with no net says why, in codes that the page turns into text', () => {
  for (const code of ['prices', 'energy', 'device', 'error']) {
    const r = explainSession({ reward: 3, minutes: 60, netMissing: code });
    assert.deepStrictEqual(r, { weak: false, missing: true, negative: false, reasons: [{ code: `no_${code}` }] });
  }
});

test('explain: no net and no saved reason (an older session), or a code nobody knows, says nothing', () => {
  assert.strictEqual(explainSession({ reward: 3, minutes: 60 }), null);
  assert.strictEqual(explainSession({ reward: 3, minutes: 60, netMissing: '<b>x</b>' }), null);
});

test('explain: a session that has a net is explained as before, whatever netMissing says', () => {
  const r = explainSession({
    reward: 10, net: -2, minutes: 40, netMissing: 'prices', calc: { priceCost: 2, wearCost: 9, demandCost: 0, lossCost: 1 },
  });
  assert.strictEqual(r.missing, undefined);
  assert.strictEqual(r.reasons[0].code, 'wear');
});
