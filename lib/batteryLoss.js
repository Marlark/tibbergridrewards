'use strict';

/**
 * The battery's real loss (#16), measured from Tibber's quarters. A suggestion only: the setting
 * "Battery loss" (`battery_loss`, 0 by default) is never changed by the app.
 *
 * Energy in = energy out + what is still stored + what was lost. Per quarter, Tibber gives the energy
 * charged and discharged (`actual`) and the charge level (`actualSoc`). Only quarters that have a charge
 * level at their start AND at their end are counted, the same pairing as the check of the energy's unit
 * (lib/energyCheck.js): then the change of the charge level belongs to exactly the energy that was counted.
 * Over several days:
 *
 *   loss = 1 − (discharged + Δcharge level × capacity) / charged
 *
 * The figure includes everything the battery loses: the round trip, the inverter and the standby drain.
 * It depends on the capacity entered: a capacity that is wrong gives a wrong loss (often below 0).
 *
 * Pure functions.
 */

const QUARTER_MS = 15 * 60 * 1000;
const FINAL_AFTER_MS = 30 * 60 * 1000; // Tibber may still change the latest quarters
const KEEP_DAYS = 30;
const MIN_DAYS = 5;
const MIN_CHARGED = 20; // kWh in total
const MAX_LOSS = 0.3; // a loss above this is not believed (a wrong capacity or unit)
const MIN_LOSS = -0.02; // a little below 0 is rounding; more is a wrong capacity

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const round3 = (v) => Math.round(v * 1000) / 1000;

/**
 * One day's sample from the quarters that have happened: { charged, discharged (kWh), socChange (% points),
 * quarters }. flow: [{ time, charged, discharged }] in Wh per quarter; soc: [{ time, soc }].
 * from/to (ms): only quarters that start in [from, to) count (the local day).
 */
function sampleOf({
  flow = [], soc = [], now, from = -Infinity, to = Infinity,
}) {
  const energy = new Map((flow || []).map((q) => [Date.parse(q && q.time), q]));
  const levels = (soc || []).map((p) => ({ t: Date.parse(p && p.time), soc: p && p.soc }))
    .filter((p) => Number.isFinite(p.t) && finite(p.soc))
    .sort((a, b) => a.t - b.t);
  let charged = 0;
  let discharged = 0;
  let socChange = 0;
  let quarters = 0;
  for (let i = 0; i + 1 < levels.length; i += 1) {
    const a = levels[i];
    const b = levels[i + 1];
    if (b.t - a.t !== QUARTER_MS || a.t < from || a.t >= to || b.t + FINAL_AFTER_MS > now || !energy.has(a.t)) continue;
    const q = energy.get(a.t);
    const c = Number(q.charged) || 0;
    const d = Number(q.discharged) || 0;
    if (c < 0 || d < 0) continue;
    charged += c / 1000;
    discharged += d / 1000;
    socChange += b.soc - a.soc;
    quarters += 1;
  }
  return {
    charged: round3(charged), discharged: round3(discharged), socChange: Math.round(socChange * 10) / 10, quarters,
  };
}

/** The kept samples with today's (date: YYYY-MM-DD) put in, newest first, at most KEEP_DAYS. */
function keep(samples, date, sample) {
  const old = Array.isArray(samples) ? samples.filter((s) => s && typeof s.date === 'string' && s.date !== date
    && finite(s.charged) && finite(s.discharged) && finite(s.socChange)) : [];
  const list = sample && sample.quarters > 0 ? [{ date, ...sample }, ...old] : old;
  return list.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, KEEP_DAYS);
}

/**
 * The measured loss: { loss (0..1), percent, days, charged } or { unclear: reason } with reason one of
 * 'capacity' (no capacity entered), 'unit' (the check of the energy's unit does not fit), 'days' (too few
 * days or too little energy yet), 'range' (a result that cannot be right: check the capacity).
 * unitFits: the verdict of lib/energyCheck.js (true, false, or null when not known yet).
 */
function lossOf(samples, capacity, unitFits) {
  if (!(capacity > 0)) return { unclear: 'capacity' };
  if (unitFits === false) return { unclear: 'unit' };
  const list = Array.isArray(samples) ? samples.filter((s) => s && finite(s.charged) && finite(s.discharged) && finite(s.socChange)) : [];
  const charged = list.reduce((t, s) => t + s.charged, 0);
  const discharged = list.reduce((t, s) => t + s.discharged, 0);
  const stored = (list.reduce((t, s) => t + s.socChange, 0) / 100) * capacity;
  if (list.length < MIN_DAYS || charged < MIN_CHARGED) {
    return { unclear: 'days', days: list.length, charged: Math.round(charged) };
  }
  const loss = 1 - (discharged + stored) / charged;
  if (loss < MIN_LOSS || loss > MAX_LOSS) return { unclear: 'range', percent: Math.round(loss * 100), days: list.length };
  const clamped = Math.max(0, loss);
  return {
    loss: round3(clamped), percent: Math.round(clamped * 100), days: list.length, charged: Math.round(charged),
  };
}

module.exports = {
  sampleOf, keep, lossOf, KEEP_DAYS, MIN_DAYS, MIN_CHARGED, MAX_LOSS,
};
