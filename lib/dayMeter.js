'use strict';

/**
 * Time per day in which something was true, e.g. "no car plugged in" (#1) or
 * "this car plugged in" (#22). Time is summed between observations, as in
 * lib/availability.js: a gap longer than MAX_GAP_MS is not counted, and neither
 * is time after an observation that did not know (flags null).
 *
 * The day that ended is kept, because it is asked for after midnight, and after
 * a restart maybe days later.
 */

const { MAX_GAP_MS } = require('./availability');

const SAVE_EVERY_MS = 60 * 60 * 1000;

const totalsOf = (s) => ({ dayKey: s.dayKey, observedMs: s.observedMs, ms: { ...s.ms } });

/**
 * Account the time since the last observation, then remember flags
 * ({ name: boolean } or null). Returns { state, closed }, where closed holds the
 * totals of the day that ended, or null. Pure.
 */
function step(prev, { flags, now, dayKey }) {
  const p = prev || {};
  const sameDay = p.dayKey === dayKey;
  const closed = !sameDay && p.dayKey ? totalsOf(p) : null;
  const state = sameDay ? { ...p, ms: { ...p.ms } } : { dayKey, observedMs: 0, ms: {} };
  const gap = typeof p.at === 'number' ? now - p.at : 0;
  if (gap > 0 && gap <= MAX_GAP_MS && p.flags) {
    state.observedMs += gap;
    for (const [name, on] of Object.entries(p.flags)) {
      state.ms[name] = (state.ms[name] || 0) + (on ? gap : 0);
    }
  }
  state.at = now;
  state.flags = flags;
  return { state, closed };
}

/** For a device: kept in its store, saved at most once an hour and at a new day. */
class DayMeter {
  constructor(device, storeKey) {
    this.device = device;
    this.storeKey = storeKey;
    const saved = device.getStoreValue(storeKey) || {};
    // What was true before a restart says nothing about the time since.
    this.state = saved.state ? { ...saved.state, flags: null } : null;
    this.closed = saved.closed || null;
    this.savedAt = 0;
  }

  async update(flags, dayKey) {
    const before = this.state && this.state.dayKey;
    const next = step(this.state, { flags, now: Date.now(), dayKey });
    this.state = next.state;
    if (next.closed) this.closed = next.closed;
    if (before !== dayKey || Date.now() - this.savedAt >= SAVE_EVERY_MS) await this.save();
    return this.state;
  }

  /** The totals of a date, whether that day is closed yet or not; else null. */
  totals(date) {
    if (this.state && this.state.dayKey === date) return totalsOf(this.state);
    return this.closed && this.closed.dayKey === date ? this.closed : null;
  }

  async save() {
    this.savedAt = Date.now();
    await this.device.setStoreValue(this.storeKey, { state: this.state, closed: this.closed })
      .catch(this.device.error);
  }
}

module.exports = { step, DayMeter };
