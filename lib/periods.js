'use strict';

/**
 * Weeks, years, hours of the day and the calendar (ideas #12, #14, #5, #6).
 * Pure functions on the app's daily totals { date, reward, sessions, minutes, incomplete }
 * and on sessions { startedAt, endedAt, reward, minutes }.
 */

const DAY_MS = 24 * 3600 * 1000;
const round2 = (n) => Math.round(n * 100) / 100;

/** The date n days after (or before, if n < 0) a YYYY-MM-DD date. */
function shiftDay(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday, for a YYYY-MM-DD date. */
function weekdayOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** `count` dates ending at endKey, oldest first. */
function daysEnding(endKey, count) {
  const keys = [];
  for (let i = count - 1; i >= 0; i -= 1) keys.push(shiftDay(endKey, -i));
  return keys;
}

/** Every date of a month (YYYY-MM), oldest first. */
function daysOfMonth(month) {
  const keys = [];
  for (let key = `${month}-01`; key.startsWith(`${month}-`); key = shiftDay(key, 1)) keys.push(key);
  return keys;
}

/** Every date of a year (YYYY), oldest first. */
function daysOfYear(year) {
  const keys = [];
  for (let key = `${year}-01-01`; key.startsWith(`${year}-`); key = shiftDay(key, 1)) keys.push(key);
  return keys;
}

/**
 * Sum of the daily totals on the given dates. `known` is how many of the dates have a
 * saved day, `whole` is true when all have one and none is incomplete (#64).
 */
function totalsOf(days, keys) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  let reward = 0;
  let sessions = 0;
  let minutes = 0;
  let known = 0;
  let whole = true;
  for (const key of keys) {
    const day = byDate.get(key);
    if (!day) {
      whole = false;
      continue;
    }
    known += 1;
    reward += day.reward || 0;
    sessions += day.sessions || 0;
    minutes += day.minutes || 0;
    if (day.incomplete) whole = false;
  }
  return {
    reward: round2(reward), sessions, minutes, known, whole: whole && keys.length > 0,
  };
}

/** Change in whole %, or null when there is nothing to compare with. */
function change(current, previous) {
  if (!(previous > 0)) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * The week of seven days ending at endKey, and the seven before it. The comparison is only made
 * when all fourteen days are saved and whole (as in lib/comparison.js).
 */
function weekSummary(days, endKey) {
  const keys = daysEnding(endKey, 7);
  const before = daysEnding(shiftDay(endKey, -7), 7);
  const now = totalsOf(days, keys);
  const prev = totalsOf(days, before);
  const percent = now.whole && prev.whole ? change(now.reward, prev.reward) : null;
  return {
    from: keys[0],
    to: endKey,
    ...now,
    comparison: percent === null ? null : { percent, previous: prev.reward },
  };
}

/** The year's totals, and the comparison with the year before when both are whole. */
function yearSummary(days, year) {
  const now = totalsOf(days, daysOfYear(year));
  const prev = totalsOf(days, daysOfYear(year - 1));
  const percent = now.whole && prev.whole ? change(now.reward, prev.reward) : null;
  return {
    year,
    ...now,
    comparison: percent === null ? null : { percent, previous: prev.reward, previousYear: year - 1 },
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PERIOD_DAYS = 400; // as many days as the app saves

/** True for a real YYYY-MM-DD date (not 2026-02-31). */
function isDateKey(key) {
  return typeof key === 'string' && DATE_RE.test(key) && shiftDay(key, 0) === key;
}

/**
 * The totals of a chosen period (#1), from the first to the last date, both included.
 * Returns { error } for dates that are not dates, a start after the end, or a period longer than
 * the app saves; otherwise { from, to, dayCount, reward, sessions, minutes, known, whole,
 * average } where average is the reward per saved day (null without one).
 */
function rangeSummary(days, from, to) {
  if (!isDateKey(from) || !isDateKey(to)) return { error: 'dates' };
  if (from > to) return { error: 'order' };
  const keys = [];
  for (let key = from; key <= to && keys.length <= MAX_PERIOD_DAYS; key = shiftDay(key, 1)) keys.push(key);
  if (keys.length > MAX_PERIOD_DAYS) return { error: 'long' };
  const totals = totalsOf(days, keys);
  // The same number of days just before (#40), compared only when both periods are whole.
  const prevTo = shiftDay(from, -1);
  const prevKeys = daysEnding(prevTo, keys.length);
  const prev = totalsOf(days, prevKeys);
  const percent = totals.whole && prev.whole ? change(totals.reward, prev.reward) : null;
  const byDate = new Map(days.map((d) => [d.date, d]));
  return {
    from,
    to,
    dayCount: keys.length,
    ...totals,
    average: totals.known ? round2(totals.reward / totals.known) : null,
    comparison: percent === null ? null : {
      percent, previous: prev.reward, from: prevKeys[0], to: prevTo,
    },
    // One entry per day for the chart (#41): the reward, or null for a day that is not saved.
    daily: keys.map((date) => (byDate.has(date) ? { date, reward: byDate.get(date).reward || 0, whole: !byDate.get(date).incomplete } : { date, reward: null, whole: false })),
  };
}

/**
 * Reward and number of sessions per hour of the day (0-23), by the hour a session ended in
 * (the same rule as for the days). hourOf(ms) gives the local hour of a time. Sessions without an
 * end are left out. Returns 24 rows { hour, sessions, reward, minutes }.
 */
function byHour(sessions, hourOf) {
  const rows = Array.from({ length: 24 }, (_, hour) => ({
    hour, sessions: 0, reward: 0, minutes: 0,
  }));
  for (const s of sessions) {
    if (!Number.isFinite(s.endedAt)) continue;
    const hour = hourOf(s.endedAt);
    if (!(hour >= 0 && hour <= 23)) continue;
    const row = rows[hour];
    row.sessions += 1;
    row.reward = round2(row.reward + (s.reward || 0));
    row.minutes += s.minutes || 0;
  }
  return rows;
}

/**
 * The calendar: the days as weeks (Monday first) from the Monday of the first week with a
 * day to the end of the week with the last one. Each cell { date, reward, sessions, level } or
 * { date } for a day without a saved total, where level is 0-4 against the best day (0 = no reward).
 * Returns { weeks: [[cell x 7]], max }.
 */
function calendar(days) {
  const known = days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date));
  if (!known.length) return { weeks: [], max: 0 };
  const byDate = new Map(known.map((d) => [d.date, d]));
  const dates = known.map((d) => d.date).sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  const mondayOf = (key) => shiftDay(key, -((weekdayOf(key) + 6) % 7));
  const max = Math.max(...known.map((d) => d.reward || 0));
  const levelOf = (reward) => {
    if (!(reward > 0) || !(max > 0)) return 0;
    return Math.min(4, Math.max(1, Math.ceil((reward / max) * 4)));
  };
  const weeks = [];
  for (let start = mondayOf(first); start <= last; start = shiftDay(start, 7)) {
    weeks.push(daysEnding(shiftDay(start, 6), 7).map((date) => {
      const day = byDate.get(date);
      if (!day) return { date };
      return {
        date,
        reward: day.reward || 0,
        sessions: day.sessions || 0,
        incomplete: day.incomplete === true,
        level: levelOf(day.reward),
      };
    }));
  }
  return { weeks, max: round2(max) };
}

module.exports = {
  shiftDay, weekdayOf, daysEnding, daysOfYear, daysOfMonth, totalsOf, weekSummary, yearSummary, byHour, calendar,
  isDateKey, rangeSummary, MAX_PERIOD_DAYS,
};
