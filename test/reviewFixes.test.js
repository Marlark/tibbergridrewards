'use strict';

// Fixes from the code review: an expired login is not an unusual break, and the
// batteries' days are part of the backup.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');

const created = [];
class FakeWebSocket extends EventEmitter {
  constructor() {
    super();
    created.push(this);
  }

  send() {}

  close() {}

  terminate() {}
}
require.cache[require.resolve('ws')] = { exports: FakeWebSocket, loaded: true };

const GridRewardSubscription = require('../lib/GridRewardSubscription');
const { TibberAppClient } = require('../lib/TibberAppClient');
const stats = require('../lib/connectionStats');
const { buildBackup, parseBackup, restoreBackup } = require('../lib/backup');
const { makeHomey } = require('./helpers/homey-stub');

test('an expired login is a normal break, any other refusal is not', () => {
  assert.strictEqual(stats.isUnusual(4403, 'Access token expired'), false);
  assert.strictEqual(stats.isUnusual(4401, 'Token has expired'), false);
  assert.strictEqual(stats.isUnusual(4403, 'Forbidden'), true);
  assert.strictEqual(stats.isUnusual(4403, ''), true);
  assert.strictEqual(stats.isUnusual(4500, 'token expired'), true);
  const [day] = stats.addBreak([], '2026-12-12', 4403, 'Access token expired');
  assert.deepStrictEqual([day.reconnects, day.abnormal], [1, 0]);
});

test('the token is dropped when the login ran out, but not by a connection that was just made', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-12T12:00:00Z') });
  const cases = [
    [4403, 'Access token expired', null, 1], // refused before it was ready
    [4403, 'Access token expired', 180 * 60000, 1],
    [4401, 'Token expired', 180 * 60000, 1],
    [4403, 'Access token expired', 2000, 0], // ready, then closed at once: no login every 5 s
    [4403, 'Forbidden', 180 * 60000, 0],
    [1006, '', 180 * 60000, 0],
  ];
  for (const [code, reason, readyFor, forgotten] of cases) {
    created.length = 0;
    let count = 0;
    const client = { getToken: async () => 'tok', forgetToken: () => { count += 1; } };
    const homey = { setTimeout: () => ({}), clearTimeout() {}, setInterval: () => ({}), clearInterval() {} };
    const sub = new GridRewardSubscription({ client, homeId: 'h1', homey });
    sub.start();
    await new Promise((r) => setImmediate(r));
    if (readyFor !== null) {
      created[0].emit('message', Buffer.from(JSON.stringify({ type: 'connection_ack' })));
      t.mock.timers.tick(readyFor);
    }
    created[0].emit('close', code, Buffer.from(reason));
    assert.strictEqual(count, forgotten, `${code} ${reason} ${readyFor}`);
    sub.stop();
  }
});

test('forgetToken() drops the saved token', () => {
  const client = new TibberAppClient({ email: 'a@b.se', password: 'x' });
  client._token = 'old';
  client._exp = Date.now() / 1000 + 3600;
  client.forgetToken();
  assert.strictEqual(client._token, null);
  assert.strictEqual(client._exp, 0);
});

const DAY = {
  date: '2026-12-10',
  hours: { gridRewards: 1, price: 2, solar: 0, other: 0 },
  kwh: { charged: 5, discharged: 4, gridRewardsCharged: 1, gridRewardsDischarged: 2 },
  savings: null,
};

function homeWithBatteries() {
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = { getDevices: () => [{ getData: () => ({ id: 'home-1' }) }] };
  return homey;
}

test('the batteries days are in the backup and come back, also for a removed battery', () => {
  const homey = homeWithBatteries();
  homey.settings.set('batterydays:home-1:bat-1', [DAY]);
  homey.settings.set('batterydays:home-1:bat-removed', [{ ...DAY, savings: 3 }]);
  homey.settings.set('batterydays:other-home:bat-2', [DAY]);
  const parsed = parseBackup(JSON.stringify(buildBackup(homey)));
  assert.strictEqual(parsed.ok, true);
  assert.deepStrictEqual(Object.keys(parsed.backup.homes['home-1'].batterydays).sort(), ['bat-1', 'bat-removed']);
  const fresh = homeWithBatteries();
  restoreBackup(fresh, parsed.backup);
  assert.deepStrictEqual(fresh.settings.get('batterydays:home-1:bat-1'), [DAY]);
  assert.strictEqual(fresh.settings.get('batterydays:home-1'), null);
});

test('damaged battery days are rejected', () => {
  const make = (batterydays) => JSON.stringify({
    app: 'tibber-grid-rewards', version: 1, homes: { 'home-1': { batterydays } },
  });
  assert.strictEqual(parseBackup(make({ 'bat-1': [DAY] })).ok, true);
  const bad = [
    [DAY],
    { 'bat-1': DAY },
    { '<b>': [DAY] },
    { 'bat-1': [{ ...DAY, date: 'x' }] },
    { 'bat-1': [{ ...DAY, hours: null }] },
    { 'bat-1': [{ ...DAY, kwh: { charged: '5' } }] },
    { 'bat-1': [{ ...DAY, savings: '3' }] },
  ];
  for (const value of bad) assert.strictEqual(parseBackup(make(value)).ok, false, JSON.stringify(value).slice(0, 60));
});

test('a damaged stored day is left out, and the backup can still be restored', () => {
  const homey = homeWithBatteries();
  homey.settings.set('batterydays:home-1:<odd>', [DAY]);
  homey.settings.set('batterydays:home-1:urn:bat.1', [DAY, { date: '2026-12-09', hours: DAY.hours }, null]);
  const parsed = parseBackup(JSON.stringify(buildBackup(homey)));
  assert.strictEqual(parsed.ok, true);
  assert.deepStrictEqual(parsed.backup.homes['home-1'].batterydays, { 'urn:bat.1': [DAY] });
});
