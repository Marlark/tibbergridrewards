#!/usr/bin/env node
'use strict';

/**
 * Try the write behind a future flow card that sets the battery's operation mode
 * (Smart Control in the Tibber app). The mutation is the one Donkie/better-tibber
 * uses; it had not been tried on a real battery there.
 *
 *   node tools/battery-mode.js check    does Tibber accept the form of the write?
 *                                       It is sent with a mode that does not exist,
 *                                       so Tibber cannot carry it out.
 *   node tools/battery-mode.js same     CHANGES THE ACCOUNT: writes the mode the
 *                                       battery already has.
 *   node tools/battery-mode.js toggle   CHANGES THE ACCOUNT: switches to the other
 *                                       mode and straight back.
 *   node tools/battery-mode.js --dry-run  show the requests, without logging in
 *
 * Run them in that order, and stop if one gives something unexpected. Every step
 * asks you to type a word before it sends the write, and refuses while the battery
 * works for Grid Rewards or does something the app does not know. Also check that
 * Homey does not show "Delivering" for it. Nothing is retried on its own.
 *
 * During toggle, keep the window open. Ctrl+C and closing the window print what to
 * do; a killed process, a power cut or a lost computer cannot.
 *
 * Asks for e-mail and password. The password is not shown, and neither it nor the
 * login token is printed or saved. Ids and e-mail addresses are hidden in the
 * output, but Tibber's error texts are shown: read them before you share them.
 */

const fs = require('fs');
const { TibberAppClient } = require('../lib/TibberAppClient');
const {
  BATTERY_QUERY, BATTERY_MODE_QUERY, SET_BATTERY_MODE, SUPPORTED_QUERY, batteryVariables, parseBattery,
  parseOperationMode, parseSupportedModes, activityNow, gridRewardsBusy,
} = require('../lib/battery');
const { DISCOVERY_QUERY, findDevices } = require('./api-map');
const { ask, scrub } = require('./charger-info');

const GRAPHQL_URL = 'https://app.tibber.com/v4/gql';
const STEPS = ['check', 'same', 'toggle'];
const NOT_A_MODE = 'NOT_A_MODE';
const READ_BACK_EVERY_MS = 3000;
const READ_BACK_TRIES = 20; // about a minute
const READ_BACK_MS = 60 * 1000; // also when Tibber answers slowly

/** What to do by hand to get the mode back. */
const manual = (original) => `${original === 'BASIC' ? 'TURN OFF' : 'TURN ON'} SMART CONTROL IN THE TIBBER APP NOW`
  + ` (the mode was ${original}).`;

/**
 * Sends a query, or the one mutation, and returns { status, data, errors } as
 * Tibber answered. Not client.query: that drops Tibber's text on HTTP 400.
 */
function makeSend(client, fetchFn = fetch) {
  return async (query, variables = {}) => {
    if (query !== SET_BATTERY_MODE && /\b(mutation|subscription)\b/i.test(query)) {
      throw new Error('This tool sends no other mutation than the battery mode');
    }
    const token = await client.getToken();
    const res = await fetchFn(GRAPHQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => null);
    return {
      status: res.status,
      data: (body && body.data) || null,
      errors: (body && Array.isArray(body.errors) && body.errors.filter(Boolean)) || [],
    };
  };
}

const errorText = (answer) => scrub(answer.errors.map((e) => String(e.message || JSON.stringify(e))).join(' | ')
  || `HTTP ${answer.status}`).slice(0, 600);

/** The data of a read, or an Error with Tibber's text. */
async function read(send, query, variables) {
  const answer = await send(query, variables);
  if (answer.status !== 200 || answer.errors.length || !answer.data) {
    throw new Error(`Could not read from Tibber: ${errorText(answer)}`);
  }
  return answer.data;
}

async function readMode(send, battery) {
  return parseOperationMode(await read(send, BATTERY_MODE_QUERY, { homeId: battery.homeId, deviceId: battery.id }));
}

/** The current mode, the modes Tibber allows and what the battery does now. */
async function readState(send, battery, now) {
  const ids = { homeId: battery.homeId, deviceId: battery.id };
  const current = await readMode(send, battery);
  const allowed = parseSupportedModes(await read(send, SUPPORTED_QUERY, ids));
  const details = parseBattery(await read(send, BATTERY_QUERY, batteryVariables({
    homeId: battery.homeId, batteryId: battery.id, now,
  })), { now });
  return { current, allowed, ...activityNow(details, now) };
}

/** Why nothing may be written now, or null. target: the mode to be written first. */
function refusal({
  current, allowed, activity, others = [],
}, target) {
  if (!current) return 'Tibber does not say which mode the battery has.';
  if (!allowed.includes(current)) return `The current mode ${current} is not listed as allowed, so it may not be possible to switch back.`;
  if (!target) return `There is no single other mode to switch to (allowed: ${allowed.join(', ') || 'none'}).`;
  if (!allowed.includes(target)) return `Tibber does not list ${target} as allowed.`;
  if (!activity) return 'Tibber does not say what the battery does now, so a Grid Rewards session cannot be ruled out.';
  const busy = gridRewardsBusy({ activity, others });
  if (busy && busy.why === 'gridRewards') return `The battery works for Grid Rewards now (${busy.code}). Try again later.`;
  if (busy) return `The app does not know the activity ${activity}, so a Grid Rewards session cannot be ruled out.`;
  return null;
}

/** The mode toggle switches to: the only other allowed one. */
function otherMode({ current, allowed }) {
  const others = allowed.filter((m) => m !== current);
  return others.length === 1 ? others[0] : null;
}

/** One write. Never throws: what happened is then read from the battery. */
async function write(send, battery, mode, log) {
  log(`Writing ${mode} …`);
  try {
    const answer = await send(SET_BATTERY_MODE, { homeId: battery.homeId, deviceId: battery.id, operationMode: mode });
    if (answer.errors.length || answer.status !== 200 || !answer.data) {
      log(`  Tibber did not accept it: ${errorText(answer)}`);
      return false;
    }
    log(`  Tibber answered: ${scrub(JSON.stringify(answer.data))}`);
    return true;
  } catch (err) {
    log(`  No answer (${scrub(err.message)}). It may or may not have been carried out.`);
    return false;
  }
}

/** Reads until the battery has the mode, for about a minute. */
async function waitForMode(send, battery, mode, { log, pause, clock }) {
  let seen = null;
  const until = clock() + READ_BACK_MS;
  for (let i = 0; i < READ_BACK_TRIES && clock() <= until; i += 1) {
    await pause(READ_BACK_EVERY_MS);
    try {
      seen = await readMode(send, battery);
    } catch (err) {
      log(`  ${scrub(err.message)}`);
      continue;
    }
    if (seen === mode) {
      log(`  The battery now has ${mode}.`);
      return true;
    }
  }
  log(`  ${mode} did not show within about a minute. Last read: ${seen || 'nothing'}.`);
  return false;
}

/** Watches for about a minute that the mode stays. false when it does not, or cannot be read. */
async function staysAt(send, battery, mode, { log, pause, clock }) {
  let seen = null;
  const until = clock() + READ_BACK_MS;
  for (let i = 0; i < READ_BACK_TRIES && clock() <= until; i += 1) {
    await pause(READ_BACK_EVERY_MS);
    try {
      seen = await readMode(send, battery);
    } catch (err) {
      log(`  ${scrub(err.message)}`);
      seen = null;
      continue;
    }
    if (seen !== mode) {
      log(`  The battery changed to ${seen || 'an unknown mode'}.`);
      return false;
    }
  }
  return seen === mode;
}

/**
 * The form of the write, with a mode that does not exist. A server that checks its
 * input refuses it before anything runs. That is expected, not known, so the mode
 * is read before and after.
 */
async function check(send, battery, { log, confirm, clock }) {
  const state = await readState(send, battery, clock());
  log(`Current mode: ${state.current || 'unknown'}. Activity: ${state.activity || 'unknown'}.`);
  const why = refusal(state, state.current);
  if (why) {
    log(`Nothing was sent. ${why}`);
    return false;
  }
  log(`This sends the write to your Tibber account with the mode ${NOT_A_MODE}, which does not exist.`);
  if (String(await confirm(`Type ${NOT_A_MODE} to go on: `)).trim() !== NOT_A_MODE) {
    log('Nothing was sent.');
    return false;
  }
  log(`Sending the write with the mode ${NOT_A_MODE}, which does not exist …`);
  const answer = await send(SET_BATTERY_MODE, { homeId: battery.homeId, deviceId: battery.id, operationMode: NOT_A_MODE });
  const text = errorText(answer);
  const after = await readMode(send, battery).catch(() => null);
  const same = after === state.current;
  log(`Mode before: ${state.current}. Mode after: ${after || 'could not be read'}.`);
  if (!same) log(`CHECK THE BATTERY. If the mode is wrong: ${manual(state.current)}`);
  if (!answer.errors.length || answer.data) {
    log(`UNEXPECTED: Tibber did not simply refuse it (HTTP ${answer.status}, data: ${scrub(JSON.stringify(answer.data))}).`);
    log('Check the battery in the Tibber app, and do not go on to the other steps.');
    return false;
  }
  log(`Tibber's answer: ${text}`);
  // An error with a path comes from running the write, not from checking it.
  const ran = answer.errors.some((e) => e.path);
  if (same && !ran && text.includes(NOT_A_MODE) && !/cannot query field|unknown (type|argument|field)|selection/i.test(text)) {
    log('Result: Tibber only objects to the made-up mode, so the form of the write looks right. The mode is as before.');
    return true;
  }
  log('Result: unclear, or Tibber objects to the form of the write. Do not go on; send this output.');
  return false;
}

/**
 * Runs a step for one battery. confirm(question) returns what the user typed.
 * guard(on) marks the time when the battery may be left in the wrong mode.
 * Returns true when the step did what it should.
 */
async function run({
  step, send, battery, confirm, log, pause = (ms) => new Promise((r) => setTimeout(r, ms)),
  clock = () => Date.now(), guard = () => {},
}) {
  if (step === 'check') {
    return check(send, battery, { log, confirm, clock });
  }

  const targetOf = (state) => (step === 'same' ? state.current : otherMode(state));
  const before = await readState(send, battery, clock());
  log(`Current mode: ${before.current || 'unknown'}. Allowed: ${before.allowed.join(', ') || 'none'}. Activity: ${before.activity || 'unknown'}.`);
  const target = targetOf(before);
  let why = refusal(before, target);
  if (why) {
    log(`Nothing was written. ${why}`);
    return false;
  }
  const original = before.current;
  log(step === 'same'
    ? `This writes ${target}, the mode the battery already has, to your Tibber account.`
    : `This changes your Tibber account: ${original} → ${target}, and straight back to ${original}.`);
  log('First check in Homey that the battery does not show "Delivering" (Levererar): this tool cannot see that status.');
  const typed = String(await confirm(`Type ${target} to go on: `)).trim();
  if (typed !== target) {
    log('Nothing was written.');
    return false;
  }
  // Time has passed at the question: look again just before writing.
  const now = await readState(send, battery, clock());
  why = now.current !== original ? `The mode changed to ${now.current || 'unknown'} meanwhile.` : refusal(now, target);
  if (why) {
    log(`Nothing was written. ${why}`);
    return false;
  }

  if (step === 'same') {
    const accepted = await write(send, battery, target, log);
    const shown = await waitForMode(send, battery, original, { log, pause, clock });
    if (accepted && shown) {
      log('Result: Tibber accepted the write, and the mode is as before. This does not yet show that a switch works.');
      return true;
    }
    log(`Result: not as expected. Check in the Tibber app that the battery has ${original}. Send this output.`);
    return false;
  }

  log(`From now on the battery may be in ${target}. Keep this window open. If the tool stops: ${manual(original)}`);
  guard(true, original);
  let accepted = false;
  let switched = false;
  let restored = false;
  try {
    accepted = await write(send, battery, target, log);
    switched = accepted && await waitForMode(send, battery, target, { log, pause, clock });
  } finally {
    // Also after a refused or unanswered write: it could still be carried out.
    log(`Switching back to ${original} …`);
    const back = await write(send, battery, original, log);
    restored = back && await waitForMode(send, battery, original, { log, pause, clock });
    // A first write that was not seen can arrive after the switch back.
    if (restored && !switched) {
      log(`The first write was not confirmed, so it may still arrive. Watching that ${original} stays …`);
      restored = await staysAt(send, battery, original, { log, pause, clock });
    }
    if (!restored) log(`THE SWITCH BACK IS NOT CONFIRMED. ${manual(original)}`);
    guard(false);
  }
  if (switched && restored) {
    log('Result: both switches worked.');
    return true;
  }
  if (!switched) log(`Look at the Tibber app again in 10 minutes: the mode should be ${original}.`);
  log('Result: not as expected. Check the battery in the Tibber app, and send this output.');
  return false;
}

/** { step, dryRun } or an Error for anything else. */
function parseArgs(args) {
  if (args.length === 1 && args[0] === '--dry-run') return { step: null, dryRun: true };
  if (args.length === 1 && STEPS.includes(args[0])) return { step: args[0], dryRun: false };
  throw new Error(`Usage: node tools/battery-mode.js ${STEPS.join(' | ')} | --dry-run`);
}

async function main() {
  const { step, dryRun } = parseArgs(process.argv.slice(2));
  const out = (text) => process.stdout.write(`${text}\n`);
  if (dryRun) {
    out(`# check sends the mutation with operationMode "${NOT_A_MODE}"\n`);
    for (const q of [DISCOVERY_QUERY, BATTERY_MODE_QUERY, SUPPORTED_QUERY, BATTERY_QUERY, SET_BATTERY_MODE]) out(`${q}\n`);
    return true;
  }
  const email = (await ask('Tibber e-mail: ')).trim();
  const password = await ask('Tibber password (not shown): ', { hidden: true });
  const client = new TibberAppClient({ email, password });
  await client.getToken(); // fail here, clearly, on a wrong password
  const send = makeSend(client);
  const { battery: batteries } = findDevices(await read(send, DISCOVERY_QUERY, {}));
  if (!batteries.length) throw new Error('No home battery found on this account.');
  let [battery] = batteries;
  if (batteries.length > 1) {
    const n = Number(await ask(`${batteries.length} batteries found. Which one (1-${batteries.length})? `));
    battery = batteries[n - 1];
    if (!battery) throw new Error('No such battery. Nothing was written.');
  }
  // Stopping between the two writes of toggle leaves the battery switched. SIGHUP:
  // the window is closed. SIGBREAK: Ctrl+Break on Windows.
  let atRisk = null; // the mode to get back
  for (const signal of ['SIGINT', 'SIGHUP', 'SIGBREAK', 'SIGTERM']) {
    process.on(signal, () => {
      // Written at once: the process ends right after.
      fs.writeSync(1, atRisk ? `\nStopped before the switch back was confirmed. ${manual(atRisk)}\n` : '\nStopped.\n');
      process.exit(1);
    });
  }
  return run({
    step, send, battery, confirm: ask, log: out, guard: (on, original) => { atRisk = on ? original : null; },
  });
}

if (require.main === module) {
  main().then((ok) => process.exit(ok ? 0 : 1)).catch((err) => {
    process.stderr.write(`${scrub(err.message)}\n`);
    process.exit(1);
  });
}

module.exports = {
  SUPPORTED_QUERY, NOT_A_MODE, READ_BACK_TRIES, makeSend, refusal, otherMode, run, parseArgs,
};
