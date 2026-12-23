'use strict';

/**
 * Did a session pay off? (#87) Net = the device's share of the reward minus what
 * the session cost. An ESTIMATE, built on spot prices (lib/prices.js) and a few
 * assumptions that are shown to the user:
 *
 * - Charging (the device took energy when it otherwise would not): network fee,
 *   tax and VAT are paid whenever you charge, so only the spot price counts. The
 *   cost is kWh × (average spot during the session − average of the day's
 *   cheapest hours that this energy needed).
 * - Discharging the battery: what was paid for the energy does not matter (it is
 *   in the battery anyway). The cost is what the energy would have been worth
 *   later: kWh × (average of the day's most expensive hours it would have covered
 *   − average spot during the session), plus wear per kWh.
 * - The car does not discharge: when the grid is short, Tibber pauses its
 *   charging, which then moves to later. That is counted as free. When the grid
 *   has excess, the car charges: the energy is what the charger's meter says it gave
 *   during the session (lib/chargerMeter.js, from a flow) when that is known, else
 *   estimated as minutes × its charging power (a setting), since Tibber does not report
 *   the car's energy.
 *
 * Without complete data there is no net at all, since a missing part of the cost
 * would make the net too high (#88).
 *
 * Pure functions.
 */

const { slots } = require('./prices');
const { feeAt, feeOver } = require('./gridFee');
const { costOf, addCost } = require('./advice');

const HOUR_MS = 3600 * 1000;
const QUARTER_MS = 15 * 60 * 1000;
const round2 = (n) => Math.round(n * 100) / 100;

// Real sessions end a few seconds after a quarter: that bit of the next one is left out.
const COVERAGE_SLACK_MS = 60 * 1000;
// The battery's energy must be fetched this long after the session's last quarter,
// since a quarter that is running may only have a part of its energy yet.
const ENERGY_READY_MS = 2 * 60 * 1000;

/** Time-weighted average spot price over [from, to), or null unless prices cover all of it. */
function averagePrice(prices, from, to) {
  let sum = 0;
  let ms = 0;
  for (const s of slots(prices)) {
    const overlap = Math.min(s.to, to) - Math.max(s.from, from);
    if (overlap > 0) {
      sum += s.price.energy * overlap;
      ms += overlap;
    }
  }
  return ms > 0 && ms >= to - from - COVERAGE_SLACK_MS ? sum / ms : null;
}

/**
 * Average of the cheapest (or most expensive) slots in [from, to) that together
 * last `hours`, e.g. the hours the battery would have needed to charge this
 * energy anyway. null without prices.
 */
function extremeAverage(prices, from, to, hours, { cheapest = true } = {}) {
  const inside = slots(prices).filter((s) => s.from >= from && s.from < to)
    .sort((a, b) => (cheapest ? a.price.energy - b.price.energy : b.price.energy - a.price.energy));
  if (!inside.length) return null;
  let need = Math.max(hours, 0.25) * HOUR_MS;
  let sum = 0;
  let ms = 0;
  for (const s of inside) {
    const take = Math.min(s.to - s.from, need);
    sum += s.price.energy * take;
    ms += take;
    need -= take;
    if (need <= 0) break;
  }
  return need <= 0 ? sum / ms : null; // too few prices to compare with
}

/**
 * The battery's energy in a session, from the timeline's quarters that have happened (kWh).
 * { missing } (why, for the log) unless every quarter of the session is known: one
 * that is missing would make the cost too low. actualAt: when they were fetched (default: long after).
 * A quarter can carry `since`: when its present values were first seen. One seen only in the latest
 * fetch (since is not before actualAt) is not taken as final yet: Tibber may still change it (#12).
 */
function batteryEnergy(actual, startedAt, endedAt, energyPerQuarter, actualAt = Infinity) {
  let charged = 0;
  let discharged = 0;
  let peakKw = 0;
  let peakChargeKw = 0;
  const known = new Map((actual || []).map((q) => [Date.parse(q.time), q]));
  const first = Math.floor(startedAt / QUARTER_MS) * QUARTER_MS;
  const last = Math.max(endedAt - COVERAGE_SLACK_MS, first + 1); // at least one quarter
  for (let t = first; t < last; t += QUARTER_MS) {
    const q = known.get(t);
    if (!q) {
      return { missing: `no battery energy for the quarter ${new Date(t).toISOString()} (${known.size} quarters fetched)`, code: 'energy' };
    }
    if (actualAt < t + QUARTER_MS + ENERGY_READY_MS) {
      return { missing: `battery energy for the quarter ${new Date(t).toISOString()} not fetched since it was complete`, code: 'energy' };
    }
    // A quarter that Tibber keeps changing is taken after an hour, so that it does not hold back a net for ever.
    if (Number.isFinite(q.since) && Number.isFinite(actualAt) && !(q.since < actualAt) && actualAt < t + QUARTER_MS + 3600 * 1000) {
      return { missing: `battery energy for the quarter ${new Date(t).toISOString()} seen only once, with the same value in one fetch`, code: 'energy' };
    }
    const c = energyPerQuarter(q.charged || 0);
    const d = energyPerQuarter(q.discharged || 0);
    charged += c;
    discharged += d;
    peakKw = Math.max(peakKw, (c + d) * 4);
    peakChargeKw = Math.max(peakChargeKw, c * 4);
  }
  return {
    charged, discharged, peakKw, peakChargeKw,
  };
}

/**
 * One device's net for a session: { missing } (why, for the log) when it cannot be
 * estimated (prices or the battery's energy are missing), else { net, cost, charged, discharged } (kWh, money).
 *
 * input: { kind: 'battery' | 'vehicle', reason, reward (the device's share),
 *   startedAt, endedAt, prices, dayStart, dayEnd, actual and actualAt (battery), wear (per kWh),
 *   demandCharge (money per kW of charging power, 0 = off, #10), carKw, energyPerQuarter,
 *   loss (the share 0–1 of the energy charged that does not come back out of the battery) and gridFee
 *   (money per kWh bought from the grid, paid on the energy that is lost; a number, or a function of the time (ms) when the fee differs between day and night, lib/gridFee.js, #2), carEnergy (a car: (from, to) => the kWh the
 *   charger gave between the two times, or null; lib/chargerMeter.js) }
 */
function estimate({
  kind, reason, reward, startedAt, endedAt, prices, dayStart, dayEnd,
  actual = [], actualAt = Infinity, wear = 0, demandCharge = 0, carKw = 11, energyPerQuarter = (wh) => wh / 1000,
  loss = 0, gridFee = 0, carEnergy = null,
}) {
  const now = averagePrice(prices, startedAt, endedAt);
  if (now === null) return { missing: 'spot prices do not cover the session', code: 'prices' };

  let charged = 0;
  let discharged = 0;
  let kw = 0;
  let chargeKw = 0; // the power drawn from the grid when charging (for the demand charge)
  let energyMeasured = false; // the car's energy is from the charger's meter
  if (kind === 'battery') {
    const e = batteryEnergy(actual, startedAt, endedAt, energyPerQuarter, actualAt);
    if (e.missing) return e; // energy not known; not the same as no energy
    charged = e.charged;
    discharged = e.discharged;
    kw = e.peakKw;
    chargeKw = e.peakChargeKw;
  } else if (String(reason || '').split(',')[0].trim() === 'excess') {
    // The car charged at its charging power; when the grid is short it only pauses.
    kw = carKw;
    chargeKw = carKw;
    charged = ((endedAt - startedAt) / HOUR_MS) * carKw;
    // What the charger's meter says it gave is better than minutes × power: a car that charges slower, or not at all, costs less.
    const measured = typeof carEnergy === 'function' ? carEnergy(startedAt, endedAt) : null;
    if (Number.isFinite(measured) && measured >= 0) {
      charged = measured;
      energyMeasured = true;
      // The hours that this energy needed are counted at the power the car really had: the average over the session, at most its charging power.
      if (measured > 0) kw = Math.min(carKw, Math.max(1, measured / ((endedAt - startedAt) / HOUR_MS)));
    }
  }
  kw = kw || 5;

  let cost = 0;
  let lossCost = 0; // the energy that is lost in the battery was bought, with the grid fee, and never comes back
  let lossBase = 0; // what all of the charged energy cost: what another loss would be counted from (#41)
  let wearCost = 0; // the battery's wear and the demand charge are kept apart too: the page shows them as their own lines
  let demandCost = 0;
  let priceCost = 0; // the part that comes from the prices alone: what a new wear or demand charge leaves as it is (#8)
  if (charged > 0) {
    const cheap = extremeAverage(prices, dayStart, dayEnd, charged / kw, { cheapest: true });
    if (cheap === null) return { missing: "too few prices for the day's cheapest hours", code: 'prices' };
    cost += charged * Math.max(0, now - cheap);
    priceCost += charged * Math.max(0, now - cheap);
    lossBase = charged * Math.max(0, now + feeOver(gridFee, startedAt, endedAt));
    if (loss > 0) {
      // A negative price is no gain on the lost energy: the loss is never below 0 (the archive keeps only costs that are 0 or more).
      lossCost = charged * loss * Math.max(0, now + feeOver(gridFee, startedAt, endedAt));
      cost += lossCost;
    }
    // A forced charge can lift the month's highest hour of grid power (#10): at most its own power.
    if (demandCharge > 0) {
      cost += demandCharge * chargeKw;
      demandCost = demandCharge * chargeKw;
    }
  }
  if (discharged > 0) {
    const dear = extremeAverage(prices, dayStart, dayEnd, discharged / kw, { cheapest: false });
    if (dear === null) return { missing: "too few prices for the day's most expensive hours", code: 'prices' };
    cost += discharged * Math.max(0, dear - now) + discharged * wear;
    wearCost = discharged * wear;
    priceCost += discharged * Math.max(0, dear - now);
  }
  return {
    net: round2(reward - cost),
    cost: round2(cost),
    charged: round2(charged),
    discharged: round2(discharged),
    // Kept with the session so that the net can be counted again with another wear or demand charge:
    // net = reward − priceCost − wear × discharged − demandCharge × chargeKw.
    priceCost: Math.round(priceCost * 10000) / 10000,
    wearCost: Math.round(wearCost * 10000) / 10000,
    demandCost: Math.round(demandCost * 10000) / 10000,
    lossCost: Math.round(lossCost * 10000) / 10000,
    lossBase: Math.round(lossBase * 10000) / 10000,
    chargeKw: charged > 0 ? Math.round(chargeKw * 1000) / 1000 : 0,
    ...(energyMeasured ? { energyMeasured: true } : {}),
  };
}

/**
 * Like estimate, but a session across midnight is split at each midnight and every part is compared
 * with its own day's prices (#13): a discharge at 23:30 is not compared with an evening peak that has
 * already passed. The reward is shared by time. dayOf(ms) gives the start of the local day.
 * One missing part makes the whole session missing. A part under a minute is not split off.
 */
function estimateByDay(input, dayOf) {
  const { startedAt, endedAt } = input;
  const cuts = [startedAt];
  let t = startedAt;
  for (let guard = 0; guard < 400; guard += 1) {
    const midnight = dayOf(dayOf(t) + 26 * HOUR_MS);
    if (!(midnight < endedAt)) break;
    if (midnight - cuts[cuts.length - 1] >= 60000 && endedAt - midnight >= 60000) cuts.push(midnight);
    t = midnight;
  }
  cuts.push(endedAt);
  const total = endedAt - startedAt;
  const demandCharge = Number(input.demandCharge) > 0 ? Number(input.demandCharge) : 0;
  const sum = {
    net: 0, cost: 0, charged: 0, discharged: 0, priceCost: 0, wearCost: 0, lossCost: 0, lossBase: 0,
  };
  let chargeKw = 0;
  let measuredParts = 0;
  for (let i = 0; i + 1 < cuts.length; i += 1) {
    // The day of the middle of the part: a part that was too short to be split off belongs to its neighbour's day.
    const dayStart = dayOf(cuts[i] + (cuts[i + 1] - cuts[i]) / 2);
    const r = estimate({
      ...input,
      demandCharge: 0, // once for the whole session, below: the highest power of any part, not once for each part
      startedAt: cuts[i],
      endedAt: cuts[i + 1],
      reward: cuts.length === 2 || !(total > 0) ? input.reward : input.reward * ((cuts[i + 1] - cuts[i]) / total),
      dayStart,
      dayEnd: dayOf(dayStart + 26 * HOUR_MS),
    });
    if (r.missing) return r;
    for (const k of Object.keys(sum)) sum[k] += r[k];
    chargeKw = Math.max(chargeKw, r.chargeKw); // the highest power of any part, not the sum of the parts
    if (r.energyMeasured) measuredParts += 1;
  }
  const demand = demandCharge * chargeKw;
  return {
    // The net is the reward minus the cost, rounded once: the rounded nets of the parts could be a cent off.
    net: round2(input.reward - (sum.cost + demand)),
    cost: round2(sum.cost + demand),
    charged: round2(sum.charged),
    discharged: round2(sum.discharged),
    priceCost: Math.round(sum.priceCost * 10000) / 10000,
    wearCost: Math.round(sum.wearCost * 10000) / 10000,
    demandCost: Math.round(demand * 10000) / 10000,
    lossCost: Math.round(sum.lossCost * 10000) / 10000,
    lossBase: Math.round(sum.lossBase * 10000) / 10000,
    chargeKw,
    // Only when every part of the session had its energy from the charger's meter.
    ...(measuredParts === cuts.length - 1 ? { energyMeasured: true } : {}),
  };
}

/**
 * The lowest reward per kWh at which discharging the battery now pays off (#11), in the money of the
 * prices: what the energy would be worth later today (the dearest hours that the battery's energy
 * would cover, minus the spot price now) plus wear. The same rule as the cost of a session in
 * estimate(). hours: how long the battery takes to empty (capacity / power), 1 when not known.
 * null unless prices cover now and the rest of the day.
 */
function breakEven({
  prices, now, dayEnd, wear = 0, hours = 1, loss = 0, gridFee = 0,
}) {
  const current = slots(prices).find((s) => s.from <= now && now < s.to);
  if (!current) return null;
  // Never more hours than are left in the window: late in the evening, or for a large battery, the
  // energy is compared with the hours that remain, not given up.
  const left = (dayEnd - current.from) / HOUR_MS;
  const dear = extremeAverage(prices, current.from, dayEnd, Math.min(hours, left), { cheapest: false });
  if (dear === null) return null;
  // The energy lost in the battery has to be bought: for each kWh that comes out, loss ÷ (1 − loss) kWh was lost, at the price now and the grid fee.
  const lostKwh = loss > 0 && loss < 1 ? loss / (1 - loss) : 0;
  return round2(Math.max(0, dear - current.price.energy) + wear + lostKwh * Math.max(0, current.price.energy + feeAt(gridFee, current.from)));
}

/**
 * A feeling for what the charge in the battery is worth (#18): level (%) × capacity (kWh) × break-even (per kWh),
 * rounded to whole money. Not an amount that can be taken out. null without a level, a capacity above 0, or a
 * break-even above 0 (a break-even of 0 says nothing is worth waiting for).
 */
function storedValue(level, capacity, breakEvenValue) {
  const ok = (n) => typeof n === 'number' && Number.isFinite(n);
  if (!ok(level) || !ok(capacity) || !ok(breakEvenValue) || capacity <= 0 || breakEvenValue <= 0) return null;
  return Math.round((Math.min(100, Math.max(0, level)) / 100) * capacity * breakEvenValue);
}

/**
 * The break-even (see breakEven) for each price slot from now to the end of the window (#7), as
 * [{ from, to, value }]: what discharging at the start of that slot has to give to pay off. The same
 * rule as breakEven, asked once for each slot. Slots without a value are left out.
 */
function breakEvenCurve({
  prices, now, dayEnd, wear = 0, hours = 1, loss = 0, gridFee = 0,
}) {
  const out = [];
  for (const s of slots(prices)) {
    if (s.to <= now || s.from >= dayEnd) continue;
    const value = breakEven({
      prices, now: s.from, dayEnd, wear, hours, loss, gridFee,
    });
    if (value !== null) out.push({ from: s.from, to: s.to, value });
  }
  return out;
}

/** One device's net for a session (see estimate), or null when it cannot be estimated. */
function sessionNet(input) {
  const r = estimate(input);
  return r.missing ? null : r;
}

/**
 * Month totals per key ('home' or a device id): { net, sessions, profitable }.
 * store: { 'YYYY-MM': { key: totals } }; keeps the newest 13 months.
 */
function addToMonth(store, monthKey, key, net, parts = []) {
  const all = { ...(store || {}) };
  const month = { ...(all[monthKey] || {}) };
  const t = month[key] || { net: 0, sessions: 0, profitable: 0 };
  month[key] = {
    net: round2(t.net + net),
    sessions: t.sessions + 1,
    profitable: t.profitable + (net > 0 ? 1 : 0),
  };
  // What the range and the advice are built on (#40, #41): the home has every part, a car or battery its own.
  const own = parts.filter((p) => key === 'home' || p.id === key);
  if (t.cost) month[key].cost = t.cost;
  if (own.length) {
    const added = own.map(costOf).reduce((a, b) => addCost(a, b));
    month[key].cost = addCost(t.cost, { ...added, n: 1 }); // n counts sessions, not parts
  }
  all[monthKey] = month;
  const keep = Object.keys(all).sort().slice(-13);
  return Object.fromEntries(keep.map((k) => [k, all[k]]));
}

/** Values to show: { net, share (% of sessions that paid off), profitable } or null. */
function monthValues(store, monthKey, key) {
  const t = store && store[monthKey] && store[monthKey][key];
  if (!t || !t.sessions) return null;
  return {
    net: t.net,
    share: Math.round((t.profitable / t.sessions) * 100),
    profitable: t.net > 0,
  };
}

/**
 * Did the value pass the price between the last value and this one (#3)? "above": it was at or
 * below the price and is now over it; "below": it was at or over and is now under. Without both
 * values (the first one, or none) it did not pass anything.
 */
function passedPrice(previous, value, price, direction) {
  const p = Number(price);
  if (!Number.isFinite(previous) || !Number.isFinite(value) || !Number.isFinite(p)) return false;
  if (direction === 'above') return previous <= p && value > p;
  if (direction === 'below') return previous >= p && value < p;
  return false;
}

module.exports = {
  breakEvenCurve, storedValue, passedPrice, estimate, estimateByDay, sessionNet, breakEven, averagePrice, extremeAverage, batteryEnergy, addToMonth, monthValues,
};
