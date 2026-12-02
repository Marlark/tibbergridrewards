'use strict';

/**
 * The battery's plan in Flow (#29), from the plan the app already reads
 * (lib/battery.js parsePlan: [{ time (ISO), soc (%) | null, powerW (+ charging,
 * - discharging) }], one point per quarter, sorted by time). Pure functions.
 */

const direction = (p) => (p.powerW > 0 ? 'charge' : p.powerW < 0 ? 'discharge' : 'idle');

/** The last known charge level at or before index i (a point may lack one). */
function levelAt(points, i) {
  for (let k = i; k >= 0; k -= 1) if (typeof points[k].soc === 'number') return points[k].soc;
  return null;
}

/**
 * Minutes to the next planned start of charging or discharging, and the planned charge
 * level then: { minutes, level, at (when it starts, ms) } or null. kind: 'charge' | 'discharge'. A start is a quarter
 * with that direction after one without it. What is going on now is no start; the
 * next one after it is. minutes is rounded up, so "0" means that it has begun.
 */
function nextStart(points, now, kind) {
  let nowIndex = -1;
  points.forEach((p, i) => { if (Date.parse(p.time) <= now) nowIndex = i; });
  for (let i = nowIndex + 1; i < points.length; i += 1) {
    const before = i > 0 ? direction(points[i - 1]) : 'idle';
    if (direction(points[i]) === kind && before !== kind) {
      const at = Date.parse(points[i].time);
      return { minutes: Math.max(0, Math.ceil((at - now) / 60000)), level: levelAt(points, i), at };
    }
  }
  return null;
}

/**
 * The planned charge level at the next time the local clock shows `hour` (0-23): this
 * hour if it is on now, else the next day's. hourOf(ms) gives the local hour of a time.
 * null when the plan does not reach it.
 */
function plannedLevelAtHour(points, hour, now, hourOf) {
  let nowIndex = -1;
  points.forEach((p, i) => { if (Date.parse(p.time) <= now) nowIndex = i; });
  for (let i = Math.max(0, nowIndex); i < points.length; i += 1) {
    if (hourOf(Date.parse(points[i].time)) === hour && typeof points[i].soc === 'number') return points[i].soc;
  }
  return null;
}

/**
 * Has the time to the next start passed the number of minutes since the last look?
 * from: minutes at the last look; to: now. A flow for X runs when from > X >= to.
 */
const passed = (state, minutes) => !!state && state.from > minutes && minutes >= state.to;

/**
 * One look at the next planned start, for the cards "starts in X minutes" (battery and car).
 * `seen` is what was kept after the last look (null at first), `next` is { at, minutes }.
 * Returns { seen, from }: `from` is the time the flow starts passing from, or null when the card
 * does not run. The lowest time is kept for each start, so a plan that moves a start away and back
 * does not run a flow twice. A new start that is closer than the lowest time seen runs it once
 * (a threshold may have been crossed while Tibber moved the start). The first look only remembers.
 */
function watchStart(seen, next) {
  if (!seen) return { seen: { at: next.at, min: next.minutes, known: { [next.at]: next.minutes } }, from: null };
  const known = { ...seen.known };
  const prior = known[next.at];
  let from = null;
  if (prior !== undefined) {
    if (next.minutes < prior) from = prior;
  } else if (next.minutes < seen.min) {
    from = seen.min;
  }
  known[next.at] = prior === undefined ? next.minutes : Math.min(prior, next.minutes);
  // Only the few latest starts are kept.
  const keys = Object.keys(known).map(Number).sort((a, b) => b - a).slice(0, 6);
  const kept = {};
  for (const k of keys) kept[k] = known[k];
  return { seen: { at: next.at, min: kept[next.at], known: kept }, from };
}

module.exports = {
  nextStart, plannedLevelAtHour, passed, direction, watchStart,
};
