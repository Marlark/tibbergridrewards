'use strict';

// Two cars: each one's state, charge level and warnings stay its own.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');
const FlexDeviceDriver = require('../drivers/flex-device/driver');
const { SEND_GAP_MS, PENDING_MAX_AGE_MS } = require('../lib/carChecks');

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
};

async function setup(t, { stores = {} } = {}) {
  let now = Date.parse('2026-11-28T10:00:00Z');
  t.mock.method(Date, 'now', () => now);
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  const cars = ['v1', 'v2'].map((id) => new FlexDevice({
    homey, data: { id, homeId: 'h1', kind: 'vehicle' }, store: stores[id] || {},
  }));
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => cars };
  await home.onInit();
  for (const c of cars) await c.onInit();
  const sub = subs[0];
  const sent = [];
  const api = { fail: false, hold: null };
  home.client = {
    query: async (q, v) => {
      if (api.hold) await api.hold;
      if (api.fail) throw new Error('boom');
      sent.push(`${v.vehicleId}=${v.settings[0].value}`);
      return {};
    },
  };
  const state = async (id, isAlive) => {
    sub.emit('vehicle', { isAlive, battery: { level: null } }, id);
    await home._queue;
  };
  // Run the newest waiting charge-level timer after letting `ms` pass.
  const pass = async (ms) => {
    const due = homey.timers.filter((x) => !x.cleared && !x.ran && String(x.fn).includes('_flushTibberLevel'));
    now += ms;
    for (const x of due) { x.ran = true; x.fn(); }
    await flush();
  };
  t.after(() => home.onUninit());
  return {
    homey, home, sub, sent, api, state, pass, a: cars[0], b: cars[1], advance: (ms) => { now += ms; },
  };
}

test('two cars: each gets its own state, level and 5 minute limit', async (t) => {
  const {
    sub, a, b, sent, state, pass, advance,
  } = await setup(t);
  assert.deepStrictEqual([...sub.vehicleIds], ['v1', 'v2']);
  await state('v1', false);
  assert.strictEqual(b.getCapabilityValue('flex_tibber_online'), null);
  await state('v2', false);
  await a.setTibberBatteryLevel(40);
  await b.setTibberBatteryLevel(70);
  advance(60 * 1000);
  await a.setTibberBatteryLevel(41);
  await b.setTibberBatteryLevel(71);
  assert.deepStrictEqual(sent, ['v1=40', 'v2=70']);
  await pass(SEND_GAP_MS - 60 * 1000);
  assert.deepStrictEqual(sent, ['v1=40', 'v2=70', 'v1=41', 'v2=71']);
});

test('two cars: an online one is refused while the offline one still sends', async (t) => {
  const {
    a, b, sent, state,
  } = await setup(t);
  await state('v1', false);
  await state('v2', true);
  await a.setTibberBatteryLevel(50);
  await assert.rejects(b.setTibberBatteryLevel(50), /reads its charge level itself/);
  assert.deepStrictEqual(sent, ['v1=50']);
});

test('two cars: removing one keeps the other followed', async (t) => {
  const { sub, a } = await setup(t);
  await a.onDeleted();
  assert.deepStrictEqual([...sub.vehicleIds], ['v2']);
});

test('a car two homes follow stays until both have removed it', async (t) => {
  const { sub } = await setup(t);
  sub.addVehicle('v1', 'h2');
  sub.removeVehicle('v1', 'h1');
  assert.ok(sub.vehicleIds.has('v1'));
  sub.removeVehicle('v1', 'h2');
  assert.ok(!sub.vehicleIds.has('v1'));
});

test('a rejected car warns and says why; the other car is not affected', async (t) => {
  const {
    home, sub, a, b, sent, state,
  } = await setup(t);
  await state('v1', false);
  await state('v2', false);
  sub._failVehicle('v2', [{ message: 'nope' }]);
  await home._queue;
  assert.match(b.warning, /does not give the app this car/);
  assert.ok(!a.warning);
  // Also when an old "offline" value is left on the device.
  await assert.rejects(b.setTibberBatteryLevel(50), /Nothing was sent/);
  await a.setTibberBatteryLevel(50);
  assert.deepStrictEqual(sent, ['v1=50']);

  await state('v2', false); // Tibber reports it again
  assert.strictEqual(b.warning, null);
  await b.setTibberBatteryLevel(60);
  assert.deepStrictEqual(sent, ['v1=50', 'v2=60']);
});

test('a temporary error is asked about again, and the car is released when Tibber answers', async (t) => {
  const {
    homey, home, sub, a, sent, state,
  } = await setup(t);
  await state('v1', false);
  const frames = [];
  const ws = { send: (m) => frames.push(JSON.parse(m)) };
  sub._ws = ws;
  sub.connected = true;
  sub._failVehicle('v1', [{ message: 'gRPC service unavailable' }]);
  await home._queue;
  await assert.rejects(a.setTibberBatteryLevel(50), /Nothing was sent/);
  homey.timers.filter((x) => !x.cleared && String(x.fn).includes('_subscribeVehicle')).pop().fn();
  assert.deepStrictEqual(frames.map((f) => [f.type, f.id]), [['complete', 'vehicle-v1'], ['subscribe', 'vehicle-v1']]);
  await state('v1', false);
  assert.strictEqual(a.warning, null);
  await a.setTibberBatteryLevel(50);
  assert.deepStrictEqual(sent, ['v1=50']);
  sub._ws = null;
});

test('a changed car API is not asked about again before the next reconnect', async (t) => {
  const { sub } = await setup(t);
  sub._failVehicle('v1', [{ message: 'Cannot query field "vehicleState" on type "Subscription".' }]);
  assert.ok(sub._vehicleFailed.has('v1'));
  assert.strictEqual(sub._vehicleRetries.size, 0);
});

test('removing a rejected car and adding it again asks Tibber again', async (t) => {
  const { sub } = await setup(t);
  sub._failVehicle('v1', [{ message: 'Cannot query field "vehicleState" on type "Subscription".' }]);
  sub.removeVehicle('v1', 'h1');
  assert.ok(!sub._vehicleFailed.has('v1'));
});

test('delayed send: not sent when the car has become online', async (t) => {
  const {
    a, sent, state, pass, advance,
  } = await setup(t);
  await state('v1', false);
  await a.setTibberBatteryLevel(40);
  advance(60 * 1000);
  await a.setTibberBatteryLevel(45);
  // Online on the device, without the state event that already drops the level.
  await a.setCapabilityValue('flex_tibber_online', true);
  await pass(SEND_GAP_MS);
  assert.deepStrictEqual(sent, ['v1=40']);
  assert.strictEqual(a.getStoreValue('tibberPending'), null);
});

test('delayed send: a failure keeps the level, warns and tries again', async (t) => {
  const {
    a, sent, api, state, pass, advance,
  } = await setup(t);
  await state('v1', false);
  await a.setTibberBatteryLevel(40);
  advance(60 * 1000);
  await a.setTibberBatteryLevel(45);
  api.fail = true;
  await pass(SEND_GAP_MS);
  assert.strictEqual(a.getStoreValue('tibberPending').level, 45);
  assert.match(a.warning, /tries again/);
  api.fail = false;
  await pass(SEND_GAP_MS);
  assert.deepStrictEqual(sent, ['v1=40', 'v1=45']);
  assert.strictEqual(a.warning, null);
  assert.strictEqual(a.getStoreValue('tibberPending'), null);
});

test('a failed direct send is reported to the flow and tried again', async (t) => {
  const {
    a, sent, api, state, pass,
  } = await setup(t);
  await state('v1', false);
  api.fail = true;
  await assert.rejects(a.setTibberBatteryLevel(40), /boom/);
  api.fail = false;
  await pass(SEND_GAP_MS);
  assert.deepStrictEqual(sent, ['v1=40']);
});

test('after an hour of failures the app gives up and says so', async (t) => {
  const {
    a, sent, api, state, pass,
  } = await setup(t);
  await state('v1', false);
  api.fail = true;
  await assert.rejects(a.setTibberBatteryLevel(40), /boom/);
  for (let i = 0; i <= PENDING_MAX_AGE_MS / SEND_GAP_MS; i += 1) await pass(SEND_GAP_MS);
  assert.strictEqual(a.getStoreValue('tibberPending'), null);
  assert.match(a.warning, /gave up/);
  api.fail = false;
  await pass(SEND_GAP_MS);
  assert.deepStrictEqual(sent, []);
});

test('calls during a send: only one request at a time, the newest level follows later', async (t) => {
  const {
    a, sent, api, state, pass,
  } = await setup(t);
  await state('v1', false);
  let release;
  api.hold = new Promise((r) => { release = r; });
  const first = a.setTibberBatteryLevel(40);
  await a.setTibberBatteryLevel(41);
  await a.setTibberBatteryLevel(42);
  release();
  api.hold = null;
  await first;
  assert.deepStrictEqual(sent, ['v1=40']);
  await pass(SEND_GAP_MS);
  assert.deepStrictEqual(sent, ['v1=40', 'v1=42']);
});

test('a waiting level survives a restart, and waits for Tibber to report the car', async (t) => {
  const {
    a, sent, state, pass,
  } = await setup(t, { stores: { v1: { tibberPending: { level: 55, since: Date.parse('2026-11-28T09:59:00Z') } } } });
  await a.setCapabilityValue('flex_tibber_online', false); // the value from before the restart
  await pass(60 * 1000);
  assert.deepStrictEqual(sent, []);
  await state('v1', false);
  await pass(SEND_GAP_MS);
  assert.deepStrictEqual(sent, ['v1=55']);
});

test('after a restart the 5 minutes since the last send still apply', async (t) => {
  const at = Date.parse('2026-11-28T09:59:00Z');
  const {
    a, sent, state, pass,
  } = await setup(t, { stores: { v1: { tibberLevel: { level: 40, at }, tibberPending: { level: 41, since: at } } } });
  await state('v1', false);
  await pass(60 * 1000);
  assert.deepStrictEqual(sent, []);
  await pass(3 * 60 * 1000);
  assert.deepStrictEqual(sent, ['v1=41']);
  assert.strictEqual(a.getStoreValue('tibberPending'), null);
});

test('a failed attempt counts towards the 5 minutes', async (t) => {
  const {
    a, sent, api, state, pass, advance,
  } = await setup(t);
  await state('v1', false);
  api.fail = true;
  await assert.rejects(a.setTibberBatteryLevel(40), /boom/);
  api.fail = false;
  advance(30 * 1000);
  await a.setTibberBatteryLevel(41);
  assert.deepStrictEqual(sent, []);
  await pass(SEND_GAP_MS - 30 * 1000);
  assert.deepStrictEqual(sent, ['v1=41']);
});

test('the warning that the app gave up is still there after a restart', async (t) => {
  const { a } = await setup(t, { stores: { v1: { tibberProblem: 'gave_up' } } });
  assert.match(a.warning, /gave up/);
});

test('the same level again during a send stays stored until the send is confirmed', async (t) => {
  const { a, api, state } = await setup(t);
  await state('v1', false);
  let release;
  api.hold = new Promise((r) => { release = r; });
  const first = a.setTibberBatteryLevel(40);
  await a.setTibberBatteryLevel(40);
  assert.strictEqual(a.getStoreValue('tibberPending').level, 40);
  release();
  api.hold = null;
  await first;
  assert.strictEqual(a.getStoreValue('tibberPending'), null);
});

test('an ended car subscription is asked for again while the socket stays up', async (t) => {
  const { homey, sub } = await setup(t);
  const frames = [];
  const ws = { send: (m) => frames.push(JSON.parse(m)) };
  sub._ws = ws;
  sub.connected = true;
  sub._retryVehicle(ws, 'v2');
  const retry = homey.timers.filter((x) => !x.cleared && x.ms === 5 * 60 * 1000
    && String(x.fn).includes('_subscribeVehicle')).pop();
  retry.fn();
  assert.deepStrictEqual(frames.map((f) => [f.type, f.id]), [['complete', 'vehicle-v2'], ['subscribe', 'vehicle-v2']]);
  sub._retryVehicle(ws, 'v2'); // ended again: waits twice as long
  assert.strictEqual(sub._vehicleRetries.get('v2').ms, 10 * 60 * 1000);
  sub.removeVehicle('v2', 'h1');
  assert.strictEqual(sub._vehicleRetries.size, 0);
  sub._ws = null;
});

test('the car settings show the last level sent, also after a restart', async (t) => {
  const { a, b, state } = await setup(t, { stores: { v2: { tibberLevel: { level: 70, at: Date.parse('2026-11-27T18:00:00Z') } } } });
  assert.match(b.getSetting('tibber_level_state'), /^70 % \(.*27.*\)$/);
  await state('v1', false);
  await a.setTibberBatteryLevel(40);
  assert.match(a.getSetting('tibber_level_state'), /^40 % \(.*28.*\)$/);
});

test('pairing: cars with the same name can be told apart', async () => {
  const homey = makeHomey();
  const home = (id, name, flex) => ({ getData: () => ({ id }), getName: () => name, getFlexDevices: () => flex });
  const tesla = (id) => ({
    id, kind: 'vehicle', name: 'Tesla', make: 'Tesla',
  });
  const driver = new FlexDeviceDriver({ homey });
  const names = async (homes) => {
    homey.drivers.registry['grid-reward'] = { getDevices: () => homes };
    return (await driver.onPairListDevices()).map((d) => d.name);
  };
  assert.deepStrictEqual(await names([home('h1', 'House', [tesla('car-aaaa'), tesla('car-bbbb')])]),
    ['Tesla – aaaa', 'Tesla – bbbb']);
  assert.deepStrictEqual(await names([home('h1', 'House', [tesla('car-aaaa')]), home('h2', 'Cabin', [tesla('car-bbbb')])]),
    ['Tesla – House', 'Tesla – Cabin']);
  assert.deepStrictEqual(await names([home('h1', 'House', [tesla('car-aaaa')])]), ['Tesla']);
});
