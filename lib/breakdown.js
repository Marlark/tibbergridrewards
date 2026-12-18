'use strict';

/**
 * Where the reward of the saved sessions went (#22): the price difference, the battery's wear and the
 * demand charge, and what was left (the net). Only sessions that saved the parts of their cost (`calc`)
 * can be split; the others are counted, but left out of the split.
 *
 * The history keeps the last sessions only. A session that falls out of it is folded into the total of
 * its month (`foldSessions`), so that the months and "all" stay true however many sessions there are.
 * The archive keeps sums, not sessions: the best and the worst session are of the saved ones.
 */

const { deviceParts, perKwhOf } = require('./recalc');

const round2 = (n) => Math.round(n * 100) / 100;
const r4 = (n) => Math.round(n * 10000) / 10000;
/** A discharge within this share of what it needed counts as close to the limit (#22). */
const NEAR = 0.2;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The split of one session, or null when it did not save its parts. wear and demand: what was saved with it. */
function partsOf(s) {
  if (!s || !finite(s.reward) || !finite(s.net) || !s.calc || !finite(s.calc.priceCost)) return null;
  const demand = finite(s.calc.demandCost) ? s.calc.demandCost : 0;
  const loss = finite(s.calc.lossCost) ? s.calc.lossCost : 0; // 0 before the loss was counted
  // A session from before the wear was kept apart: the wear is what is left of the cost (the demand charge was part of it).
  const wear = finite(s.calc.wearCost) ? s.calc.wearCost : Math.max(0, s.reward - s.calc.priceCost - demand - loss - s.net);
  return {
    reward: s.reward, price: s.calc.priceCost, wear, demand, loss, net: s.net,
  };
}

/** The sums of a month (or of everything). All figures are numbers; low and high are null until a discharge is counted. */
const emptyEntry = () => ({
  reward: 0, price: 0, wear: 0, demand: 0, loss: 0, net: 0, count: 0, // sessions that can be split
  withNet: 0, plus: 0, unknown: 0, // sessions with a net, those that gave a plus, those with no parts
  bKwh: 0, bReward: 0, bCost: 0, bCount: 0, bNear: 0, bBelow: 0, low: null, high: null, // a battery's discharges
});

/** Adds one session to the sums of an entry. A session with no net is not counted. */
function foldInto(entry, s) {
  if (!s || !finite(s.net)) return entry;
  entry.withNet += 1;
  if (s.net > 0) entry.plus += 1;
  const p = partsOf(s);
  if (!p) {
    entry.unknown += 1;
    return entry;
  }
  entry.reward += p.reward;
  entry.price += p.price;
  entry.wear += p.wear;
  entry.demand += p.demand;
  entry.loss += p.loss;
  entry.net += p.net;
  entry.count += 1;
  // Per kWh only for a battery's own part: a car's share of the reward is not mixed in.
  const parts = deviceParts(s);
  if (parts.length) {
    for (const b of parts.filter((x) => x.kind === 'battery' && x.discharged > 0)) {
      const k = perKwhOf(b, finite(b.wear) ? b.wear : 0);
      entry.bKwh += b.discharged;
      entry.bReward += b.reward;
      entry.bCost += b.priceCost + b.wearCost + (finite(b.lossCost) ? b.lossCost : 0);
      entry.bCount += 1;
      if (k.got < k.need) entry.bBelow += 1;
      if (Math.abs(k.got - k.need) <= NEAR * k.need) entry.bNear += 1;
      if (entry.low === null || k.need < entry.low) entry.low = k.need;
      if (entry.high === null || k.need > entry.high) entry.high = k.need;
    }
  } else if (finite(s.calc.discharged) && s.calc.discharged > 0) {
    entry.bKwh += s.calc.discharged;
    entry.bReward += p.reward;
    entry.bCost += p.price + p.wear + p.loss;
  }
  return entry;
}

/** One entry plus another. */
function mergeEntry(a, b) {
  const out = { ...a };
  for (const k of ['reward', 'price', 'wear', 'demand', 'loss', 'net', 'count', 'withNet', 'plus', 'unknown', 'bKwh', 'bReward', 'bCost', 'bCount', 'bNear', 'bBelow']) {
    out[k] = (a[k] || 0) + (b[k] || 0);
  }
  const pick = (x, y, better) => (x === null || x === undefined ? (y ?? null) : (y === null || y === undefined ? x : better(x, y)));
  out.low = pick(a.low, b.low, Math.min);
  out.high = pick(a.high, b.high, Math.max);
  return out;
}

/** What is saved in the archive: rounded, so that it stays small. */
const stored = (e) => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v === null ? null : r4(v)]));

/**
 * Folds sessions that fell out of the history into the archive: { 'YYYY-MM': entry }. monthOf(ms) gives
 * the month of a session. Returns a new archive.
 */
function foldSessions(archive, sessions, monthOf) {
  const out = { ...(archive || {}) };
  for (const s of sessions || []) {
    if (!s || !finite(s.net)) continue;
    const key = monthOf(s.endedAt || s.startedAt || Date.now());
    if (!MONTH_RE.test(key)) continue;
    out[key] = stored(foldInto({ ...emptyEntry(), ...(out[key] || {}) }, s));
  }
  return out;
}

function finish(e) {
  return {
    reward: round2(e.reward),
    price: round2(e.price),
    wear: round2(e.wear),
    demand: round2(e.demand),
    loss: round2(e.loss || 0),
    net: round2(e.net),
    count: e.count,
    // How much of the reward the wear took, in whole percent (null when there is no reward).
    wearShare: e.reward > 0 ? Math.round((e.wear / e.reward) * 100) : null,
  };
}

/**
 * sessions: [{ reward, net, calc, date: 'YYYY-MM-DD' (local), when }]; today: 'YYYY-MM-DD'; archive: what
 * foldSessions has kept of the sessions that are no longer in the list (only for the whole home).
 * Returns { month, all, months, unknown, withNet, archived, since, profitableShare, best, worst, perKwh, limit } where
 *   month/all: the split of this month and of all sessions that can be split,
 *   months: the split for each month, newest first (at most 24),
 *   unknown: sessions with a net but no saved parts,
 *   archived: how many sessions are in the sums only, and `since` the first month they cover,
 *   profitableShare: whole percent of the sessions with a net that gave a plus (null with none),
 *   best/worst: { when, net } of the best and the worst session in the list,
 *   perKwh: { reward, breakEven } per kWh discharged (null with none),
 *   limit: what the discharges needed per kWh, lowest to highest, and how many sat close to it or below.
 */
function breakdown(sessions, today, archive = {}) {
  const list = sessions || [];
  const withNet = list.filter((s) => s && finite(s.net));
  const byMonth = new Map();
  for (const [key, entry] of Object.entries(archive || {})) {
    if (MONTH_RE.test(key) && entry && typeof entry === 'object') byMonth.set(key, { ...emptyEntry(), ...entry });
  }
  const archivedCount = [...byMonth.values()].reduce((sum, e) => sum + (e.withNet || 0), 0);
  for (const s of withNet) {
    const key = String(s.date || '').slice(0, 7);
    // A session with no date has no month: it is in "all" but in no month.
    const target = key ? (byMonth.get(key) || byMonth.set(key, emptyEntry()).get(key)) : null;
    if (target) foldInto(target, s);
  }
  const undated = withNet.filter((s) => !String(s.date || '').slice(0, 7));
  const total = [...byMonth.values()].reduce((sum, e) => mergeEntry(sum, e), emptyEntry());
  for (const s of undated) foldInto(total, s);
  const keys = [...byMonth.keys()].sort((a, b) => (a < b ? 1 : -1));
  const months = keys.slice(0, 24).map((key) => ({ month: key, ...finish(byMonth.get(key)) }));
  const thisKey = String(today || '').slice(0, 7);
  const month = months.find((m) => m.month === thisKey) || { month: thisKey, ...finish(emptyEntry()) };
  const ranked = [...withNet].sort((a, b) => b.net - a.net);
  const pick = (s) => (s ? { when: s.when || '', net: s.net } : null);
  return {
    month,
    all: finish(total),
    months,
    unknown: total.unknown,
    withNet: total.withNet,
    archived: archivedCount,
    since: archivedCount > 0
      ? Object.entries(archive).filter(([k, e]) => MONTH_RE.test(k) && e && e.withNet > 0).map(([k]) => k).sort()[0] || null
      : null,
    profitableShare: total.withNet ? Math.round((total.plus / total.withNet) * 100) : null,
    best: pick(ranked[0]),
    worst: withNet.length > 1 ? pick(ranked[ranked.length - 1]) : null,
    perKwh: total.bKwh > 0 ? { reward: round2(total.bReward / total.bKwh), breakEven: round2(total.bCost / total.bKwh) } : null,
    limit: total.bCount
      ? {
        count: total.bCount, near: total.bNear, below: total.bBelow, low: round2(total.low), high: round2(total.high),
      }
      : null,
  };
}

/**
 * The net of a year and its parts (#13), from the months of `breakdown` (month: 'YYYY-MM'): { net, reward, price,
 * wear, demand, loss, count } over the sessions that saved their figures, or null when no month of the year has any.
 * Only the newest 24 months are in the list, so a year older than that is not complete: the caller asks for the year that just ended.
 */
function yearOf(months, year) {
  const own = (months || []).filter((m) => m && String(m.month).startsWith(`${year}-`) && m.count > 0);
  if (!own.length) return null;
  const sum = (k) => round2(own.reduce((t, m) => t + (finite(m[k]) ? m[k] : 0), 0));
  return {
    year, net: sum('net'), reward: sum('reward'), price: sum('price'), wear: sum('wear'), demand: sum('demand'), loss: sum('loss'), count: own.reduce((t, m) => t + m.count, 0),
  };
}

/**
 * The same sums for the sessions that ended on the days from..to (inclusive, 'YYYY-MM-DD'), for the daily and
 * weekly cards (#8, #9). sessions: [{ reward, net, calc, date: local day of the end }]. Only sessions that saved
 * their figures count; null when there are none.
 */
function rangeOf(sessions, from, to) {
  const parts = (sessions || []).filter((s) => s && s.date >= from && s.date <= to).map(partsOf).filter(Boolean);
  if (!parts.length) return null;
  const sum = (k) => round2(parts.reduce((t, p) => t + p[k], 0));
  return {
    from, to, net: sum('net'), reward: sum('reward'), price: sum('price'), wear: sum('wear'), demand: sum('demand'), loss: sum('loss'), count: parts.length,
  };
}

/**
 * Is a net over the days from..to missing sessions (#34)? 'pending' when a session of those days waits for its net,
 * 'trimmed' when the saved sessions (newest first, at most `max`) are full and reach back to `from` or further, so
 * older sessions of the range may have left the list. null when nothing is missing. Both sessions and pending: [{ date }].
 */
function rangeGap(sessions, pending, from, to, max) {
  const list = Array.isArray(sessions) ? sessions : [];
  if ((pending || []).some((s) => s && s.date >= from && s.date <= to)) return 'pending';
  const oldest = list[list.length - 1];
  if (list.length >= max && oldest && oldest.date >= from) return 'trimmed';
  return null;
}

/** Archive entries that are safe to keep or restore: every figure a number. */
function archiveOk(value) {
  return Object.entries(value).every(([key, e]) => MONTH_RE.test(key) && e && typeof e === 'object' && !Array.isArray(e)
    && Object.entries(e).every(([k, v]) => {
      if (k === 'low' || k === 'high') return v === null || (finite(v) && v >= 0);
      return finite(v) && (k === 'net' || v >= 0); // only the net can be below zero
    }) && consistent(e));
}

/** The counts of an entry must fit each other, or the shares and the limit would be nonsense. */
function consistent(e) {
  const whole = ['count', 'withNet', 'plus', 'unknown', 'bCount', 'bNear', 'bBelow'];
  if (!whole.every((k) => e[k] === undefined || Number.isInteger(e[k]))) return false;
  const n = (k) => e[k] || 0;
  if (n('plus') > n('withNet') || n('count') + n('unknown') > n('withNet')) return false;
  if (n('bNear') > n('bCount') || n('bBelow') > n('bCount')) return false;
  return n('bCount') === 0 || (finite(e.low) && finite(e.high) && e.low <= e.high);
}

module.exports = {
  breakdown, yearOf, rangeOf, rangeGap, partsOf, foldSessions, archiveOk,
};
