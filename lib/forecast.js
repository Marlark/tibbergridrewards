'use strict';

/**
 * Forecast for the month (idea #1) and the monthly goal (idea #4). Pure functions.
 */

// Earlier in the month one session would decide the whole forecast.
const FIRST_DAY = 3;

const daysIn = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/**
 * Whether Tibber's month figure belongs to this calendar month. Tibber sets it to
 * zero a while after the month has changed; until then it is last month's total.
 * tracker: lib/RewardTracker.js state.
 */
function isThisMonth(tracker, monthKey) {
  return Boolean(tracker) && tracker.monthKey === monthKey;
}

/**
 * The month's expected total: the average per day so far, with today counted as
 * a whole day, times the days in the month. So it only changes when the month's
 * figure changes or at midnight. null on the first days of the month.
 */
function forecastMonth(month, dayKey) {
  if (typeof month !== 'number') return null;
  const day = Number(dayKey.slice(8, 10));
  if (day < FIRST_DAY) return null;
  return Math.round((month / day) * daysIn(dayKey.slice(0, 7)));
}

/** Share of the goal in whole %, or null without a goal or a figure. */
function goalShare(value, goal) {
  if (typeof value !== 'number' || !(goal > 0)) return null;
  return Math.floor((value / goal) * 100);
}

module.exports = {
  FIRST_DAY, daysIn, isThisMonth, forecastMonth, goalShare,
};
