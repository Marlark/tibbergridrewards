'use strict';

/**
 * The battery's discharge power (#15). The break-even asks how many hours the battery's energy
 * lasts: capacity ÷ power. The power used to be 5 kW for every battery. Now it is the highest
 * discharge power seen in Tibber's quarters (energy in a quarter × 4), the highest of each day kept
 * for 14 days, so that one quiet week does not lower it. A measured value below 5 kW is not used, as the
 * peak is only a lower bound of the battery's power: the answer is never below the old 5 kW.
 *
 * The discharge alone counts, not charge and discharge together (that is `peakKw` in lib/profit.js,
 * which is for the demand charge). energyPerQuarter turns what Tibber gives in a quarter into kWh
 * (lib/batteryDay.js), so the unit is changed in one place only.
 *
 * Pure functions.
 */

const DAYS = 14;
const MAX_KW = 25; // a higher value is a faulty reading
const DEFAULT_KW = 5;
const QUARTER_HOURS = 0.25;

/** The highest discharge power in kW in the quarters, or 0 (none, or none that can be right). */
function dischargePeakKw(actual, energyPerQuarter) {
  let peak = 0;
  for (const q of actual || []) {
    const kwh = energyPerQuarter(Number(q && q.discharged) || 0);
    if (!Number.isFinite(kwh) || kwh <= 0) continue;
    const kw = kwh / QUARTER_HOURS;
    if (kw <= MAX_KW) peak = Math.max(peak, kw);
  }
  return peak;
}

/** The days of highest power { 'YYYY-MM-DD': kW } with today's value raised to kw when it is higher; the newest 14 days. */
function recordPeak(days, dayKey, kw) {
  const all = { ...(days && typeof days === 'object' ? days : {}) };
  if (Number.isFinite(kw) && kw > 0 && kw <= MAX_KW && kw > (all[dayKey] || 0)) all[dayKey] = Math.round(kw * 1000) / 1000;
  const keep = Object.keys(all).filter((k) => Number.isFinite(all[k])).sort().slice(-DAYS);
  return Object.fromEntries(keep.map((k) => [k, all[k]]));
}

/** { kw, measured }: the highest of the days when it is above 5 kW, else 5 kW. A too low power gives too many hours and a break-even that is too low, so a measured value can only raise it, and there is no jump. */
function powerOf(days) {
  const peak = Math.max(0, ...Object.values(days && typeof days === 'object' ? days : {}).filter(Number.isFinite));
  return peak > DEFAULT_KW ? { kw: peak, measured: true } : { kw: DEFAULT_KW, measured: false };
}

/** Hours that the capacity lasts at that power; one hour without a capacity. */
function hoursFor(capacity, kw) {
  return capacity > 0 && kw > 0 ? capacity / kw : 1;
}

module.exports = {
  dischargePeakKw, recordPeak, powerOf, hoursFor, DAYS, MAX_KW, DEFAULT_KW,
};
