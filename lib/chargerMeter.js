'use strict';

/**
 * The energy that a charger really gave a car during a session (profit estimate of the car).
 *
 * Tibber does not report the car's energy, and minutes × the charging power overshoots when the car charges
 * slower than its setting or not at all (a full car). A flow gives the charger's total energy meter (kWh, counting up)
 * when it changes, and best also on a timer; the readings are kept here, and the energy of a session is the meter at
 * its end minus the meter at its start.
 *
 * The meter is a STEP: a reading is { t, kwh, to }, and the meter had that value from t until the next reading. `to` is
 * the last time the same value was given again (a timer), so that a rest is known as a rest. Silence is not zero: a
 * time that is more than GRACE_MS after the last time a value was given, with no later reading to tell when it changed,
 * is not known, and the estimate then counts as it did before (minutes × power), which errs on the side of too high a cost.
 *
 * Pure functions. The list is kept in time order.
 */

const GRACE_MS = 10 * 60 * 1000; // how long a value is trusted after the last time it was given
const KEEP_MS = 48 * 3600 * 1000;
const MAX_READINGS = 2000;
const MAX_KW = 50; // a faster rise than this is a faulty reading (the charging power setting stops at 50 kW)
const MAX_KWH = 1e7;
const SAME_KWH = 0.001; // a difference of at most this is the same value

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** The list with a reading added (at time `at`, in ms), or the same list for a value that is no meter value. */
function addReading(list, at, kwh) {
  if (!finite(at) || !finite(kwh) || kwh < 0 || kwh > MAX_KWH) return list;
  const old = Array.isArray(list) ? list.filter((r) => r && finite(r.t) && finite(r.kwh) && finite(r.to)) : [];
  const last = old[old.length - 1];
  let out;
  if (last && at < last.to) {
    return old; // a reading from the past: the list keeps its order
  } else if (!last || kwh < last.kwh - SAME_KWH) {
    out = [{ t: at, kwh, to: at }]; // the first, or a meter that went down: nothing before it can be used
  } else if (kwh - last.kwh <= SAME_KWH) {
    out = [...old.slice(0, -1), { ...last, to: at }]; // the same value: it has held until now
  } else {
    out = [...old, { t: at, kwh, to: at }];
  }
  return out.filter((r) => r.to >= at - KEEP_MS).slice(-MAX_READINGS);
}

/** The meter at time `ms`, or null when the readings do not tell. */
function meterAt(list, ms) {
  if (!Array.isArray(list) || !list.length || !finite(ms) || ms < list[0].t) return null;
  for (let i = 0; i < list.length; i += 1) {
    const next = list[i + 1];
    if (next && ms >= next.t) continue;
    // ms lies after reading i, and before the next one (if any).
    const r = list[i];
    return ms <= r.to + GRACE_MS ? r.kwh : null;
  }
  return null;
}

/** kWh given between two times, or null (no readings that cover them, a meter that went down, or an impossible rise). */
function energyBetween(list, from, to) {
  if (!finite(from) || !finite(to) || to <= from) return null;
  const a = meterAt(list, from);
  const b = meterAt(list, to);
  if (a === null || b === null || b < a - SAME_KWH) return null;
  const kwh = Math.max(0, b - a);
  if (kwh > MAX_KW * ((to - from) / 3600000) + 0.1) return null;
  return Math.round(kwh * 1000) / 1000;
}

const median = (values) => {
  const list = [...values].sort((a, b) => a - b);
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
};

// --- The car's real charging power (#13): a suggestion for the setting car_kw, never applied by the app. ---

const PEAK_MIN_MS = 15 * 60 * 1000; // a window shorter than this says little: the meter counts in steps
const PEAK_MIN_KWH = 1; // nor does a window with less energy than this
const PEAK_DAYS = 14;

/**
 * The charging power per day in the readings: [{ date, kw }]. The meter counts up, so between two readings the
 * average power is exact: for each reading, the shortest window from it that is at least PEAK_MIN_MS long and gave
 * at least PEAK_MIN_KWH. A reading's time is when the flow ran, which can be a little late; the highest window would
 * pick the most stretched one, so a day gives the MEDIAN of its windows (most of a charge is at full power).
 * dayOf(ms) gives the local date of the window's end.
 */
function dayPeaks(list, dayOf) {
  const rows = Array.isArray(list) ? list.filter((r) => r && finite(r.t) && finite(r.kwh)) : [];
  const byDay = new Map();
  for (let i = 0; i < rows.length; i += 1) {
    for (let j = i + 1; j < rows.length; j += 1) {
      const ms = rows[j].t - rows[i].t;
      const kwh = rows[j].kwh - rows[i].kwh;
      if (kwh < 0) break; // a meter that went down: nothing over it counts
      if (ms < PEAK_MIN_MS || kwh < PEAK_MIN_KWH) continue;
      const kw = kwh / (ms / 3600000);
      if (kw <= MAX_KW) {
        const date = dayOf(rows[j].t);
        byDay.set(date, [...(byDay.get(date) || []), kw]);
      }
      break; // the shortest window from reading i is enough
    }
  }
  return [...byDay.entries()].map(([date, list]) => ({ date, kw: Math.round(median(list) * 10) / 10 }));
}

/**
 * The kept days ({ date: kw }) with new ones put in, at most PEAK_DAYS days. A new figure replaces the old one
 * only for days from `since` (yesterday): the readings of an older day are dropping out of the 48 hours, and
 * what is left of it gives another figure.
 */
function keepPeaks(kept, peaks, since = '') {
  const out = {};
  for (const [date, kw] of Object.entries(kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {})) {
    if (finite(kw) && kw > 0 && kw <= MAX_KW) out[date] = kw;
  }
  for (const p of peaks || []) if (p && finite(p.kw) && p.kw > 0 && (p.date >= since || !(p.date in out))) out[p.date] = p.kw;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, PEAK_DAYS));
}

/** The suggestion: { kw (the median of the days' peaks), days } or null without any. */
function suggestedKw(kept) {
  const list = Object.values(kept && typeof kept === 'object' ? kept : {}).filter((v) => finite(v) && v > 0);
  if (!list.length) return null;
  return { kw: Math.round(median(list) * 10) / 10, days: list.length };
}

/** How long a plugged-in car may go without a meter value before the flow counts as silent (#14). */
const SILENT_MS = 10 * 60 * 1000;

/**
 * Has the flow that gives the charger's meter gone silent (#14)? Only a car that is plugged in counts, and only one that
 * has had readings (without them the user does not use the card). The silence runs from the last value given, but not
 * from before the car was plugged in (`since`, ms; the app's own count of how long it has seen the car plugged in).
 * A car that is plugged in but not charging gives no values, so it is not silent (#36): `charging` must be true. The
 * caller passes `since` as the time it saw the car plugged in AND charging. Without `charging` in the call, the old
 * rule (plugged in is enough) holds.
 * Returns { silent, minutes, last } where last is the time of the last value (ms) or null.
 */
function meterSilence(list, { pluggedIn, charging, since, now }) {
  const rows = Array.isArray(list) ? list.filter((r) => r && finite(r.to)) : [];
  const last = rows.length ? rows[rows.length - 1].to : null;
  if (last === null || pluggedIn !== true || charging === false || !finite(now)) return { silent: false, minutes: 0, last };
  const from = finite(since) ? Math.max(last, since) : last;
  const quiet = now - from;
  return { silent: quiet >= SILENT_MS, minutes: Math.max(0, Math.floor(quiet / 60000)), last };
}

module.exports = {
  meterSilence, SILENT_MS, addReading, meterAt, energyBetween, dayPeaks, keepPeaks, suggestedKw, GRACE_MS, KEEP_MS, MAX_READINGS, PEAK_MIN_MS, PEAK_MIN_KWH,
};
