'use strict';

/**
 * Where the reward of the saved sessions went (#22): the price difference, the battery's wear and the
 * demand charge, and what was left (the net). Only sessions that saved the parts of their cost (`calc`)
 * can be split; the others are counted, but left out of the split.
 */

const { deviceParts, perKwhOf } = require('./recalc');

const round2 = (n) => Math.round(n * 100) / 100;
/** A discharge within this share of what it needed counts as close to the limit (#22). */
const NEAR = 0.2;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** The split of one session, or null when it did not save its parts. wear and demand: what was saved with it. */
function partsOf(s) {
  if (!s || !finite(s.reward) || !finite(s.net) || !s.calc || !finite(s.calc.priceCost)) return null;
  const demand = finite(s.calc.demandCost) ? s.calc.demandCost : 0;
  // A session from before the wear was kept apart: the wear is what is left of the cost (the demand charge was part of it).
  const wear = finite(s.calc.wearCost) ? s.calc.wearCost : Math.max(0, s.reward - s.calc.priceCost - demand - s.net);
  return {
    reward: s.reward, price: s.calc.priceCost, wear, demand, net: s.net,
  };
}

const add = (sum, p) => {
  sum.reward += p.reward;
  sum.price += p.price;
  sum.wear += p.wear;
  sum.demand += p.demand;
  sum.net += p.net;
  sum.count += 1;
  return sum;
};

const empty = () => ({
  reward: 0, price: 0, wear: 0, demand: 0, net: 0, count: 0,
});

function finish(sum) {
  return {
    reward: round2(sum.reward),
    price: round2(sum.price),
    wear: round2(sum.wear),
    demand: round2(sum.demand),
    net: round2(sum.net),
    count: sum.count,
    // How much of the reward the wear took, in whole percent (null when there is no reward).
    wearShare: sum.reward > 0 ? Math.round((sum.wear / sum.reward) * 100) : null,
  };
}

/**
 * sessions: [{ reward, net, calc, date: 'YYYY-MM-DD' (local), when }]; today: 'YYYY-MM-DD'.
 * Returns { month, all, months, unknown, withNet, profitableShare, best, worst, perKwh } where
 *   month/all: the split of this month and of all sessions that can be split,
 *   months: the split for each month, newest first (at most 24),
 *   unknown: sessions with a net but no saved parts,
 *   profitableShare: whole percent of the sessions with a net that gave a plus (null with none),
 *   best/worst: { when, net } of the best and the worst session,
 *   perKwh: { reward, breakEven } per kWh discharged over the sessions that can be split (null with none).
 */
function breakdown(sessions, today) {
  const list = sessions || [];
  const withNet = list.filter((s) => s && finite(s.net));
  const all = empty();
  const byMonth = new Map();
  let unknown = 0;
  let discharged = 0;
  let rewardOfDischarging = 0;
  let costOfDischarging = 0;
  let near = 0; // discharges that got within 20 % of what they needed, or less
  let below = 0; // discharges that got less than they needed
  let lowest = null;
  let highest = null;
  let measured = 0;
  for (const s of withNet) {
    const p = partsOf(s);
    if (!p) {
      unknown += 1;
      continue;
    }
    add(all, p);
    const key = String(s.date || '').slice(0, 7);
    if (key) add(byMonth.get(key) || byMonth.set(key, empty()).get(key), p);
    // Per kWh only for a battery's own part: a car's share of the reward is not mixed in.
    const parts = deviceParts(s);
    const batteries = parts.length ? parts.filter((x) => x.kind === 'battery' && x.discharged > 0) : [];
    if (parts.length) {
      for (const b of batteries) {
        discharged += b.discharged;
        rewardOfDischarging += b.reward;
        costOfDischarging += b.priceCost + b.wearCost;
        const k = perKwhOf(b, finite(b.wear) ? b.wear : 0);
        const need = k.need;
        measured += 1;
        if (lowest === null || need < lowest) lowest = need;
        if (highest === null || need > highest) highest = need;
        if (k.got < need) below += 1;
        if (Math.abs(k.got - need) <= NEAR * need) near += 1;
      }
    } else if (finite(s.calc.discharged) && s.calc.discharged > 0) {
      discharged += s.calc.discharged;
      rewardOfDischarging += p.reward;
      costOfDischarging += p.price + p.wear;
    }
  }
  const months = [...byMonth.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 24)
    .map(([month, sum]) => ({ month, ...finish(sum) }));
  const thisKey = String(today || '').slice(0, 7);
  const month = months.find((m) => m.month === thisKey) || { month: thisKey, ...finish(empty()) };
  const ranked = [...withNet].sort((a, b) => b.net - a.net);
  const pick = (s) => (s ? { when: s.when || '', net: s.net } : null);
  return {
    month,
    all: finish(all),
    months,
    unknown,
    withNet: withNet.length,
    profitableShare: withNet.length ? Math.round((withNet.filter((s) => s.net > 0).length / withNet.length) * 100) : null,
    best: pick(ranked[0]),
    worst: withNet.length > 1 ? pick(ranked[ranked.length - 1]) : null,
    perKwh: discharged > 0
      ? { reward: round2(rewardOfDischarging / discharged), breakEven: round2(costOfDischarging / discharged) }
      : null,
    // What the discharges needed per kWh, lowest to highest, and how many sat close to the limit (#22).
    limit: measured
      ? {
        count: measured, near, below, low: round2(lowest), high: round2(highest),
      }
      : null,
  };
}

module.exports = { breakdown, partsOf };
