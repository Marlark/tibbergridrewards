'use strict';

/**
 * A forecast of the month's net as a range, not one number (#3). The net of a session swings a lot (one can be −8),
 * so a single figure would look surer than it is.
 *
 * It takes the net so far, the sessions of this month that have a net (their mean and spread), how many sessions
 * come per day so far, and how many days are left. The rest of the month is expected to hold `rate × days left`
 * sessions with the mean net each. The spread of their sum is the spread of one session × √(more + more² / n),
 * where `more` is their number and n the sessions seen: the first part is the swing of the future sessions, the
 * second the doubt about the mean itself. The range is about one standard deviation each way (roughly two chances in
 * three).
 *
 * Nothing before MIN_SESSIONS sessions, and nothing before MIN_DAYS days of the month have gone, like the forecast of
 * the reward (lib/forecast.js): with less, the mean, the rate and the spread say nothing, and the rest of the month is
 * many times longer than what has been seen.
 */
const MIN_SESSIONS = 10;
const MIN_DAYS = 3;

const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const round = (n) => Math.round(n);

/**
 * nets: the nets (numbers) of this month's sessions. net: the month's net so far (the sum kept for the month).
 * elapsedDays: days of the month gone, with the part of today. daysInMonth: the month's length.
 * sessions (optional): how many sessions of the month have a net, for the rate; the list can be shorter than that
 * (the app keeps the newest 100).
 * Returns { low, high, mid, count, toPlus } in whole money, or null. toPlus: money still missing for the net
 * to be above 0 (0 when it is already), counted on the net so far.
 */
function forecastNet({
  nets, net, elapsedDays, daysInMonth, sessions,
}) {
  const list = (nets || []).filter(finite);
  if (list.length < MIN_SESSIONS || !finite(net) || !finite(elapsedDays) || elapsedDays < MIN_DAYS || !finite(daysInMonth)) return null;
  const mean = list.reduce((t, n) => t + n, 0) / list.length;
  const variance = list.reduce((t, n) => t + (n - mean) ** 2, 0) / (list.length - 1);
  const left = Math.max(0, daysInMonth - elapsedDays);
  const seen = finite(sessions) && sessions >= list.length ? sessions : list.length;
  const more = (seen / elapsedDays) * left;
  const mid = net + more * mean;
  const spread = Math.sqrt(variance * (more + (more * more) / list.length));
  return {
    low: round(mid - spread),
    high: round(mid + spread),
    mid: round(mid),
    count: list.length,
    toPlus: net > 0 ? 0 : Math.ceil(-net),
  };
}

module.exports = { forecastNet, MIN_SESSIONS, MIN_DAYS };
