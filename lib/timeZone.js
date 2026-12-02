'use strict';

/**
 * Is Homey's time zone the same clock as the home's in Tibber (#19)? Days, daily totals and records
 * change at midnight in Homey's time zone, so a wrong one moves them. Two names that give the same
 * clock (Europe/Stockholm and Europe/Oslo) are fine: the offsets are compared in winter and summer.
 */

const HALF_YEAR_MS = 183 * 24 * 3600 * 1000;

/** The offset from UTC in minutes of a time zone at a time, or null for a name Node does not know. */
function offsetMinutes(timeZone, at) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    return Math.round((asUtc - Math.floor(at / 1000) * 1000) / 60000);
  } catch (err) {
    return null;
  }
}

/**
 * true: the same clock, false: different, null: not known (a name that is empty or not a time zone).
 * Compared at two times half a year apart, so the days of summer time do not give a wrong answer.
 */
function sameClock(a, b, now = Date.now()) {
  if (!a || !b) return null;
  if (a === b) return true;
  const pairs = [now, now + HALF_YEAR_MS].map((t) => [offsetMinutes(a, t), offsetMinutes(b, t)]);
  if (pairs.some(([x, y]) => x === null || y === null)) return null;
  return pairs.every(([x, y]) => x === y);
}

module.exports = { sameClock, offsetMinutes };
