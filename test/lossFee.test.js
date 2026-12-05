'use strict';

// The grid fee and the battery's loss: both are new costs that are kept as their own line.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const {
  estimate, estimateByDay, breakEven, breakEvenCurve,
} = require('../lib/profit');
const { recalc } = require('../lib/recalc');
const { breakdown, foldSessions, archiveOk } = require('../lib/breakdown');

const H = 3600 * 1000;
const DAY = Date.parse('2026-11-23T23:00:00Z');
const at = (h) => DAY + h * H;
const iso = (h) => new Date(at(h)).toISOString();
const PRICES = Array.from({ length: 24 }, (_, h) => ({ startsAt: iso(h), energy: h / 10, total: h / 10 + 1 }));
const quarters = (fromH, toH, w, field) => {
  const out = [];
  for (let t = at(fromH); t < at(toH); t += H / 4) out.push({ time: new Date(t).toISOString(), charged: 0, discharged: 0, [field]: w / 4 });
  return out;
};
const base = {
  prices: PRICES, dayStart: DAY, dayEnd: DAY + 24 * H, wear: 0.5,
};
const charge = {
  ...base, kind: 'battery', reason: 'excess', reward: 1.5, startedAt: at(10), endedAt: at(11), actual: quarters(10, 11, 2000, 'charged'),
};

test('loss: the energy lost in the battery was bought, with the grid fee, and is its own cost', () => {
  const none = estimate(charge);
  assert.strictEqual(none.lossCost, 0);
  // 2 kWh charged at 1.0 + 0.52 fee, 10 % lost: 2 × 0.1 × 1.52 = 0.304.
  const r = estimate({ ...charge, loss: 0.1, gridFee: 0.52 });
  assert.strictEqual(r.lossCost, 0.304);
  assert.strictEqual(r.priceCost, none.priceCost, 'the price part is left as it was');
  assert.strictEqual(Math.round((none.net - r.net) * 1000) / 1000, 0.3);
  // Without a fee only the price counts.
  assert.strictEqual(estimate({ ...charge, loss: 0.1 }).lossCost, 0.2);
  // A discharge buys nothing: no loss is counted on it.
  const out = estimate({
    ...base, kind: 'battery', reason: 'shortage', reward: 5, startedAt: at(17), endedAt: at(18), actual: quarters(17, 18, 4000, 'discharged'), loss: 0.1, gridFee: 0.5,
  });
  assert.strictEqual(out.lossCost, 0);
});

test('loss: never below 0 at a negative price, and a car has none', () => {
  const neg = PRICES.map((p, h) => (h === 10 ? { ...p, energy: -0.5, total: 0.5 } : p));
  const r = estimate({ ...charge, prices: neg, loss: 0.1 });
  assert.ok(r.lossCost >= 0);
  const archive = foldSessions({}, [{
    reward: 1, net: 1, date: '2026-12-01', calc: { priceCost: 0, wearCost: 0, demandCost: 0, lossCost: r.lossCost, discharged: 0, chargeKw: 0 },
  }], () => '2026-12');
  assert.ok(archiveOk(archive));
});

test('loss: a session across midnight adds the loss of every part', () => {
  const prices = [...PRICES, ...PRICES.map((p) => ({ ...p, startsAt: new Date(Date.parse(p.startsAt) + 24 * H).toISOString() }))];
  const dayOf = (ms) => DAY + Math.floor((ms - DAY) / (24 * H)) * 24 * H; // the start of the day (a day is 24 hours here)
  const r = estimateByDay({
    kind: 'battery', reason: 'excess', reward: 4, startedAt: at(22), endedAt: at(26), prices, wear: 0.5, loss: 0.1, gridFee: 0.5,
    actual: quarters(22, 26, 2000, 'charged'),
  }, dayOf);
  assert.ok(!r.missing, r.missing);
  // 8 kWh in all; the loss is 10 % of each kWh at its own hour's price plus 0.5.
  assert.ok(r.lossCost > 0);
  assert.strictEqual(r.net, Math.round((4 - (r.priceCost + r.wearCost + r.demandCost + r.lossCost)) * 100) / 100);
});

test('loss: the break-even grows with the loss and the fee', () => {
  const input = {
    prices: PRICES, dayEnd: DAY + 24 * H, wear: 0.5, now: at(10) + 5 * 60 * 1000, hours: 1,
  };
  assert.strictEqual(breakEven(input), 1.8);
  // For each kWh out, 0.1 ÷ 0.9 kWh was lost, at 1.0 + 0.5: 0.1667 more.
  assert.strictEqual(breakEven({ ...input, loss: 0.1, gridFee: 0.5 }), 1.97);
  assert.strictEqual(breakEven({ ...input, loss: 0.1 }), 1.91);
  assert.strictEqual(breakEven({ ...input, gridFee: 0.5 }), 1.8, 'a fee without a loss changes nothing');
  const curve = breakEvenCurve({
    prices: PRICES, now: at(10), dayEnd: DAY + 24 * H, wear: 0.5, hours: 1, loss: 0.1, gridFee: 0.5,
  });
  const plain = breakEvenCurve({
    prices: PRICES, now: at(10), dayEnd: DAY + 24 * H, wear: 0.5, hours: 1,
  });
  assert.ok(curve.length > 0 && curve.length === plain.length);
  assert.ok(curve.every((c, i) => c.value >= plain[i].value));
});

const saved = (reward, priceCost, wearCost, lossCost, discharged) => ({
  reward,
  net: Math.round((reward - priceCost - wearCost - lossCost) * 100) / 100,
  date: '2026-12-01',
  calc: {
    priceCost, wearCost, demandCost: 0, lossCost, discharged, chargeKw: 0,
    parts: [{
      id: 'b1', name: 'Battery', kind: 'battery', reward, priceCost, wearCost, demandCost: 0, lossCost, discharged, chargeKw: 0, wear: 0.5, demandCharge: 0,
    }],
  },
});

test('loss: the breakdown has its own line, and the lines add up to the reward minus the net', () => {
  const b = breakdown([saved(10, 2, 2, 1, 4), saved(5, 1, 1, 0.5, 2)], '2026-12-05');
  assert.strictEqual(b.all.loss, 1.5);
  assert.strictEqual(b.month.loss, 1.5);
  const a = b.all;
  assert.strictEqual(Math.round((a.reward - a.price - a.wear - a.demand - a.loss - a.net) * 100) / 100, 0);
  // A session from before the loss was counted has none.
  const old = saved(5, 1, 1, 0, 2);
  delete old.calc.lossCost;
  assert.strictEqual(breakdown([old], '2026-12-05').all.loss, 0);
  // What a battery needed per kWh includes the loss.
  assert.strictEqual(b.perKwh.breakEven, Math.round(((2 + 2 + 1 + 1 + 1 + 0.5) / 6) * 100) / 100);
});

test('loss: it is kept in the archive and the archive stays valid', () => {
  const archive = foldSessions({}, [saved(10, 2, 2, 1, 4)], () => '2026-10');
  assert.strictEqual(archive['2026-10'].loss, 1);
  assert.ok(archiveOk(archive));
  assert.strictEqual(breakdown([], '2026-12-05', archive).all.loss, 1);
});

test('loss: counting again with another wear keeps the loss and changes only the wear', () => {
  const list = [saved(10, 2, 2, 1, 4)];
  const same = recalc(list, {});
  assert.strictEqual(same.net, same.saved, 'nothing changed: the saved net');
  const other = recalc(list, { wears: { b1: 1 } });
  assert.strictEqual(other.net, Math.round((list[0].net - 2) * 100) / 100, 'wear +0.5 per kWh over 4 kWh');
  assert.strictEqual(other.perKwh.breakEven, Math.round(((2 + 1 + 4) / 4) * 100) / 100, 'price + loss + new wear');
});
