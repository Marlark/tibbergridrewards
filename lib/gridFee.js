'use strict';

/**
 * A grid fee that differs between day and night (#2). The fee per kWh bought is one number in the settings; with the
 * night fee on, the hours from `from` up to (not including) `to` have the night fee, the others the day fee. The
 * hours are local hours of the home. `to` before `from` wraps over midnight (22 to 6); equal means no night.
 *
 * The result is a plain number when the night fee is off (what lib/profit.js always took), or a function from a time
 * (ms) to the fee then. lib/profit.js takes either.
 */

const QUARTER_MS = 15 * 60 * 1000;

// One formatter for each time zone: making one for every call is slow, and the break-even curve asks for every slot.
const formatters = new Map();
function hourFormatter(timeZone) {
  if (!formatters.has(timeZone)) formatters.set(timeZone, new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }));
  return formatters.get(timeZone);
}

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : fallback);
const hour = (v, fallback) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback;
};

/** The local hour 0–23 of a time in a time zone. */
function localHour(ms, timeZone) {
  const h = hourFormatter(timeZone).format(new Date(ms));
  return Number(h) % 24;
}

/** Is this local hour in the night window from..to? */
function inNight(h, from, to) {
  if (from === to) return false;
  return from < to ? h >= from && h < to : h >= from || h < to;
}

/**
 * settings: { day, night, from, to, on }. Bad values count as 0 (the fee), 22 (from) and 6 (to). timeZone: the home's.
 * Returns a number (no night fee) or a function (ms) => fee.
 */
function gridFeeOf({
  day, night, from, to, on,
}, timeZone) {
  const dayFee = num(day);
  if (on !== true) return dayFee;
  const nightFee = num(night, dayFee);
  const a = hour(from, 22);
  const b = hour(to, 6);
  if (a === b || nightFee === dayFee) return dayFee;
  return (ms) => (inNight(localHour(ms, timeZone), a, b) ? nightFee : dayFee);
}

/** The fee at a time: a plain number is the same all day. */
function feeAt(gridFee, ms) {
  if (typeof gridFee === 'function') {
    const v = gridFee(ms);
    return Number.isFinite(v) ? v : 0;
  }
  return Number.isFinite(gridFee) ? gridFee : 0;
}

/**
 * The fee over a stretch of time (from..to, ms): the average, by time, over every quarter of it. A plain number is the
 * same all day. A stretch of no length is the fee at that time.
 */
function feeOver(gridFee, from, to) {
  if (typeof gridFee !== 'function') return feeAt(gridFee, from);
  if (!(to > from)) return feeAt(gridFee, from);
  let sum = 0;
  for (let t = from; t < to; t += QUARTER_MS) {
    const end = Math.min(t + QUARTER_MS, to);
    sum += feeAt(gridFee, (t + end) / 2) * (end - t); // weighted by the length of the piece: a short last piece counts for less
  }
  return sum / (to - from);
}

module.exports = {
  gridFeeOf, feeAt, feeOver, inNight, localHour,
};
