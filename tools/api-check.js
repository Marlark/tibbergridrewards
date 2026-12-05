#!/usr/bin/env node
'use strict';

/**
 * Checks two guesses the app was built on, against Tibber's official API (read only: nothing is
 * written, and no mutation is sent):
 *
 *   1. Does `viewer.homes.timeZone` exist, and does it give the same clock as Homey (idea j#19)?
 *   2. Does `consumption.cost` hold the grid fee, or only the energy (idea j#14, j#32)?
 *
 *   node tools/api-check.js [--tz Europe/Stockholm] [--days 31]
 *   node tools/api-check.js --dry-run        show the queries, without any call
 *
 * The personal token (developer.tibber.com) is taken from, in this order: the environment variable
 * TIBBER_TOKEN, the file recordings/tibber-token.txt (git ignores that folder), or a question
 * (paste it; it is not shown). With --save-token the token you paste is written to that file, so
 * that the next run does not ask. The token is never printed. Home ids are replaced by "home 1", ...
 *
 * About the cost: for each day the tool prints the cost, the energy and the cost per kWh, and the
 * total of each month. Tibber's unit price is the cost divided by the energy, so the two always
 * agree (found 2026-12-05) and say nothing about the grid fee. The answer is the total of a whole
 * month compared with the invoice: use --days 62 to have the whole of last month.
 */

const fs = require('fs');
const path = require('path');
const { TibberPublicClient, TibberTokenError } = require('../lib/prices');
const { sameClock } = require('../lib/timeZone');
const { ask } = require('./charger-info');

const TOKEN_FILE = path.join(__dirname, '..', 'recordings', 'tibber-token.txt');
const TIME_ZONE_QUERY = '{ viewer { homes { id timeZone } } }';

// Tibber gives at most this many days in one answer (seen 2026-12-05: --days 62 still gave 31).
const PAGE_DAYS = 31;
const CURSOR = /^[A-Za-z0-9+/=_-]+$/;

/** The days of one page of a home; `before` is the cursor of the page's start from the page after it. */
const costQuery = (homeId, days, before = null) => {
  if (!/^[0-9a-f-]{8,64}$/i.test(String(homeId))) throw new Error('Not a home id');
  if (before !== null && !CURSOR.test(before)) throw new Error('Not a cursor');
  const page = Math.min(days, PAGE_DAYS);
  return `{ viewer { home(id: "${homeId}") { id consumption(resolution: DAILY, last: ${page}${before ? `, before: "${before}"` : ''}) {
  pageInfo { hasPreviousPage startCursor }
  nodes { from to cost unitPrice unitPriceVAT consumption consumptionUnit currency }
} } } }`;
};

/** All days of one home, page by page backwards, until `days` are read or there is no earlier page. */
async function readHomeDays(query, homeId, days, maxPages = 16) {
  const nodes = [];
  let before = null;
  for (let i = 0; i < maxPages && nodes.length < days; i += 1) {
    const data = await query(costQuery(homeId, days - nodes.length, before));
    const c = data && data.viewer && data.viewer.home && data.viewer.home.consumption;
    const page = (c && c.nodes) || [];
    nodes.unshift(...page);
    const info = (c && c.pageInfo) || {};
    if (!page.length || !info.hasPreviousPage || !info.startCursor || info.startCursor === before) break;
    before = info.startCursor;
  }
  return nodes;
}

function parseArgs(args) {
  const opts = { tz: 'Europe/Stockholm', days: 31, dryRun: false, saveToken: false };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dry-run') opts.dryRun = true;
    else if (args[i] === '--save-token') opts.saveToken = true;
    else if (args[i] === '--tz' && args[i + 1]) {
      i += 1;
      opts.tz = args[i];
    } else if (args[i] === '--days' && args[i + 1]) {
      i += 1;
      opts.days = Math.round(Number(args[i]));
      if (!(opts.days >= 1 && opts.days <= 400)) throw new Error('--days must be a whole number from 1 to 400');
    } else throw new Error(`Unknown argument: ${args[i]}`);
  }
  return opts;
}

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const homesOf = (data) => (data && data.viewer && data.viewer.homes) || [];

/** Per home: what Tibber gave as time zone, and whether it is the same clock as `homey`. */
function timeZoneRows(data, homey, now = Date.now()) {
  return homesOf(data).map((h, i) => {
    const given = h && typeof h.timeZone === 'string' && h.timeZone ? h.timeZone : null;
    const same = sameClock(homey, given, now);
    return {
      home: `home ${i + 1}`,
      field: given ? 'present' : 'missing or empty',
      timeZone: given,
      verdict: same === true ? 'same clock as Homey' : same === false ? 'DIFFERENT clock from Homey' : 'cannot be compared',
    };
  });
}

/**
 * The days of a home: cost, energy, cost per kWh, and Tibber's unit price. `fits` is true when the
 * cost per kWh is within 2 % of the unit price. That is always so (the unit price is the cost per
 * kWh), so it is only a check that the answer is read right.
 */
function costDays(home) {
  const nodes = (home && home.consumption && home.consumption.nodes) || [];
  return nodes
    .filter((n) => n && typeof n.from === 'string' && typeof n.cost === 'number' && typeof n.consumption === 'number' && n.consumption > 0)
    .map((n) => {
      const perKwh = n.cost / n.consumption;
      const unit = typeof n.unitPrice === 'number' ? n.unitPrice : null;
      return {
        date: n.from.slice(0, 10),
        cost: round(n.cost),
        kwh: round(n.consumption, 1),
        perKwh: round(perKwh, 3),
        unitPrice: unit === null ? null : round(unit, 3),
        fits: unit === null ? null : Math.abs(perKwh - unit) <= unit * 0.02,
        currency: n.currency || null,
      };
    });
}

/** The totals of each month: [{ month, cost, kwh, days, currency }]. */
function monthTotals(days) {
  const months = new Map();
  for (const d of days) {
    const key = d.date.slice(0, 7);
    const m = months.get(key) || { month: key, cost: 0, kwh: 0, days: 0, currency: d.currency };
    m.cost += d.cost;
    m.kwh += d.kwh;
    m.days += 1;
    months.set(key, m);
  }
  return [...months.values()].map((m) => ({ ...m, cost: round(m.cost), kwh: round(m.kwh, 1) }));
}

/** What the days can and cannot tell about the grid fee. */
function feeVerdict(days) {
  if (!days.length) return 'No days with a cost: nothing can be said.';
  return 'The unit price is the cost divided by the energy, so equal figures say nothing about the grid fee. Compare the total of a whole month with the Tibber invoice: the energy lines of the invoice, without the grid fee (nätavgift), equal the cost if the grid fee is not in it.';
}

function report({ timeZoneData, costData, homey, now = Date.now() }) {
  const out = [];
  out.push(`1. Time zone (Homey: ${homey})`);
  const rows = timeZoneRows(timeZoneData, homey, now);
  if (!rows.length) out.push('  No home on this token.');
  for (const r of rows) out.push(`  ${r.home}: field ${r.field}${r.timeZone ? `, ${r.timeZone}` : ''}; ${r.verdict}`);

  out.push('2. Electricity cost per day');
  const homes = homesOf(costData);
  if (!homes.length) out.push('  No home on this token.');
  homes.forEach((h, i) => {
    const days = costDays(h);
    out.push(`  home ${i + 1}: ${days.length} days with a cost`);
    for (const d of days) {
      out.push(`    ${d.date}  cost ${d.cost} ${d.currency || ''}  ${d.kwh} kWh  ${d.perKwh}/kWh  unit price ${d.unitPrice === null ? '-' : d.unitPrice}${d.fits === null ? '' : d.fits ? '  (equal)' : '  (above)'}`);
    }
    for (const m of monthTotals(days)) {
      out.push(`    month ${m.month}: ${m.days} days, ${m.cost} ${m.currency || ''}, ${m.kwh} kWh`);
    }
    out.push(`  ${feeVerdict(days)}`);
  });
  return out.join('\n');
}

/** The token from the environment, the token file, or a question. { token, asked } */
async function findToken(env = process.env, file = TOKEN_FILE) {
  const clean = (t) => String(t || '').trim();
  if (clean(env.TIBBER_TOKEN)) return { token: clean(env.TIBBER_TOKEN), asked: false };
  try {
    const saved = clean(fs.readFileSync(file, 'utf8'));
    if (saved) return { token: saved, asked: false };
  } catch (err) { /* no file: ask */ }
  const token = clean(await ask('Tibber personal token (paste it; not shown): ', { hidden: true }));
  if (!token) throw new Error('No token given');
  return { token, asked: true };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.dryRun) {
    process.stdout.write(`${TIME_ZONE_QUERY}\n${costQuery('00000000-0000-0000-0000-000000000000', opts.days)}\n`);
    return;
  }
  const { token, asked } = await findToken();
  if (asked && opts.saveToken) {
    fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
    fs.writeFileSync(TOKEN_FILE, `${token}\n`, { mode: 0o600 });
    process.stderr.write('The token is saved in recordings/tibber-token.txt (git ignores it).\n');
  }
  const client = new TibberPublicClient({ token });
  const timeZoneData = await client.query(TIME_ZONE_QUERY);
  const costData = { viewer: { homes: [] } };
  for (const h of homesOf(timeZoneData)) {
    const nodes = await readHomeDays((q) => client.query(q), h.id, opts.days);
    costData.viewer.homes.push({ id: h.id, consumption: { nodes } });
  }
  process.stdout.write(`${report({ timeZoneData, costData, homey: opts.tz })}\n`);
}

if (require.main === module) {
  main().catch((err) => {
    const text = err instanceof TibberTokenError ? 'The token was not accepted' : String(err && err.message);
    process.stderr.write(`Failed: ${text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>')}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  TIME_ZONE_QUERY, TOKEN_FILE, findToken, costQuery, readHomeDays, parseArgs, timeZoneRows, costDays, monthTotals, feeVerdict, report,
};
