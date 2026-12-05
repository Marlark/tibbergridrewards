'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  findToken, costQuery, readHomeDays, parseArgs, timeZoneRows, costDays, monthTotals, feeVerdict, report,
} = require('../tools/api-check');

const NOW = Date.parse('2026-12-05T08:00:00Z');
const node = (from, cost, consumption, unitPrice) => ({
  from: `${from}T00:00:00.000+01:00`, cost, consumption, unitPrice, currency: 'SEK',
});

test('api-check: arguments', () => {
  assert.deepStrictEqual(parseArgs([]), { tz: 'Europe/Stockholm', days: 31, dryRun: false, saveToken: false });
  assert.deepStrictEqual(parseArgs(['--days', '10', '--tz', 'Europe/Oslo', '--dry-run']), { tz: 'Europe/Oslo', days: 10, dryRun: true, saveToken: false });
  assert.strictEqual(parseArgs(['--save-token']).saveToken, true);
  assert.throws(() => parseArgs(['--days', '0']));
  assert.throws(() => parseArgs(['--days', '9999']));
  assert.throws(() => parseArgs(['--nope']));
});

test('api-check: the query asks for the number of days', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  assert.match(costQuery(id, 12), /last: 12\)/);
  assert.match(costQuery(id, 62), /last: 31\)/, 'one page is at most 31 days');
  assert.match(costQuery(id, 31, 'abc=='), /before: "abc=="/);
  assert.throws(() => costQuery('x" } }', 5));
  assert.throws(() => costQuery(id, 5, 'a" b'));
});

test('api-check: time zone verdicts', () => {
  const data = { viewer: { homes: [{ id: 'x', timeZone: 'Europe/Oslo' }, { id: 'y', timeZone: 'America/New_York' }, { id: 'z' }] } };
  const rows = timeZoneRows(data, 'Europe/Stockholm', NOW);
  assert.deepStrictEqual(rows.map((r) => r.verdict), ['same clock as Homey', 'DIFFERENT clock from Homey', 'cannot be compared']);
  assert.strictEqual(rows[2].field, 'missing or empty');
  assert.ok(rows.every((r) => !('id' in r)), 'no home id in the rows');
});

test('api-check: the days are read, and equal figures are not taken as proof', () => {
  const home = { consumption: { nodes: [node('2026-12-01', 20, 10, 2), node('2026-12-02', 15, 10, 1.5), { from: 'x' }] } };
  const days = costDays(home);
  assert.strictEqual(days.length, 2);
  assert.deepStrictEqual(days.map((d) => d.fits), [true, true]);
  assert.match(feeVerdict(days), /say nothing about the grid fee/);
  assert.match(feeVerdict([]), /nothing can be said/);
  assert.strictEqual(costDays({ consumption: { nodes: [node('2026-12-01', 20, 10, undefined)] } })[0].fits, null);
});

test('api-check: totals of each month', () => {
  const days = costDays({ consumption: { nodes: [node('2026-11-30', 10, 5, 2), node('2026-12-01', 20, 10, 2), node('2026-12-02', 15, 10, 1.5)] } });
  assert.deepStrictEqual(monthTotals(days).map((m) => [m.month, m.days, m.cost, m.kwh]), [['2026-11', 1, 10, 5], ['2026-12', 2, 35, 20]]);
});

test('api-check: the report shows no id, and adds up the days', () => {
  const text = report({
    timeZoneData: { viewer: { homes: [{ id: 'secret-id', timeZone: 'Europe/Stockholm' }] } },
    costData: { viewer: { homes: [{ id: 'secret-id', consumption: { nodes: [node('2026-12-01', 20, 10, 2), node('2026-12-02', 15, 10, 1.5)] } }] } },
    homey: 'Europe/Stockholm',
    now: NOW,
  });
  assert.ok(!text.includes('secret-id'));
  assert.match(text, /home 1: field present, Europe\/Stockholm; same clock as Homey/);
  assert.match(text, /month 2026-12: 2 days, 35 SEK, 20 kWh/);
});

test('api-check: the token comes from the environment, then the file', async () => {
  const os = require('os');
  const fs2 = require('fs');
  const path2 = require('path');
  const file = path2.join(fs2.mkdtempSync(path2.join(os.tmpdir(), 'apicheck-')), 'token.txt');
  fs2.writeFileSync(file, '  from-file \n');
  assert.deepStrictEqual(await findToken({ TIBBER_TOKEN: ' from-env ' }, file), { token: 'from-env', asked: false });
  assert.deepStrictEqual(await findToken({}, file), { token: 'from-file', asked: false });
});

test('api-check: pages are read backwards until enough days', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const day = (n) => ({ from: `2026-11-${String(n).padStart(2, '0')}T00:00:00+01:00`, cost: 1, consumption: 1 });
  const pages = {
    none: { nodes: [day(20), day(21)], pageInfo: { hasPreviousPage: true, startCursor: 'c1' } },
    c1: { nodes: [day(18), day(19)], pageInfo: { hasPreviousPage: true, startCursor: 'c2' } },
    c2: { nodes: [day(16), day(17)], pageInfo: { hasPreviousPage: false, startCursor: 'c3' } },
  };
  const asked = [];
  const query = async (q) => {
    asked.push(q);
    const m = /before: "([^"]+)"/.exec(q);
    return { viewer: { home: { consumption: pages[m ? m[1] : 'none'] } } };
  };
  const all = await readHomeDays(query, id, 62);
  assert.deepStrictEqual(all.map((n) => n.from.slice(8, 10)), ['16', '17', '18', '19', '20', '21']);
  assert.strictEqual(asked.length, 3);
  const enough = await readHomeDays(query, id, 3);
  assert.strictEqual(enough.length, 4, 'stops after the page that gives enough days');
  assert.deepStrictEqual(await readHomeDays(async () => ({ viewer: { home: null } }), id, 5), []);
});
