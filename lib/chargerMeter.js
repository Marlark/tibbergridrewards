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

module.exports = {
  addReading, meterAt, energyBetween, GRACE_MS, KEEP_MS, MAX_READINGS,
};
