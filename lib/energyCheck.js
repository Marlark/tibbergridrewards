'use strict';

/**
 * Check the unit of the battery's energy (idea #36). Tibber sends the charged and
 * discharged figure per quarter without a unit. With the battery's capacity, the
 * change of the charge level gives the energy that must have moved, and that is
 * compared with what each unit would give. A report only: no kWh figure in the
 * app is changed by it. Pure functions.
 */

const QUARTER_MS = 15 * 60 * 1000;
// Tibber may still change the latest quarters.
const FINAL_AFTER_MS = 30 * 60 * 1000;
// The charge level must have moved this many % points in total for an answer.
const MIN_SWING = 20;
// The units are a factor of 4 or more apart, so losses of 25 % are allowed.
const MIN_RATIO = 0.75;
const MAX_RATIO = 1.33;
const KEEP_DAYS = 30;

/** kWh in one quarter for each unit the figure could have. */
const UNITS = {
  W: (v) => (v * 0.25) / 1000, // average power
  Wh: (v) => v / 1000, // energy in the quarter
  kWh: (v) => v,
};

/**
 * One day's sample { swing, raw }: the total change of the charge level in %
 * points, and the total net energy figure over the same quarters. Only pairs of
 * charge levels a quarter apart are used, with the energy of the first quarter.
 * flow: the quarters that have happened [{ time, charged, discharged }], soc: the same [{ time, soc }].
 */
function sampleOf({ flow = [], soc = [], now }) {
  const energy = new Map(flow.map((q) => [Date.parse(q.time), (q.charged || 0) - (q.discharged || 0)]));
  const levels = soc.map((p) => ({ t: Date.parse(p.time), soc: p.soc }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.soc))
    .sort((a, b) => a.t - b.t);
  let swing = 0;
  let raw = 0;
  for (let i = 0; i + 1 < levels.length; i += 1) {
    const a = levels[i];
    const b = levels[i + 1];
    if (b.t - a.t !== QUARTER_MS || b.t + FINAL_AFTER_MS > now || !energy.has(a.t)) continue;
    swing += Math.abs(b.soc - a.soc);
    raw += Math.abs(energy.get(a.t));
  }
  return { swing: Math.round(swing * 10) / 10, raw };
}

/**
 * The sample to keep: the one with the largest swing, until it is KEEP_DAYS old.
 * Returns the kept object itself when nothing changes.
 */
function keepBest(kept, sample, date) {
  if (sample.swing < MIN_SWING) return kept || null;
  const old = !kept || (Date.parse(date) - Date.parse(kept.date)) / 86400000 > KEEP_DAYS;
  if (!old && sample.swing <= kept.swing) return kept;
  return { date, swing: sample.swing, raw: sample.raw };
}

/**
 * Which unit fits a sample, with the battery's capacity in kWh:
 * { unit (the closest one), fits, percent (energy by that unit as a share of the
 * energy the charge level shows), swing, date }, or null without a sample.
 */
function verdict(sample, capacity) {
  if (!sample || !(capacity > 0) || !(sample.swing >= MIN_SWING)) return null;
  const expected = (sample.swing / 100) * capacity;
  const closest = Object.entries(UNITS)
    .map(([unit, kwh]) => ({ unit, ratio: kwh(sample.raw) / expected }))
    .sort((a, b) => Math.abs(Math.log(a.ratio || 1e-9)) - Math.abs(Math.log(b.ratio || 1e-9)))[0];
  return {
    unit: closest.unit,
    fits: closest.ratio >= MIN_RATIO && closest.ratio <= MAX_RATIO,
    percent: Math.round(closest.ratio * 100),
    swing: Math.round(sample.swing),
    date: sample.date,
  };
}

module.exports = {
  sampleOf, keepBest, verdict, MIN_SWING,
};
