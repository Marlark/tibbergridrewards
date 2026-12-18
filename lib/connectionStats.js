'use strict';

/**
 * The connection to Tibber, per day (#49), and "unstable" (#43).
 *
 * days: [{ date, reconnects, abnormal, longestMin, downMin, errors, lasting }], newest first, at most
 * DAYS_MAX. A break is counted on the day it began; the time without a connection is
 * split over the days it lasted. errors (#22): how many of Tibber's answers that day were errors (such as
 * 'Circuit breaker open'); lasting: how many of those came right after another error. Old days have neither.
 * Pure functions.
 */

const DAYS_MAX = 60;
// 1005: the app closed the socket itself (no code is sent): not something Tibber did.
const NORMAL_CODES = [1000, 1001, 1005];
const HOUR_MS = 3600 * 1000;

const empty = (date) => ({
  date, reconnects: 0, abnormal: 0, longestMin: 0, downMin: 0, errors: 0, lasting: 0,
});

function dayOf(days, date) {
  return days.find((d) => d.date === date) || empty(date);
}

function put(days, entry) {
  const rest = days.filter((d) => d.date !== entry.date);
  return [entry, ...rest].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, DAYS_MAX);
}

/** Tibber closing because the login ran out (every few hours), as opposed to refusing it. */
const isTokenExpiry = (code, reason) => (code === 4401 || code === 4403) && /token.*expired/i.test(String(reason || ''));

/** A code other than a normal closure, a server going away or an expired login. */
const isUnusual = (code, reason) => typeof code === 'number' && !NORMAL_CODES.includes(code) && !isTokenExpiry(code, reason);

/** The connection broke on `date`. code and reason: from the close, if the server gave them. */
function addBreak(days, date, code, reason) {
  const d = dayOf(days, date);
  return put(days, { ...d, reconnects: d.reconnects + 1, abnormal: d.abnormal + (isUnusual(code, reason) ? 1 : 0) });
}

/** An error answer from Tibber on `date`; `lasting` when the answer before it was an error too (#22). */
function addError(days, date, lasting) {
  const d = dayOf(days, date);
  return put(days, { ...d, errors: (d.errors || 0) + 1, lasting: (d.lasting || 0) + (lasting ? 1 : 0) });
}

/**
 * The connection was back after being down from `from` to `to` (ms).
 * dayKeyOf(ms) -> 'YYYY-MM-DD' and nextDayStart(ms) -> ms of the next local midnight.
 */
function addOutage(days, from, to, { dayKeyOf, nextDayStart }) {
  if (!(to > from)) return days;
  let out = days;
  let t = from;
  let guard = 0;
  while (t < to && guard < DAYS_MAX) {
    const end = Math.min(to, nextDayStart(t));
    const d = dayOf(out, dayKeyOf(t));
    // The longest break is the whole break, on the day it began.
    const longest = t === from ? Math.max(d.longestMin, Math.round((to - from) / 60000)) : d.longestMin;
    out = put(out, { ...d, downMin: d.downMin + Math.round((end - t) / 60000), longestMin: longest });
    t = end;
    guard += 1;
  }
  return out;
}

/**
 * Breaks in the last hour. `times` are the ms of earlier breaks; returns { times, count }
 * with `now` added and the old ones dropped.
 */
function recentBreaks(times, now) {
  const kept = (times || []).filter((t) => now - t < HOUR_MS);
  kept.push(now);
  return { times: kept, count: kept.length };
}

/** A flow with "more than X times" runs when the count has just passed X. */
const passed = (count, times) => count === Math.floor(Number(times)) + 1;

module.exports = {
  addBreak, addError, addOutage, recentBreaks, passed, isUnusual, isTokenExpiry, DAYS_MAX,
};
