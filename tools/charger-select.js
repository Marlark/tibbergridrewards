#!/usr/bin/env node
'use strict';

/**
 * WRITE TEST: can the car selected on a Tibber charger be changed through the app
 * API? Unlike charger-info.js this tool CHANGES a setting on your Tibber account,
 * one step at a time, and only after you have typed "ja" for that step.
 *
 *   node tools/charger-select.js --dry-run   show what would be sent, send nothing
 *   node tools/charger-select.js             the test
 *   node tools/charger-select.js --restore   put back what was there before the test
 *   ... --out file.json                      save the report (use recordings/)
 *
 * Steps, each only if the one before did not change the selected car:
 *   A  selectPreferredVehicle = the other car
 *   B  preferredVehicleId     = the other car   (the saved standard car)
 *   C  selectPreferredVehicle = the other car   (B + C is tokko/volvo-tibber-sync)
 * and then back to where it started. After each write the charger is read for
 * three minutes: when the selection changed, and when it went back. Each car's
 * "plugged in" in Grid Rewards is noted, also at the start, after the pause and
 * at the end.
 *
 * Ctrl+C after a write stops the test and goes on to putting things back; a second
 * Ctrl+C quits. Whenever the tool ends with something changed, it says so.
 *
 * The starting state is saved with real ids in recordings/charger-select-before.json
 * (git ignores it). If anything goes wrong: choose your car under the charger in
 * the Tibber app. The report shows aliases and car makes, no ids or names.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { TibberAppClient } = require('../lib/TibberAppClient');
const GridRewardSubscription = require('../lib/GridRewardSubscription');
const { chargerIds, GIZMOS_QUERY } = require('../lib/chargers');
const {
  AUTO_ID, readOnly, ask, scrub,
} = require('./charger-info');

const BEFORE_FILE = path.join(__dirname, '..', 'recordings', 'charger-select-before.json');
// Seconds after a write at which the charger is read. Tibber may switch back.
// Close together up to 60 s: the first test went back between 20 and 40 s.
const READ_AT_S = [0, 2, 5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 90, 120, 180];
const KEYS = ['selectPreferredVehicle', 'preferredVehicleId'];

const STATE_QUERY = `query Charger($homeId: String!, $chargerId: String!) {
  me { home(id: $homeId) { vehicleCharger(id: $chargerId) {
    vehicles { id name isPreferred } userSettings { key value }
  } } }
}`;

const SELECT_MUTATION = `mutation SetVehicleChargerSettings($homeId: String!, $chargerId: String!, $settings: [SettingsItemInput!]) {
  me { home(id: $homeId) {
    setVehicleChargerSettings(id: $chargerId, homeId: $homeId, settings: $settings) { __typename }
  } }
}`;

/** { selected: [vehicleId], saved: vehicleId | null, vehicles: [{id, name}] } */
async function readState(query, { homeId, chargerId }) {
  const data = await query(STATE_QUERY, { homeId, chargerId });
  const c = data && data.me && data.me.home && data.me.home.vehicleCharger;
  if (!c || !Array.isArray(c.vehicles)) throw new Error('No charger data in the response');
  const saved = (c.userSettings || []).find((s) => s.key === 'preferredVehicleId');
  return {
    selected: c.vehicles.filter((v) => v.isPreferred === true).map((v) => v.id),
    saved: saved ? saved.value : null,
    vehicles: c.vehicles.map((v) => ({ id: v.id, name: v.name || '' })),
  };
}

/**
 * The only thing that writes. One of two settings, and only to a car on this
 * charger's list (or, to put back the saved car, to a value that was there).
 */
function makeWriter(client, { homeId, chargerId, allowed }) {
  return async (key, value) => {
    if (!KEYS.includes(key)) throw new Error(`Refused: unknown setting ${key}`);
    const extra = key === 'preferredVehicleId' ? allowed.saved : [];
    if (!allowed.vehicles.includes(value) && !extra.includes(value)) {
      throw new Error('Refused: the value is not a car on this charger');
    }
    await client.query(SELECT_MUTATION, { homeId, chargerId, settings: [{ key, value }] });
  };
}

/** Real ids -> 'car-1' etc. Ids and names never reach the report. */
function makeAliases(vehicles) {
  const map = new Map(vehicles.map((v, i) => [v.id, `car-${i + 1}`]));
  return (id) => {
    if (id === null || id === undefined) return id;
    if (id === AUTO_ID) return 'all-zeros (Auto)';
    return map.get(id) || '<unknown id>';
  };
}

/**
 * The test and the way back. io: { say(text), confirm(question) -> bool,
 * wait(ms), saveBefore(state), log(entry) }. plugged() -> { vehicleId: bool }.
 */
async function runTest({
  read, write, io, plugged, before, target, alias, dryRun = false,
}) {
  const label = (s) => ({
    selected: s.selected.map(alias), saved: alias(s.saved),
  });
  const isTarget = (s) => s.selected.length === 1 && s.selected[0] === target;
  const stopped = () => Boolean(io.stopped && io.stopped());
  const safeLog = (entry) => {
    try {
      io.log(entry);
    } catch (err) {
      io.say(`Could not write a line of the report: ${err.message}`);
    }
  };
  let wrote = false;

  const pluggedLabel = () => {
    const on = plugged();
    return on ? Object.fromEntries(Object.entries(on).map(([id, v]) => [alias(id), v === undefined ? null : v]))
      : 'no current Grid Rewards status';
  };

  /** The state now, as a line in the report: at the start, after the pause, at the end. */
  const note = async (step) => {
    try {
      const s = await read();
      safeLog({ step, ...label(s), pluggedInGridRewards: pluggedLabel() });
    } catch (err) {
      safeLog({ step, readError: err.message });
    }
  };

  /**
   * Read for a while after a write. Returns the last state read, or null.
   * seen: filled with when the wanted car was first and no longer selected.
   */
  const watch = async (step, wanted, seen) => {
    let last = null;
    let at = 0;
    for (const s of READ_AT_S) {
      await io.wait((s - at) * 1000);
      at = s;
      if (stopped() && !step.startsWith('restore')) return null;
      try {
        last = await read();
        const has = last.selected.length === 1 && last.selected[0] === wanted;
        if (has && seen.switchedAfterS === null) seen.switchedAfterS = s;
        // No car selected for a moment is not "gone back": another car is.
        if (!has && last.selected.length && seen.switchedAfterS !== null && seen.wentBackAfterS === null) {
          seen.wentBackAfterS = s;
        }
        safeLog({
          step, secondsAfter: s, ...label(last), pluggedInGridRewards: pluggedLabel(),
        });
      } catch (err) {
        safeLog({ step, secondsAfter: s, readError: err.message });
        last = null;
      }
    }
    return last;
  };

  /** Ask, send, watch. Returns { sent, state }. */
  const send = async (step, key, value) => {
    io.say(`\nStep ${step}: send ${key} = ${(io.describe || alias)(value)}`);
    if (dryRun) {
      safeLog({ step, dryRun: true, wouldSend: { key, value: alias(value) } });
      return { sent: false, state: null };
    }
    if (!(await io.confirm('Send this to your Tibber account?'))) {
      safeLog({ step, skipped: true });
      return { sent: false, state: null };
    }
    wrote = true; // before the call: a timeout may still have reached Tibber
    try {
      await write(key, value);
      safeLog({
        step, sent: { key, value: alias(value) }, answer: 'accepted',
      });
    } catch (err) {
      // A rejection is an answer too, e.g. an unknown setting.
      safeLog({ step, sent: { key, value: alias(value) }, error: err.message });
    }
    const seen = { switchedAfterS: null, wentBackAfterS: null };
    const state = await watch(step, value, seen);
    safeLog({
      step, summary: true, wanted: alias(value), ...seen,
    });
    if (seen.wentBackAfterS !== null) {
      io.say(`It switched after ${seen.switchedAfterS} s, but had changed again after ${seen.wentBackAfterS} s.`);
    }
    return { sent: true, state, seen };
  };

  const switched = {}; // step -> { switchedAfterS, wentBackAfterS }, only if it switched
  await note('before');
  const steps = [
    ['A', 'selectPreferredVehicle'],
    ['B', 'preferredVehicleId'],
    ['C', 'selectPreferredVehicle'],
  ];
  let changedBy = null;
  try {
    for (const [step, key] of steps) {
      if (stopped()) break;
      // Without a saved car to go back to, the saved car is not touched.
      if (key === 'preferredVehicleId' && before.saved === null) {
        safeLog({ step: 'B', skipped: 'no saved car now, so it could not be put back' });
        break;
      }
      const r = await send(step, key, target);
      if (dryRun) continue;
      if (!r.sent) break; // the user said no: go on to putting things back
      if (r.seen && r.seen.switchedAfterS !== null) switched[step] = r.seen;
      if (!r.state) break; // cannot see what happened: do not send more
      if (isTarget(r.state)) {
        changedBy = step;
        io.say(`The charger now has ${alias(target)} selected (still at the end of the reading).`);
        break;
      }
      io.say(switched[step] ? 'The change did not last.' : 'The selected car is not changed.');
    }
    if (dryRun) return { changedBy: null, switched, restored: true };
    if (wrote) {
      io.say('\nLook in the Tibber app and in Homey now. Take your time.');
      await io.confirm('Next: putting the old selection back. Press Enter when you are ready.', { pause: true });
      await note('after-pause'); // shows what changed meanwhile, e.g. in the Tibber app
    }
  } catch (err) {
    safeLog({ error: err.message });
  }
  const restored = wrote ? await restore({
    read, write, io, before, alias, send,
  }) : true;
  if (wrote) {
    await note('at-end');
    io.say(`"Plugged in" in Grid Rewards now: ${JSON.stringify(pluggedLabel())}. "Restored" is about the charger\n`
      + 'only: check in the Tibber app that the right car shows as plugged in.');
  }
  return { changedBy, switched, restored };
}

const sameState = (a, b) => a.saved === b.saved
  && a.selected.length === b.selected.length && a.selected.every((id) => b.selected.includes(id));

/**
 * An earlier test's starting state is only replaced when the charger is back in
 * it: otherwise a failed way back would be forgotten.
 */
function checkEarlierStart(earlier, now) {
  if (!earlier || earlier.chargerId !== now.chargerId || sameState(now, earlier)) return;
  throw new Error('The charger is not as it was before the last test. Run with --restore first, or, if this '
    + `is how you want it, delete ${path.relative(process.cwd(), BEFORE_FILE)}. Nothing was changed.`);
}

/** Put back the saved car and the selected car, asking before each write. */
async function restore({
  read, write, io, before, alias, send,
}) {
  const manual = 'Choose your car under the charger in the Tibber app, and check it there.';
  const safeLog = (entry) => {
    try {
      io.log(entry);
    } catch (err) {
      io.say(`Could not write a line of the report: ${err.message}`);
    }
  };
  /** The state, tried three times; null when it cannot be read. */
  const look = async () => {
    for (let i = 0; i < 3; i += 1) {
      try {
        return await read();
      } catch (err) {
        safeLog({ step: 'restore', readError: err.message });
        await io.wait(3000);
      }
    }
    return null;
  };
  const ask1 = send || (async (step, key, value) => {
    io.say(`\nStep ${step}: send ${key} = ${(io.describe || alias)(value)}`);
    if (!(await io.confirm('Send this to your Tibber account?'))) return { sent: false };
    try {
      await write(key, value);
      safeLog({ step, sent: { key, value: alias(value) }, answer: 'accepted' });
    } catch (err) {
      safeLog({ step, sent: { key, value: alias(value) }, error: err.message });
    }
    await io.wait(5000);
    return { sent: true };
  });
  try {
    // When the state cannot be read, putting back is offered anyway.
    let now = await look();
    if (before.saved !== null && (!now || now.saved !== before.saved)) {
      await ask1('restore-saved', 'preferredVehicleId', before.saved);
      now = await look();
    }
    if (before.selected.length === 1
      && !(now && now.selected.length === 1 && now.selected[0] === before.selected[0])) {
      await ask1('restore-selected', 'selectPreferredVehicle', before.selected[0]);
      now = await look();
    }
    if (!now) throw new Error('The charger could not be read');
    const ok = sameState(now, before);
    safeLog({
      step: 'end', restored: ok, selected: now.selected.map(alias), saved: alias(now.saved),
    });
    io.say(ok ? '\nBoth the selected car and the saved car are as before the test.'
      : `\nNOT back to how it was. ${manual}`);
    return ok;
  } catch (err) {
    safeLog({ step: 'end', restored: false, error: err.message });
    io.say(`\nCould not check or put back the old selection. ${manual}`);
    return false;
  }
}

/** { dryRun, restore, out } or an Error for an unknown or incomplete argument. */
function parseArgs(args) {
  const opts = { dryRun: false, restore: false, out: null };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dry-run') opts.dryRun = true;
    else if (args[i] === '--restore') opts.restore = true;
    else if (args[i] === '--out' && args[i + 1] && !args[i + 1].startsWith('--')) {
      i += 1;
      opts.out = args[i];
    } else throw new Error('Usage: node tools/charger-select.js [--dry-run | --restore] [--out file.json]');
  }
  if (opts.out && path.resolve(opts.out) === BEFORE_FILE) {
    throw new Error('--out cannot be the file with the starting state');
  }
  if (opts.dryRun && opts.restore) throw new Error('Use --dry-run or --restore, not both');
  return opts;
}

function requireTerminal(stream) {
  if (!stream.isTTY) throw new Error('Run this in a terminal: every write must be confirmed by you.');
}

const saveJson = (file, value) => {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

/** Follow the home's Grid Rewards status. Returns { plugged(), makes(), ready, stop() }. */
function followHome(sub, homeId) {
  let cars = [];
  let first = null;
  const ready = new Promise((resolve) => { first = resolve; });
  sub.on('data', (status, id) => {
    if (id !== homeId) return;
    cars = (status.flexDevices || []).filter((f) => f && f.vehicleId);
    first();
  });
  sub.on('error', () => {}); // the report shows what could not be read
  sub.addHome(homeId);
  sub.start();
  return {
    ready,
    stop: () => sub.stop(),
    // null: no status yet, or the connection is down and the values may be old.
    plugged: () => (cars.length && sub.connected
      ? Object.fromEntries(cars.map((c) => [c.vehicleId, c.isPluggedIn])) : null),
    makes: () => Object.fromEntries(cars.map((c) => [c.vehicleId, c.make || ''])),
  };
}

/** Every charger on the account: [{ homeId, chargerId }]. */
async function findChargers(query) {
  const data = await query(GIZMOS_QUERY);
  const homes = (data && data.me && data.me.homes) || [];
  return homes.flatMap((h) => chargerIds(h.gizmos).map((chargerId) => ({ homeId: h.id, chargerId })));
}

/**
 * One answer from the terminal. Ctrl+C or Ctrl+D gives '' (never "ja") and calls
 * interrupted(), instead of leaving the question open for ever.
 */
function askLine(question, interrupted, { input = process.stdin, output = process.stderr } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input, output, terminal: true });
    let answered = false;
    const finish = (text, stop) => {
      if (answered) return;
      answered = true;
      rl.close();
      if (stop) interrupted();
      resolve(text);
    };
    rl.on('SIGINT', () => finish('', true));
    rl.on('close', () => finish('', true));
    rl.question(question, (answer) => finish(answer, false));
  });
}

async function choose(question, count) {
  const n = Number((await ask(question)).trim());
  if (!Number.isInteger(n) || n < 1 || n > count) throw new Error('No such choice. Nothing was changed.');
  return n - 1;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  requireTerminal(process.stdin);
  const say = (text) => process.stderr.write(`${text}\n`);
  say(opts.dryRun ? 'DRY RUN: nothing will be sent.'
    : 'WRITE TEST: this can change which car your Tibber charger uses. Charging may start or stop.\n'
    + 'Do not run it during a Grid Rewards session. If you stop it half-way, choose your car in\n'
    + 'the Tibber app, or run it again with --restore.');

  // Read the file before logging in: --restore is no use without it.
  const stored = opts.restore ? JSON.parse(fs.readFileSync(BEFORE_FILE, 'utf8')) : null;
  const email = (await ask('Tibber e-mail: ')).trim();
  const password = await ask('Tibber password (not shown): ', { hidden: true });
  const client = new TibberAppClient({ email, password });
  await client.getToken();
  const query = readOnly(client);

  let where = stored;
  if (!where) {
    const found = await findChargers(query);
    if (!found.length) throw new Error('No charger found on this account.');
    where = found.length === 1 ? found[0]
      : found[await choose(`There are ${found.length} chargers. Which one (1-${found.length})? `, found.length)];
  }
  const { homeId, chargerId } = where;
  const read = () => readState(query, { homeId, chargerId });
  const now = await read();

  // From here on something may get changed: never end without saying so.
  const state = { changed: false, stop: false };
  const interrupted = () => {
    if (!state.changed || state.stop) process.exit(130); // the exit handler explains
    state.stop = true;
    say('\nStopping the test. Putting things back comes next. Ctrl+C again quits now.');
  };
  process.on('SIGINT', interrupted);
  process.on('exit', () => {
    if (state.changed) {
      process.stderr.write('\nYOUR CHARGER MAY STILL BE CHANGED. Choose your car under the charger in the\n'
        + 'Tibber app, or run: node tools/charger-select.js --restore\n');
    }
  });
  if (opts.restore) state.changed = true;
  const alias = makeAliases(now.vehicles);
  const home = followHome(new GridRewardSubscription({
    client, homeId, homey: {
      setTimeout, clearTimeout, setInterval, clearInterval,
    },
  }), homeId);
  await Promise.race([home.ready, new Promise((r) => setTimeout(r, 15000))]);

  const entries = [];
  const report = { dryRun: opts.dryRun, restore: opts.restore, entries };
  const io = {
    say,
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    stopped: () => state.stop,
    confirm: async (question, { pause = false } = {}) => {
      const answer = await askLine(pause ? `${question} ` : `${question} Type ja: `, interrupted);
      return answer.trim().toLowerCase() === 'ja';
    },
    log: (entry) => {
      const clean = JSON.parse(JSON.stringify(entry));
      for (const key of ['error', 'readError']) {
        if (!clean[key]) continue;
        let text = String(clean[key]);
        for (const v of now.vehicles) {
          text = text.split(v.id).join(alias(v.id));
          if (v.name.length >= 3) text = text.split(v.name).join('<name>');
        }
        clean[key] = scrub(text.split(chargerId).join('<charger>').split(homeId).join('<home>'));
      }
      entries.push({ at: new Date().toISOString(), ...clean });
      say(JSON.stringify(clean));
      // After every line, so it is kept if stopped. A locked file must not stop the test.
      try {
        if (opts.out) saveJson(opts.out, report);
      } catch (err) {
        say(`Could not save the report: ${err.message}`);
      }
    },
  };

  const makes = home.makes();
  io.describe = (v) => (makes[v] ? `${alias(v)} (${makes[v]})` : alias(v));
  say('\nCars on the charger:');
  now.vehicles.forEach((v, i) => say(`  ${i + 1}) ${alias(v.id)}  ${makes[v.id] || '(make unknown)'}  "${v.name}"`
    + `${now.selected.includes(v.id) ? '  <- selected now' : ''}${now.saved === v.id ? '  (saved)' : ''}`));
  report.cars = now.vehicles.map((v) => ({ id: alias(v.id), make: makes[v.id] || null }));
  io.log({ step: 'start', selected: now.selected.map(alias), saved: alias(now.saved) });

  let result;
  const allowed = {
    vehicles: now.vehicles.map((v) => v.id),
    saved: [stored ? stored.saved : now.saved].filter(Boolean),
  };
  const writer = makeWriter(client, { homeId, chargerId, allowed });
  const write = (key, value) => {
    state.changed = true; // before the call: a timeout may still have reached Tibber
    return writer(key, value);
  };
  if (opts.restore) {
    result = {
      restored: await restore({
        read, write, io, before: stored, alias,
      }),
    };
  } else {
    if (now.selected.length !== 1) throw new Error('Not exactly one car is selected now: no safe way back. Nothing was changed.');
    if (now.vehicles.length < 2) throw new Error('The charger offers only one car. Nothing was changed.');
    const target = now.vehicles[await choose(`\nWhich car should be selected (1-${now.vehicles.length})? `, now.vehicles.length)].id;
    if (now.selected.includes(target)) throw new Error('That car is selected already. Nothing was changed.');
    const before = {
      homeId, chargerId, selected: now.selected, saved: now.saved,
    };
    // Choosing takes time: the starting state must still be what was read.
    if (!sameState(await read(), before)) throw new Error('The charger changed while you chose. Run again. Nothing was changed.');
    if (!opts.dryRun) {
      checkEarlierStart(fs.existsSync(BEFORE_FILE) ? JSON.parse(fs.readFileSync(BEFORE_FILE, 'utf8')) : null, before);
      saveJson(BEFORE_FILE, before);
      say(`\nThe starting state is saved. To go back by hand: choose ${makes[now.selected[0]] || alias(now.selected[0])} in the Tibber app.`);
    }
    result = await runTest({
      read, write, io, plugged: home.plugged, before, target, alias, dryRun: opts.dryRun,
    });
  }
  if (result.restored) state.changed = false;
  home.stop();
  report.result = result;
  try {
    if (opts.out) saveJson(opts.out, report);
  } catch (err) {
    say(`Could not save the report: ${err.message}`);
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch((err) => {
    process.stderr.write(`${scrub(err.message)}\n`);
    process.exit(1);
  });
}

module.exports = {
  SELECT_MUTATION, readState, makeWriter, makeAliases, runTest, restore, parseArgs, requireTerminal, checkEarlierStart, askLine,
};
