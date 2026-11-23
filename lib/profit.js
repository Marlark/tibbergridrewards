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
 *   has excess, the car charges at its charging power (a setting), estimated as
 *   minutes × kW, since Tibber does not report the car's energy.
 *
 * Pure functions.
 */

const HOUR_MS = 3600 * 1000;
const QUARTER_MS = 15 * 60 * 1000;
const round2 = (n) => Math.round(n * 100) / 100;

/** Price slots with their length: [{ from, to, energy }] (the last lasts an hour). */
function slots(prices) {
  return (prices || []).map((p, i) => {
    const from = Date.parse(p.startsAt);
    const to = i + 1 < prices.length ? Date.parse(prices[i + 1].startsAt) : from + HOUR_MS;
    return { from, to, energy: p.energy };
  });
}

/** Time-weighted average spot price over [from, to), or null without prices. */
function averagePrice(prices, from, to) {
  let sum = 0;
  let ms = 0;
  for (const s of slots(prices)) {
    const overlap = Math.min(s.to, to) - Math.max(s.from, from);
    if (overlap > 0) {
      sum += s.energy * overlap;
      ms += overlap;
    }
  }
  return ms > 0 ? sum / ms : null;
}

/**
 * Average of the cheapest (or most expensive) slots in [from, to) that together
 * last `hours`, e.g. the hours the battery would have needed to charge this
 * energy anyway. null without prices.
 */
function extremeAverage(prices, from, to, hours, { cheapest = true } = {}) {
  const inside = slots(prices).filter((s) => s.from >= from && s.from < to)
    .sort((a, b) => (cheapest ? a.energy - b.energy : b.energy - a.energy));
  if (!inside.length) return null;
  let need = Math.max(hours, 0.25) * HOUR_MS;
  let sum = 0;
  let ms = 0;
  for (const s of inside) {
    const take = Math.min(s.to - s.from, need);
    sum += s.energy * take;
    ms += take;
    need -= take;
    if (need <= 0) break;
  }
  return sum / ms;
}

/** The battery's energy in a session, from the timeline's ACTUAL quarters (kWh). */
function batteryEnergy(actual, startedAt, endedAt, energyPerQuarter) {
  let charged = 0;
  let discharged = 0;
  let peakKw = 0;
  const first = Math.floor(startedAt / QUARTER_MS) * QUARTER_MS;
  for (const q of actual || []) {
    const t = Date.parse(q.time);
    if (!(t >= first && t < endedAt)) continue;
    const c = energyPerQuarter(q.charged || 0);
    const d = energyPerQuarter(q.discharged || 0);
    charged += c;
    discharged += d;
    peakKw = Math.max(peakKw, (c + d) * 4);
  }
  return { charged, discharged, peakKw };
}

/**
 * One device's net for a session. Returns null when it cannot be estimated
 * (no prices for the session), else { net, cost, charged, discharged } (kWh, money).
 *
 * input: { kind: 'battery' | 'vehicle', reason, reward (the device's share),
 *   startedAt, endedAt, prices, dayStart, dayEnd, actual (battery), wear (per kWh),
 *   carKw, energyPerQuarter }
 */
function sessionNet({
  kind, reason, reward, startedAt, endedAt, prices, dayStart, dayEnd,
  actual = [], wear = 0, carKw = 11, energyPerQuarter = (w) => (w * 0.25) / 1000,
}) {
  const now = averagePrice(prices, startedAt, endedAt);
  if (now === null) return null;

  let charged = 0;
  let discharged = 0;
  let kw = 0;
  if (kind === 'battery') {
    const e = batteryEnergy(actual, startedAt, endedAt, energyPerQuarter);
    charged = e.charged;
    discharged = e.discharged;
    kw = e.peakKw;
  } else if (String(reason || '').split(',')[0].trim() === 'excess') {
    // The car charged at its charging power; when the grid is short it only pauses.
    kw = carKw;
    charged = ((endedAt - startedAt) / HOUR_MS) * carKw;
  }
  kw = kw || 5;

  let cost = 0;
  if (charged > 0) {
    const cheap = extremeAverage(prices, dayStart, dayEnd, charged / kw, { cheapest: true });
    if (cheap !== null) cost += charged * Math.max(0, now - cheap);
  }
  if (discharged > 0) {
    const dear = extremeAverage(prices, dayStart, dayEnd, discharged / kw, { cheapest: false });
    if (dear !== null) cost += discharged * Math.max(0, dear - now);
    cost += discharged * wear;
  }
  return {
    net: round2(reward - cost),
    cost: round2(cost),
    charged: round2(charged),
    discharged: round2(discharged),
  };
}

/**
 * Month totals per key ('home' or a device id): { net, sessions, profitable }.
 * store: { 'YYYY-MM': { key: totals } }; keeps the newest 13 months.
 */
function addToMonth(store, monthKey, key, net) {
  const all = { ...(store || {}) };
  const month = { ...(all[monthKey] || {}) };
  const t = month[key] || { net: 0, sessions: 0, profitable: 0 };
  month[key] = {
    net: round2(t.net + net),
    sessions: t.sessions + 1,
    profitable: t.profitable + (net > 0 ? 1 : 0),
  };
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

module.exports = {
  sessionNet, averagePrice, extremeAverage, batteryEnergy, addToMonth, monthValues,
};
