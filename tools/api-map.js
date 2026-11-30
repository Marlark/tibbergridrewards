#!/usr/bin/env node
'use strict';

/**
 * Map the API (idea #43): what can Tibber's app API give that the app does not use
 * yet? The car's range, kWh per charging period, rewards per month (to compare with
 * what the app has added up), anything about payouts, the home's consumption and
 * the battery's units. Field names are those other public projects use against the
 * same API (JohNan/homeassistant-tibber_grid_rewards, Donkie/better-tibber), and
 * some guesses for payouts.
 *
 * One small query at a time. If Tibber says that a plain field in it does not
 * exist, the query is asked again without that field. For each one the report says: ok, no value, no such field (with Tibber's "Did you mean"
 * suggestions), other arguments needed, not allowed, or an error. Last, it asks for
 * the field list of the types it met, in case Tibber answers that.
 * It only sends queries: never a mutation, so nothing is changed on the account.
 *
 *   node tools/api-map.js                   ids replaced by aliases, text hidden
 *                                           except codes, units and times. Of Tibber's
 *                                           error texts only those about the query's
 *                                           fields are kept. Numbers are kept:
 *                                           rewards, costs, kWh. Read it before you
 *                                           share it.
 *   node tools/api-map.js --raw             real ids and text: do not share
 *   node tools/api-map.js --out file.json   save the report instead of printing it
 *                                           (use recordings/, which git ignores)
 *   node tools/api-map.js --dry-run         show the queries, without logging in
 *
 * Asks for e-mail and password. The prompts go to stderr and the password is not
 * shown. The e-mail is shown as you type it, so do not share a saved stderr.
 * Neither the password nor the login token is printed or saved. At most 3 homes
 * and 3 cars and batteries are asked about.
 */

const fs = require('fs');
const path = require('path');
const { TibberAppClient } = require('../lib/TibberAppClient');
const { flatGizmos, ask, scrub } = require('./charger-info');

const GRAPHQL_URL = 'https://app.tibber.com/v4/gql';
const PAUSE_MS = 250; // Donkie/better-tibber: the API allows about 20 requests a second
const MAX_REQUESTS = 90;
const MAX_NO_ANSWER = 3; // in a row
const MAX_TYPE_FAILURES = 2; // in a row
const MAX_DEVICES = 3; // of each kind, and of homes
const MAX_PRUNES = 2; // times a query is asked again without unknown fields
const MAX_ITEMS = 3; // of each list in the report

// Names and titles are not asked for.
const DISCOVERY_QUERY = `{ me { homes { id gizmos {
  ... on Gizmo { id type }
  ... on GizmoGroup { gizmos { id type } }
} } } }`;

const TYPE_QUERY = `query TypeFields($name: String!) { __type(name: $name) {
  name fields { name args { name } type { kind name ofType { kind name ofType { kind name } } } }
} }`;
const FIRST_TYPES = ['Query', 'Me', 'Home'];

const REWARDS = (resolution) => `gridRewardsHistoryPeriod(from: $from, to: $to, resolution: ${resolution}) {
  __typename from to totalReward batteryRewards vehicleRewards currency }`;

/**
 * scope: where the field is (me, home, vehicle or battery). A car is under me
 * (me.vehicle, as in Donkie/better-tibber), a battery under its home. idea: what it
 * feeds in Docs/IDEBANK.md. period: which month the $from/$to variables cover.
 */
const PROBES = [
  { id: 'wallet', scope: 'me', idea: '#44 paid out', field: 'wallet { __typename }' },

  { id: 'rewards-history', scope: 'home', idea: '#44 paid out', field: 'gridRewardsHistory { __typename valuesFrom valuesTo }' },
  { id: 'rewards-this-month', scope: 'home', idea: '#44 paid out', period: 'this', field: REWARDS('monthly') },
  { id: 'rewards-last-month', scope: 'home', idea: '#44 paid out', period: 'last', field: REWARDS('monthly') },
  { id: 'rewards-per-day', scope: 'home', idea: '#44 paid out', period: 'this', field: REWARDS('daily') },
  { id: 'invoices', scope: 'home', idea: '#44 paid out (guess)', field: 'invoices { __typename }' },
  { id: 'payouts', scope: 'home', idea: '#44 paid out (guess)', field: 'gridRewardPayouts { __typename }' },
  {
    id: 'consumption-month',
    scope: 'home',
    idea: '#41 consumption',
    period: 'this',
    field: 'consumptionAnalysisItems(from: $from, to: $to, resolution: monthly, useDemoData: false) { __typename netConsumption { consumption } }',
  },
  { id: 'consumption-now', scope: 'home', idea: '#41 consumption', field: 'consumptionGizmoData { __typename from cost consumption currency }' },

  { id: 'car-state', scope: 'vehicle', idea: '#29 charging status', field: '__typename isAlive chargingStatus smartChargingStatus' },
  { id: 'car-range', scope: 'vehicle', idea: '#26 range', field: 'battery { __typename level estimatedRange canReadLevel }' },
  {
    id: 'car-charging-total',
    scope: 'vehicle',
    idea: 'kWh and cost',
    field: 'charging { __typename summary { energyConsumed total } targetedStateOfCharge targetedDepartureTime currency }',
  },
  {
    id: 'car-charging-periods',
    scope: 'vehicle',
    idea: 'kWh per session',
    field: 'charging { days { periods { __typename startAt stopAt fromStateOfCharge toStateOfCharge energy cost gridReward } } }',
  },
  { id: 'car-settings', scope: 'vehicle', idea: '#28 departure time', field: 'userSettings { __typename key value }' },
  { id: 'car-buttons', scope: 'vehicle', idea: '#28 departure time', field: 'actionButtons { __typename enabled action }' },

  { id: 'battery-info', scope: 'battery', idea: '#51 unknown codes', field: '__typename isGridRewardsEnabled currentOperationMode { value }' },
  // Could a flow card set the battery's smart control? Which modes does it have and allow?
  {
    id: 'battery-modes',
    scope: 'battery',
    idea: 'battery smart control',
    field: 'currentOperationMode { value } supportedOperationModes { value enabled }',
  },
  {
    id: 'battery-values',
    scope: 'battery',
    idea: '#35 savings split',
    field: 'aggregatedHistory { periods { __typename key batteryValueItems { value unit kind } } }',
  },
  {
    id: 'battery-energy-unit',
    scope: 'home',
    needs: 'battery',
    idea: '#36 kWh unit (guess)',
    period: 'day',
    field: 'batteryTimeline(id: $deviceId, from: $from, to: $to, resolution: QUARTER_HOURLY) { energyFlow { __typename unit } }',
    types: { deviceId: 'String!', from: 'DateTime!', to: 'DateTime!' },
  },
];

/** The whole query for a probe. */
function buildQuery(probe) {
  if (probe.scope === 'me') return `query Probe { me { ${probe.field} } }`;
  if (probe.scope === 'vehicle') return `query Probe($deviceId: String!) { me { vehicle(id: $deviceId) { ${probe.field} } } }`;
  const vars = { homeId: 'String!' };
  if (probe.scope === 'battery' || probe.needs) vars.deviceId = 'String!';
  if (probe.period) Object.assign(vars, { from: 'String!', to: 'String!' });
  Object.assign(vars, probe.types);
  const header = Object.entries(vars).map(([k, v]) => `$${k}: ${v}`).join(', ');
  const inner = probe.scope === 'battery' ? `battery(id: $deviceId) { ${probe.field} }` : probe.field;
  return `query Probe(${header}) { me { home(id: $homeId) { ${inner} } } }`;
}

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** The $from/$to of a period: this month, last month or the last 24 hours (UTC). */
function periodRange(period, now) {
  const d = new Date(now);
  const month = (offset) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1);
  if (period === 'this') return { from: iso(month(0)), to: iso(month(1)) };
  if (period === 'last') return { from: iso(month(-1)), to: iso(month(0)) };
  return { from: iso(now - 24 * 3600 * 1000), to: iso(now) };
}

/** Only queries get through: no mutation and no subscription. */
function assertReadOnly(query) {
  if (/\b(mutation|subscription)\b/i.test(query)) throw new Error('This tool only reads: only queries are allowed');
}

/**
 * Sends a query and returns { status, data, errors } as Tibber answered. Not
 * client.query: that drops the data and error details when there is any error.
 */
function makeSend(client, fetchFn = fetch) {
  return async (query, variables = {}) => {
    assertReadOnly(query);
    const token = await client.getToken();
    const res = await fetchFn(GRAPHQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15000),
    });
    // A rejected query may come with HTTP 400 and still say why.
    const body = await res.json().catch(() => null);
    return {
      status: res.status,
      data: (body && body.data) || null,
      errors: (body && Array.isArray(body.errors) && body.errors) || [],
    };
  };
}

// Texts GraphQL itself writes about a query's fields and arguments. Any other text
// is Tibber's own and could hold anything, also a name or an address.
const SCHEMA_MESSAGE = /^(cannot query field ["'`]|unknown (argument|type|field|fragment) ["'`]|(field|value|variable|argument|enum) ["'`$]|the (field|argument) ["'`]|syntax error)/i;
// Short texts without anything personal, seen from Tibber or common.
const PLAIN_MESSAGE = /^(grpc service unavailable|internal server error|too many requests|not found|forbidden|unauthori[sz]ed)\.?$/i;
const UUID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

const textOf = (e) => String((e && e.message) || '');

/** Known ids replaced by their aliases, longest first. */
function withAliases(text, aliases) {
  let out = text;
  for (const [real, name] of [...aliases].sort((a, b) => b[0].length - a[0].length)) out = out.split(real).join(name);
  return out;
}

/** An error text as it may go into a report meant for sharing, or onto the screen. */
function safeMessage(text, aliases = new Map()) {
  const whole = String(text);
  if (!SCHEMA_MESSAGE.test(whole) && !PLAIN_MESSAGE.test(whole)) {
    return `<Tibber's own text, hidden, ${whole.length} characters; --raw shows it>`;
  }
  // A value Tibber quotes back, and digit groups (customer, meter or phone number).
  return scrub(withAliases(whole, aliases))
    .replace(/(got invalid value )("[^"]*"|\S+)/i, '$1<hidden>')
    .replace(/\d{6,}/g, '<number>');
}

/** Names Tibber offers in "Did you mean …?". */
function suggestions(errors) {
  const found = new Set();
  for (const e of errors) {
    const text = textOf(e);
    if (!SCHEMA_MESSAGE.test(text)) continue;
    const at = text.search(/did you mean/i);
    if (at < 0) continue;
    for (const m of text.slice(at).matchAll(/["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]/g)) found.add(m[1]);
  }
  return [...found];
}

/** Is there anything in it, besides type names and empty objects and lists? */
function hasValue(v) {
  if (v === null || v === undefined) return false;
  if (Array.isArray(v)) return v.some(hasValue);
  if (typeof v === 'object') return Object.entries(v).some(([k, x]) => k !== '__typename' && hasValue(x));
  return true;
}

/** The part of the answer the probe asked about. */
function picked(probe, data) {
  if (!data || !data.me) return null;
  if (probe.scope === 'me') return data.me;
  if (probe.scope === 'vehicle') return data.me.vehicle || null;
  const { home } = data.me;
  if (!home) return null;
  return probe.scope === 'battery' ? home.battery : home;
}

const ARGUMENT_ERROR = /unknown argument|argument .*(is required|of type .* required|missing)|is not defined|unknown type|cannot represent|expect(ed|ing) (value of )?type|got invalid value|in ["'`]?\w+["'`]? enum|must (not )?have a (sub ?)?selection/i;
const MISSING_FIELD = /cannot query field ["'`](\w+)["'`]|the field ["'`](\w+)["'`] does not exist|unknown field ["'`](\w+)["'`]/i;

/** The field names Tibber says do not exist. */
function missingFields(errors) {
  const names = errors.map((e) => textOf(e).match(MISSING_FIELD)).filter(Boolean).map((m) => m[1] || m[2] || m[3]);
  return [...new Set(names)];
}

/**
 * The selection without these plain fields, or null if one of them is not a plain
 * field in it (it has fields or arguments of its own) or nothing would be left.
 */
function prune(field, names) {
  let out = ` ${field} `;
  for (const name of names) {
    const plain = new RegExp(`(?<=[{\\s])${name}(?=\\s+(?![({\\s])|\\s*\\})`, 'g');
    if (!plain.test(out)) return null;
    out = out.replace(plain, '');
  }
  const text = out.replace(/\s+/g, ' ').trim();
  return /\{\s*\}/.test(text) || !text ? null : text;
}

/** What an answer says about the field. */
function classify(probe, answer) {
  const { status, errors } = answer;
  const value = picked(probe, answer.data);
  const text = errors.map(textOf).join(' | ');
  if (errors.length) {
    if (/inline fragment/i.test(text)) return 'exists on a sub-type: an inline fragment is needed';
    // Before "no such field": an enum value that does not exist is about an argument.
    if (ARGUMENT_ERROR.test(text)) return 'field exists or query is wrong: other arguments or fields needed';
    if (missingFields(errors).length) return 'no such field';
    if (errors.some((e) => e && e.extensions && e.extensions.code === 'GRAPHQL_VALIDATION_FAILED')) return 'query rejected';
    if (/not allowed|forbidden|unauthori[sz]ed|permission/i.test(text)) return 'not allowed';
    return hasValue(value) ? 'partly: some of it gave an error' : 'error while reading';
  }
  if (status !== 200) return `HTTP ${status}`;
  if (!value) return 'not checked: the home or device was not found';
  // A type name alone (wallet { __typename }) shows that there is something.
  const alone = probe.field.match(/^\s*(\w+)\s*\{\s*__typename\s*\}\s*$/);
  if (alone) {
    const v = value[alone[1]];
    return v && !(Array.isArray(v) && !v.some(Boolean)) ? 'ok' : 'exists, no value';
  }
  return hasValue(value) ? 'ok' : 'exists, no value';
}

/** The homes and one entry per car and battery. Homes with more to offer come first. */
function findDevices(data) {
  const homes = ((data && data.me && data.me.homes) || []).filter((h) => h && h.id)
    .map((h) => ({ id: h.id, gizmos: flatGizmos(h.gizmos) }));
  const rank = (h) => ['GR_EARNINGS', 'EV_CHARGER', 'BATTERY'].reduce((n, t, i) => n + (h.gizmos.some((g) => g.type === t) ? 4 >> i : 0), 0);
  const sorted = [...homes].sort((a, b) => rank(b) - rank(a));
  const devices = (type) => {
    const seen = new Map();
    for (const home of sorted) {
      for (const g of home.gizmos) {
        if (g.type === type && !seen.has(g.id)) seen.set(g.id, { id: g.id, homeId: home.id });
      }
    }
    return [...seen.values()].slice(0, MAX_DEVICES);
  };
  return { homes: sorted.slice(0, MAX_DEVICES), vehicle: devices('ELECTRIC_VEHICLE'), battery: devices('BATTERY') };
}

/** Which requests the probes make for these devices. */
function plan(found, now) {
  const out = [];
  for (const probe of PROBES) {
    const range = probe.period ? periodRange(probe.period, now) : {};
    if (probe.scope === 'me') out.push({ probe, on: {}, variables: {} });
    else if (probe.needs) {
      for (const d of found[probe.needs]) {
        out.push({ probe, on: { homeId: d.homeId, deviceId: d.id }, variables: { homeId: d.homeId, deviceId: d.id, ...range } });
      }
    } else if (probe.scope === 'home') {
      for (const h of found.homes) out.push({ probe, on: { homeId: h.id }, variables: { homeId: h.id, ...range } });
    } else if (probe.scope === 'vehicle') {
      for (const d of found.vehicle) out.push({ probe, on: { deviceId: d.id }, variables: { deviceId: d.id } });
    } else {
      for (const d of found[probe.scope]) {
        out.push({ probe, on: { homeId: d.homeId, deviceId: d.id }, variables: { homeId: d.homeId, deviceId: d.id } });
      }
    }
  }
  return out;
}

/** { __typename: 'X' } anywhere in an answer. */
function typeNames(v, into) {
  if (Array.isArray(v)) v.forEach((x) => typeNames(x, into));
  else if (v && typeof v === 'object') {
    if (typeof v.__typename === 'string') into.add(v.__typename);
    Object.values(v).forEach((x) => typeNames(x, into));
  }
}

/** "[Home!]" from the nested type of a field. */
function typeText(t) {
  if (!t) return '?';
  if (t.kind === 'NON_NULL') return `${typeText(t.ofType)}!`;
  if (t.kind === 'LIST') return `[${typeText(t.ofType)}]`;
  return t.name || '?';
}

/** Everything the tool reads, with real values. send: from makeSend(). */
async function collect({
  send, now = Date.now(), pause = () => new Promise((r) => setTimeout(r, PAUSE_MS)), progress = () => {},
}) {
  let requests = 0;
  let noAnswer = 0;
  let stopped = null;

  // Returns the answer, or null when nothing came back or we have to stop.
  const request = async (query, variables) => {
    if (stopped) return null;
    if (requests >= MAX_REQUESTS) {
      stopped = `stopped after ${MAX_REQUESTS} requests`;
      return null;
    }
    if (requests) await pause();
    requests += 1;
    let answer;
    try {
      answer = await send(query, variables);
    } catch (err) {
      noAnswer += 1;
      if (noAnswer >= MAX_NO_ANSWER) stopped = `no answer ${MAX_NO_ANSWER} times in a row`;
      return { failed: err.message };
    }
    answer = { ...answer, errors: (answer.errors || []).filter(Boolean) };
    // A server error counts like no answer.
    noAnswer = answer.status >= 500 ? noAnswer + 1 : 0;
    if (noAnswer >= MAX_NO_ANSWER) stopped = `server errors or no answer ${MAX_NO_ANSWER} times in a row`;
    // Tibber says slow down, or no longer lets us in: do not go on.
    if (answer.status === 429 || answer.status === 401 || answer.status === 403) {
      stopped = `Tibber answered HTTP ${answer.status}`;
    } else if (answer.errors.some((e) => /too many requests|rate.?limit/i.test(textOf(e)))) {
      stopped = 'Tibber said that there were too many requests';
    }
    return answer;
  };

  const discovery = await request(DISCOVERY_QUERY, {});
  const found = findDevices(discovery && discovery.data);
  if (!found.homes.length) {
    let why = 'no answer';
    if (discovery && discovery.failed) why = 'the request failed';
    else if (discovery && discovery.errors.length) why = discovery.errors.map((e) => safeMessage(textOf(e))).join('; ');
    else if (discovery) why = `HTTP ${discovery.status}`;
    throw new Error(`Could not read the homes: ${why}`);
  }

  const met = new Set();
  const results = [];
  const todo = plan(found, now);
  for (const [i, { probe, on, variables }] of todo.entries()) {
    if (stopped) break;
    progress(`${i + 1}/${todo.length} ${probe.id}`);
    let asked = probe;
    let answer = await request(buildQuery(asked), variables);
    const missing = [];
    const offered = new Set();
    for (let round = 0; round < MAX_PRUNES && answer && !answer.failed; round += 1) {
      const names = missingFields(answer.errors);
      // Only when unknown fields are all that is wrong.
      if (!names.length || !answer.errors.every((e) => MISSING_FIELD.test(textOf(e)) && !/inline fragment/i.test(textOf(e)))) break;
      const field = prune(asked.field, names);
      if (!field) break;
      for (const name of suggestions(answer.errors)) offered.add(name);
      missing.push(...names);
      asked = { ...asked, field };
      answer = await request(buildQuery(asked), variables);
    }
    if (!answer) break;
    if (answer.failed) {
      results.push({
        probe, on, result: 'no answer', errors: [{ message: answer.failed }], suggestions: [...offered], missing, value: null,
      });
    } else {
      typeNames(answer.data, met);
      results.push({
        probe,
        on,
        result: classify(asked, answer),
        errors: answer.errors,
        suggestions: [...new Set([...offered, ...suggestions(answer.errors)])],
        missing: [...new Set([...missing, ...missingFields(answer.errors)])],
        value: picked(asked, answer.data),
      });
    }
  }

  // The field list of each type met, if Tibber answers that. The whole schema at
  // once gave HTTP 500, so one type at a time.
  const types = {};
  let typeError = null;
  let failures = 0;
  for (const name of [...new Set([...FIRST_TYPES, ...met])]) {
    if (stopped || failures >= MAX_TYPE_FAILURES) break;
    progress(`fields of ${name}`);
    const answer = await request(TYPE_QUERY, { name });
    if (!answer) break;
    const type = answer.data && answer.data.__type;
    if (type && Array.isArray(type.fields)) {
      failures = 0;
      types[name] = type.fields.filter((f) => f && f.name).map((f) => ({
        name: f.name, type: typeText(f.type), args: (f.args || []).filter((a) => a && a.name).map((a) => a.name),
      }));
    } else if (!answer.failed && answer.status === 200 && !answer.errors.length) {
      failures = 0; // no type of that name
    } else {
      failures += 1;
      typeError = answer.failed || answer.errors.map(textOf).join('; ') || `HTTP ${answer.status}`;
    }
  }

  return {
    found, results, types, typeError, requests, stopped,
  };
}

// Text that is a code, a unit or a time, by the name of its field. All other text is hidden.
const CODE_KEYS = /^(__typename|currency|unit|kind|key|chargingStatus|smartChargingStatus|action|operationMode)$/;
// In these, "value" is a battery mode's code. Elsewhere "value" can be any text, so it stays hidden.
const MODE_FIELDS = /^(currentOperationMode|supportedOperationModes)$/;
const TIME_KEYS = /^(from|to|valuesFrom|valuesTo|startAt|stopAt|time)$/;

/** A value as it goes into a report meant for sharing. aliases: real id -> alias. */
function redact(value, key = '', aliases = new Map()) {
  if (Array.isArray(value)) {
    const max = MODE_FIELDS.test(key) ? value.length : MAX_ITEMS; // every mode is of interest
    const out = value.slice(0, max).map((v) => redact(v, key, aliases));
    if (value.length > max) out.push(`… ${value.length - max} more`);
    return out;
  }
  if (value && typeof value === 'object') {
    const nameOf = (k) => (k === 'value' && MODE_FIELDS.test(key) ? 'operationMode' : k);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, nameOf(k), aliases)]));
  }
  if (typeof value !== 'string') return value;
  if (aliases.has(value)) return aliases.get(value);
  // A code has no spaces, and an id is never a code.
  if (CODE_KEYS.test(key) && /^[A-Za-z%][A-Za-z0-9_./%-]{0,100}$/.test(value) && !UUID.test(value)
    && ![...aliases.keys()].some((id) => id.length >= 6 && value.includes(id))) return value;
  if (TIME_KEYS.test(key) && /^\d{4}-\d{2}(-\d{2}([T ][0-9:.+Z-]+)?)?$/.test(value)) return value;
  return `<hidden, ${value.length} characters>`;
}

function buildReport(collected, { raw = false } = {}) {
  const aliases = new Map(); // real id -> alias
  const counts = {};
  const add = (kind, id) => {
    if (!id || aliases.has(id)) return;
    counts[kind] = (counts[kind] || 0) + 1;
    aliases.set(id, `${kind}-${counts[kind]}`);
  };
  const { found } = collected;
  for (const h of found.homes) add('home', h.id);
  for (const kind of ['vehicle', 'battery']) for (const d of found[kind]) add(kind, d.id);
  // Some devices have a plain word as their id (such as the one for consumption).
  // That is no secret, and the word is also in the report's own texts.
  for (const h of found.homes) for (const g of h.gizmos) if (/d/.test(g.id)) add('gizmo', g.id);

  const alias = (id) => (raw ? id : aliases.get(id) || '<unknown id>');
  const message = (text) => (raw ? String(text) : safeMessage(text, aliases));
  const show = (v) => (raw ? v : redact(v, '', aliases));

  const report = {
    anonymised: !raw,
    homes: found.homes.map((h) => ({
      id: alias(h.id),
      gizmoTypes: [...new Set(h.gizmos.map((g) => (raw || /^[A-Z_]{1,60}$/.test(g.type) ? g.type : '<hidden>')))].sort(),
    })),
    probes: collected.results.map((r) => ({
      id: r.probe.id,
      idea: r.probe.idea,
      on: Object.values(r.on).map(alias),
      result: r.result,
      ...(r.missing.length ? { noSuchField: r.missing } : {}),
      ...(r.errors.length ? { errors: r.errors.map((e) => message(textOf(e))) } : {}),
      ...(r.suggestions.length ? { didYouMean: r.suggestions } : {}),
      ...(hasValue(r.value) ? { value: show(r.value) } : {}),
    })),
    types: collected.types,
    ...(collected.typeError ? { typeListError: message(collected.typeError) } : {}),
    requests: collected.requests,
    ...(collected.stopped ? { stopped: message(collected.stopped) } : {}),
  };

  return raw ? report : removeIds(report, aliases);
}

/**
 * Safety net for ids only: no known id may survive in a report meant for sharing.
 * One that did is replaced by its alias, and the report says where it was, so that
 * the run is not lost.
 */
function removeIds(report, aliases) {
  const secrets = new Map([...aliases].filter(([real]) => real.length >= 6));
  const late = [];
  const clean = (v, where) => {
    if (typeof v === 'string') {
      const out = withAliases(v, secrets);
      if (out !== v) late.push(where);
      return out;
    }
    if (Array.isArray(v)) return v.map((x, i) => clean(x, `${where}[${i}]`));
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      const key = clean(k, `${where} (a field name)`);
      return [key, clean(x, `${where}.${key}`)];
    }));
  };
  const out = clean(report, 'report');
  return late.length ? { ...out, idsRemovedLate: late } : out;
}

/** One line per probe, for a quick look. */
function summary(report) {
  const lines = report.probes.map((p) => `  ${p.id.padEnd(22)} ${p.on.join(' ').padEnd(18)} ${p.result}`
    + `${p.noSuchField ? `${p.result === 'no such field' ? ':' : ' (no such field:'} ${p.noSuchField.join(', ')}${p.result === 'no such field' ? '' : ')'}` : ''}`
    + `${p.didYouMean ? ` (did you mean: ${p.didYouMean.join(', ')}?)` : ''}`);
  const listed = Object.keys(report.types);
  lines.push(listed.length ? `  Field lists for: ${listed.join(', ')}` : '  No field lists from Tibber.');
  if (report.idsRemovedLate) {
    lines.push(`  An id was replaced by its alias at the last check, at: ${report.idsRemovedLate.join(', ')}`);
  }
  if (report.stopped) lines.push(`  NOT COMPLETE: ${report.stopped}`);
  return lines.join('\n');
}

/** { raw, out, dryRun } or an Error for an unknown or incomplete argument. */
function parseArgs(args) {
  const opts = { raw: false, out: null, dryRun: false };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--raw') opts.raw = true;
    else if (args[i] === '--dry-run') opts.dryRun = true;
    else if (args[i] === '--out' && args[i + 1] && !args[i + 1].startsWith('--')) {
      i += 1;
      opts.out = args[i];
    } else throw new Error('Usage: node tools/api-map.js [--raw] [--out file.json] [--dry-run]');
  }
  return opts;
}

/** Saves the report, or prints it: also when saving fails. True when saved. */
function deliver(text, out, {
  write = fs.writeFileSync, print = (t) => process.stdout.write(t), warn = (t) => process.stderr.write(t),
} = {}) {
  if (out) {
    try {
      write(out, text);
      return true;
    } catch (err) {
      warn(`Could not save the report (${err.code || 'error'}). It is printed here instead.\n`);
    }
  }
  print(text);
  return false;
}

async function main() {
  const { raw, out, dryRun } = parseArgs(process.argv.slice(2));
  if (dryRun) {
    process.stdout.write(`${DISCOVERY_QUERY}\n\n`);
    for (const p of PROBES) process.stdout.write(`# ${p.id} (${p.idea})\n${buildQuery(p)}\n\n`);
    process.stdout.write(`# field lists\n${TYPE_QUERY}\n`);
    return;
  }
  // Fail before the login if the report cannot be saved.
  if (out) fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const email = (await ask('Tibber e-mail: ')).trim();
  const password = await ask('Tibber password (not shown): ', { hidden: true });
  const client = new TibberAppClient({ email, password });
  await client.getToken(); // fail here, clearly, on a wrong password
  process.stderr.write('Logged in. Reading, one small query at a time…\n');
  const collected = await collect({
    send: makeSend(client),
    progress: (text) => process.stderr.write(`  ${text}\n`),
  });
  const report = buildReport(collected, { raw });
  const text = `${JSON.stringify(report, null, 2)}\n`;
  const saved = deliver(text, out);
  process.stderr.write(`\nResult:\n${summary(report)}\n`);
  if (saved) process.stderr.write(`Saved to ${out}\n`);
  if (raw) process.stderr.write('Real ids and text: do not share this report.\n');
  else process.stderr.write('The report has your rewards, costs and kWh. Read it before you share it.\n');
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch((err) => {
    process.stderr.write(`${scrub(err.message)}\n`);
    process.exit(1);
  });
}

module.exports = {
  PROBES, DISCOVERY_QUERY, TYPE_QUERY, MAX_REQUESTS,
  buildQuery, periodRange, assertReadOnly, makeSend, suggestions, hasValue, classify, findDevices, plan,
  collect, redact, buildReport, summary, parseArgs, safeMessage, missingFields, prune, deliver,
};
