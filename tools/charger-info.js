#!/usr/bin/env node
'use strict';

/**
 * What would a flow card "select this car on the charger" have to work with?
 *
 * Logs in and READS, per home: the chargers (gizmos of type EV_CHARGER), the cars
 * each charger offers and which one is preferred, the charger's settings, the
 * cars in the Grid Rewards status (are their ids the same?), and each car's state.
 * It also looks up the API's schema for the charger fields, if Tibber allows it.
 * It never sends a mutation, so nothing is changed on the Tibber account.
 *
 *   node tools/charger-info.js                 ids replaced by aliases, names and
 *                                              setting values hidden (car makes are
 *                                              kept). Read it before you share it.
 *   node tools/charger-info.js --raw           real ids and names: do not share
 *   node tools/charger-info.js --out file.json also save the report (use recordings/,
 *                                              which git ignores)
 *
 * Asks for e-mail and password. The prompts go to stderr and the password is not
 * shown. Neither the password nor the login token is printed or saved.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { Writable } = require('stream');
const { TibberAppClient } = require('../lib/TibberAppClient');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const STATUS_TIMEOUT_MS = 30 * 1000;
const VEHICLE_TIMEOUT_MS = 60 * 1000;

// Donkie/better-tibber's value for "Auto" (let Tibber pick) in preferredVehicleId.
const AUTO_ID = '00000000-0000-0000-0000-000000000000';

const GIZMOS_QUERY = `{ me { homes { id title gizmos {
  __typename
  ... on Gizmo { id title type context { key value } }
  ... on GizmoGroup { gizmos { id title type context { key value } } }
} } } }`;
// Without context, as confirmed to work on a real account.
const GIZMOS_QUERY_BASIC = GIZMOS_QUERY.replace(/ context { key value }/g, '');

const chargerQuery = (fields) => `query Charger($homeId: String!, $chargerId: String!) {
  me { home(id: $homeId) { vehicleCharger(id: $chargerId) { ${fields} } } }
}`;
// The richer fields are as in Donkie/better-tibber; the basic ones are the fallback
// if Tibber no longer knows one of them.
const CHARGER_QUERIES = [
  chargerQuery('__typename id name isAlive chargingStatus lastSeen vehicles { __typename id name isPreferred } userSettings { key value valueType }'),
  chargerQuery('vehicles { id name isPreferred } userSettings { key value }'),
];

const SCHEMA_QUERY = '{ __schema { types { name fields { name args { name } } } } }';
const SCHEMA_FIELDS = /^(vehicleCharger|setVehicleChargerSettings|setVehicleSettings)$/;

/** Removes what can identify someone in a text Tibber wrote, such as an error. */
function scrub(text) {
  return String(text)
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<id>')
    .replace(/[^\s@"']+@[^\s@"']+/g, '<e-mail>');
}

/** client.query, but a mutation is refused: this tool only reads. */
function readOnly(client) {
  return (query, variables) => {
    if (/\bmutation\b/i.test(query)) throw new Error('This tool only reads: mutations are not allowed');
    return client.query(query, variables);
  };
}

/** All gizmos of a home, also those inside groups: [{ id, title, type }]. */
function flatGizmos(gizmos) {
  const out = [];
  for (const g of gizmos || []) {
    if (!g) continue;
    if (Array.isArray(g.gizmos)) out.push(...flatGizmos(g.gizmos));
    else if (g.id) {
      out.push({
        id: g.id, title: g.title || '', type: g.type || '', context: g.context || [],
      });
    }
  }
  return out;
}

async function readCharger(query, homeId, chargerId) {
  const errors = [];
  for (const q of CHARGER_QUERIES) {
    try {
      const data = await query(q, { homeId, chargerId });
      const charger = data && data.me && data.me.home && data.me.home.vehicleCharger;
      if (charger) return { charger, errors };
      errors.push('No vehicleCharger in the response');
    } catch (err) {
      errors.push(err.message);
    }
  }
  return { charger: null, errors };
}

/** Fields in Tibber's schema that matter here, with their argument names. */
async function readSchema(query) {
  try {
    const data = await query(SCHEMA_QUERY);
    const found = [];
    const chargerTypes = {};
    for (const type of (data && data.__schema && data.__schema.types) || []) {
      if (/charger/i.test(type.name || '')) chargerTypes[type.name] = (type.fields || []).map((f) => f.name);
      for (const f of type.fields || []) {
        if (SCHEMA_FIELDS.test(f.name)) found.push({ type: type.name, field: f.name, args: (f.args || []).map((a) => a.name) });
      }
    }
    return { fields: found, chargerTypes };
  } catch (err) {
    return { error: err.message };
  }
}

/**
 * Listen on the app's own WebSocket code: one Grid Rewards status per home, then
 * the state of every car in them. Returns { statuses: Map(homeId -> status),
 * vehicles: Map(vehicleId -> { state, ms } | { error }), errors: [], disconnects }.
 */
function listen(sub, homeIds, {
  statusTimeout = STATUS_TIMEOUT_MS, vehicleTimeout = VEHICLE_TIMEOUT_MS,
} = {}) {
  return new Promise((resolve) => {
    const statuses = new Map();
    const vehicles = new Map();
    const errors = [];
    const wanted = new Set();
    let askedAt = null;
    let timer = null;
    let disconnects = 0;
    const done = () => {
      clearTimeout(timer);
      sub.stop();
      for (const id of wanted) {
        if (!vehicles.has(id)) vehicles.set(id, { error: `no state within ${Math.round(vehicleTimeout / 1000)} s` });
      }
      resolve({
        statuses, vehicles, errors, disconnects,
      });
    };
    const followCars = () => {
      if (askedAt !== null) return;
      askedAt = Date.now();
      clearTimeout(timer);
      for (const status of statuses.values()) {
        for (const f of status.flexDevices || []) if (f && f.vehicleId) wanted.add(f.vehicleId);
      }
      if (!wanted.size) {
        done();
        return;
      }
      timer = setTimeout(done, vehicleTimeout);
      for (const id of wanted) sub.addVehicle(id);
    };
    const carAnswered = (id, answer) => {
      if (!wanted.has(id) || vehicles.has(id)) return;
      vehicles.set(id, answer);
      if (vehicles.size === wanted.size) done();
    };
    sub.on('data', (status, homeId) => {
      statuses.set(homeId, status);
      if (homeIds.every((id) => statuses.has(id))) followCars();
    });
    sub.on('vehicle', (state, id) => carAnswered(id, { state, ms: Date.now() - askedAt }));
    sub.on('vehicleError', (err, id) => carAnswered(id, { error: err.message }));
    sub.on('error', (err) => errors.push(err.message));
    sub.on('disconnected', () => { disconnects += 1; });
    // A home without Grid Rewards never sends a status: go on with what we have.
    timer = setTimeout(followCars, statusTimeout);
    for (const id of homeIds) sub.addHome(id);
    sub.start();
  });
}

/** Everything the tool reads, with real ids. makeSub(): a GridRewardSubscription. */
async function collect({ query, makeSub, timeouts }) {
  const data = await query(GIZMOS_QUERY).catch(() => query(GIZMOS_QUERY_BASIC));
  const homes = ((data && data.me && data.me.homes) || []).map((h) => ({
    id: h.id, title: h.title || '', gizmos: flatGizmos(h.gizmos),
  }));
  for (const home of homes) {
    home.chargers = [];
    for (const g of home.gizmos.filter((x) => x.type === 'EV_CHARGER')) {
      home.chargers.push({ gizmo: g, ...(await readCharger(query, home.id, g.id)) });
    }
  }
  const schema = await readSchema(query);
  // A home Tibber rejects makes the socket reconnect, which disturbs the car
  // readings: only homes with a charger are followed, if any has one.
  const withCharger = homes.filter((h) => h.chargers.length);
  const followed = (withCharger.length ? withCharger : homes).map((h) => h.id);
  const live = await listen(makeSub(), followed, timeouts);
  for (const home of homes) {
    const status = live.statuses.get(home.id);
    home.gridRewardCars = status ? (status.flexDevices || []).filter((f) => f && f.vehicleId).map((f) => ({
      id: f.vehicleId,
      name: f.shortName || '',
      make: f.make || '',
      isPluggedIn: f.isPluggedIn,
      isSmartChargingEnabled: f.isSmartChargingEnabled,
      live: live.vehicles.get(f.vehicleId) || null,
    })) : null;
  }
  return {
    homes, schema, listenErrors: live.errors, disconnects: live.disconnects,
  };
}

/**
 * Aliases instead of ids and names. The same id gets the same alias everywhere,
 * so ids can still be compared. Returns the report; real values stay out of it.
 */
function buildReport(collected, { raw = false } = {}) {
  const aliases = new Map(); // real value -> alias
  const counts = {};
  const add = (kind, value) => {
    if (!value || value === AUTO_ID || aliases.has(value)) return;
    counts[kind] = (counts[kind] || 0) + 1;
    aliases.set(value, `${kind}-${counts[kind]}`);
  };
  for (const home of collected.homes) {
    add('home', home.id);
    for (const c of home.chargers) add('charger', c.gizmo.id);
    for (const car of home.gridRewardCars || []) add('car', car.id);
    for (const c of home.chargers) {
      for (const v of (c.charger && c.charger.vehicles) || []) add('car', v.id);
    }
    for (const g of home.gizmos) add('gizmo', g.id);
  }

  const id = (v) => {
    if (v === AUTO_ID) return 'all-zeros (Auto in Donkie/better-tibber)';
    return raw ? v : aliases.get(v) || '<unknown id>';
  };
  const name = (v) => {
    if (raw || !v) return v || '';
    return '<name>';
  };
  // In texts, the longest value is replaced first, so that one inside another
  // cannot break the longer one.
  const names = [];
  for (const home of collected.homes) {
    names.push(home.title, ...home.gizmos.map((g) => g.title));
    for (const c of home.chargers) {
      names.push(c.charger && c.charger.name, ...((c.charger && c.charger.vehicles) || []).map((v) => v.name));
    }
    names.push(...(home.gridRewardCars || []).map((c) => c.name));
  }
  const replacements = [...aliases, ...names.filter((n) => n && n.length >= 3).map((n) => [n, '<name>'])]
    .sort((a, b) => String(b[0]).length - String(a[0]).length);
  const message = (text) => {
    if (raw) return text;
    let out = String(text);
    for (const [real, alias] of replacements) out = out.split(real).join(alias);
    return scrub(out);
  };
  // A setting's value may be anything, also personal (a postal code, a
  // coordinate): only true/false and ids with an alias are shown.
  const value = (v) => {
    if (raw || v === null || v === undefined || typeof v === 'boolean') return v;
    const text = String(v);
    if (text === AUTO_ID || aliases.has(text)) return id(text);
    if (/^(true|false|null)?$/i.test(text)) return v;
    return `<hidden, ${text.length} characters>`;
  };
  // Setting names, types and statuses are shown only when they look like one.
  const token = (v) => {
    if (raw || v === null || v === undefined) return v;
    return /^[A-Za-z][A-Za-z_.]{0,80}$/.test(String(v)) ? v : '<hidden>';
  };

  const homes = collected.homes.map((home) => {
    const gridIds = home.gridRewardCars ? new Set(home.gridRewardCars.map((c) => c.id)) : null;
    const gizmoTypes = {};
    for (const g of home.gizmos) gizmoTypes[token(g.type)] = (gizmoTypes[token(g.type)] || 0) + 1;
    return {
      id: id(home.id),
      name: name(home.title),
      gizmoTypes,
      chargers: home.chargers.map(({ gizmo, charger, errors }) => {
        const vehicles = (charger && charger.vehicles) || [];
        const settings = (charger && charger.userSettings) || [];
        const saved = settings.find((s) => s.key === 'preferredVehicleId');
        return {
          id: id(gizmo.id),
          name: name((charger && charger.name) || gizmo.title),
          typeName: charger ? charger.__typename : undefined,
          context: (gizmo.context || []).map((x) => ({ key: token(x.key), value: value(x.value) })),
          isAlive: charger ? charger.isAlive : undefined,
          chargingStatus: charger ? token(charger.chargingStatus) : undefined,
          lastSeen: charger && raw ? charger.lastSeen : undefined,
          vehicles: vehicles.map((v) => ({
            id: id(v.id),
            name: name(v.name),
            isPreferred: v.isPreferred,
            sameIdInGridRewards: gridIds ? gridIds.has(v.id) : 'unknown: no Grid Rewards status',
          })),
          userSettings: settings.map((s) => ({ key: token(s.key), value: value(s.value), valueType: token(s.valueType) })),
          forTheFlowCard: {
            preferredNow: vehicles.filter((v) => v.isPreferred).map((v) => id(v.id)),
            savedPreferredVehicleId: saved ? value(saved.value) : 'not in userSettings',
            selectPreferredVehicleListed: settings.some((s) => s.key === 'selectPreferredVehicle'),
          },
          errors: errors.map(message),
        };
      }),
      gridRewardCars: home.gridRewardCars ? home.gridRewardCars.map((c) => ({
        id: id(c.id),
        name: name(c.name),
        make: c.make,
        isPluggedIn: c.isPluggedIn,
        isSmartChargingEnabled: c.isSmartChargingEnabled,
        onACharger: home.chargers.some((x) => ((x.charger && x.charger.vehicles) || []).some((v) => v.id === c.id)),
        vehicleState: vehicleState(c.live, message, token),
      })) : 'no Grid Rewards status received',
    };
  });

  const report = {
    anonymised: !raw,
    homes,
    schema: collected.schema.error ? { error: message(collected.schema.error) } : collected.schema,
    listenErrors: collected.listenErrors.map(message),
    disconnects: collected.disconnects,
    carReadingsReliable: collected.disconnects === 0,
  };

  // Safety net for ids only: no known id may survive in a report meant for sharing.
  if (!raw) {
    const text = JSON.stringify(report);
    if ([...aliases.keys()].some((real) => String(real).length >= 6 && text.includes(String(real)))) {
      throw new Error('Anonymisation failed: a real id is still in the report. Nothing was printed.');
    }
  }
  return report;
}

function vehicleState(live, message, token) {
  if (!live) return 'not asked';
  if (live.error) return { error: message(live.error) };
  const s = live.state;
  return {
    firstAnswerAfterMs: live.ms, // is a state sent right after subscribing?
    isAlive: s.isAlive,
    chargingStatus: token(s.chargingStatus),
    smartChargingStatus: token(s.smartChargingStatus),
    batteryLevel: s.battery ? s.battery.level : null,
  };
}

/**
 * One line from the terminal. Prompt and typing go to stderr, so a redirected
 * report holds neither. Hidden: readline gets an output that drops everything,
 * also the redraws after Backspace or in a narrow window.
 */
function ask(question, { hidden = false, input = process.stdin, output = process.stderr } = {}) {
  return new Promise((resolve) => {
    if (hidden) output.write(question);
    const muted = new Writable({ write(chunk, encoding, done) { done(); } });
    const rl = readline.createInterface({ input, output: hidden ? muted : output, terminal: true });
    rl.question(hidden ? '' : question, (answer) => {
      rl.close();
      if (hidden) output.write('\n');
      resolve(answer);
    });
  });
}

/** { raw, out } or an Error for an unknown or incomplete argument. */
function parseArgs(args) {
  const opts = { raw: false, out: null };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--raw') opts.raw = true;
    else if (args[i] === '--out' && args[i + 1] && !args[i + 1].startsWith('--')) {
      i += 1;
      opts.out = args[i];
    } else throw new Error('Usage: node tools/charger-info.js [--raw] [--out file.json]');
  }
  return opts;
}

async function main() {
  const { raw, out } = parseArgs(process.argv.slice(2));
  const email = (await ask('Tibber e-mail: ')).trim();
  const password = await ask('Tibber password (not shown): ', { hidden: true });
  const client = new TibberAppClient({ email, password });
  await client.getToken(); // fail here, clearly, on a wrong password
  process.stderr.write('Logged in. Reading, this can take up to a minute and a half…\n');
  const homey = {
    setTimeout, clearTimeout, setInterval, clearInterval,
  };
  const collected = await collect({
    query: readOnly(client),
    makeSub: () => new GridRewardSubscription({ client, homey }),
  });
  const text = `${JSON.stringify(buildReport(collected, { raw }), null, 2)}\n`;
  process.stdout.write(text);
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, text);
    process.stderr.write(`Saved to ${out}\n`);
  }
  if (raw) process.stderr.write('Real ids and names: do not share this report.\n');
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch((err) => {
    process.stderr.write(`${scrub(err.message)}\n`);
    process.exit(1);
  });
}

module.exports = {
  AUTO_ID, readOnly, flatGizmos, listen, collect, buildReport, parseArgs, ask, scrub,
};
