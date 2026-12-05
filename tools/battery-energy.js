#!/usr/bin/env node
'use strict';

/**
 * Look at what Tibber sends for the battery's energy, to find out why "Charged" and
 * "Discharged" on the settings page show 0.0 (read only: nothing is written).
 *
 *   node tools/battery-energy.js [--capacity 20.5] [--tz Europe/Stockholm]
 *
 * It asks for e-mail and password (the password is not shown, and neither it nor the
 * login token is printed or saved), sends the same battery query as the app, and prints
 * a summary: which kinds the energy and charge-level lists have (the app reads HISTORICAL
 * and ACTUAL as "has happened", and FORECAST as the plan), how many items each kind has, the totals, a few sample items, and what
 * the unit check (lib/energyCheck.js) says. Ids are not printed.
 *
 *   node tools/battery-energy.js --dry-run   show the queries, without logging in
 */

const { TibberAppClient } = require('../lib/TibberAppClient');
const { BATTERY_QUERY, batteryVariables, parseBattery } = require('../lib/battery');
const { startOfLocalDay } = require('../lib/batteryDay');
const energyCheck = require('../lib/energyCheck');
const { DISCOVERY_QUERY, findDevices } = require('./api-map');
const { ask } = require('./charger-info');

function parseArgs(args) {
  const opts = { capacity: null, tz: 'Europe/Stockholm', dryRun: false };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dry-run') opts.dryRun = true;
    else if (args[i] === '--capacity' && args[i + 1]) {
      i += 1;
      opts.capacity = Number(String(args[i]).replace(',', '.'));
      if (!(opts.capacity > 0)) throw new Error('--capacity must be a number above 0 (kWh)');
    } else if (args[i] === '--tz' && args[i + 1]) {
      i += 1;
      opts.tz = args[i];
    } else throw new Error(`Unknown argument: ${args[i]}`);
  }
  return opts;
}

const round = (n) => Math.round(n * 1000) / 1000;

/** Per kind: how many items, first and last time, and the totals of the figures. */
function summarize(items, fields) {
  const kinds = new Map();
  for (const i of items || []) {
    if (!i) continue;
    const kind = String(i.kind);
    if (!kinds.has(kind)) kinds.set(kind, { count: 0, first: i.time, last: i.time, sums: {}, max: {} });
    const k = kinds.get(kind);
    k.count += 1;
    if (i.time < k.first) k.first = i.time;
    if (i.time > k.last) k.last = i.time;
    for (const f of fields) {
      const v = Number(i[f]);
      if (!Number.isFinite(v)) continue;
      k.sums[f] = (k.sums[f] || 0) + v;
      k.max[f] = Math.max(k.max[f] === undefined ? -Infinity : k.max[f], v);
    }
  }
  return [...kinds.entries()].map(([kind, k]) => ({
    kind, count: k.count, first: k.first, last: k.last,
    sums: Object.fromEntries(Object.entries(k.sums).map(([f, v]) => [f, round(v)])), max: k.max,
  }));
}

function report(data, { capacity, now }) {
  const home = data && data.me && data.me.home;
  const out = [];
  if (!home) return 'No home in the response.';
  const timeline = home.batteryTimeline || {};
  const flow = (timeline.energyFlow && timeline.energyFlow.items) || [];
  const soc = (timeline.stateOfCharge && timeline.stateOfCharge.items) || [];

  out.push(`Energy per quarter (energyFlow): ${flow.length} items`);
  for (const k of summarize(flow, ['charged', 'discharged'])) {
    out.push(`  kind ${k.kind}: ${k.count} items, ${k.first} .. ${k.last}, `
      + `sum charged ${k.sums.charged ?? '-'}, sum discharged ${k.sums.discharged ?? '-'}, `
      + `largest charged ${k.max.charged ?? '-'}, largest discharged ${k.max.discharged ?? '-'}`);
  }
  out.push(`Charge level (stateOfCharge): ${soc.length} items`);
  for (const k of summarize(soc, ['stateOfCharge'])) {
    out.push(`  kind ${k.kind}: ${k.count} items, ${k.first} .. ${k.last}, largest ${k.max.stateOfCharge ?? '-'}`);
  }

  const pick = (kind) => flow.filter((i) => i && i.kind === kind && (i.charged || i.discharged)).slice(0, 6);
  for (const kind of [...new Set(flow.map((i) => i && i.kind))]) {
    const sample = pick(kind);
    if (sample.length) out.push(`  sample of ${kind} with a figure: ${JSON.stringify(sample.map((i) => [i.time, i.charged, i.discharged]))}`);
  }

  const periods = (home.battery && home.battery.aggregatedHistory && home.battery.aggregatedHistory.periods) || [];
  out.push('Savings periods:');
  for (const p of periods) {
    out.push(`  ${p && p.key}: ${((p && p.batteryValueItems) || []).map((i) => `${i.kind}=${i.value}`).join(', ') || '(no items)'}`);
  }

  const parsed = parseBattery(data, { now });
  out.push(`What the app uses: ${parsed.actual.length} energy items and ${parsed.actualSoc.length} charge levels that have happened.`);
  if (capacity) {
    const sample = energyCheck.sampleOf({ flow: parsed.actual, soc: parsed.actualSoc, now });
    const v = energyCheck.verdict(sample, capacity);
    out.push(`Unit check with ${capacity} kWh: charge level moved ${sample.swing} points over complete quarters`
      + `${sample.swing < energyCheck.MIN_SWING ? ` (needs ${energyCheck.MIN_SWING}, so no answer yet)` : ''}; `
      + `${v ? `closest unit ${v.unit}, ${v.percent} % of the expected energy, ${v.fits ? 'fits' : 'does not fit'}` : 'no verdict'}.`);
  }
  return out.join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.dryRun) {
    process.stdout.write(`${DISCOVERY_QUERY}\n${BATTERY_QUERY}\n`);
    return;
  }
  const email = (await ask('Tibber e-mail: ')).trim();
  const password = await ask('Tibber password (not shown): ', { hidden: true });
  const client = new TibberAppClient({ email, password });
  const { battery } = findDevices(await client.query(DISCOVERY_QUERY, {}));
  if (!battery.length) throw new Error('No home battery found on this account.');
  const now = Date.now();
  const dayStart = startOfLocalDay(now, opts.tz);
  const data = await client.query(BATTERY_QUERY, batteryVariables({
    homeId: battery[0].homeId, batteryId: battery[0].id, now, dayStart,
  }));
  process.stdout.write(`${report(data, { capacity: opts.capacity, now })}\n`);
}

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(`Failed: ${String(err && err.message).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>')}\n`);
    process.exitCode = 1;
  });
}

module.exports = { parseArgs, summarize, report };
