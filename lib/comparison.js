'use strict';

/**
 * This month beside last month (idea #2). Both sides come from the app's daily
 * totals, so they are counted the same way. A comparison is only made when every
 * day on both sides is there and whole: a missing or partial day would pass for
 * a bad one. Pure.
 */

const { daysIn, FIRST_DAY } = require('./forecast');

const round2 = (n) => Math.round(n * 100) / 100;

const previousMonth = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

/** The sum of the month's first `count` days, or null when one is missing. */
function sumDays(byDate, monthKey, count) {
  let sum = 0;
  for (let day = 1; day <= count; day += 1) {
    const reward = byDate.get(`${monthKey}-${String(day).padStart(2, '0')}`);
    if (typeof reward !== 'number') return null;
    sum += reward;
  }
  return round2(sum);
}

/** Change in whole %, or null when there is nothing to compare with. */
function change(current, previous) {
  if (current === null || !(previous > 0)) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function compare(days, monthKey, count, previousCount = count) {
  const byDate = new Map(days.filter((d) => !d.incomplete).map((d) => [d.date, d.reward]));
  const previousKey = previousMonth(monthKey);
  const current = sumDays(byDate, monthKey, count);
  const previous = sumDays(byDate, previousKey, previousCount);
  const percent = change(current, previous);
  return percent === null ? null : {
    percent, current, previous, previousMonth: previousKey,
  };
}

/**
 * The month so far against the same days last month. Today is left out: part of a
 * day against a whole one would look like a fall every morning. Both sides have
 * as many days: when last month is shorter, no more than it had. Not before the
 * 3rd, like the forecast.
 * days: daily totals { date, reward }. dayKey: today. null when not known.
 */
function sameDaysLastMonth(days, dayKey) {
  const today = Number(dayKey.slice(8, 10));
  if (today < FIRST_DAY) return null;
  const monthKey = dayKey.slice(0, 7);
  return compare(days, monthKey, Math.min(today - 1, daysIn(previousMonth(monthKey))));
}

/** A whole ended month against the whole month before it. */
function wholeMonth(days, monthKey) {
  return compare(days, monthKey, daysIn(monthKey), daysIn(previousMonth(monthKey)));
}

/** "+12 %", "−8 %" or "±0 %". */
function percentText(percent) {
  const sign = percent > 0 ? '+' : percent < 0 ? '−' : '±';
  return `${sign}${Math.abs(percent)} %`;
}

module.exports = {
  sameDaysLastMonth, wholeMonth, percentText, previousMonth,
};
