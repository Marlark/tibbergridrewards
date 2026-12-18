'use strict';

/**
 * Suspect sessions (#6): a session whose figures look wrong. It is only marked, never left out of any sum.
 *
 * Two checks, both on the battery part of a session (lib/recalc.js saves one part per car or battery). A battery that
 * charged (the part has chargeKw above 0), or a session on excess power, is left out of both: it was meant to take energy
 * in, so a reward with little or no discharge is normal there.
 *  - 'no_energy': a real reward but no kWh discharged, so the energy is probably missing.
 *  - 'low' / 'high': the reward per kWh lies far outside what this battery usually gets. 'low' is under a quarter of
 *    the lower quartile (the reference of lib/autoPause.js); 'high' is over four times the upper quartile.
 * The second check needs MIN_SESSIONS sessions of the same battery. The reference is the quartiles of this
 * battery's own sessions (the lower one is the same measure as lib/autoPause.js). Pure functions.
 */

const { MIN_SESSIONS, MIN_KWH } = require('./autoPause');

const MIN_REWARD = 1; // under this much reward, a missing discharge says nothing
const ZERO_KWH = 0.05; // under this, the battery did not discharge
const LOW_FACTOR = 0.25;
const HIGH_FACTOR = 4;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

const partsOf = (s) => (s && s.calc && Array.isArray(s.calc.parts) ? s.calc.parts : []);
const isBattery = (p) => p && p.kind === 'battery' && typeof p.id === 'string';

/** A session on excess power, or a battery part that charged: the battery was to take energy in. */
const charging = (s, p) => String((s && s.reason) || '').split(',')[0].trim() === 'excess' || (finite(p.chargeKw) && p.chargeKw > 0);

/** The value a quarter of the way up (q = 0.25) or three quarters (q = 0.75) of a sorted list. */
function quantile(sorted, q) {
  return sorted[Math.floor((sorted.length - 1) * q)];
}

/** { [batteryId]: { low, high } } from all the saved sessions; a battery with fewer than MIN_SESSIONS has none. */
function referencesOf(history) {
  const values = {};
  for (const s of history || []) {
    for (const p of partsOf(s)) {
      if (isBattery(p) && !charging(s, p) && finite(p.reward) && finite(p.discharged) && p.discharged >= MIN_KWH) {
        (values[p.id] = values[p.id] || []).push(p.reward / p.discharged);
      }
    }
  }
  const out = {};
  for (const [id, list] of Object.entries(values)) {
    if (list.length < MIN_SESSIONS) continue;
    const sorted = list.sort((a, b) => a - b);
    out[id] = { low: quantile(sorted, 0.25), high: quantile(sorted, 0.75) };
  }
  return out;
}

/** null, or { code: 'no_energy' | 'low' | 'high', value?, ref? } (money per kWh, two decimals) for one session. */
function suspectOf(session, refs) {
  for (const p of partsOf(session)) {
    if (!isBattery(p) || charging(session, p) || !finite(p.reward) || !finite(p.discharged)) continue;
    if (p.reward >= MIN_REWARD && p.discharged < ZERO_KWH) return { code: 'no_energy' };
    if (p.discharged < MIN_KWH) continue;
    const ref = refs && refs[p.id];
    if (!ref) continue;
    const value = p.reward / p.discharged;
    const round = (v) => Math.round(v * 100) / 100;
    if (ref.low > 0 && value < ref.low * LOW_FACTOR) return { code: 'low', value: round(value), ref: round(ref.low) };
    if (ref.high > 0 && value > ref.high * HIGH_FACTOR) return { code: 'high', value: round(value), ref: round(ref.high) };
  }
  return null;
}

/** One answer per session of the list, in the same order. */
function suspectList(history) {
  const refs = referencesOf(history);
  return (history || []).map((s) => suspectOf(s, refs));
}

module.exports = {
  suspectOf, suspectList, referencesOf, MIN_REWARD, ZERO_KWH, LOW_FACTOR, HIGH_FACTOR,
};
