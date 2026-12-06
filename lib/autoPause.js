'use strict';

/**
 * Automatic pause (#14), the observing stage. NOTHING here writes to Tibber.
 *
 * The idea: when the battery's break-even reward (what a kWh from the battery must give to pay off, `breakEven`
 * in lib/profit.js) lies above what the battery's own sessions usually gave per kWh, a session would not pay, and the
 * battery could be put in basic mode (Smart Control off) until it pays again. This module only SAYS what it would
 * do, so that a month of evidence can be collected before anything is switched.
 *
 * The reference is the LOWER QUARTILE of the reward per kWh discharged in the battery's recent sessions, not the average (a figure for
 * the weak sessions: three quarters of the sessions gave more). Note: when a car and a battery share a session, each is credited an equal
 * part of the reward (the home device splits it so), which leans towards 'pause'. This must be settled before anything is switched.
 * It is not the average:
 * the average hides the weak sessions, and they are what a pause is for. It needs at least MIN_SESSIONS sessions.
 *
 * The break-even falls to about 0 every evening, so a bare threshold would switch back and forth. Hence a band
 * (pause above the reference + BAND, resume below the reference − BAND), a minimum hold time, and a limit on changes a day.
 *
 * Pure functions.
 */

const MIN_SESSIONS = 8; // fewer sessions than this: no reference, no advice
const MAX_SESSIONS = 30; // the newest sessions that count
const MIN_KWH = 0.3; // a discharge of less than this says nothing about the reward per kWh
const BAND = 0.1; // 10 % either side of the reference
const HOLD_MS = 60 * 60 * 1000; // after a change, no new one for this long
const MAX_CHANGES = 6; // in 24 hours
const DAY_MS = 24 * 3600 * 1000;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** The reward per kWh discharged of this battery in each of its sessions, newest first (history: newest first). */
function rewardPerKwh(history, deviceId) {
  const out = [];
  for (const s of history || []) {
    const parts = s && s.calc && Array.isArray(s.calc.parts) ? s.calc.parts : [];
    for (const p of parts) {
      if (p && p.id === deviceId && p.kind === 'battery' && finite(p.reward) && finite(p.discharged) && p.discharged >= MIN_KWH) {
        out.push(p.reward / p.discharged);
      }
    }
    if (out.length >= MAX_SESSIONS) break;
  }
  return out.slice(0, MAX_SESSIONS);
}

/**
 * { value, count }: the lower quartile of the values (the value at a quarter of the way up the sorted list), or
 * { value: null, count } with fewer than MIN_SESSIONS.
 */
function reference(values) {
  const list = (values || []).filter(finite).sort((a, b) => a - b);
  if (list.length < MIN_SESSIONS) return { value: null, count: list.length };
  const i = Math.floor((list.length - 1) * 0.25);
  return { value: Math.round(list[i] * 100) / 100, count: list.length };
}

/**
 * What to do: { action: 'pause' | 'resume' | 'keep', reason }.
 * breakEven, reference: money per kWh (null when not known). paused: whether the battery is paused (by the app,
 * or in the observing stage as if it were). since: when that last changed (ms). changes: the times of the changes
 * (ms), of which those in the last 24 hours count. now: ms.
 * reasons for 'keep': 'no_break_even', 'no_reference', 'hold', 'limit', 'inside' (inside the band, or on the right side already).
 */
function decide({
  breakEven, reference: ref, paused = false, since = 0, changes = [], now,
}) {
  if (!finite(breakEven)) return { action: 'keep', reason: 'no_break_even' };
  // A reference of 0 is a real answer (the weak sessions gave nothing per kWh): only 'not known' blocks.
  if (!finite(ref) || ref < 0) return { action: 'keep', reason: 'no_reference' };
  if (finite(since) && since > 0 && now - since < HOLD_MS) return { action: 'keep', reason: 'hold' };
  const recent = (changes || []).filter((t) => finite(t) && now - t < DAY_MS).length;
  if (recent >= MAX_CHANGES) return { action: 'keep', reason: 'limit' };
  if (!paused && breakEven > ref * (1 + BAND)) return { action: 'pause', reason: 'above' };
  if (paused && breakEven < ref * (1 - BAND)) return { action: 'resume', reason: 'below' };
  return { action: 'keep', reason: 'inside' };
}

module.exports = {
  rewardPerKwh, reference, decide, MIN_SESSIONS, MAX_SESSIONS, MIN_KWH, BAND, HOLD_MS, MAX_CHANGES,
};
