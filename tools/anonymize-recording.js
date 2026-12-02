#!/usr/bin/env node
'use strict';

/**
 * Makes a recording safe to commit as a test fixture: replaces the home, car and
 * battery ids with home-1 / vehicle-1 / battery-1 and the user-given names
 * (shortName, often an address) with "Car" / "Battery".
 *
 *   node tools/anonymize-recording.js recordings/my-day.jsonl > test/fixtures/my-day.jsonl
 *
 * Amounts, makes, times and the time zone are kept (the tests need them).
 */

const fs = require('fs');
const { anonymize } = require('../lib/anonymize');

if (require.main === module) {
  const file = process.argv[2];
  const text = fs.readFileSync(file || 0, 'utf8');
  const records = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
  const out = anonymize(records);
  process.stdout.write(out.map((r) => JSON.stringify(r)).join('\n') + (out.length ? '\n' : ''));
  process.stderr.write(`${out.length} records anonymised\n`);
}

module.exports = { anonymize };
