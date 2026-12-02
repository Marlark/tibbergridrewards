'use strict';

/**
 * "No Grid Rewards session for X days" (#15).
 *
 * watch = { since: ms | null, lastMin: number, seen: boolean }, kept in the device
 * store. `since` is when the quiet period began: the start of the app's first look,
 * or the moment the last session was seen. `seen` says that the home has been
 * available at some time since then; before that, nothing is wrong (no car was
 * plugged in), so nothing fires.
 *
 * step() is called once a minute and returns { fromMin, toMin } for the minutes
 * since the last step. A flow with a threshold of T minutes runs when
 * fromMin < T <= toMin, exactly once per quiet period (the same as lib/unavailable.js).
 */
function step(watch, {
  gridState, connected = true, now, lastSessionAt = null,
}) {
  let w = { since: null, lastMin: 0, seen: false, ...(watch || {}) };
  // A session the app did not see (it began and ended between two looks, or during a
  // break in the connection) is still in the history: the period starts after it.
  if (typeof lastSessionAt === 'number' && w.since !== null && lastSessionAt > w.since) {
    w = { since: lastSessionAt, lastMin: 0, seen: false };
  }
  if (gridState === 'delivering') return { watch: { since: now, lastMin: 0, seen: false }, fire: null };
  if (w.since === null) return { watch: { since: now, lastMin: 0, seen: gridState === 'available' }, fire: null };
  const seen = w.seen || gridState === 'available';
  // While the connection is down the state is old, and the "unavailable for" card
  // covers that case: nothing runs (the time still goes by, so it runs when the connection is back).
  if (!connected || !seen) return { watch: { ...w, seen }, fire: null };
  const toMin = Math.floor((now - w.since) / 60000);
  if (toMin <= w.lastMin) return { watch: { ...w, seen }, fire: null };
  return { watch: { since: w.since, lastMin: toMin, seen }, fire: { fromMin: w.lastMin, toMin } };
}

/**
 * After a restart: thresholds passed while the app was stopped do not fire
 * afterwards, as with "unavailable for". `since` is kept.
 */
function restore(saved, now) {
  if (!saved || typeof saved.since !== 'number') return { since: null, lastMin: 0, seen: false };
  const seen = saved.seen === true;
  return { since: saved.since, lastMin: seen ? Math.floor((now - saved.since) / 60000) : 0, seen };
}

// A step wider than this is a catch-up: the home became available after a long quiet.
const CATCH_UP_MIN = 2;

/**
 * Run listener check for a flow with args.days. After a catch-up only the largest
 * threshold that has passed runs (#69): flows for 1, 2 and 7 days do not all run at
 * once, only the one for 7. The thresholds are whole days, so exactly one lies in
 * the last day of the step.
 */
function crossed(fire, days) {
  const threshold = Math.max(1, Math.round(Number(days) * 24 * 60));
  if (!fire || !(fire.fromMin < threshold && threshold <= fire.toMin)) return false;
  if (fire.toMin - fire.fromMin > CATCH_UP_MIN) return threshold > fire.toMin - 24 * 60;
  return true;
}

/** What the store needs to remember: not the minute counter, which changes every minute. */
function persisted(w) {
  return { since: w.since, seen: w.seen };
}

module.exports = {
  step, restore, crossed, persisted,
};
