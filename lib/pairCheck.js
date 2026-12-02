'use strict';

/**
 * The checklist in the pairing (#54): opens a short connection for the account, waits
 * for the first update of each home (at most timeoutMs) and closes it. Nothing is kept.
 * Subscription can be replaced in tests.
 */

const GridRewardSubscription = require('./GridRewardSubscription');
const { evaluate } = require('./checklist');

/**
 * Returns [{ homeId, title, result }]: result is the checklist (lib/checklist.js) or
 * null when no update came. error: set when the connection itself failed.
 */
async function checkHomes({
  client, homes, homey, log = () => {}, timeoutMs = 20000, Subscription = GridRewardSubscription,
}) {
  const ids = homes.map((h) => h.id);
  if (!ids.length) return { error: null, homes: [] };
  const got = new Map();
  let error = null;
  const sub = new Subscription({ client, homeId: ids[0], homey, log });
  for (const id of ids.slice(1)) sub.addHome(id);
  await new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (timer) homey.clearTimeout(timer);
      resolve();
    };
    sub.on('data', (status, homeId) => {
      got.set(homeId || (status && status.homeId), status);
      if (ids.every((id) => got.has(id))) finish();
    });
    sub.on('error', (err) => {
      // A failed login or a changed API will not get better by waiting.
      error = err && err.message ? String(err.message) : String(err);
      finish();
    });
    timer = homey.setTimeout(finish, timeoutMs);
    sub.start();
  });
  sub.stop();
  return {
    error,
    homes: homes.map((h) => ({
      homeId: h.id, title: h.title || h.id, result: got.has(h.id) ? evaluate(got.get(h.id)) : null,
    })),
  };
}

module.exports = { checkHomes };
