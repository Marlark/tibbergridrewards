'use strict';

// Naming what Tibber's API has lost (#6)

const test = require('node:test');
const assert = require('node:assert');
const { goneField, reportApiChange, unknownKinds } = require('../lib/apiWatch');
const { parseBattery } = require('../lib/battery');

const ID = 'dddddddd-1111-2222-3333-444444444444';

test('the field and type that Tibber says are gone', () => {
  assert.strictEqual(goneField('API changed: Cannot query field "currentOperationMode" on type "HomeBattery".'), 'HomeBattery.currentOperationMode');
  assert.strictEqual(goneField('API changed: Unknown type "GridRewardBattery".'), 'type GridRewardBattery');
  assert.strictEqual(goneField('Unknown argument "from" on field "batteryTimeline".'), 'batteryTimeline(from)');
  assert.strictEqual(goneField('API changed: Login endpoint gone (404)'), 'login endpoint');
});

test('a message that names nothing gives null, and an id or an address is never taken into the name', () => {
  assert.strictEqual(goneField('API changed: something else'), null);
  assert.strictEqual(goneField(undefined), null);
  const name = goneField(`API changed: Cannot query field "lastSeen" on type "Charger" for ${ID}`);
  assert.strictEqual(name, 'Charger.lastSeen');
  assert.ok(!name.includes(ID));
  // A name that is not a plain identifier is not matched at all.
  assert.strictEqual(goneField('Cannot query field "a@b.se" on type "Home"'), null);
});

function fakeDevice() {
  const store = {};
  const logs = [];
  return {
    store,
    logs,
    log: (m) => logs.push(m),
    error: () => {},
    getStoreValue: (k) => store[k],
    setStoreValue: async (k, v) => { store[k] = v; },
  };
}

function fakeHome(notify) {
  const home = fakeDevice();
  home.getSetting = (k) => (k === 'notify_api_change' ? notify : undefined);
  return home;
}

const err = (field = 'x') => new Error(`API changed: Cannot query field "${field}" on type "Battery".`);

test('the field is logged once and kept in the list of unknown codes', async () => {
  const device = fakeDevice();
  const a = await reportApiChange({ device, home: null, err: err('range'), dayKey: '2026-12-06' });
  const b = await reportApiChange({ device, home: null, err: err('range'), dayKey: '2026-12-06' });
  assert.deepStrictEqual([a.field, a.first, b.first], ['Battery.range', true, false]);
  assert.deepStrictEqual(device.store.unknownCodes, ['API field: Battery.range']);
  assert.strictEqual(device.logs.length, 1, 'logged once');
});

test('no notification unless the home\'s setting is on', async () => {
  const sent = [];
  const send = async (t) => sent.push(t);
  const text = (f) => `gone: ${f}`;
  for (const setting of [undefined, false, 'yes']) {
    const r = await reportApiChange({
      device: fakeDevice(), home: fakeHome(setting), err: err(), dayKey: 'd1', text, send,
    });
    assert.strictEqual(r.notified, false);
  }
  const r = await reportApiChange({
    device: fakeDevice(), home: null, err: err(), dayKey: 'd1', text, send,
  });
  assert.strictEqual(r.notified, false, 'without a home');
  assert.deepStrictEqual(sent, []);
});

test('with the setting on: one notification for each field and day, kept across a restart', async () => {
  const sent = [];
  const send = async (t) => sent.push(t);
  const text = (f) => `gone: ${f}`;
  const home = fakeHome(true);
  const run = (field, day) => reportApiChange({
    device: fakeDevice(), home, err: err(field), dayKey: day, text, send,
  });
  assert.strictEqual((await run('a', 'd1')).notified, true);
  assert.strictEqual((await run('a', 'd1')).notified, false, 'same field, same day');
  assert.strictEqual((await run('b', 'd1')).notified, true, 'another field');
  assert.strictEqual((await run('a', 'd2')).notified, true, 'next day');
  assert.deepStrictEqual(sent, ['gone: Battery.a', 'gone: Battery.b', 'gone: Battery.a']);
  // The memory is in the home's store, and holds only today's fields.
  assert.deepStrictEqual(home.store.apiNotified, { 'Battery.a': 'd2' });
});

test('notify: false names the field but sends nothing, also with the setting on', async () => {
  const sent = [];
  const home = fakeHome(true);
  const r = await reportApiChange({
    device: home, home, err: err('q'), dayKey: 'd1', notify: false, text: String, send: async (t) => sent.push(t),
  });
  assert.deepStrictEqual([r.field, r.first, r.notified, sent.length], ['Battery.q', true, false, 0]);
});

test('kinds of a timeline that are not read are listed once each', () => {
  const items = [{ kind: 'ACTUAL' }, { kind: 'HISTORICAL' }, { kind: 'PAST' }, { kind: 'PAST' }, null, { kind: '' }, { kind: 7 }];
  assert.deepStrictEqual(unknownKinds(items, ['ACTUAL', 'HISTORICAL', 'FORECAST']), ['PAST']);
  assert.deepStrictEqual(unknownKinds(undefined, ['ACTUAL']), []);
});

test('the battery parsing reports a word that Tibber changed, and nothing for the words it reads', () => {
  const response = (kind) => ({
    me: {
      home: {
        battery: { aggregatedHistory: { periods: [] } },
        batteryActivityHistory: { items: [] },
        batteryTimeline: {
          energyFlow: { items: [{ kind, time: '2026-12-06T10:00:00Z', charged: 100, discharged: 0 }] },
          stateOfCharge: { items: [] },
        },
      },
    },
  });
  assert.deepStrictEqual(parseBattery(response('HISTORICAL')).unknownKinds, []);
  assert.deepStrictEqual(parseBattery(response('FORECAST')).unknownKinds, []);
  const changed = parseBattery(response('OBSERVED'));
  assert.deepStrictEqual(changed.unknownKinds, ['OBSERVED']);
  assert.deepStrictEqual(changed.actual, [], 'and that is why nothing was read: the word is reported instead of silence');
});
