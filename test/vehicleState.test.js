'use strict';

// The car's own state from Tibber: charge level and whether Tibber reaches the car.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');

async function setup() {
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  const car = new FlexDevice({ homey, data: { id: 'v1', homeId: 'h1', kind: 'vehicle' } });
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  battery._pollBattery = async () => {};
  const flex = [car, battery];
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => flex };
  await home.onInit();
  await car.onInit();
  await battery.onInit();
  return {
    homey, home, car, battery, flex, sub: subs[0],
  };
}

test('the home follows the cars added in Homey, not the battery', async () => {
  const { home, car, sub } = await setup();
  assert.deepStrictEqual([...sub.vehicleIds], ['v1']);
  await car.onDeleted();
  assert.deepStrictEqual([...sub.vehicleIds], []);
  await home.onUninit();
});

test('the car shows its charge level and whether Tibber reaches it', async () => {
  const { home, car, sub } = await setup();
  sub.emit('vehicle', { isAlive: false, battery: { level: 63.6 } }, 'v1');
  await home._queue;
  assert.strictEqual(car.getCapabilityValue('flex_battery_level'), 64);
  assert.strictEqual(car.getCapabilityValue('flex_tibber_online'), false);
  assert.ok(car.logs.some((l) => /offline \(only seen through the charger\), charge level 63.6 %/.test(l)));

  // An online car: Tibber gives no level (as in the HA integration); the last one is kept.
  sub.emit('vehicle', { isAlive: true, battery: { level: null } }, 'v1');
  await home._queue;
  assert.strictEqual(car.getCapabilityValue('flex_tibber_online'), true);
  assert.strictEqual(car.getCapabilityValue('flex_battery_level'), 64);

  // Another car's state is not ours.
  sub.emit('vehicle', { isAlive: false, battery: { level: 5 } }, 'other');
  await home._queue;
  assert.strictEqual(car.getCapabilityValue('flex_battery_level'), 64);
  await home.onUninit();
});

test('after new credentials the home follows its cars again', async () => {
  const { home } = await setup();
  await home.updateCredentials({ email: 'a@example.com', password: 'new' });
  assert.deepStrictEqual([...home.sub.vehicleIds], ['v1']);
  await home.onUninit();
});

// --- #85: send the car's charge level to Tibber ---

const { levelSendPlan, levelOf, SEND_GAP_MS } = require('../lib/carChecks');

test('levelOf and the send plan: only changes, at most every 5 min', () => {
  assert.strictEqual(levelOf('63.6'), 64);
  assert.strictEqual(levelOf(120), 100);
  assert.strictEqual(levelOf('x'), null);
  assert.deepStrictEqual(levelSendPlan({
    level: 60, lastSent: undefined, lastSentAt: undefined, now: 1000,
  }), { action: 'send' });
  assert.deepStrictEqual(levelSendPlan({
    level: 60, lastSent: 60, lastSentAt: 0, now: 1000,
  }), { action: 'skip' });
  assert.deepStrictEqual(levelSendPlan({
    level: 61, lastSent: 60, lastSentAt: 1000, now: 2000,
  }), { action: 'later', at: 1000 + SEND_GAP_MS });
});

async function offlineCar(t) {
  let now = Date.parse('2026-11-23T10:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const s = await setup();
  const sent = [];
  s.home.client = { query: async (q, v) => { sent.push({ q, v }); return {}; } };
  s.sub.emit('vehicle', { isAlive: false, battery: { level: 40 } }, 'v1');
  await s.home._queue;
  return {
    ...s, sent, setNow: (v) => { now = v; }, now: () => now,
  };
}

test('an offline car: the level is sent with the right key, then only changes, at most every 5 min', async (t) => {
  const {
    homey, home, car, sent, setNow, now,
  } = await offlineCar(t);
  await car.setTibberBatteryLevel(63.6);
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].q, /setVehicleSettings\(id: \$vehicleId, homeId: \$homeId, settings: \$settings\)/);
  assert.deepStrictEqual(sent[0].v, {
    vehicleId: 'v1', homeId: 'h1', settings: [{ key: 'offline.vehicle.batteryLevel', value: '64' }],
  });

  await car.setTibberBatteryLevel(64); // unchanged
  assert.strictEqual(sent.length, 1);

  setNow(now() + 60 * 1000);
  await car.setTibberBatteryLevel(65); // within 5 min: later
  await car.setTibberBatteryLevel(66); // the newest one wins
  assert.strictEqual(sent.length, 1);
  const timer = homey.timers.filter((x) => !x.cleared && x.ms === 4 * 60 * 1000).pop();
  assert.ok(timer, 'sent when the 5 min have passed');
  setNow(now() + 4 * 60 * 1000);
  timer.fn();
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
  assert.strictEqual(sent.length, 2);
  assert.strictEqual(sent[1].v.settings[0].value, '66');
  assert.deepStrictEqual(car.getStoreValue('tibberLevel'), { level: 66, at: now() });
  await home.onUninit();
});

test('an online car, an unknown state or a bad level is refused with a clear message', async (t) => {
  const {
    home, car, sub, sent,
  } = await offlineCar(t);
  await assert.rejects(car.setTibberBatteryLevel('abc'), /number from 0 to 100/);
  sub.emit('vehicle', { isAlive: true, battery: { level: null } }, 'v1');
  await home._queue;
  await assert.rejects(car.setTibberBatteryLevel(50), /reads its charge level itself/);
  assert.strictEqual(sent.length, 0);
  await home.onUninit();
});

test('before Tibber has said anything about the car, nothing is sent', async () => {
  const { home, car } = await setup();
  home.client = { query: async () => { throw new Error('must not be called'); } };
  await assert.rejects(car.setTibberBatteryLevel(50), /not yet said/);
  await home.onUninit();
});

test('the flow card runs the car device', async () => {
  const { homey, home, car } = await setup();
  const FlexDeviceDriver = require('../drivers/flex-device/driver');
  await new FlexDeviceDriver({ homey }).onInit();
  let got = null;
  car.setTibberBatteryLevel = async (v) => { got = v; };
  await homey.conditions['action:flex_set_battery_level']({ device: car, level: 72 });
  assert.strictEqual(got, 72);
  await home.onUninit();
});

test('a level Tibber already has is not sent, and the flow does not fail', async (t) => {
  const {
    home, car, sub, sent, setNow, now,
  } = await offlineCar(t);
  await car.setTibberBatteryLevel(40); // Tibber has 40 %
  assert.strictEqual(sent.length, 0);
  assert.strictEqual(car.getStoreValue('tibberPending') || null, null);

  await car.setTibberBatteryLevel(70);
  assert.strictEqual(sent.length, 1);
  // Tibber's figure moves on; the earlier 70 is then a change again.
  sub.emit('vehicle', { isAlive: false, battery: { level: 80 } }, 'v1');
  await home._queue;
  await car.setTibberBatteryLevel(80);
  assert.strictEqual(sent.length, 1);
  setNow(now() + SEND_GAP_MS);
  await car.setTibberBatteryLevel(70);
  assert.strictEqual(sent.length, 2);
  await home.onUninit();
});

test('an error for a level Tibber got meanwhile is not reported or tried again', async (t) => {
  const { home, car, sub } = await offlineCar(t);
  home.client = {
    query: async () => {
      sub.emit('vehicle', { isAlive: false, battery: { level: 55 } }, 'v1');
      await home._queue;
      throw new Error('same value');
    },
  };
  await car.setTibberBatteryLevel(55);
  assert.strictEqual(car.getStoreValue('tibberPending') || null, null);
  assert.strictEqual(car.getStoreValue('tibberProblem') || null, null);
  await home.onUninit();
});
