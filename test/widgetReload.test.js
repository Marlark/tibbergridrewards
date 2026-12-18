'use strict';

// The widgets reload less: only for what they show, only when the app says something
// visible changed, and they redraw only when the answer differs.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeHomey } = require('./helpers/homey-stub');
const { notifyWidgets } = require('../lib/deviceUtils');
const FlexDevice = require('../drivers/flex-device/device');

const tick = () => new Promise((r) => setImmediate(r));

/** A widget page's script with a fake document and Homey; the data is an error text that the test changes. */
async function widget(name) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'widgets', name, 'public', 'index.html'), 'utf8');
  const state = { answer: { error: 'first' }, calls: 0, writes: 0 };
  const root = {
    set innerHTML(v) { state.writes += 1; state.html = v; },
    getBoundingClientRect: () => ({ height: 10 }),
  };
  const context = vm.createContext({
    document: { getElementById: () => root, body: {}, addEventListener() {} },
    window: {},
    getComputedStyle: () => ({ paddingTop: '0', paddingBottom: '0' }),
    setInterval: () => 0,
    setTimeout: (fn) => { setImmediate(fn); return 1; },
    encodeURIComponent,
  });
  vm.runInContext(/<script type="text\/javascript">([\s\S]*)<\/script>/.exec(html)[1], context);
  context.onHomeyReady({
    api: async () => { state.calls += 1; return state.answer; },
    on: (event, fn) => { state.event = fn; },
    ready() {},
    setHeight() {},
  });
  const send = async (change) => { state.event(change); for (let i = 0; i < 4; i += 1) await tick(); };
  for (let i = 0; i < 4; i += 1) await tick();
  return { state, send };
}

const SHOWS = {
  'grid-rewards': ['home', 'battery'],
  'grid-rewards-compact': ['home'],
  'grid-rewards-week': ['home'],
  'grid-rewards-battery-plan': ['battery'],
  'grid-rewards-car-plan': ['car'],
};

for (const [name, shows] of Object.entries(SHOWS)) {
  test(`${name}: reloads only for what it shows, and redraws only a changed answer`, async () => {
    const w = await widget(name);
    assert.deepStrictEqual([w.state.calls, w.state.writes], [1, 1]);
    for (const what of ['home', 'battery', 'car']) {
      const before = w.state.calls;
      await w.send({ what });
      assert.strictEqual(w.state.calls - before, shows.includes(what) ? 1 : 0, what);
    }
    assert.strictEqual(w.state.writes, 1, 'the same answer is not drawn again');
    w.state.answer = { error: 'second' };
    const calls = w.state.calls;
    await w.send(null); // an event that does not say: reload
    assert.deepStrictEqual([w.state.calls - calls, w.state.writes], [1, 2]);
    assert.ok(w.state.html.includes('second'));
  });
}

test('the event says what changed', () => {
  const homey = makeHomey();
  notifyWidgets(homey, 'battery');
  assert.deepStrictEqual(homey.api.events, [{ event: 'grid-rewards-changed', data: { what: 'battery' } }]);
});

test('the battery tells the widgets only when what they show has changed', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-12T10:00:00Z'));
  const homey = makeHomey();
  let savings = 1;
  const home = {
    client: {
      query: async () => ({
        me: {
          home: {
            battery: { aggregatedHistory: { periods: [{ key: 'TODAY', batteryValueItems: [{ value: savings, unit: 'kr', kind: 'TOTAL' }] }] } },
            batteryActivityHistory: { items: [] },
            batteryTimeline: { energyFlow: { items: [] }, stateOfCharge: { items: [] } },
          },
        },
      }),
    },
    problem: null,
    getData: () => ({ id: 'h1' }),
    getFlexDevices: () => [],
  };
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  battery.getName = () => 'Battery';
  await battery.onInit();
  t.after(() => battery.onUninit());
  const poll = async () => { battery.lastPollAt = 0; await battery._pollBattery(); };
  const events = () => homey.api.events.filter((e) => e.data && e.data.what === 'battery').length;
  await poll();
  await poll(); // the break-even may only be there from the second poll
  const settled = events();
  await poll();
  assert.strictEqual(events(), settled, 'nothing changed');
  savings = 2;
  await poll();
  assert.strictEqual(events(), settled + 1);
});

test('a car that is unplugged tells the car widget, and an unchanged one does not', async (t) => {
  const homey = makeHomey();
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' } });
  car.getName = () => 'Car';
  await car.onInit();
  t.after(() => car.onUninit());
  const events = () => homey.api.events.filter((e) => e.data && e.data.what === 'car').length;
  const status = (pluggedIn) => ({
    id: 'c1', kind: 'vehicle', gridState: 'available', reasonCodes: [], pluggedIn, smartEnabled: true,
  });
  await car.onFlexStatus(status(true), { silent: true });
  const first = events();
  await car.onFlexStatus(status(true));
  assert.strictEqual(events(), first);
  await car.onFlexStatus(status(false));
  assert.strictEqual(events(), first + 1);
});
