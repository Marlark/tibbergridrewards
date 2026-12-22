'use strict';

// Three faults found in a review: last month's net in a new month, a reconnect every 5 s, and a repair
// that did not reconnect with two homes on one account. No network: the WebSocket is a stand-in.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');

const sockets = [];
class FakeSocket extends EventEmitter {
  constructor() {
    super();
    sockets.push(this);
  }

  send() {} // eslint-disable-line class-methods-use-this

  close() { this.emit('close', 1000, Buffer.from('')); }

  terminate() { this.close(); }
}
const wsPath = require.resolve('ws');
require.cache[wsPath] = {
  id: wsPath, filename: wsPath, loaded: true, exports: FakeSocket,
};

const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');
const ConnectionPool = require('../lib/ConnectionPool');
const { TibberAppClient, TibberAuthError } = require('../lib/TibberAppClient');
const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');

const tick = () => new Promise((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 10; i += 1) await tick(); };
const message = (ws, msg) => ws.emit('message', Buffer.from(JSON.stringify(msg)));
const retries = (homey) => homey.timers.filter((t) => !t.cleared && String(t.fn).includes('_connect()'));
const runRetry = async (homey) => {
  const timer = retries(homey).pop();
  timer.cleared = true;
  timer.fn();
  await settle();
};

async function connected() {
  sockets.length = 0;
  const homey = makeHomey();
  const sub = new GridRewardSubscription({ client: { getToken: async () => 't', forgetToken() {} }, homeId: 'h1', homey });
  sub.on('error', () => {});
  sub.start();
  await settle();
  return { homey, sub };
}

test('a refused subscription is asked for less and less often', async () => {
  const { homey, sub } = await connected();
  const waits = [];
  for (let i = 0; i < 9; i += 1) {
    const ws = sockets[sockets.length - 1];
    message(ws, { type: 'connection_ack' });
    message(ws, { type: 'error', id: 'grid-h1', payload: [{ message: 'Internal server error' }] });
    waits.push(retries(homey).pop().ms);
    await runRetry(homey);
  }
  assert.ok(waits[3] >= 40000, `fourth wait ${waits[3]}`);
  assert.ok(waits[8] >= 5 * 60 * 1000, `ninth wait ${waits[8]}`);
  sub.stop();
});

test('a connection that stayed up starts again with the short wait', async (t) => {
  const { homey, sub } = await connected();
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  sub._retryMs = 5 * 60 * 1000;
  message(sockets[0], { type: 'connection_ack' });
  now += 2 * 60 * 1000;
  sockets[0].close();
  assert.ok(retries(homey).pop().ms < 7000);
  sub.stop();
});

test('repair with two homes on one account connects with the new password at once', async (t) => {
  sockets.length = 0;
  t.mock.method(TibberAppClient.prototype, '_logIn', async function logIn() {
    if (this.password !== 'new') throw new TibberAuthError('Login failed (401)');
    this._token = 't';
    this._exp = Date.now() / 1000 + 3600;
    return 't';
  });
  const homey = makeHomey();
  const make = async (id) => {
    const d = new GridRewardDevice({ homey, data: { id }, store: { email: 'a@example.com', password: 'old' } });
    await d.onInit();
    return d;
  };
  const a = await make('h1');
  const b = await make('h2');
  await settle();
  assert.strictEqual(retries(homey).pop().ms, 6 * 60 * 60 * 1000);

  await a.updateCredentials({ email: 'a@example.com', password: 'new' });
  await b.updateCredentials({ email: 'a@example.com', password: 'new' });
  assert.strictEqual(retries(homey).pop().ms, 1000);
  await runRetry(homey);
  message(sockets[sockets.length - 1], { type: 'connection_ack' });
  await settle();
  assert.strictEqual(a.problem, null);
  assert.strictEqual(a.conn.state, 'connected');
  assert.strictEqual(b.conn.state, 'connected');
  await a.onUninit();
  await b.onUninit();
  assert.strictEqual(ConnectionPool.for(homey).accounts.size, 0);
});

test('a new password during a login is used right after that login fails', async () => {
  const homey = makeHomey();
  let fail;
  const client = { getToken: () => new Promise((resolve, reject) => { fail = reject; }), forgetToken() {} };
  const sub = new GridRewardSubscription({ client, homeId: 'h1', homey });
  sub.on('error', () => {});
  sub.start();
  sub.credentialsChanged();
  fail(new TibberAuthError('Login failed (401)'));
  await settle();
  assert.strictEqual(retries(homey).pop().ms, 1000);
  sub.stop();
});

test('a new month does not show last month\'s net', async (t) => {
  t.mock.method(GridRewardSubscription.prototype, 'start', function noStart() { this._stopped = false; });
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h9' }, store: { email: 'm@example.com', password: 'pw' } });
  await home.onInit();
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h9', kind: 'vehicle' } });
  home._flexDevicesOfHome = () => [car];
  // Without a token the home removes these; with one it has them.
  for (const cap of ['grid_reward_net_month', 'grid_reward_profitable', 'grid_reward_profitable_share']) await home.addCapability(cap);

  home._monthOf = () => '2026-12';
  home.store.addProfit('2026-12', { home: 42, c1: 42 });
  await home._publishProfit();
  assert.strictEqual(home.getCapabilityValue('grid_reward_profitable'), true);
  assert.strictEqual(car.getCapabilityValue('flex_net_month'), 42);

  home._monthOf = () => '2027-01';
  await home._publishProfit();
  assert.strictEqual(home.getCapabilityValue('grid_reward_net_month'), 0);
  assert.strictEqual(home.getCapabilityValue('grid_reward_profitable'), null);
  assert.strictEqual(home.getCapabilityValue('grid_reward_profitable_share'), null);
  assert.strictEqual(car.getCapabilityValue('flex_net_month'), 0);
  assert.strictEqual(car.getCapabilityValue('flex_profitable_share'), null);
  assert.throws(() => home.netThisMonth());
  await home.onUninit();
});
