'use strict';

/**
 * Grid Rewards per month (idea #7): Tibber's own totals, split on battery and
 * car, beside what the app has added up from its daily totals. Tibber's figures
 * reach back to before the app was installed. Pure apart from the query function
 * that is passed in.
 *
 * The queries are the ones tools/api-map.js tried against a real account: one
 * month per request with resolution monthly (daily gave an error). They only read.
 */

const { daysIn } = require('./forecast');

const HISTORY_QUERY = `query GridRewardsHistory($homeId: String!) {
  me { home(id: $homeId) { gridRewardsHistory { valuesFrom valuesTo } } }
}`;

const PERIOD_QUERY = `query GridRewardsMonth($homeId: String!, $from: String!, $to: String!) {
  me { home(id: $homeId) { gridRewardsHistoryPeriod(from: $from, to: $to, resolution: monthly) {
    from to totalReward batteryRewards vehicleRewards currency
  } } }
}`;

const MONTHS_MAX = 36;
const MAX_FAILURES = 3; // in a row
// This month and last month may still change: asked again after this long.
const FRESH_MS = 20 * 3600 * 1000;

const monthStart = (monthKey, add = 0) => {
  const [y, m] = monthKey.split('-').map(Number);
  return Date.UTC(y, m - 1 + add, 1);
};
const keyOf = (ms) => new Date(ms).toISOString().slice(0, 7);
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** 'YYYY-MM' from `first` to `last`, newest last, at most MONTHS_MAX (the newest). */
function monthsBetween(first, last) {
  const out = [];
  for (let key = last; key >= first && out.length < MONTHS_MAX; key = keyOf(monthStart(key, -1))) out.unshift(key);
  return out;
}

/**
 * Whether a month must be asked for. A finished month is asked for once more
 * after it can no longer change, and then never again.
 */
function isStale(entry, monthKey, currentMonth, now) {
  if (!entry) return true;
  const finalFrom = monthStart(monthKey, 2);
  if (monthStart(currentMonth) >= finalFrom) return entry.at < finalFrom;
  return now - entry.at >= FRESH_MS;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Bring the cache up to date. cache: { months: { 'YYYY-MM': { total, battery,
 * vehicle, currency, at } } }. query(query, variables) -> data. Returns
 * { cache, error }: what was read is kept. One failing month does not hold up
 * the others, but after MAX_FAILURES in a row the rest waits for the next time.
 * stopped(): the device is going away.
 */
async function refreshMonths({
  query, homeId, cache, currentMonth, now, stopped = () => false,
}) {
  const months = { ...((cache && cache.months) || {}) };
  let failed = null;
  const result = (error = failed) => ({ cache: { months }, error });
  try {
    const data = await query(HISTORY_QUERY, { homeId });
    const history = data && data.me && data.me.home && data.me.home.gridRewardsHistory;
    const first = history && typeof history.valuesFrom === 'string' ? history.valuesFrom.slice(0, 7) : null;
    if (!first || !/^\d{4}-\d{2}$/.test(first)) return result();
    let inARow = 0;
    for (const key of monthsBetween(first, currentMonth)) {
      if (stopped() || inARow >= MAX_FAILURES) break;
      if (!isStale(months[key], key, currentMonth, now)) continue;
      let answer;
      try {
        answer = await query(PERIOD_QUERY, {
          homeId, from: iso(monthStart(key)), to: iso(monthStart(key, 1)),
        });
        inARow = 0;
      } catch (err) {
        failed = err;
        inARow += 1;
        continue;
      }
      const p = answer && answer.me && answer.me.home && answer.me.home.gridRewardsHistoryPeriod;
      // The answer must be for the month that was asked for.
      if (!p || num(p.totalReward) === null || String(p.from).slice(0, 7) !== key) continue;
      months[key] = {
        total: p.totalReward,
        battery: num(p.batteryRewards),
        vehicle: num(p.vehicleRewards),
        currency: typeof p.currency === 'string' ? p.currency : null,
        at: now,
      };
    }
  } catch (err) {
    return result(err);
  }
  return result();
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Does the app's total for a month fit Tibber's (#1)? Only a finished month with every day saved is judged:
 * 'match' when the difference is at most 0.50 or 0.1 % of Tibber's total (rounding), else 'check'. The month in progress
 * only shows its difference ('running'), since Tibber's figure can lag by a day. 'partial' when days are missing and
 * 'none' when either figure is missing. diff = the app's total minus Tibber's.
 */
function compareMonth({ app, tibber, current = false }) {
  if (!app || !tibber || num(tibber.total) === null) return { state: 'none', diff: null };
  const diff = round2(app.reward - tibber.total);
  if (app.partial) return { state: 'partial', diff };
  if (current) return { state: 'running', diff };
  const limit = Math.max(0.5, Math.abs(tibber.total) * 0.001);
  return { state: Math.abs(diff) <= limit + 1e-9 ? 'match' : 'check', diff };
}

/**
 * The day the table treats as "today" (#35). Just after midnight the tracker may still be on yesterday, and that day
 * is not saved yet; if the table then used the new day, yesterday would count as a missing day ('dagar saknas').
 * So when the tracker is exactly one day behind, its day is "today" until it rolls. Any other gap: the real today.
 */
function tableToday(trackerDay, todayKey) {
  if (typeof trackerDay !== 'string' || typeof todayKey !== 'string' || trackerDay >= todayKey) return todayKey;
  const next = new Date(`${trackerDay}T12:00:00Z`);
  if (Number.isNaN(next.getTime())) return todayKey;
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10) === todayKey ? trackerDay : todayKey;
}

/**
 * Rows for the history page, newest first: { month, app, tibber }. app: { reward,
 * sessions, minutes, partial } from the daily totals and today so far, or null
 * for a month without any. partial: days of the month are missing or not whole.
 * today: { date, reward, sessions, minutes } or null.
 */
function monthTable({
  days = [], today = null, cache = null, todayKey,
}) {
  const app = new Map();
  const all = [...days.filter((d) => !today || d.date !== today.date), ...(today ? [today] : [])];
  for (const d of all) {
    const key = d.date.slice(0, 7);
    const m = app.get(key) || {
      reward: 0, sessions: 0, minutes: 0, dates: new Set(),
    };
    m.reward = round2(m.reward + (d.reward || 0));
    m.sessions += d.sessions || 0;
    m.minutes += d.minutes || 0;
    if (!d.incomplete) m.dates.add(d.date);
    app.set(key, m);
  }
  const tibber = (cache && cache.months) || {};
  const keys = [...new Set([...app.keys(), ...Object.keys(tibber)])].sort().reverse();
  const current = todayKey.slice(0, 7);
  return keys.map((key) => {
    const a = app.get(key);
    const expected = key === current ? Number(todayKey.slice(8, 10)) : daysIn(key);
    const t = tibber[key];
    const row = {
      month: key,
      app: a ? {
        reward: a.reward, sessions: a.sessions, minutes: a.minutes, partial: a.dates.size < expected,
      } : null,
      tibber: t ? { total: t.total, battery: t.battery, vehicle: t.vehicle } : null,
    };
    return { ...row, check: compareMonth({ ...row, current: key === current }) };
  });
}

module.exports = {
  HISTORY_QUERY, PERIOD_QUERY, MONTHS_MAX, monthsBetween, isStale, refreshMonths, monthTable, compareMonth, tableToday,
};
