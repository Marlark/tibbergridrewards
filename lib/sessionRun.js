'use strict';

/**
 * "The session has lasted X minutes" (#19). step() is called once a minute with the running
 * session (or null). It returns { fromMin, toMin } for the minutes since the last step; a flow
 * for X minutes runs when fromMin < X <= toMin, once per session, whatever X is (the same
 * pattern as lib/unavailable.js). Pure.
 *
 * watch = { startedAt, lastMin } is kept in memory only. The first look at a session that has
 * already run for more than a minute (the app was restarted) only remembers the time, so a
 * threshold passed while the app was stopped does not run afterwards.
 */
const FIRST_LOOK_MIN = 1;

function step(watch, session, now) {
  if (!session || !Number.isFinite(session.startedAt)) return { watch: null, fire: null };
  const elapsed = Math.max(0, Math.floor((now - session.startedAt) / 60000));
  if (!watch || watch.startedAt !== session.startedAt) {
    const late = elapsed > FIRST_LOOK_MIN;
    return { watch: { startedAt: session.startedAt, lastMin: late ? elapsed : 0 }, fire: null };
  }
  if (elapsed <= watch.lastMin) return { watch, fire: null };
  return {
    watch: { startedAt: watch.startedAt, lastMin: elapsed },
    fire: { fromMin: watch.lastMin, toMin: elapsed },
  };
}

/** Run listener check for a flow with args.minutes. */
function crossed(fire, minutes) {
  const threshold = Math.max(1, Math.round(Number(minutes)));
  return !!fire && fire.fromMin < threshold && threshold <= fire.toMin;
}

module.exports = { step, crossed };
