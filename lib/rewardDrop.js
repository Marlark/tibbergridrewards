'use strict';

/**
 * "Something has changed" (#42): the reward of the last 14 days against the days before them. A quiet period
 * (no session at all) has its own card; this catches a slow fall. Only whole saved days are counted, never
 * today. A cause is named only when its own figures changed clearly. Pure functions.
 */

const { shiftDay } = require('./periods');

const RECENT_DAYS = 14;
const BASE_DAYS = 56;
const MIN_RECENT = 12; // whole days that must be there
const MIN_BASE = 28;
const DROP = 0.5; // fires when a day of the recent ones gives less than this share of a day before
const RECOVERED = 0.7; // and may fire again only after it has been this far back up
const CHANGED = 0.7; // a cause is named when its figure is below this share of before
const PLUGGED_MIN = 0.2; // cars that were plugged in less than this share of the time before explain nothing

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Sums of the whole days from..to (inclusive). */
function windowOf(list, from, to) {
  const days = (list || []).filter((d) => d && !d.incomplete && d.date >= from && d.date <= to);
  const sum = (k) => days.reduce((t, d) => t + num(d[k]), 0);
  return {
    days: days.length, reward: sum('reward'), sessions: sum('sessions'), minutes: sum('minutes'), pluggedMs: sum('pluggedMs'), observedMs: sum('observedMs'),
  };
}

const below = (now, before) => before > 0 && now / before < CHANGED;

/** Why: 'unplugged', 'fewer', 'shorter', 'lower_pay' or 'unknown'. cars: the plug days of each car. */
function causeOf(recent, base, cars, range) {
  // All cars together: one that is seldom plugged in must not be named for the whole home's fall.
  const all = cars.flat();
  const now = windowOf(all, range.from, range.to);
  const before = windowOf(all, range.baseFrom, range.baseTo);
  if (now.days >= 7 && before.days >= 7 && before.pluggedMs / before.observedMs >= PLUGGED_MIN
    && below(now.pluggedMs / now.observedMs, before.pluggedMs / before.observedMs)) return 'unplugged';
  if (below(recent.sessions / recent.days, base.sessions / base.days)) return 'fewer';
  if (recent.sessions && base.sessions && below(recent.minutes / recent.sessions, base.minutes / base.sessions)) return 'shorter';
  if (recent.minutes && base.minutes && below(recent.reward / recent.minutes, base.reward / base.minutes)) return 'lower_pay';
  return 'unknown';
}

/**
 * days: the saved daily totals; today: 'YYYY-MM-DD'; cars: plug days of each car; alarm: whether it has
 * already fired and not recovered. Returns { alarm, fire } where fire is null or { percent, cause }.
 */
function checkDrop(days, today, { cars = [], alarm = false } = {}) {
  const range = {
    from: shiftDay(today, -RECENT_DAYS),
    to: shiftDay(today, -1),
    baseFrom: shiftDay(today, -RECENT_DAYS - BASE_DAYS),
    baseTo: shiftDay(today, -RECENT_DAYS - 1),
  };
  const recent = windowOf(days, range.from, range.to);
  const base = windowOf(days, range.baseFrom, range.baseTo);
  if (recent.days < MIN_RECENT || base.days < MIN_BASE || !(base.reward > 0)) return { alarm, fire: null };
  const share = (recent.reward / recent.days) / (base.reward / base.days);
  if (alarm) return { alarm: share < RECOVERED, fire: null };
  if (share >= DROP) return { alarm: false, fire: null };
  return { alarm: true, fire: { percent: Math.round((1 - share) * 100), cause: causeOf(recent, base, cars, range) } };
}

module.exports = {
  checkDrop, RECENT_DAYS, BASE_DAYS,
};
