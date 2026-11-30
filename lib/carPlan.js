'use strict';

/**
 * A car's planned charging from Tibber's app API (IDEBANK #27): periods with
 * start, stop and charge level before and after. Read only. The query's fields
 * were tried with tools/api-map.js; a plan has been seen for one car once.
 * Pure functions.
 */

const CAR_PLAN_QUERY = `
query GetCarChargingPlan($deviceId: String!) {
  me {
    vehicle(id: $deviceId) {
      charging {
        targetedStateOfCharge
        targetedDepartureTime
        currency
        days { periods { startAt stopAt fromStateOfCharge toStateOfCharge energy cost } }
      }
    }
  }
}`;

const QUARTER_MS = 15 * 60 * 1000;
const HOUR_MS = 3600 * 1000;
const MIN_WINDOW_MS = 12 * HOUR_MS;
const PERIODS_MAX = 100;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const level = (v) => (num(v) !== null && v >= 0 && v <= 100 ? v : null);

function periodOf(p) {
  const start = Date.parse(p && p.startAt);
  const stop = Date.parse(p && p.stopAt);
  if (!(stop > start)) return null;
  const from = level(p.fromStateOfCharge);
  const to = level(p.toStateOfCharge);
  if (from === null || to === null) return null;
  return {
    start, stop, from, to, energy: num(p.energy), cost: num(p.cost),
  };
}

/**
 * { target, departure, currency, periods } or null when the answer holds no car.
 * No plan (charging, days or periods empty or null) gives periods: [].
 */
function parseCarPlan(data) {
  const vehicle = data && data.me && data.me.vehicle;
  if (!vehicle) return null;
  const charging = vehicle.charging || {};
  const seen = new Set();
  const periods = (charging.days || [])
    .flatMap((d) => (d && d.periods) || [])
    .map(periodOf)
    .filter((p) => {
      if (!p || seen.has(`${p.start}-${p.stop}`)) return false;
      seen.add(`${p.start}-${p.stop}`);
      return true;
    })
    .sort((a, b) => a.start - b.start)
    .slice(0, PERIODS_MAX);
  const departure = Date.parse(charging.targetedDepartureTime);
  return {
    target: level(charging.targetedStateOfCharge),
    departure: Number.isFinite(departure) ? departure : null,
    currency: typeof charging.currency === 'string' ? charging.currency : null,
    periods,
  };
}

/** The periods that have not ended. */
const comingPeriods = (periods, now) => (periods || []).filter((p) => p.stop > now);

/** The planned level at t: a straight line within a period, held between them. */
function levelAt(periods, t) {
  let held = periods[0].from;
  for (const p of periods) {
    if (t < p.start) break;
    if (t < p.stop) return p.from + (p.to - p.from) * ((t - p.start) / (p.stop - p.start));
    held = p.to;
  }
  return held;
}

/**
 * Quarter points { time, soc, powerW }, as the battery's plan has them, so the
 * same chart can draw them. From the quarter now to the departure or the end of
 * the plan, at least 12 h and not past maxEnd. Empty without coming periods.
 * The straight line is an estimate: Tibber gives only the start and end levels.
 */
function planPoints(periods, { now, departure = null, maxEnd }) {
  const coming = comingPeriods(periods, now);
  if (!coming.length) return [];
  const first = Math.floor(now / QUARTER_MS) * QUARTER_MS;
  const wanted = Math.max(
    first + MIN_WINDOW_MS,
    Math.max(...coming.map((p) => p.stop)) + 2 * QUARTER_MS,
    departure > now ? departure : 0,
  );
  const end = Math.min(wanted, maxEnd);
  const points = [];
  for (let t = first; t < end; t += QUARTER_MS) {
    // Average power in the quarter, from each period's share of it.
    let powerW = 0;
    for (const p of coming) {
      const overlap = Math.min(p.stop, t + QUARTER_MS) - Math.max(p.start, t);
      if (overlap > 0 && p.energy > 0) {
        powerW += ((p.energy * 1000) / ((p.stop - p.start) / HOUR_MS)) * (overlap / QUARTER_MS);
      }
    }
    points.push({ time: t, soc: Math.round(levelAt(coming, t) * 10) / 10, powerW: Math.round(powerW) });
  }
  return points;
}

module.exports = {
  CAR_PLAN_QUERY, parseCarPlan, comingPeriods, planPoints, levelAt,
};
