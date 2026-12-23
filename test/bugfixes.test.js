'use strict';

// Currency units, names in a backup, the "close to the limit" sort, and plugged-in time after a restart.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { makeHomey, Device } = require('./helpers/homey-stub');
const { applyCurrency } = require('../lib/deviceUtils');
const { buildBackup, parseBackup } = require('../lib/backup');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };
const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');

test('a second list of money capabilities gets the unit too', async () => {
  const d = new Device({ homey: makeHomey(), data: {}, capabilityList: ['earned', 'savings'] });
  await applyCurrency(d, ['earned'], '€');
  await applyCurrency(d, ['savings'], 'EUR');
  assert.deepStrictEqual(d.capabilityOptions.savings, { units: { en: '€' } });
});

test('a device that stored its currency before this fix gets the unit on every capability', async () => {
  const d = new Device({ homey: makeHomey(), data: {}, store: { currencyUnit: '€' }, capabilityList: ['late'] });
  await applyCurrency(d, ['late'], 'EUR');
  assert.deepStrictEqual(d.capabilityOptions, { late: { units: { en: '€' } } });
});

test('two calls at the same time keep both capabilities, and a failed one is tried again', async () => {
  const d = new Device({ homey: makeHomey(), data: {}, capabilityList: ['a', 'b', 'c'] });
  const set = d.setCapabilityOptions.bind(d);
  let fail = true;
  d.setCapabilityOptions = async (cap, o) => {
    if (cap === 'c' && fail) throw new Error('busy');
    return set(cap, o);
  };
  d.error = () => {};
  await Promise.all([applyCurrency(d, ['a'], 'EUR'), applyCurrency(d, ['b', 'c'], 'EUR')]);
  assert.deepStrictEqual(Object.keys(d.getStoreValue('currencyUnits')).sort(), ['a', 'b']);
  fail = false;
  await applyCurrency(d, ['c'], 'EUR');
  assert.deepStrictEqual(d.capabilityOptions.c, { units: { en: '€' } });
});

const homeyWith = (settings) => ({
  settings: { get: (k) => settings[k] ?? null, getKeys: () => Object.keys(settings) },
  drivers: { getDriver: () => ({ getDevices: () => [{ getData: () => ({ id: 'h1' }) }] }) },
});
const sessionNamed = (name) => ({
  startedAt: 1, endedAt: 2, reward: 1, minutes: 1, calc: { parts: [{ id: 'c1', name }] },
});

test('a car named with < or > can be backed up and restored; what is stored stays', () => {
  const stored = [sessionNamed('Bil <3>')];
  const parsed = parseBackup(JSON.stringify(buildBackup(homeyWith({ 'history:h1': stored }))));
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.backup.homes.h1.history[0].calc.parts[0].name, 'Bil ‹3›');
  assert.strictEqual(stored[0].calc.parts[0].name, 'Bil <3>');
});

test('a backup made before the fix, with < in a name, is accepted and cleaned', () => {
  const old = {
    app: 'tibber-grid-rewards', version: 1, homes: { h1: { history: [sessionNamed('<img>')] } },
  };
  const parsed = parseBackup(JSON.stringify(old));
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.backup.homes.h1.history[0].calc.parts[0].name, '‹img›');
});

test('the sort "close to the limit" counts the battery loss', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const source = /function nearLimit\(x\) \{[\s\S]*?\n {6}\}/.exec(html)[0];
  // eslint-disable-next-line no-new-func
  const nearLimit = new Function(`${source}; return nearLimit;`)();
  const session = (lossCost) => ({
    calc: {
      parts: [{
        kind: 'battery', discharged: 1, reward: 10, priceCost: 4, wearCost: 2, lossCost,
      }],
    },
  });
  assert.strictEqual(nearLimit(session(4)), true, 'reward 10 is at the need of 4 + 2 + 4');
  assert.strictEqual(nearLimit(session(0)), false);
  assert.strictEqual(nearLimit(session(undefined)), false);
});

test('plugged-in time does not count the state stored before a restart', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-11-17T08:00:00Z'));
  const status = {
    id: 'f1', kind: 'vehicle', gridState: 'available', reasonCodes: [], pluggedIn: true, smartEnabled: true,
  };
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
  assert.strictEqual(car.plugNow, null);
  await car.onFlexStatus(status);
  assert.strictEqual(car.plugNow, true);
});
