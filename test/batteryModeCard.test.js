'use strict';

// The flow card "Set the battery's operation mode to …". It changes the Tibber account.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const {
  BATTERY_QUERY, BATTERY_MODE_QUERY, SET_BATTERY_MODE, SUPPORTED_QUERY,
} = require('../lib/battery');
const FlexDevice = require('../drivers/flex-device/device');
const FlexDeviceDriver = require('../drivers/flex-device/driver');

const NOW = Date.parse('2026-11-30T19:30:00Z');
const MIN = 60 * 1000;

/** A pretend Tibber. onWrite may throw, or return false to accept but not carry out. */
function fakeTibber() {
  const state = {
    mode: 'SMART_EARNINGS', allowed: ['BASIC', 'SMART_EARNINGS'], activity: 'IdleWithUpcomingLowPrice', secondary: null, earlier: null, writes: [], onWrite: null, fail: null,
  };
  const reason = (code) => (code ? { __typename: `HomeBattery${code}` } : null);
  const item = (code, from, second) => ({
    from, to: null, reason: reason(code), secondaryReason: reason(second),
  });
  const inBattery = (battery, home = {}) => ({ me: { home: { battery, ...home } } });
  state.query = async (query, variables) => {
    if (state.fail && state.fail.query === query) throw state.fail.error;
    if (query === BATTERY_MODE_QUERY) return inBattery({ currentOperationMode: { value: state.mode } });
    if (query === SUPPORTED_QUERY) {
      return inBattery({ supportedOperationModes: [...state.allowed.map((value) => ({ value, enabled: true })), { value: 'SMART_SELF_CONSUMPTION', enabled: false }] });
    }
    if (query === BATTERY_QUERY) {
      const items = state.activity ? [item(state.activity, '2026-11-30T19:00:00Z', state.secondary)] : [];
      if (state.earlier) items.push(item(state.earlier, '2026-11-30T18:00:00Z'));
      return inBattery({}, { batteryActivityHistory: { items } });
    }
    assert.strictEqual(query, SET_BATTERY_MODE);
    assert.deepStrictEqual(variables, { homeId: 'h1', deviceId: 'b1', operationMode: variables.operationMode });
    state.writes.push(variables.operationMode);
    if (state.onWrite && (await state.onWrite(variables.operationMode)) === false) return {};
    state.mode = variables.operationMode;
    return {};
  };
  return state;
}

async function setup(t) {
  let now = NOW;
  t.mock.method(Date, 'now', () => now);
  const homey = makeHomey();
  const realTimeout = homey.setTimeout.bind(homey);
  // The card's waits run at once; each moves the clock forward.
  homey.setTimeout = (fn, ms) => {
    const timer = realTimeout(fn, ms);
    if (ms === 3000) {
      setImmediate(() => {
        now += ms;
        fn();
      });
    }
    return timer;
  };
  const tibber = fakeTibber();
  const home = {
    client: { query: (q, v) => tibber.query(q, v) }, problem: null, getData: () => ({ id: 'h1' }), getFlexDevices: () => [],
  };
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  const make = async () => {
    const device = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
    await device.onInit();
    device.modeReadEvery = 1; // every poll reads the mode (#31)
    return device;
  };
  const device = await make();
  await device._pollOperationMode(home); // SMART_EARNINGS is known
  await device.setCapabilityValue('flex_smart_enabled', true);
  homey.triggered.length = 0;
  return {
    homey, home, device, tibber, make, advance: (ms) => { now += ms; },
  };
}

const fired = (homey) => homey.triggered.map((x) => x.id).sort();

test('a confirmed change updates the values and runs each card once', async (t) => {
  const {
    homey, home, device, tibber,
  } = await setup(t);
  await device.setOperationMode('BASIC');
  assert.deepStrictEqual(tibber.writes, ['BASIC']);
  assert.strictEqual(device.getCapabilityValue('flex_smart_enabled'), false);
  assert.strictEqual(device.getStoreValue('operationMode'), 'BASIC');
  await device._pollOperationMode(home);
  assert.deepStrictEqual(fired(homey), ['battery_operation_mode_changed', 'flex_smart_changed', 'flex_smart_turned_off']);
});

test('the mode it already has: nothing is written and the limit is not used', async (t) => {
  const { device, tibber } = await setup(t);
  await device.setOperationMode('SMART_EARNINGS');
  assert.deepStrictEqual(tibber.writes, []);
  await device.setOperationMode('BASIC');
  assert.deepStrictEqual(tibber.writes, ['BASIC']);
});

test('refused without a write: delivering, Grid Rewards, unknown activity or mode, not allowed', async (t) => {
  const cases = [
    [{ activity: 'DischargingForGridRewards' }, /Grid Rewards, so nothing was changed/],
    [{ activity: 'IdleForGridRewards' }, /standing by for Grid Rewards/],
    [{ secondary: 'ChargingForGridRewards' }, /standing by for Grid Rewards/],
    [{ earlier: 'ChargingForGridRewards' }, /standing by for Grid Rewards/],
    [{ activity: 'SomethingNew' }, /cannot be ruled out/],
    [{ activity: null }, /cannot be ruled out/],
    [{ mode: null }, /does not say which mode/],
    [{ allowed: ['SMART_EARNINGS'] }, /does not allow the mode/],
  ];
  const { device, tibber } = await setup(t);
  const clean = { ...tibber };
  for (const [change, why] of cases) {
    Object.assign(tibber, clean, change, { writes: [] });
    await assert.rejects(device.setOperationMode('BASIC'), why);
    assert.deepStrictEqual(tibber.writes, [], String(why));
  }
  Object.assign(tibber, clean, { writes: [] });
  await device.setCapabilityValue('grid_reward_state', 'delivering');
  await assert.rejects(device.setOperationMode('BASIC'), /Grid Rewards/);
  assert.deepStrictEqual(tibber.writes, []);
  await assert.rejects(device.setOperationMode('not a mode'), /does not allow/);
});

test('with smart control off, an unknown activity does not stop turning it on; delivering does', async (t) => {
  const { device, tibber } = await setup(t);
  Object.assign(tibber, { mode: 'BASIC', activity: 'SomethingNew' });
  await device.setCapabilityValue('grid_reward_state', 'delivering');
  await assert.rejects(device.setOperationMode('SMART_EARNINGS'), /Grid Rewards/);
  await device.setCapabilityValue('grid_reward_state', 'unavailable');
  await device.setOperationMode('SMART_EARNINGS');
  assert.deepStrictEqual(tibber.writes, ['SMART_EARNINGS']);
});

test('at most one write per 5 minutes, also after a restart and after a failed one', async (t) => {
  const {
    device, tibber, make, advance,
  } = await setup(t);
  tibber.onWrite = () => { throw new Error('GraphQL: Not allowed'); };
  await assert.rejects(device.setOperationMode('BASIC'), /did not accept/);
  tibber.onWrite = null;
  await assert.rejects(device.setOperationMode('BASIC'), /once every 5 minutes\. Try again in 5 min/);
  const restarted = await make();
  for (const [k, v] of Object.entries({ modeWriteAt: device.getStoreValue('modeWriteAt') })) await restarted.setStoreValue(k, v);
  advance(3 * MIN);
  await assert.rejects(restarted.setOperationMode('BASIC'), /in 2 min/);
  assert.deepStrictEqual(tibber.writes, ['BASIC']);
  advance(2 * MIN);
  await restarted.setOperationMode('BASIC');
  assert.deepStrictEqual(tibber.writes, ['BASIC', 'BASIC']);
});

test('a second run while one is writing is refused, not queued', async (t) => {
  const { device, tibber } = await setup(t);
  const first = device.setOperationMode('BASIC');
  await assert.rejects(device.setOperationMode('SMART_EARNINGS'), /already running/);
  await first;
  assert.deepStrictEqual(tibber.writes, ['BASIC']);
});

test('not confirmed: an error, one write, and the values stay', async (t) => {
  const { homey, device, tibber } = await setup(t);
  tibber.onWrite = () => false;
  await assert.rejects(device.setOperationMode('BASIC'), /could not be confirmed/);
  assert.deepStrictEqual(tibber.writes, ['BASIC']);
  assert.strictEqual(device.getCapabilityValue('flex_smart_enabled'), true);
  assert.deepStrictEqual(fired(homey), []);
  assert.strictEqual(device.modeSwitching, false);
});

test('no answer to the write: confirmed by reading, or "check in the app"', async (t) => {
  const { device, tibber, advance } = await setup(t);
  const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  tibber.onWrite = (mode) => {
    tibber.mode = mode; // carried out, the answer was lost
    throw timeout();
  };
  await device.setOperationMode('BASIC');
  assert.strictEqual(device.getCapabilityValue('flex_smart_enabled'), false);
  advance(6 * MIN);
  tibber.onWrite = () => { throw timeout(); };
  await assert.rejects(device.setOperationMode('SMART_EARNINGS'), /could not be confirmed/);
  assert.strictEqual(tibber.writes.length, 2);
});

test('Tibber cannot be read: nothing is written', async (t) => {
  const { device, tibber, home } = await setup(t);
  for (const query of [BATTERY_MODE_QUERY, SUPPORTED_QUERY, BATTERY_QUERY]) {
    tibber.fail = { query, error: new Error('GraphQL: down') };
    await assert.rejects(device.setOperationMode('BASIC'), /Could not read the battery/);
  }
  home.problem = 'auth';
  await assert.rejects(device.setOperationMode('BASIC'), /home device is connected/);
  assert.deepStrictEqual(tibber.writes, []);
});

test('a poll asked before the change does not bring the old mode back', async (t) => {
  const {
    homey, home, device, tibber,
  } = await setup(t);
  const real = tibber.query;
  let release;
  let held = false;
  tibber.query = async (query, variables) => {
    if (query !== BATTERY_MODE_QUERY || held) return real(query, variables);
    held = true;
    const old = await real(query, variables); // the answer from before the change
    await new Promise((resolve) => { release = resolve; });
    return old;
  };
  const poll = device._pollOperationMode(home);
  await new Promise((resolve) => setImmediate(resolve));
  await device.setOperationMode('BASIC');
  release();
  await poll;
  assert.strictEqual(device.getStoreValue('operationMode'), 'BASIC');
  assert.strictEqual(device.getCapabilityValue('flex_smart_enabled'), false);
  assert.deepStrictEqual(fired(homey), ['battery_operation_mode_changed', 'flex_smart_changed', 'flex_smart_turned_off']);
});

test('slow reads: the card gives up and writes nothing', async (t) => {
  const { homey, device, tibber } = await setup(t);
  const real = homey.setTimeout;
  homey.setTimeout = (fn, ms) => {
    if (ms === 10000) setImmediate(fn);
    return real(fn, ms);
  };
  tibber.query = () => new Promise(() => {});
  await assert.rejects(device.setOperationMode('BASIC'), /Could not read the battery/);
  assert.deepStrictEqual(tibber.writes, []);
  assert.strictEqual(device.modeSwitching, false);
});

test('a write that never answers is read back', async (t) => {
  const { homey, device, tibber } = await setup(t);
  const real = homey.setTimeout;
  homey.setTimeout = (fn, ms) => {
    if (ms === 10000 && tibber.writes.length) setImmediate(fn);
    return real(fn, ms);
  };
  tibber.onWrite = (mode) => {
    tibber.mode = mode;
    return new Promise(() => {});
  };
  await device.setOperationMode('BASIC');
  assert.strictEqual(device.getStoreValue('operationMode'), 'BASIC');
});

test('a flow started by the change may use the card: it is not "already running"', async (t) => {
  const { homey, device, tibber } = await setup(t);
  const card = homey.flow.getDeviceTriggerCard;
  let nested = null;
  homey.flow.getDeviceTriggerCard = (id) => ({
    ...card(id),
    trigger: async (...args) => {
      if (id === 'flex_smart_turned_off') {
        nested = await device.setOperationMode('SMART_EARNINGS').then(() => 'done', (err) => err.message);
      }
      return card(id).trigger(...args);
    },
  });
  await device.setOperationMode('BASIC');
  assert.match(nested, /once every 5 minutes/, 'the limit stops the loop');
  assert.deepStrictEqual(tibber.writes, ['BASIC']);
  assert.strictEqual(device.modeSwitching, false);
});

test('a stopped battery starts no new poll', async (t) => {
  const { homey, device } = await setup(t);
  await device.onUninit();
  const before = homey.timers.length;
  device.pollSoon('test');
  assert.strictEqual(homey.timers.length, before);
});

test('the card lists the allowed modes, with a fallback, and runs the device', async (t) => {
  const { homey, device, tibber } = await setup(t);
  await new FlexDeviceDriver({ homey }).onInit();
  const list = homey.conditions['autocomplete:battery_set_operation_mode:mode'];
  assert.deepStrictEqual(await list('', { device }), [
    { id: 'BASIC', name: 'Standard mode' }, { id: 'SMART_EARNINGS', name: 'Smart – earnings' },
  ]);
  assert.deepStrictEqual((await list('earn', { device })).map((m) => m.id), ['SMART_EARNINGS']);
  tibber.fail = { query: SUPPORTED_QUERY, error: new Error('GraphQL: down') };
  assert.deepStrictEqual((await list('', { device })).map((m) => m.id), ['SMART_EARNINGS', 'BASIC']);
  tibber.fail = null;
  await homey.conditions['action:battery_set_operation_mode']({ device, mode: { id: 'BASIC', name: 'x' } });
  assert.deepStrictEqual(tibber.writes, ['BASIC']);
});
