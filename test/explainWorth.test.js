'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { explainSession } = require('../lib/explain');
const { worthOf } = require('../lib/worth');
const { breakdown } = require('../lib/breakdown');

const session = (over = {}) => ({
  reward: 10, net: -2, minutes: 40,
  calc: {
    priceCost: 2, wearCost: 9, demandCost: 0, lossCost: 1,
  },
  ...over,
});

test('explain: a session that went well has no reasons', () => {
  assert.strictEqual(explainSession(session({ net: 6 })), null);
});

test('explain: no net, no explanation', () => {
  assert.strictEqual(explainSession({ reward: 5, minutes: 30 }), null);
  assert.strictEqual(explainSession(null), null);
});

test('explain: the wear took most of the cost', () => {
  const r = explainSession(session());
  assert.strictEqual(r.negative, true);
  assert.deepStrictEqual(r.reasons, [{ code: 'wear', pct: 75 }]); // 9 of 12; price 17 % is under a third
});

test('explain: a second part of a third or more is named too', () => {
  const r = explainSession(session({ net: 0, calc: { priceCost: 5, wearCost: 5, demandCost: 0, lossCost: 0 } }));
  assert.deepStrictEqual(r.reasons.map((x) => x.code), ['price', 'wear']);
});

test('explain: a net above zero but under a quarter of the reward is weak, not negative', () => {
  const r = explainSession(session({ net: 1, calc: { priceCost: 9, wearCost: 0, demandCost: 0, lossCost: 0 } }));
  assert.strictEqual(r.negative, false);
  assert.strictEqual(r.reasons[0].code, 'price');
});

test('explain: a short session says so', () => {
  const r = explainSession(session({ minutes: 4 }));
  assert.deepStrictEqual(r.reasons[r.reasons.length - 1], { code: 'short', minutes: 4 });
});

test('explain: a session without saved parts says the reason is unknown', () => {
  const r = explainSession({ reward: 3, net: -1, minutes: 30 });
  assert.deepStrictEqual(r.reasons, [{ code: 'unknown' }]);
});

test('explain: an old session with no wear part gets the wear from what is left', () => {
  const r = explainSession({
    reward: 10, net: -4, minutes: 30, calc: { priceCost: 2 },
  });
  assert.deepStrictEqual(r.reasons, [{ code: 'wear', pct: 86 }]); // wear = 10 − 2 + 4 = 12; cost = 14; 12 of 14 is 86 %
});

test('worth: nothing to compare without split sessions', () => {
  assert.strictEqual(worthOf(null), null);
  assert.strictEqual(worthOf(breakdown([], '2026-12-05')), null);
});

test('worth: better when the net is above zero, with the cover and the bad months', () => {
  const sessions = [
    { reward: 10, net: 6, date: '2026-12-02', calc: { priceCost: 2, wearCost: 2, demandCost: 0 } },
    { reward: 4, net: -2, date: '2026-11-10', calc: { priceCost: 3, wearCost: 3, demandCost: 0 } },
  ];
  const w = worthOf(breakdown(sessions, '2026-12-05'));
  assert.strictEqual(w.verdict, 'better');
  assert.strictEqual(w.all.net, 4);
  assert.strictEqual(w.all.cost, 10);
  assert.strictEqual(w.all.cover, 1.4);
  assert.strictEqual(w.months, 2);
  assert.strictEqual(w.badMonths, 1);
  assert.strictEqual(w.month.net, 6);
});

test('worth: with 24 months listed, the count of months below zero is not given (older months are only in the total)', () => {
  const months = Array.from({ length: 24 }, (_, i) => ({
    month: `2025-${String(i + 1).padStart(2, '0')}`, count: 1, net: i === 0 ? -1 : 1,
  }));
  const all = {
    reward: 30, price: 5, wear: 5, demand: 0, loss: 0, net: 20, count: 30,
  };
  const w = worthOf({ month: all, all, months });
  assert.strictEqual(w.months, 0);
  assert.strictEqual(w.badMonths, 0);
  assert.strictEqual(w.verdict, 'better');
});

test('worth: worse when the costs are larger than the reward', () => {
  const sessions = [{ reward: 2, net: -3, date: '2026-12-02', calc: { priceCost: 2, wearCost: 3, demandCost: 0 } }];
  assert.strictEqual(worthOf(breakdown(sessions, '2026-12-05')).verdict, 'worse');
});
