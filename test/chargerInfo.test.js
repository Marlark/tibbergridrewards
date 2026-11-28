'use strict';

// tools/charger-info.js: reads chargers and cars, never writes, hides ids and names.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const {
  AUTO_ID, readOnly, flatGizmos, collect, buildReport, parseArgs, ask, scrub,
} = require('../tools/charger-info');

const HOME = '11111111-aaaa-4aaa-8aaa-111111111111';
const CHARGER = '22222222-bbbb-4bbb-8bbb-222222222222';
const CAR_A = '33333333-cccc-4ccc-8ccc-333333333333';
const CAR_B = '44444444-dddd-4ddd-8ddd-444444444444';

const gizmos = {
  me: {
    homes: [{
      id: HOME,
      title: 'Secret Street 1',
      gizmos: [
        { __typename: 'Gizmo', id: 'pulse-123456', title: 'Meter', type: 'REAL_TIME_METER' },
        { __typename: 'GizmoGroup', gizmos: [{ id: CHARGER, title: 'Garage', type: 'EV_CHARGER' }] },
      ],
    }],
  },
};
const charger = {
  vehicles: [{ id: CAR_A, name: 'Anna’s Mii', isPreferred: true }, { id: CAR_B, name: 'Kona', isPreferred: false }],
  userSettings: [
    { key: 'preferredVehicleId', value: AUTO_ID },
    { key: 'maxCurrent', value: '16' },
    { key: 'location', value: 'Secret Street 1' },
    { key: 'lastCar', value: CAR_B },
  ],
};

/** A subscription that answers like Tibber, one tick later. */
class FakeSub extends EventEmitter {
  constructor() {
    super();
    this.stopped = false;
  }

  addHome(id) { this.homeId = id; }

  start() {
    setImmediate(() => this.emit('data', {
      flexDevices: [
        { vehicleId: CAR_A, shortName: 'Anna’s Mii', make: 'VW', isPluggedIn: true, isSmartChargingEnabled: true },
        { vehicleId: CAR_B, shortName: 'Kona', make: 'Hyundai', isPluggedIn: false, isSmartChargingEnabled: true },
        { batteryId: 'bat-1' },
      ],
    }, this.homeId));
  }

  addVehicle(id) {
    setImmediate(() => {
      if (id === CAR_A) this.emit('vehicle', { isAlive: false, battery: { level: 40 } }, id);
      else this.emit('vehicleError', new Error(`rejected for ${id}`), id);
    });
  }

  stop() { this.stopped = true; }
}

const fakeQuery = (calls, { richFails = false } = {}) => async (q, variables) => {
  calls.push(q);
  if (q.includes('gizmos')) return gizmos;
  if (q.includes('__schema')) throw new Error('GraphQL: introspection is disabled');
  if (richFails && q.includes('lastSeen')) throw new Error(`API changed: Cannot query field "lastSeen" for ${variables.chargerId}`);
  return { me: { home: { vehicleCharger: charger } } };
};

test('gizmos inside groups are found too', () => {
  assert.deepStrictEqual(flatGizmos(gizmos.me.homes[0].gizmos).map((g) => g.type), ['REAL_TIME_METER', 'EV_CHARGER']);
});

test('a mutation is refused, and the client is never called', () => {
  let called = false;
  const query = readOnly({ query: () => { called = true; } });
  assert.throws(() => query('mutation X { me { setVehicleChargerSettings { __typename } } }'), /only reads/);
  assert.strictEqual(called, false);
});

test('the report answers what the flow card needs, with aliases that still match', async () => {
  const calls = [];
  const sub = new FakeSub();
  const collected = await collect({ query: fakeQuery(calls), makeSub: () => sub });
  assert.ok(sub.stopped);
  assert.ok(calls.every((q) => !/\bmutation\b/i.test(q)));

  const report = buildReport(collected);
  const [home] = report.homes;
  const [c] = home.chargers;
  assert.strictEqual(c.id, 'charger-1');
  assert.deepStrictEqual(c.vehicles.map((v) => [v.id, v.isPreferred, v.sameIdInGridRewards]), [['car-1', true, true], ['car-2', false, true]]);
  assert.deepStrictEqual(c.forTheFlowCard.preferredNow, ['car-1']);
  assert.match(c.forTheFlowCard.savedPreferredVehicleId, /all-zeros/);
  assert.strictEqual(c.forTheFlowCard.selectPreferredVehicleListed, false);
  assert.deepStrictEqual(c.userSettings.map((s) => s.value).slice(1), ['<hidden, 2 characters>', '<hidden, 15 characters>', 'car-2']);
  assert.deepStrictEqual(home.gridRewardCars.map((x) => [x.id, x.onACharger]), [['car-1', true], ['car-2', true]]);
  assert.strictEqual(home.gridRewardCars[0].vehicleState.isAlive, false);
  assert.strictEqual(typeof home.gridRewardCars[0].vehicleState.firstAnswerAfterMs, 'number');
  assert.deepStrictEqual(home.gridRewardCars[1].vehicleState, { error: 'rejected for car-2' });
  assert.match(report.schema.error, /introspection/);

  const text = JSON.stringify(report);
  for (const secret of [HOME, CHARGER, CAR_A, CAR_B, 'Secret Street', 'Anna', 'Garage', 'pulse-123456']) {
    assert.ok(!text.includes(secret), secret);
  }
  assert.ok(JSON.stringify(buildReport(collected, { raw: true })).includes(CAR_B));
});

test('an unknown charger field: the basic query is used and the error is reported without ids', async () => {
  const collected = await collect({ query: fakeQuery([], { richFails: true }), makeSub: () => new FakeSub() });
  const [c] = buildReport(collected).homes[0].chargers;
  assert.strictEqual(c.vehicles.length, 2);
  assert.match(c.errors[0], /lastSeen.*charger-1/);
});

test('no Grid Rewards status and no car answer: the tool still finishes', async () => {
  const silent = new FakeSub();
  silent.start = () => {};
  const collected = await collect({
    query: fakeQuery([]), makeSub: () => silent, timeouts: { statusTimeout: 5, vehicleTimeout: 5 },
  });
  const report = buildReport(collected);
  assert.strictEqual(report.homes[0].gridRewardCars, 'no Grid Rewards status received');
  assert.match(report.homes[0].chargers[0].vehicles[0].sameIdInGridRewards, /unknown/);

  const quietCars = new FakeSub();
  quietCars.addVehicle = () => {};
  const second = await collect({
    query: fakeQuery([]), makeSub: () => quietCars, timeouts: { statusTimeout: 1000, vehicleTimeout: 5 },
  });
  assert.match(buildReport(second).homes[0].gridRewardCars[0].vehicleState.error, /no state within/);
});

test('only homes with a charger are followed, and reconnects mark the car readings', async () => {
  const two = { me: { homes: [...gizmos.me.homes, { id: 'old-home-000000', title: 'Old', gizmos: [] }] } };
  const added = [];
  const sub = new FakeSub();
  const addHome = sub.addHome.bind(sub);
  sub.addHome = (id) => { added.push(id); addHome(id); };
  const start = sub.start.bind(sub);
  sub.start = () => { sub.emit('disconnected'); start(); };
  const base = fakeQuery([]);
  const collected = await collect({
    query: async (q, v) => (q.includes('gizmos') ? two : base(q, v)), makeSub: () => sub,
  });
  assert.deepStrictEqual(added, [HOME]);
  const report = buildReport(collected);
  assert.strictEqual(report.disconnects, 1);
  assert.strictEqual(report.carReadingsReliable, false);
});

test('short setting values, odd keys and names in error texts are hidden', async () => {
  const collected = await collect({ query: fakeQuery([]), makeSub: () => new FakeSub() });
  const c = collected.homes[0].chargers[0];
  c.charger = {
    ...c.charger,
    userSettings: [
      { key: 'postalCode', value: '0150' }, { key: 'homeLatitude', value: '59.33' },
      { key: 'location:Storgatan 1', value: 'true' },
    ],
  };
  c.errors = ['Charger "Garage" at Secret Street 1 is offline'];
  const report = buildReport(collected);
  const text = JSON.stringify(report);
  for (const secret of ['0150', '59.33', 'Storgatan', 'Garage', 'Secret Street']) assert.ok(!text.includes(secret), secret);
  assert.deepStrictEqual(report.homes[0].chargers[0].userSettings.map((x) => x.key), ['postalCode', 'homeLatitude', '<hidden>']);
  assert.strictEqual(scrub(`Home ${HOME} of a@b.example not found`), 'Home <id> of <e-mail> not found');
});

test('the password is never shown, also after Backspace', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  output.columns = 12; // a narrow window makes readline redraw
  let shown = '';
  output.on('data', (d) => { shown += d; });
  const answer = ask('Password: ', { hidden: true, input, output });
  for (const key of [...'Abcdef12345', '\x7f', '\x7f', '\r']) input.write(key);
  assert.strictEqual(await answer, 'Abcdef123');
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(shown, 'Password: \n');
});

test('arguments', () => {
  assert.deepStrictEqual(parseArgs(['--raw', '--out', 'recordings/c.json']), { raw: true, out: 'recordings/c.json' });
  assert.throws(() => parseArgs(['--out']), /Usage/);
  assert.throws(() => parseArgs(['--anon']), /Usage/);
});
