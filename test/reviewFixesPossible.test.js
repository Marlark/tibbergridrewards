'use strict';

// Possible faults from the code review that could be confirmed.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const FlexDevice = require('../drivers/flex-device/device');
const { reportApiChange } = require('../lib/apiWatch');
const GridRewardDevice = require('../drivers/grid-reward/device');

async function battery(t, settings = {}) {
  const homey = makeHomey();
  const device = new FlexDevice({
    homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, settings,
  });
  device.getName = () => 'Battery';
  await device.onInit();
  t.after(() => device.onUninit());
  return device;
}

test('an emptied wear field is the normal 0.5, and a written 0 stays 0', async (t) => {
  for (const [value, wear] of [[null, 0.5], ['', 0.5], [undefined, 0.5], [0, 0], [0.8, 0.8]]) {
    const device = await battery(t, { battery_wear: value });
    assert.strictEqual(device.profitInput().wear, wear, String(value));
  }
});

test('flows do not act on a battery plan more than an hour old', async (t) => {
  let now = Date.parse('2026-12-12T10:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const device = await battery(t);
  device.plan = [{ time: new Date(now + 2 * 3600000).toISOString(), soc: 60, powerW: 0 }];
  device.planAt = now;
  assert.strictEqual(device._planForFlows().length, 1);
  now += 61 * 60000;
  assert.strictEqual(device._planForFlows().length, 0);
  assert.strictEqual(device.getPlan().points.length, 1, 'the page still shows it');
});

test('two devices reporting the same lost field at once give one notification', async () => {
  const store = {};
  const home = {
    getSetting: () => true,
    getStoreValue: (k) => store[k],
    setStoreValue: async (k, v) => { await new Promise((r) => setImmediate(r)); store[k] = v; },
  };
  const sent = [];
  const report = () => reportApiChange({
    device: { getStoreValue: () => null, setStoreValue: async () => {}, log() {}, error() {} },
    home,
    err: new Error('Cannot query field "x" on type "Y"'),
    dayKey: '2026-12-12',
    text: (field) => field,
    send: async (excerpt) => sent.push(excerpt),
  });
  await Promise.all([report(), report()]);
  assert.strictEqual(sent.length, 1);
});

test('the same error during an outage is saved at most every ten minutes', async (t) => {
  let now = Date.parse('2026-12-12T10:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const home = new GridRewardDevice({ homey: makeHomey(), data: { id: 'h1' }, store: {} });
  let writes = 0;
  home.setStoreValue = async () => { writes += 1; };
  assert.strictEqual(home._rememberError(new Error('offline')), true);
  for (let i = 0; i < 9; i += 1) {
    now += 60000;
    assert.strictEqual(home._rememberError(new Error('offline')), false);
  }
  assert.deepStrictEqual([writes, home.lastError.at], [1, now], 'the time is still the latest');
  now += 60000;
  home._rememberError(new Error('offline'));
  home._rememberError(new Error('refused'));
  assert.strictEqual(writes, 3);
});
