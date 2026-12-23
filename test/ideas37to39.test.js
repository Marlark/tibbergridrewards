'use strict';

// Idea #37 (a new backup is checked), #38 (one rule for "is it current") and #39 (how much of the day is observed).

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const api = require('../api');
const { observedText, AvailabilityWatch } = require('../lib/availability');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };
const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');

const homeyWith = (settings) => ({
  settings: { get: (k) => settings[k] ?? null, getKeys: () => Object.keys(settings) },
  drivers: { getDriver: () => ({ getDevices: () => [{ getData: () => ({ id: 'h1' }) }] }) },
});

test('#37: a new backup says whether it can be restored', async () => {
  const fine = await api.getBackup({ homey: homeyWith({ 'history:h1': [{ endedAt: 2, reward: 1, minutes: 1 }] }) });
  assert.strictEqual(fine.restorable, true);
  const broken = await api.getBackup({ homey: homeyWith({ 'history:h1': [{ endedAt: 2, reward: 'x', minutes: 1 }] }) });
  assert.strictEqual(broken.restorable, false);
  assert.ok(broken.text, 'the file is still given');
});

const status = {
  id: 'f1', kind: 'vehicle', gridState: 'available', reasonCodes: [], pluggedIn: true, smartEnabled: true,
};

async function setup(t) {
  let now = Date.parse('2026-11-17T08:00:00Z');
  t.mock.method(Date, 'now', () => now);
  t.mock.timers.enable({ apis: ['Date'], now });
  const later = (minutes) => { now += minutes * 60000; t.mock.timers.setTime(now); };
  const homey = makeHomey();
  const home = new GridRewardDevice({
    homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw', flexDevices: [status] },
  });
  const car = new FlexDevice({ homey, data: { id: 'f1', homeId: 'h1', kind: 'vehicle' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  await home.onInit();
  await car.onInit();
  t.after(async () => { await car.onUninit(); await home.onUninit(); });
  return { home, car, later };
}

test('#38: nothing is current before the first update or while the connection is down', async (t) => {
  const { home, car, later } = await setup(t);
  assert.strictEqual(home.isLive(), false, 'only the stored state');
  later(1);
  await car._minuteTick();
  later(1);
  await car._minuteTick();
  assert.strictEqual(car.availability.state.observedMs, 0);

  // A real update sets it: one without cars leaves the car's old state out.
  await home._onStatus({ state: { __typename: 'GridRewardAvailable' } });
  assert.strictEqual(home.isLive(), true);
  later(1);
  await car._minuteTick();
  later(1);
  await car._minuteTick();
  assert.strictEqual(car.availability.state.observedMs, 0);

  await car.onFlexStatus(status);
  later(2);
  await car._minuteTick();
  assert.strictEqual(car.availability.state.observedMs, 2 * 60000);

  home.conn.state = 'reconnecting';
  assert.strictEqual(home.isLive(), false);
  later(1);
  await car._minuteTick(); // the minute up to here is still counted
  later(3);
  await car._minuteTick();
  assert.strictEqual(car.availability.state.observedMs, 3 * 60000);
});

test('#38: the state before a restart is not counted for "available today"', async () => {
  const store = { availability: { dayKey: 'd', observedMs: 0, availableMs: 0, at: Date.now() - 60000, state: 'available' } };
  const device = {
    getStoreValue: (k) => store[k], setStoreValue: async (k, v) => { store[k] = v; }, hasCapability: () => false,
  };
  const watch = new AvailabilityWatch(device);
  await watch.update(null, 'd');
  assert.strictEqual(watch.state.observedMs, 0);
});

test('#39: the diagnostics say how much of the day the figure is built on', async (t) => {
  const s = { dayKey: 'd', observedMs: 12 * 3600000, availableMs: 9 * 3600000 };
  assert.strictEqual(observedText(s, 'd'), '75 %, from 12.0 h observed today');
  assert.strictEqual(observedText(s, 'e'), 'not observed yet');
  assert.strictEqual(observedText(null, 'd'), 'not observed yet');
  const { home, car } = await setup(t);
  assert.strictEqual(home.getDiagnostics()['available today'], 'not observed yet');
  assert.strictEqual(car.getDiagnostics()['available today'], 'not observed yet');
});

test('#38: a car that Tibber no longer reports is not counted', async (t) => {
  const { home, car, later } = await setup(t);
  await home._onStatus({ state: { __typename: 'GridRewardAvailable' } });
  await car.onFlexStatus(status);
  await car.onFlexStatus(null);
  later(1);
  await car._minuteTick();
  const counted = car.availability.state.observedMs;
  later(3);
  await car._minuteTick();
  assert.strictEqual(car.availability.state.observedMs, counted);
});

test('#38: after a repair nothing is current until the new login sends an update', async (t) => {
  const { home } = await setup(t);
  await home._onStatus({ state: { __typename: 'GridRewardAvailable' } });
  await home.updateCredentials({ email: 'b@example.com', password: 'pw2' });
  assert.strictEqual(home.isLive(), false);
});
