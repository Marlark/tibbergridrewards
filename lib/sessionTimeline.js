'use strict';

/**
 * The timeline of a battery session (#4): for each quarter of the session, the spot price and the energy the battery
 * took (charged, positive) or gave (discharged, negative). It is saved with the session's part, so that the settings page
 * can draw why a discharge became dear.
 *
 * Kept small, since the history holds 100 sessions: two short lists of numbers and one start time, and nothing at
 * all for a session longer than MAX_QUARTERS quarters (12 hours). Pure functions.
 */

const { priceAt } = require('./prices');

const QUARTER_MS = 15 * 60 * 1000;
const MAX_QUARTERS = 48;
// Real sessions end a few seconds after a quarter: that bit of the next one is left out (as in lib/profit.js).
const SLACK_MS = 60 * 1000;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * { t, p, e } or null. t: the start of the first quarter (ms); p: the spot price of each quarter (3 decimals);
 * e: the battery's energy of each quarter in kWh, charged minus discharged (3 decimals).
 * actual: the timeline's quarters ({ time, charged, discharged }); energyPerQuarter(value) gives kWh.
 * null when a quarter has no price or no energy: a half timeline would mislead.
 */
function timelineOf({
  actual, prices, startedAt, endedAt, energyPerQuarter,
}) {
  if (!finite(startedAt) || !finite(endedAt) || endedAt <= startedAt || typeof energyPerQuarter !== 'function') return null;
  const known = new Map((actual || []).map((q) => [Date.parse(q.time), q]));
  const first = Math.floor(startedAt / QUARTER_MS) * QUARTER_MS;
  const last = Math.max(endedAt - SLACK_MS, first + 1);
  if ((last - first) / QUARTER_MS > MAX_QUARTERS) return null;
  const p = [];
  const e = [];
  for (let t = first; t < last; t += QUARTER_MS) {
    const q = known.get(t);
    const price = priceAt(prices, t);
    if (!q || !price || !finite(price.energy)) return null;
    const kwh = energyPerQuarter(q.charged || 0) - energyPerQuarter(q.discharged || 0);
    if (!finite(kwh)) return null;
    p.push(Math.round(price.energy * 1000) / 1000);
    e.push(Math.round(kwh * 1000) / 1000);
  }
  return { t: first, p, e };
}

/** Whether a saved timeline can be drawn: the same number of finite prices and energies, and not too many. */
function validTimeline(line) {
  return Boolean(line) && finite(line.t) && Array.isArray(line.p) && Array.isArray(line.e)
    && line.p.length > 0 && line.p.length === line.e.length && line.p.length <= MAX_QUARTERS
    && line.p.every(finite) && line.e.every(finite);
}

module.exports = {
  timelineOf, validTimeline, MAX_QUARTERS, QUARTER_MS,
};
