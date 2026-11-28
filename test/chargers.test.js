'use strict';

// Which charger each car is selected on: read by the home, shown on the cars.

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
const { TibberAppClient, TibberApiChangedError } = require('../lib/TibberAppClient');
const {
  chargerIds, selectedOn, selectCar, SELECT_MUTATION, ChargerDirectory, REDISCOVER_MS, REDISCOVER_NONE_MS,
} = require('../lib/chargers');

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
};

/** A fake Tibber: api.chargers is { id: { name, selected } }. */
function fakeTibber() {
  const api = {
    chargers: { c1: { name: 'Garage', selected: 'v1' } }, fail: null, hang: false, queries: [],
    // A write: how many readings show no car first, as on the real charger.
    writes: [], writeFails: null, takes: true, emptyReads: 0, pending: null,
  };
  api.client = {
    query: async (q, v) => {
      if (/\bmutation\b/.test(q)) {
        assert.strictEqual(q, SELECT_MUTATION);
        api.writes.push({ ...v });
        if (api.writeFails) throw api.writeFails;
        const [{ value }] = v.settings;
        if (api.takes) api.pending = { id: v.chargerId, value, empty: api.emptyReads };
        return {};
      }
      api.queries.push(q.includes('gizmos') ? 'gizmos' : `charger ${v.chargerId}`);
      if (api.hang) await new Promise(() => {});
      if (api.fail) throw api.fail;
      if (q.includes('gizmos')) {
        const list = Object.keys(api.chargers).map((id) => ({ id, type: 'EV_CHARGER' }));
        return {
          me: {
            homes: [{ id: 'other', gizmos: [{ id: 'x', type: 'EV_CHARGER' }] },
              { id: 'h1', gizmos: [{ id: 'p', type: 'PRICE' }, { gizmos: list }] }],
          },
        };
      }
      let c = api.chargers[v.chargerId];
      if (api.pending && api.pending.id === v.chargerId) {
        if (api.pending.empty > 0) {
          api.pending.empty -= 1;
          c = { ...c, selected: null };
        } else {
          c.selected = api.pending.value;
          api.pending = null;
          c = api.chargers[v.chargerId];
        }
      }
      return {
        me: {
          home: {
            vehicleCharger: c ? { id: v.chargerId, name: c.name, vehicles: ['v1', 'v2'].map((id) => ({ id, isPreferred: id === c.selected })) } : null,
          },
        },
      };
    },
  };
  return api;
}

async function setup(t, { cars = ['v1', 'v2'], capabilityList = null } = {}) {
  let now = Date.parse('2026-11-28T10:00:00Z');
  t.mock.method(Date, 'now', () => now);
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  const devices = cars.map((id) => new FlexDevice({
    homey, data: { id, homeId: 'h1', kind: 'vehicle' }, capabilityList: capabilityList && [...capabilityList],
  }));
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => devices };
  await home.onInit();
  for (const d of devices) await d.onInit();
  const api = fakeTibber();
  home.client = api.client;
  t.after(() => home.onUninit());
  const poll = async () => {
    await home._pollChargers();
    await flush();
  };
  return {
    homey, home, api, poll, a: devices[0], b: devices[1], advance: (ms) => { now += ms; },
  };
}
const shown = (car) => car.getCapabilityValue('flex_charger');

test('chargers inside groups are found, and a car is only selected where isPreferred is true', () => {
  assert.deepStrictEqual(chargerIds([{ id: 'a', type: 'EV_CHARGER' }, { gizmos: [{ id: 'b', type: 'EV_CHARGER' }] }, { id: 'c', type: 'SENSOR' }, null]), ['a', 'b']);
  const chargers = [{ name: 'A', vehicles: [{ id: 'v1', isPreferred: true }] }, { name: 'B', vehicles: [{ id: 'v1', isPreferred: false }] }];
  assert.deepStrictEqual(selectedOn(chargers, 'v1'), ['A']);
  assert.deepStrictEqual(selectedOn([], 'v1'), []);
});

test('two cars on one charger: each shows its own value, also when the choice moves', async (t) => {
  const {
    api, poll, a, b,
  } = await setup(t);
  assert.strictEqual(shown(a), null); // nothing read yet
  await poll();
  assert.deepStrictEqual([shown(a), shown(b)], ['Garage', '-']);
  assert.deepStrictEqual(api.queries, ['gizmos', 'charger c1']); // one query serves both cars
  api.chargers.c1.selected = 'v2';
  await poll();
  assert.deepStrictEqual([shown(a), shown(b)], ['-', 'Garage']);
});

test('selected on two chargers: both names; a charger without a name gets one', async (t) => {
  const { api, poll, a } = await setup(t);
  api.chargers = { c1: { name: 'Garage', selected: 'v1' }, c2: { name: '', selected: 'v1' } };
  await poll();
  assert.strictEqual(shown(a), 'Garage, Charger');
});

test('a home without a charger shows "-" and looks for one again after an hour', async (t) => {
  const {
    api, poll, a, advance,
  } = await setup(t);
  api.chargers = {};
  await poll();
  await poll();
  assert.strictEqual(shown(a), '-');
  assert.deepStrictEqual(api.queries, ['gizmos']);
  advance(REDISCOVER_NONE_MS);
  api.chargers = { c1: { name: 'New', selected: 'v1' } };
  await poll();
  assert.strictEqual(shown(a), 'New');
});

test('found chargers are looked for again after some hours', async (t) => {
  const { api, poll, advance } = await setup(t);
  await poll();
  await poll();
  advance(REDISCOVER_MS);
  await poll();
  assert.strictEqual(api.queries.filter((q) => q === 'gizmos').length, 2);
});

test('failed readings keep the value, warn on the car after three, and leave the home alone', async (t) => {
  const {
    home, api, poll, a,
  } = await setup(t);
  await poll();
  api.fail = new Error('boom');
  await poll();
  await poll();
  assert.ok(!a.warning);
  await poll();
  assert.match(a.warning, /Couldn’t read the charger/);
  assert.strictEqual(shown(a), 'Garage');
  assert.strictEqual(home.problem, null);
  assert.ok(home.getAvailable());
  assert.ok(!home.warning);
  api.fail = null;
  await poll();
  assert.strictEqual(a.warning, null);
});

test('a changed charger API warns on the car at once, and Grid Rewards is not affected', async (t) => {
  const {
    home, api, poll, a,
  } = await setup(t);
  api.fail = new TibberApiChangedError('API changed: no vehicleCharger');
  await poll();
  assert.match(a.warning, /Couldn’t read the charger/);
  assert.strictEqual(home.problem, null);
  assert.ok(home.getAvailable());
});

test('a removed charger: the app looks again and recovers', async (t) => {
  const { api, poll, a } = await setup(t);
  await poll();
  api.chargers = { c2: { name: 'Carport', selected: 'v1' } };
  await poll(); // the old id gives no charger
  await poll();
  assert.strictEqual(shown(a), 'Carport');
});

test('the condition reads Tibber now and also updates the car', async (t) => {
  const {
    homey, api, poll, a, b, advance,
  } = await setup(t);
  await new FlexDeviceDriver({ homey }).onInit();
  const run = (device) => homey.conditions.flex_on_charger({ device });
  await poll();
  api.chargers.c1.selected = 'v2';
  advance(30 * 1000);
  assert.strictEqual(await run(a), false);
  assert.strictEqual(await run(b), true);
  assert.strictEqual(shown(b), 'Garage');
});

test('the condition falls back to a recent reading, and otherwise says why', async (t) => {
  const {
    api, poll, a, advance,
  } = await setup(t);
  api.fail = new Error('boom');
  await assert.rejects(a.isSelectedOnCharger(), /Couldn’t ask Tibber/);
  api.fail = null;
  await poll();
  api.fail = new Error('boom');
  advance(10 * 60 * 1000);
  assert.strictEqual(await a.isSelectedOnCharger(), true);
  advance(6 * 60 * 1000);
  await assert.rejects(a.isSelectedOnCharger(), /Couldn’t ask Tibber/);
});

test('the condition does not wait forever for Tibber', async (t) => {
  const {
    homey, api, poll, a, advance,
  } = await setup(t);
  await poll();
  advance(30 * 1000);
  api.hang = true;
  const answer = a.isSelectedOnCharger();
  await flush();
  homey.timers.filter((x) => !x.cleared && x.ms === 10 * 1000).pop().fn();
  assert.strictEqual(await answer, true);
});

test('plugging in or out reads the chargers soon', async (t) => {
  const { home, a } = await setup(t);
  home.chargerSoonTimer = null;
  const asked = [];
  home.chargersChanged = (ms) => asked.push(ms);
  const f = (pluggedIn) => ({
    id: 'v1', kind: 'vehicle', gridState: 'available', reasonCodes: [], pluggedIn, smartEnabled: true,
  });
  await a.onFlexStatus(f(false));
  await a.onFlexStatus(f(true));
  await a.onFlexStatus(f(true));
  assert.deepStrictEqual(asked, [30 * 1000]);
});

test('one unreadable charger does not hide the others', async (t) => {
  const {
    api, poll, a, b, advance,
  } = await setup(t);
  api.chargers = { c1: { name: 'Garage', selected: 'v1' }, broken: null };
  await poll(); // never readable: left out
  assert.deepStrictEqual([shown(a), shown(b)], ['Garage', '-']);
  assert.strictEqual(await b.isSelectedOnCharger(), false);

  api.chargers = { c1: { name: 'Garage', selected: 'v1' }, c2: { name: 'Carport', selected: 'v2' } };
  advance(REDISCOVER_MS);
  await poll();
  assert.strictEqual(shown(b), 'Carport');
  api.chargers.c2 = null; // readable before, not now
  await poll();
  await poll();
  await poll();
  assert.strictEqual(shown(a), 'Garage');
  assert.strictEqual(shown(b), 'Carport'); // not turned into "-"
  assert.match(b.warning, /Couldn’t read the charger/);
  assert.ok(!a.warning);
  advance(30 * 1000);
  assert.strictEqual(await a.isSelectedOnCharger(), true);
  await assert.rejects(b.isSelectedOnCharger(), /Couldn’t ask Tibber/);
});

test('conditions that run close together share one reading', async (t) => {
  const { api, poll, a } = await setup(t);
  await poll();
  const before = api.queries.length;
  await a.isSelectedOnCharger();
  await a.isSelectedOnCharger();
  assert.strictEqual(api.queries.length, before);
});

test('a reading started before a plug change is followed by a new one', async (t) => {
  const { home, api, a } = await setup(t);
  let release;
  const gate = new Promise((r) => { release = r; });
  const { query } = api.client;
  let held = true;
  api.client.query = async (q, v) => {
    const answer = await query(q, v); // what Tibber said at this moment
    if (held && !q.includes('gizmos')) {
      held = false;
      await gate;
    }
    return answer;
  };
  const early = home._pollChargers();
  await flush();
  api.chargers.c1.selected = 'v2';
  home.chargersChanged(30 * 1000);
  const late = home._pollChargers();
  release();
  await early;
  await late;
  await flush();
  assert.strictEqual(shown(a), '-');
});

test('new credentials forget what was read before', async (t) => {
  const { home, poll } = await setup(t);
  await poll();
  await home.updateCredentials({ email: 'b@example.com', password: 'other' });
  assert.strictEqual(home.chargerReading, null);
  assert.strictEqual(home.chargerDirectory, null);
});

test('requests at the same time share one login', async (t) => {
  let logins = 0;
  t.mock.method(global, 'fetch', async () => {
    logins += 1;
    await new Promise((r) => setImmediate(r));
    return { ok: true, status: 200, json: async () => ({ token: 'x.y.z' }) };
  });
  const client = new TibberAppClient({ email: 'a@example.com', password: 'pw' });
  assert.deepStrictEqual(await Promise.all([client.getToken(), client.getToken()]), ['x.y.z', 'x.y.z']);
  assert.strictEqual(logins, 1);
  client._token = null;
  await client.getToken();
  assert.strictEqual(logins, 2);
});

// --- "Select this car on the charger" ---

/** setup(), with the waits between readings passing at once. */
async function switching(t) {
  const s = await setup(t);
  s.waited = [];
  s.home._wait = async (ms) => {
    s.waited.push(ms);
    s.advance(ms);
  };
  await s.poll();
  return s;
}

test('selecting a car: one write of the selection only, confirmed, and both cars are updated', async (t) => {
  const s = await switching(t);
  s.api.emptyReads = 2; // no car selected for a moment
  const seen = [];
  const set = s.a.setCapabilityValue.bind(s.a);
  s.a.setCapabilityValue = (k, v) => {
    seen.push(v);
    return set(k, v);
  };
  await s.b.selectOnCharger();
  assert.deepStrictEqual(s.api.writes, [{ homeId: 'h1', chargerId: 'c1', settings: [{ key: 'selectPreferredVehicle', value: 'v2' }] }]);
  assert.deepStrictEqual([shown(s.a), shown(s.b)], ['-', 'Garage']);
  assert.deepStrictEqual(seen, ['-']); // no flicker in between
  assert.deepStrictEqual(s.waited, [2000, 2000, 2000]);
  assert.strictEqual(s.home.problem, null);
});

test('a car already selected: nothing is sent, also during a delivery', async (t) => {
  const s = await switching(t);
  s.home.lastGridState = 'delivering';
  await s.a.selectOnCharger();
  assert.deepStrictEqual(s.api.writes, []);
});

test('the selection is read fresh, not from what was read before', async (t) => {
  const s = await switching(t);
  s.api.chargers.c1.selected = 'v2'; // changed in the Tibber app a moment ago
  await s.a.selectOnCharger();
  assert.strictEqual(s.api.writes.length, 1);
});

test('refused during a Grid Rewards delivery, and with a home problem', async (t) => {
  const s = await switching(t);
  s.home.lastGridState = 'delivering';
  await assert.rejects(s.b.selectOnCharger(), /delivering now/);
  s.home.lastGridState = 'available';
  s.home.problem = 'auth';
  await assert.rejects(s.b.selectOnCharger(), /Grid Rewards home device/);
  assert.deepStrictEqual(s.api.writes, []);
});

test('a change that never shows: an error, and nothing is tried again', async (t) => {
  const s = await switching(t);
  s.api.takes = false;
  await assert.rejects(s.b.selectOnCharger(), /does not show this car/);
  assert.strictEqual(s.api.writes.length, 1);
  assert.deepStrictEqual([shown(s.a), shown(s.b)], ['Garage', '-']);
  assert.strictEqual(s.waited.length, 6);
});

test('a rejected write is an error after one look; one that arrived anyway succeeds', async (t) => {
  const s = await switching(t);
  s.api.writeFails = new Error('GraphQL: nope');
  await assert.rejects(s.b.selectOnCharger(), /did not accept/);
  assert.strictEqual(s.waited.length, 1);

  s.advance(61 * 1000);
  s.api.writeFails = null;
  const { query } = s.api.client;
  s.api.client.query = async (q, v) => {
    const answer = await query(q, v);
    if (/\bmutation\b/.test(q)) throw new Error('timeout after it arrived');
    return answer;
  };
  await s.b.selectOnCharger();
  assert.strictEqual(shown(s.b), 'Garage');
});

test('back and forth within 60 seconds is refused, so a looping flow stops', async (t) => {
  const s = await switching(t);
  await s.b.selectOnCharger();
  await assert.rejects(s.a.selectOnCharger(), /less than 60 seconds/);
  assert.strictEqual(s.api.writes.length, 1);
  s.advance(60 * 1000);
  await s.a.selectOnCharger();
  assert.strictEqual(s.api.writes.length, 2);
});

test('two chargers cannot be used to go round the 60 seconds', async (t) => {
  const s = await switching(t);
  s.api.chargers = { c1: { name: 'Garage', selected: 'v1' }, c2: { name: 'Carport', selected: 'v1' } };
  s.advance(REDISCOVER_MS);
  await s.b.selectOnCharger('c1');
  s.api.chargers.c2.selected = 'v2';
  s.advance(1000);
  await assert.rejects(s.a.selectOnCharger('c2'), /less than 60 seconds/);
  assert.strictEqual(s.api.writes.length, 1);
});

test('a slow loop stops after six changes in an hour', async (t) => {
  const s = await switching(t);
  for (let i = 0; i < 6; i += 1) {
    await (i % 2 ? s.a : s.b).selectOnCharger();
    s.advance(2 * 60 * 1000);
  }
  await assert.rejects(s.b.selectOnCharger(), /6 times in the last hour/);
  assert.strictEqual(s.api.writes.length, 6);
  s.advance(60 * 60 * 1000);
  await s.b.selectOnCharger();
  assert.strictEqual(s.api.writes.length, 7);
});

test('an unknown outcome is read back in full and not called a refusal', async (t) => {
  const s = await switching(t);
  s.api.takes = false;
  s.api.writeFails = new Error('The operation was aborted due to timeout');
  await assert.rejects(s.b.selectOnCharger(), /does not show this car/);
  assert.strictEqual(s.waited.length, 6);
});

test('when the last reading back fails, no older one is shown or reused', async (t) => {
  const s = await switching(t);
  s.api.emptyReads = 99;
  let waits = 0;
  s.home._wait = async (ms) => {
    s.advance(ms);
    waits += 1;
    if (waits === 2) s.api.fail = new Error('boom');
  };
  await assert.rejects(s.b.selectOnCharger(), /does not show this car/);
  assert.deepStrictEqual([shown(s.a), shown(s.b)], ['Garage', '-']); // as before, not "no car"
  assert.strictEqual(s.home.chargerReading, null);
  await assert.rejects(s.a.isSelectedOnCharger(), /Couldn’t ask Tibber/);
});

test('two readings at the same time, one of them failing, do not disturb each other', async () => {
  let calls = 0;
  const directory = new ChargerDirectory({
    homeId: 'h1',
    query: async (q) => {
      await new Promise((r) => setImmediate(r));
      if (q.includes('gizmos')) return { me: { homes: [{ id: 'h1', gizmos: [{ id: 'c1', type: 'EV_CHARGER' }] }] } };
      calls += 1;
      if (calls === 1) throw new Error('boom');
      await new Promise((r) => setImmediate(r));
      return { me: { home: { vehicleCharger: { vehicles: [] } } } };
    },
  });
  const [first, second] = await Promise.allSettled([directory.read(), directory.read()]);
  assert.strictEqual(first.reason.message, 'boom');
  assert.strictEqual(second.value.chargers.length, 1);
});

test('one change at a time: the same car joins it, another car is refused', async (t) => {
  const s = await switching(t);
  const first = s.b.selectOnCharger();
  const same = s.b.selectOnCharger();
  await assert.rejects(s.a.selectOnCharger(), /in progress/);
  await Promise.all([first, same]);
  assert.strictEqual(s.api.writes.length, 1);
});

test('a reading under way during the change cannot show the old selection afterwards', async (t) => {
  const s = await switching(t);
  let release;
  const gate = new Promise((r) => { release = r; });
  const { query } = s.api.client;
  let hold = false;
  s.api.client.query = async (q, v) => {
    const answer = await query(q, v);
    if (hold && !q.includes('gizmos') && !/\bmutation\b/.test(q)) {
      hold = false;
      await gate;
    }
    return answer;
  };
  const { selectCarOnCharger } = s.home;
  const done = selectCarOnCharger.call(s.home, 'v2');
  s.home._wait = async (ms) => {
    s.advance(ms);
    // A poll starts while the old choice is still shown, and answers late.
    if (!s.latePoll) {
      const keep = s.api.pending;
      s.api.pending = null;
      hold = true;
      s.latePoll = s.home._pollChargers();
      await flush();
      s.api.pending = keep;
    }
  };
  await done;
  release();
  await s.latePoll;
  await flush();
  assert.deepStrictEqual([shown(s.a), shown(s.b)], ['-', 'Garage']);
});

test('which charger: automatic needs exactly one; the card lists those that offer the car', async (t) => {
  const s = await switching(t);
  s.api.chargers = { c1: { name: 'Garage', selected: 'v1' }, c2: { name: 'Carport', selected: 'v1' } };
  s.advance(REDISCOVER_MS);
  await assert.rejects(s.b.selectOnCharger(), /more than one charger/);
  await new FlexDeviceDriver({ homey: s.homey }).onInit();
  const list = s.homey.conditions['autocomplete:flex_select_on_charger:charger'];
  assert.deepStrictEqual((await list('', { device: s.b })).map((c) => [c.id, c.name]),
    [['', 'Automatic (the car’s only charger)'], ['c1', 'Garage'], ['c2', 'Carport']]);
  assert.deepStrictEqual((await list('carp', { device: s.b })).map((c) => c.id), ['c2']);
  await s.homey.conditions['action:flex_select_on_charger']({ device: s.b, charger: { id: 'c2', name: 'Carport' } });
  assert.deepStrictEqual(s.api.writes.map((w) => w.chargerId), ['c2']);
  await assert.rejects(s.b.selectOnCharger('gone'), /does not offer this car/);
});

test('a car no charger offers, and a charger that cannot be read: nothing is sent', async (t) => {
  const s = await switching(t);
  await assert.rejects(s.home.selectCarOnCharger('v9'), /does not offer this car/);
  s.api.fail = new Error('boom');
  s.advance(30 * 1000);
  await assert.rejects(s.b.selectOnCharger(), /Couldn’t ask Tibber/);
  assert.deepStrictEqual(s.api.writes, []);
});

test('the write refuses a car the charger does not offer, without calling Tibber', async () => {
  let called = 0;
  await assert.rejects(selectCar(async () => { called += 1; }, {
    homeId: 'h1', charger: { id: 'c1', vehicles: [{ id: 'v1' }] }, vehicleId: 'v2',
  }), /does not offer/);
  assert.strictEqual(called, 0);
});

test('a car paired earlier gets the capability', async (t) => {
  const { a } = await setup(t, { cars: ['v1'], capabilityList: ['grid_reward_state', 'grid_reward_reason'] });
  assert.ok(a.hasCapability('flex_charger'));
});

test('without cars the chargers are not read, and the timers stop with the home', async (t) => {
  const {
    homey, home, api, poll,
  } = await setup(t, { cars: [] });
  await poll();
  assert.deepStrictEqual(api.queries, []);
  home.chargersSoon(1234);
  await home.onUninit();
  assert.ok(homey.timers.filter((x) => x.ms === 1234 || String(x.fn).includes('_pollChargers')).every((x) => x.cleared));
  home.chargersSoon(1234);
  assert.strictEqual(homey.timers.filter((x) => x.ms === 1234).length, 1);
});
