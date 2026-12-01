'use strict';

/**
 * What plugging the car in is worth (ideas #1 and #22). Both figures come from
 * ended days only, and are rough: sessions come unevenly. Pure functions.
 */

const HOUR_MS = 3600 * 1000;
// A day observed for less is left out: Tibber's reward is for the whole day, so
// the figure per hour would be too high.
const MIN_OBSERVED_MS = 20 * HOUR_MS;
const MIN_DAYS = 3;
const MIN_HOURS = 12;
const MISSED_WINDOW_DAYS = 14;
const PLUGGED_WINDOW_DAYS = 30;

const round2 = (n) => Math.round(n * 100) / 100;

function daysBefore(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * 24 * HOUR_MS).toISOString().slice(0, 10);
}

/**
 * Σ reward / Σ hours over the usable days in the window before `before`
 * (YYYY-MM-DD, itself left out), or null while there is too little to go on.
 */
function perHour(days, {
  before, window, reward, hoursMs, observedMs,
}) {
  const from = daysBefore(before, window);
  const used = (days || []).filter((d) => d.date >= from && d.date < before && !d.incomplete
    && d[observedMs] >= MIN_OBSERVED_MS && Number.isFinite(d[reward]) && Number.isFinite(d[hoursMs]));
  const hours = used.reduce((sum, d) => sum + d[hoursMs], 0) / HOUR_MS;
  if (used.length < MIN_DAYS || hours < MIN_HOURS) return null;
  return used.reduce((sum, d) => sum + d[reward], 0) / hours;
}

/**
 * About what was missed in noCarPluggedMs: the cars' reward per hour in which a
 * car was available, in the home's recent days. null when not known.
 */
function missedReward(days, before, noCarPluggedMs) {
  const rate = perHour(days, {
    before, window: MISSED_WINDOW_DAYS, reward: 'carReward', hoursMs: 'carAvailableMs', observedMs: 'carObservedMs',
  });
  return rate === null || !Number.isFinite(noCarPluggedMs) ? null : round2(rate * (noCarPluggedMs / HOUR_MS));
}

/** One car's reward per plugged-in hour, from its days { date, pluggedMs, observedMs, reward }. */
function rewardPerPluggedHour(days, before) {
  const rate = perHour(days, {
    before, window: PLUGGED_WINDOW_DAYS, reward: 'reward', hoursMs: 'pluggedMs', observedMs: 'observedMs',
  });
  return rate === null ? null : round2(rate);
}

/**
 * What the home counts for #1, from Tibber's cars and batteries. Only time when
 * NO car is plugged in is a miss: with two cars on one charger, the one that is
 * not on it always reads unplugged. Batteries are left out. null: not known.
 */
function homeCarFlags(flex) {
  const cars = (flex || []).filter((f) => f.kind === 'vehicle');
  const plugged = cars.some((f) => f.pluggedIn === true);
  if (!cars.length || (!plugged && !cars.every((f) => f.pluggedIn === false))) return null;
  return {
    carAvailable: cars.some((f) => f.gridState === 'available' || f.gridState === 'delivering'),
    noCarPlugged: !plugged,
  };
}

module.exports = {
  missedReward, rewardPerPluggedHour, homeCarFlags, MIN_OBSERVED_MS,
};
