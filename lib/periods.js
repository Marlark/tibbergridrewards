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

/**
 * Like totalsOf, but a whole month in `keys` whose days are no longer all saved is completed from the
 * monthly totals folded away from the daily totals (#21, see foldDays). A month that the period only
 * covers in part cannot be completed. `archived` is the number of days that came from the archive.
 */
function totalsWithArchive(days, keys, archive = {}) {
  const base = totalsOf(days, keys);
  if (!archive || !keys.length) return { ...base, archived: 0 };
  const byDate = new Map(days.map((d) => [d.date, d]));
  let { reward, sessions, minutes, known } = base;
  let incomplete = keys.filter((k) => byDate.has(k) && byDate.get(k).incomplete).length;
  let archived = 0;
  const wanted = new Set(keys);
  for (const month of new Set(keys.map((k) => k.slice(0, 7)))) {
    const a = archive[month];
    if (!a || !wanted.has(`${month}-01`) || !wanted.has(daysOfMonth(month).pop())) continue;
    reward += a.reward || 0;
    sessions += a.sessions || 0;
    minutes += a.minutes || 0;
    known += a.days || 0;
    archived += a.days || 0;
    incomplete += a.incomplete || 0;
  }
  return {
    reward: round2(reward), sessions, minutes, known, whole: known === keys.length && incomplete === 0, archived,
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

/**
 * Days that fall out of the saved daily totals are folded into one total per month (#5), so the
 * years can still be compared: { 'YYYY-MM': { reward, sessions, minutes, days, incomplete } }.
 * Returns a new archive. A date already in the archive month is not told apart: the caller folds
 * a day once, when it is dropped.
 */
function foldDays(archive, dropped) {
  const out = { ...(archive || {}) };
  for (const d of dropped || []) {
    if (!d || typeof d.date !== 'string' || !DATE_RE.test(d.date)) continue;
    const key = d.date.slice(0, 7);
    const m = out[key] || { reward: 0, sessions: 0, minutes: 0, days: 0, incomplete: 0 };
    out[key] = {
      reward: round2(m.reward + (d.reward || 0)),
      sessions: m.sessions + (d.sessions || 0),
      minutes: m.minutes + (d.minutes || 0),
      days: m.days + 1,
      incomplete: m.incomplete + (d.incomplete ? 1 : 0),
    };
  }
  return out;
}

/**
 * A year's totals from the saved days and from the months folded away (foldDays). Like totalsOf,
 * `whole` is true only when every day of the year is known once and none is incomplete.
 */
function yearTotals(days, year, archive = {}) {
  const keys = daysOfYear(year);
  const base = totalsOf(days, keys);
  const byDate = new Map(days.map((d) => [d.date, d]));
  let { reward, sessions, minutes, known } = base;
  let incomplete = keys.filter((k) => byDate.has(k) && byDate.get(k).incomplete).length;
  for (let i = 1; i <= 12; i += 1) {
    const m = archive && archive[`${year}-${String(i).padStart(2, '0')}`];
    if (!m) continue;
    reward += m.reward || 0;
    sessions += m.sessions || 0;
    minutes += m.minutes || 0;
    known += m.days || 0;
    incomplete += m.incomplete || 0;
  }
  return {
    reward: round2(reward), sessions, minutes, known, whole: known === keys.length && incomplete === 0,
  };
}

/** The year's totals, and the comparison with the year before when both are whole. */
function yearSummary(days, year, archive = {}) {
  const now = yearTotals(days, year, archive);
  const prev = yearTotals(days, year - 1, archive);
  const percent = now.whole && prev.whole ? change(now.reward, prev.reward) : null;
  return {
    year,
    ...now,
    comparison: percent === null ? null : { percent, previous: prev.reward, previousYear: year - 1 },
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PERIOD_DAYS = 800; // as many days as the app saves (HomeStore DAYS_MAX)

/** True for a real YYYY-MM-DD date (not 2026-02-31). */
function isDateKey(key) {
  return typeof key === 'string' && DATE_RE.test(key) && shiftDay(key, 0) === key;
}

/** The dates from the first to the last, both included; stops one past MAX_PERIOD_DAYS. */
function dateRange(from, to) {
  const keys = [];
  for (let key = from; key <= to && keys.length <= MAX_PERIOD_DAYS; key = shiftDay(key, 1)) keys.push(key);
  return keys;
}

/**
 * A second period to compare with (#6). The two may be of different length, so they are compared
 * per saved day: { from, to, dayCount, known, whole, reward, average, percent } where percent is the
 * change of the first period's average against this one (null when either has no saved day or this
 * average is 0). Returns { error } for a date that is not one, a start after the end, or too long.
 */
function otherPeriod(days, first, from, to, archive = {}) {
  if (!isDateKey(from) || !isDateKey(to)) return { error: 'compare_dates' };
  if (from > to) return { error: 'compare_order' };
  const keys = dateRange(from, to);
  if (keys.length > MAX_PERIOD_DAYS) return { error: 'long' };
  const t = totalsWithArchive(days, keys, archive);
  const average = t.known ? round2(t.reward / t.known) : null;
  const firstAverage = first.known ? first.reward / first.known : null;
  return {
    from,
    to,
    dayCount: keys.length,
    known: t.known,
    whole: t.whole,
    reward: t.reward,
    sessions: t.sessions,
    average,
    archived: t.archived,
    percent: firstAverage !== null && average !== null ? change(firstAverage, average) : null,
  };
}

/**
 * The totals of a chosen period (#1), from the first to the last date, both included.
 * Returns { error } for dates that are not dates, a start after the end, or a period longer than
 * the app saves; otherwise { from, to, dayCount, reward, sessions, minutes, known, whole,
 * average } where average is the reward per saved day (null without one).
 */
function rangeSummary(days, from, to, compareFrom = null, compareTo = null, archive = {}) {
  if (!isDateKey(from) || !isDateKey(to)) return { error: 'dates' };
  if (from > to) return { error: 'order' };
  const keys = dateRange(from, to);
  if (keys.length > MAX_PERIOD_DAYS) return { error: 'long' };
  const totals = totalsWithArchive(days, keys, archive);
  // A second period of the user's choice (#6) replaces the days just before.
  const other = compareFrom || compareTo ? otherPeriod(days, totals, compareFrom, compareTo, archive) : null;
  if (other && other.error) return { error: other.error };
  // The same number of days just before (#40), compared only when both periods are whole.
  const prevTo = shiftDay(from, -1);
  const prevKeys = daysEnding(prevTo, keys.length);
  const prev = totalsWithArchive(days, prevKeys, archive);
  const percent = totals.whole && prev.whole ? change(totals.reward, prev.reward) : null;
  const byDate = new Map(days.map((d) => [d.date, d]));
  return {
    from,
    to,
    dayCount: keys.length,
    ...totals,
    archived: totals.archived,
    average: totals.known ? round2(totals.reward / totals.known) : null,
    comparison: other ? null : (percent === null ? null : {
      percent, previous: prev.reward, from: prevKeys[0], to: prevTo,
    }),
    other,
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
  shiftDay, weekdayOf, daysEnding, daysOfYear, daysOfMonth, totalsOf, weekSummary, yearSummary, foldDays, yearTotals, byHour, calendar,
  isDateKey, rangeSummary, MAX_PERIOD_DAYS,
};
