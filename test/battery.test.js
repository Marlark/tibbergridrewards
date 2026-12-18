'use strict';

// Home battery. The response below is MADE UP, so that each test can change one thing, but its fields and its
// words are Tibber's own: since 2026-12-07 (#21) they are those of the real answers in test/fixtures
// (battery-real-2026-12-05.json, battery-real-2026-12-01-midnight.json), and the last test of this file fails
// if the made-up answer gets a field or a word that the real ones do not have. Real answers are tested in
// batteryRealResponse.test.js.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const {
  batteryVariables, parseBattery, parsePlan, activityCode, humanize, BATTERY_QUERY,
  BATTERY_MODE_QUERY, parseOperationMode,
} = require('../lib/battery');
const history = require('../lib/history');
const { TibberApiChangedError } = require('../lib/TibberAppClient');
const FlexDevice = require('../drivers/flex-device/device');

const NOW = Date.parse('2026-11-17T10:07:12.345Z');

const response = (overrides = {}) => ({
  me: {
    home: {
      battery: {
        aggregatedHistory: {
          periods: [
            { key: 'TODAY', batteryValueItems: [{ value: 3.21, unit: 'SEK', kind: 'TOTAL' }, { value: 1, unit: 'SEK', kind: 'EARNING_SAVINGS' }, { value: 2.21, unit: 'SEK', kind: 'GRID_REWARD_INCL_VAT' }] },
            { key: 'WEEK', batteryValueItems: [{ value: 12.5, unit: 'SEK', kind: 'TOTAL' }] },
            { key: 'MONTH', batteryValueItems: [{ value: 48.75, unit: 'SEK', kind: 'TOTAL' }] },
          ],
        },
      },
      batteryActivityHistory: {
        items: [
          { from: '2026-11-17T08:00:00Z', to: '2026-11-17T09:00:00Z', reason: { __typename: 'HomeBatteryIdleWithUpcomingLowPrice' }, secondaryReason: null },
          { from: '2026-11-17T09:00:00Z', to: null, reason: { __typename: 'HomeBatteryChargingForGridRewards' }, secondaryReason: null },
        ],
      },
      batteryTimeline: {
        energyFlow: {
          items: [
            { kind: 'HISTORICAL', time: '2026-11-17T10:00:00Z', charged: 750, discharged: 0 },
            { kind: 'FORECAST', time: '2026-11-17T10:15:00Z', charged: 10, discharged: 0 },
            { kind: 'FORECAST', time: '2026-11-17T13:30:00Z', charged: 0, discharged: 625 },
          ],
        },
        stateOfCharge: { items: [{ kind: 'FORECAST', time: '2026-11-17T13:30:00Z', stateOfCharge: 81.26 }] },
      },
      ...overrides,
    },
  },
});

test('query asks for savings, activity and timeline', () => {
  for (const part of ['GetBatteryDetails', 'aggregatedHistory', 'batteryActivityHistory', 'batteryTimeline', 'BatteryTimelineResolution!']) {
    assert.ok(BATTERY_QUERY.includes(part), part);
  }
});

test('variables: time windows in UTC without milliseconds', () => {
  assert.deepStrictEqual(batteryVariables({ homeId: 'h1', batteryId: 'b1', now: NOW }), {
    homeId: 'h1',
    deviceId: 'b1',
    activityFrom: '2026-11-17T04:07:12Z',
    activityTo: '2026-11-17T11:07:12Z',
    timelineFrom: '2026-11-17T10:07:12Z',
    timelineTo: '2026-11-18T23:59:59Z',
    resolution: 'QUARTER_HOURLY',
  });
});

test('parseBattery: savings, current activity, next planned', () => {
  assert.deepStrictEqual(parseBattery(response()), {
    savingsToday: 3.21,
    savingsWeek: 12.5,
    savingsMonth: 48.75,
    savingsParts: {
      today: { own: 1, gridRewards: 2.21 }, // Tibber's own split, as in the real answers
      week: { own: null, gridRewards: null },
      month: { own: null, gridRewards: null },
    },
    unit: 'SEK', // Tibber sends the currency code (real answers 2026-12-01 and 2026-12-05)
    activity: { code: 'ChargingForGridRewards', secondary: '', since: '2026-11-17T09:00:00Z' },
    hasActivity: true, hasTimeline: true, nextPlanned: {
      time: '2026-11-17T13:30:00Z', action: 'discharge', powerW: 2500, stateOfCharge: 81.3,
    },
    plan: [
      { time: '2026-11-17T10:00:00Z', soc: null, powerW: 3000, forecast: false },
      { time: '2026-11-17T10:15:00Z', soc: null, powerW: 40, forecast: true },
      { time: '2026-11-17T13:30:00Z', soc: 81.3, powerW: -2500, forecast: true },
    ],
    intervals: [
      { from: '2026-11-17T08:00:00Z', to: '2026-11-17T09:00:00Z', code: 'IdleWithUpcomingLowPrice' },
      { from: '2026-11-17T09:00:00Z', to: null, code: 'ChargingForGridRewards' },
    ],
    actual: [{ time: '2026-11-17T10:00:00Z', charged: 750, discharged: 0 }],
    actualSoc: [], // the only charge level is a forecast
    savingsEmpty: [],
    unknownKinds: [], // every kind in the response is one that the parsing reads (#6)
  });
});

test('parseBattery: tolerates missing parts', () => {
  assert.strictEqual(parseBattery({}), null);
  assert.deepStrictEqual(parseBattery({ me: { home: {} } }), {
    savingsToday: null, savingsWeek: null, savingsMonth: null, savingsParts: { today: null, week: null, month: null }, unit: '', activity: null, nextPlanned: null, hasActivity: false, hasTimeline: false, plan: [], intervals: [], actual: [], actualSoc: [], savingsEmpty: [], unknownKinds: [],
  });
});

test('activity codes and fallback text', () => {
  assert.strictEqual(activityCode('HomeBatteryChargingForGridRewards'), 'ChargingForGridRewards');
  assert.strictEqual(humanize('DischargingToHome'), 'Discharging to home');
});

// --- Battery device ---

async function batteryDevice(query, modeQuery = async () => ({})) {
  const homey = makeHomey();
  // The operation mode has a query of its own.
  const client = { query: (q, v) => (q === BATTERY_MODE_QUERY ? modeQuery(v) : query(q, v)) };
  const home = {
    client, problem: null, getData: () => ({ id: 'h1' }), getFlexDevices: () => [],
  };
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  const device = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, capabilityList: ['grid_reward_state', 'grid_reward_reason', 'flex_smart_enabled'] });
  await device.onInit();
  device.modeReadEvery = 1; // every poll reads the mode, unless a test says otherwise (#31)
  return { homey, device, home };
}

test('battery device polls every 5 min and fills its values', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const calls = [];
  const { homey, device } = await batteryDevice(async (q, v) => { calls.push(v); return response(); });
  assert.ok(device.hasCapability('battery_savings_today'), 'old battery device gets new capabilities');
  assert.ok(homey.timers.some((x) => x.ms === 5 * 60 * 1000));
  await device._pollBattery();
  assert.strictEqual(calls[0].deviceId, 'b1');
  assert.strictEqual(device.getCapabilityValue('battery_savings_today'), 3.21);
  assert.strictEqual(device.getCapabilityValue('battery_savings_month'), 48.75);
  assert.strictEqual(device.getCapabilityValue('battery_activity'), 'Charging for Grid Rewards');
  assert.strictEqual(device.getCapabilityValue('battery_next_activity'), 'Discharge at 14:30 (2.5 kW)');
});

/** A response with these savings items for today. */
const savings = (items) => {
  const out = response();
  out.me.home.battery.aggregatedHistory.periods[0] = { key: 'TODAY', batteryValueItems: items };
  return out;
};
const item = (kind, value) => ({ kind, value, unit: 'SEK' });
const todayOf = (device) => ['battery_savings_today', 'battery_savings_own_today', 'battery_savings_gridrewards_today']
  .map((cap) => device.getCapabilityValue(cap) ?? null);

test('the savings total is shown with its two parts, and an old battery gets them', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  let items = [item('TOTAL', 12), item('EARNING_SAVINGS', 4.5), item('GRID_REWARD_INCL_VAT', 7.5)];
  const { device } = await batteryDevice(async () => savings(items));
  assert.ok(device.hasCapability('battery_savings_gridrewards_month'));
  await device._pollBattery();
  assert.deepStrictEqual(todayOf(device), [12, 4.5, 7.5]);
  assert.strictEqual(device.capabilityOptions.battery_savings_own_today.units.en, 'kr');
  assert.strictEqual(device.capabilityOptions.battery_savings_gridrewards_month.units.en, 'kr');

  // One part not sent: it is the rest of the total, here nothing.
  items = [item('TOTAL', 2), item('EARNING_SAVINGS', 2)];
  await device._pollBattery();
  assert.deepStrictEqual(todayOf(device), [2, 2, 0]);
  items = [item('TOTAL', 7.5), item('GRID_REWARD_INCL_VAT', 5)];
  await device._pollBattery();
  assert.deepStrictEqual(todayOf(device), [7.5, 2.5, 5]);

  // With a kind the app does not know, the rest could be that: not guessed, and no
  // old part is left beside the new total.
  items = [item('TOTAL', 9), item('EARNING_SAVINGS', 4), item('SOMETHING_NEW', 5)];
  await device._pollBattery();
  assert.deepStrictEqual(todayOf(device), [9, 4, null]);
  items = [item('TOTAL', 3)];
  await device._pollBattery();
  assert.deepStrictEqual(todayOf(device), [3, null, null]);

  // An empty list for today: the old figures could be yesterday's, so "-".
  items = [item('TOTAL', 8), item('EARNING_SAVINGS', 3), item('GRID_REWARD_INCL_VAT', 5)];
  await device._pollBattery();
  const week = device.getCapabilityValue('battery_savings_week');
  items = [];
  await device._pollBattery();
  assert.deepStrictEqual(todayOf(device), [null, null, null]);
  assert.strictEqual(device.getCapabilityValue('battery_savings_week'), week); // the week still has its total
  assert.strictEqual(device.getStoreValue('batteryDay').savings, null);

  items = [item('TOTAL', 0), item('EARNING_SAVINGS', 0), item('GRID_REWARD_INCL_VAT', 0)];
  await device._pollBattery();
  assert.deepStrictEqual(todayOf(device), [0, 0, 0]);
});

test('a period missing from the response keeps its values', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let out = savings([item('TOTAL', 4)]);
  const { device } = await batteryDevice(async () => out);
  await device._pollBattery();
  out = response();
  out.me.home.battery = null; // e.g. one of Tibber's services is down
  await device._pollBattery();
  assert.strictEqual(device.getCapabilityValue('battery_savings_today'), 4);
});

test('activity change triggers a flow; unknown activity is readable', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let typename = 'HomeBatteryChargingForGridRewards';
  const { homey, device } = await batteryDevice(async () => response({
    batteryActivityHistory: { items: [{ from: 'x', to: null, reason: { __typename: typename } }] },
  }));
  await device._pollBattery();
  assert.strictEqual(homey.triggered.length, 0); // first poll only sets the baseline
  typename = 'HomeBatteryDischargingToHome';
  await device._pollBattery();
  assert.deepStrictEqual(homey.triggered.map((x) => [x.id, x.tokens]), [
    ['battery_activity_changed', {
      activity: 'Discharging to home',
      activity_code: 'DischargingToHome',
      activity_type: 'Discharging',
      activity_reason: 'Other',
    }],
  ]);
});

/** A response where Tibber says the battery has this operation mode. */
const inMode = (value) => ({
  me: { home: { battery: { currentOperationMode: value === undefined ? null : { value } } } },
});
const modeTriggers = (homey) => homey.triggered.filter((x) => x.id === 'battery_operation_mode_changed').map((x) => x.tokens);

test('operation mode: asked for, shown, and a change runs the flow card once', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  assert.match(BATTERY_MODE_QUERY, /battery\(id: \$deviceId\) \{\s*currentOperationMode \{\s*value\s*\}/);
  assert.ok(!BATTERY_QUERY.includes('currentOperationMode'), 'not in the main query');
  assert.strictEqual(parseOperationMode(inMode('BASIC')), 'BASIC');
  assert.strictEqual(parseOperationMode({}), null);
  let mode = 'SMART_EARNINGS';
  const { homey, device } = await batteryDevice(async () => response(), async (v) => {
    assert.deepStrictEqual(v, { homeId: 'h1', deviceId: 'b1' });
    return inMode(mode);
  });
  assert.ok(device.hasCapability('battery_operation_mode'), 'an old battery gets it');
  assert.throws(() => device.isOperationMode('BASIC'), /not known yet/);
  await device._pollBattery();
  assert.strictEqual(device.getCapabilityValue('battery_operation_mode'), 'Smart – earnings');
  assert.strictEqual(device.isOperationMode('SMART_EARNINGS'), true);
  assert.strictEqual(device.isOperationMode('BASIC'), false);
  assert.deepStrictEqual(modeTriggers(homey), [], 'the first one is not a change');
  mode = 'BASIC';
  await device._pollBattery();
  await device._pollBattery();
  const text = device.getCapabilityValue('battery_operation_mode');
  assert.deepStrictEqual(modeTriggers(homey), [{ mode: text, mode_code: 'BASIC' }]);
  assert.strictEqual(device.getDiagnostics()['operation mode'], 'BASIC');
});

test('operation mode: a missing value or a failed poll changes nothing', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let out = inMode('SMART_EARNINGS');
  const { homey, device } = await batteryDevice(async () => response(), async () => {
    if (out instanceof Error) throw out;
    return out;
  });
  await device._pollBattery();
  for (const next of [inMode(undefined), inMode(null), inMode(''), new Error('GraphQL: down')]) {
    out = next;
    await device._pollBattery();
    assert.strictEqual(device.getCapabilityValue('battery_operation_mode'), 'Smart – earnings');
    assert.strictEqual(device.isOperationMode('SMART_EARNINGS'), true);
  }
  out = inMode('SMART_EARNINGS');
  await device._pollBattery();
  assert.deepStrictEqual(modeTriggers(homey), []);
});

test('#31: the operation mode is read on every third poll; a mode not known yet or a failed read is tried again at once', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let reads = 0;
  let fail = false;
  const { device } = await batteryDevice(async () => response(), async () => {
    reads += 1;
    if (fail) throw new Error('GraphQL: down');
    return inMode('SMART_EARNINGS');
  });
  device.modeReadEvery = 3;
  for (let i = 0; i < 7; i += 1) await device._pollBattery();
  assert.strictEqual(reads, 3, 'polls 1, 4 and 7');
  reads = 0;
  fail = true;
  device.modePolls = 1; // the next poll is one that is skipped
  await device._pollBattery();
  assert.strictEqual(reads, 0, 'skipped');
  device.modePolls = 3; // the next poll is a read
  await device._pollBattery();
  assert.strictEqual(reads, 1);
  await device._pollBattery(); // a failed read is not thinned out
  await device._pollBattery();
  assert.strictEqual(reads, 3);
});

test('operation mode: changed while the app was stopped; an unknown mode is readable', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const { homey, device } = await batteryDevice(async () => response(), async () => inMode('SOMETHING_NEW'));
  await device.setStoreValue('operationMode', 'SMART_EARNINGS'); // from before the restart
  await device._pollBattery();
  assert.deepStrictEqual(modeTriggers(homey), [{ mode: 'Something new', mode_code: 'SOMETHING_NEW' }]);
  assert.ok(device.getStoreValue('unknownCodes').includes('battery_operation_mode: SOMETHING_NEW'));
});

test('operation mode: when smart control depends on it, a lasting error is shown and then cleared', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let fail = null;
  let mainFails = false;
  const { device } = await batteryDevice(async () => {
    if (mainFails) throw new Error('GraphQL: down');
    return response();
  }, async () => {
    if (fail) throw fail;
    return inMode('BASIC');
  });
  await device._pollBattery();
  fail = new Error('GraphQL: Circuit breaker open');
  await device._pollBattery();
  await device._pollBattery();
  assert.ok(!device.warning, 'not after 2 failures');
  await device._pollBattery();
  assert.match(device.warning, /Could not read battery details/);
  // The other query fails and recovers: the mode still fails, so the warning stays.
  mainFails = true;
  await device._pollBattery();
  mainFails = false;
  await device._pollBattery();
  assert.match(device.warning, /Could not read battery details/);
  fail = null;
  await device._pollBattery();
  assert.strictEqual(device.warning, null);
  fail = new TibberApiChangedError('API changed: Cannot query field "currentOperationMode"');
  await device._pollBattery();
  assert.match(device.warning, /changed its API/, 'at once');
});

test('an unknown first mode leaves smart control to the old field; after a known one it does not', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let mode = 'SOMETHING_NEW';
  const { homey, device } = await batteryDevice(async () => response(), async () => inMode(mode));
  await device._pollBattery();
  await device.onFlexStatus({ ...flexInfo('available'), smartEnabled: false });
  assert.strictEqual(smartOf(device), false);
  await device.onFlexStatus(flexInfo('available'));
  assert.strictEqual(smartOf(device), true);
  homey.triggered.length = 0;
  mode = 'BASIC';
  await device._pollBattery();
  assert.deepStrictEqual(smartTriggers(homey), [], 'the first known mode is no change');
  mode = 'SOMETHING_NEW';
  await device._pollBattery();
  await device.onFlexStatus(flexInfo('available'));
  assert.strictEqual(smartOf(device), false, 'the last known mode counts');
});

test('operation mode: an error for it leaves the other battery details working', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const { device } = await batteryDevice(async () => response(), async () => {
    throw new TibberApiChangedError('API changed: Cannot query field "currentOperationMode" for dddddddd-1111-2222-3333-444444444444');
  });
  for (let i = 0; i < 4; i += 1) await device._pollBattery();
  assert.strictEqual(device.getCapabilityValue('battery_savings_today'), 3.21);
  assert.ok(!device.warning, 'no warning on the battery');
  assert.strictEqual(device.logs.filter((l) => l.includes('operation mode failed')).length, 1, 'logged once');
  const text = device.getDiagnostics()['operation mode error'];
  assert.ok(text.includes('currentOperationMode') && !text.includes('dddddddd'), text);
});

// --- Smart control from the operation mode: Tibber's smart mode field does not follow it ---

const smartTriggers = (homey) => homey.triggered.filter((x) => x.id.startsWith('flex_smart')).map((x) => [x.id, x.tokens]);
const smartOf = (device) => device.getCapabilityValue('flex_smart_enabled');

test('smart control follows the operation mode, with its flow cards', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let mode = 'SMART_EARNINGS';
  const { homey, device } = await batteryDevice(async () => response(), async () => inMode(mode));
  await device._pollBattery();
  assert.strictEqual(smartOf(device), true);
  mode = 'BASIC';
  await device._pollBattery();
  await device._pollBattery();
  assert.strictEqual(smartOf(device), false);
  assert.deepStrictEqual(smartTriggers(homey), [['flex_smart_changed', { smart_on: false }], ['flex_smart_turned_off', {}]]);
  mode = 'SOMETHING_NEW';
  await device._pollBattery();
  assert.strictEqual(smartOf(device), false, 'an unknown mode keeps the value');
  assert.strictEqual(smartTriggers(homey).length, 2);
  mode = 'SMART_SELF_CONSUMPTION';
  await device._pollBattery();
  assert.strictEqual(smartOf(device), true);
  assert.deepStrictEqual(smartTriggers(homey).slice(2), [['flex_smart_changed', { smart_on: true }]]);
});

test('once the mode is known, the smart mode field changes nothing on a battery', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const { homey, device } = await batteryDevice(async () => response(), async () => inMode('BASIC'));
  await device._pollBattery();
  assert.strictEqual(smartOf(device), false);
  await device.onFlexStatus(flexInfo('available'), { silent: true }); // as at start-up
  await device.onFlexStatus(flexInfo('available'));
  await device.onFlexStatus({ ...flexInfo('available'), smartEnabled: false });
  await device.onFlexStatus(flexInfo('available'));
  assert.strictEqual(smartOf(device), false);
  assert.deepStrictEqual(smartTriggers(homey), []);
  assert.strictEqual(device.getDiagnostics()["Tibber's smart mode field"], true);
});

test('before any mode is known the smart mode field is used; the first mode runs no card', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let mode = null;
  const { homey, device } = await batteryDevice(async () => response(), async () => inMode(mode));
  await device.onFlexStatus(flexInfo('available'));
  await device._pollBattery();
  assert.strictEqual(smartOf(device), true);
  await device.onFlexStatus({ ...flexInfo('available'), smartEnabled: false });
  assert.strictEqual(smartOf(device), false);
  assert.strictEqual(smartTriggers(homey).length, 2, 'the cards work as before');
  await device.onFlexStatus(flexInfo('available'));
  homey.triggered.length = 0;
  mode = 'BASIC';
  await device._pollBattery();
  assert.strictEqual(smartOf(device), false);
  assert.deepStrictEqual(smartTriggers(homey), []);
});

test('a stored mode with an old shown value: corrected, and the cards run once', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const { homey, device } = await batteryDevice(async () => response(), async () => inMode('BASIC'));
  await device.setStoreValue('operationMode', 'BASIC'); // the version before this one
  await device.setCapabilityValue('flex_smart_enabled', true);
  await device._pollBattery();
  await device._pollBattery();
  assert.strictEqual(smartOf(device), false);
  assert.deepStrictEqual(smartTriggers(homey).map(([id]) => id), ['flex_smart_changed', 'flex_smart_turned_off']);
});

test('poll errors give a warning, not an unavailable device', async () => {
  const { device } = await batteryDevice(async () => { throw new TibberApiChangedError('API changed: Cannot query field "batteryTimeline"'); });
  await device._pollBattery();
  assert.match(device.warning, /changed its API/);
  assert.strictEqual(device.available, true);
});

test('a changed API: the field is named on the battery, and sent as a notification only with the home\'s setting, once a day (#6)', async () => {
  const { homey, device, home } = await batteryDevice(async () => {
    throw new TibberApiChangedError('API changed: Cannot query field "batteryTimeline" on type "Home".');
  });
  const store = {};
  let notify = false;
  home.getSetting = (k) => (k === 'notify_api_change' ? notify : undefined);
  home.getStoreValue = (k) => store[k];
  home.setStoreValue = async (k, v) => { store[k] = v; };

  await device._pollBattery();
  assert.deepStrictEqual(device.unknownCodes, ['API field: Home.batteryTimeline']);
  assert.strictEqual(device.getSetting('unknown_codes'), 'API field: Home.batteryTimeline', 'shown in the device settings');
  assert.strictEqual(homey.notifications.sent.length, 0, 'the setting is off');

  notify = true;
  await device._pollBattery();
  await device._pollBattery();
  assert.strictEqual(homey.notifications.sent.length, 1, 'once for the field and the day');
  assert.match(homey.notifications.sent[0].excerpt, /Home\.batteryTimeline/);
  assert.ok(!/__field__|\{field\}/.test(homey.notifications.sent[0].excerpt), 'the name is put in the text');
});

test('the break-even\'s power: 5 kW before anything is measured, then the highest discharge seen when it is above 5 kW (#15)', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const seen = response();
  seen.me.home.batteryTimeline.energyFlow.items.push({
    kind: 'HISTORICAL', time: '2026-11-17T09:45:00Z', charged: 0, discharged: 1875, // Wh in a quarter: 7.5 kW (3 kW would stay at 5 kW: a measured peak is only a lower bound)
  });
  const { device } = await batteryDevice(async () => seen);
  assert.strictEqual(device.getDiagnostics()['break-even discharge power'], '5 kW (default)');
  await device._pollBattery();
  assert.strictEqual(device.getDiagnostics()['break-even discharge power'], '7.5 kW (measured)');
  const days = device.getStoreValue('dischargeDays');
  assert.deepStrictEqual(Object.values(days), [7.5], 'one value, for the day');
});

test('a kind in the timeline that the app does not read is listed, and the battery goes on', async () => {
  const odd = response();
  odd.me.home.batteryTimeline.energyFlow.items.push({
    kind: 'OBSERVED', time: '2026-11-17T10:30:00Z', charged: 100, discharged: 0,
  });
  const { device } = await batteryDevice(async () => odd);
  await device._pollBattery();
  assert.deepStrictEqual(device.unknownCodes, ['timeline kind: OBSERVED']);
  assert.strictEqual(device.getCapabilityValue('battery_savings_today'), 3.21, 'the rest is read as before');
});

test('a warning from before a restart is cleared at start', async () => {
  const { homey } = await batteryDevice(async () => response());
  const device = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  device.warning = 'old warning';
  await device.onInit();
  assert.strictEqual(device.warning, null);
});

test('no poll while the home device has a login or API problem', async () => {
  let called = false;
  const { device, home } = await batteryDevice(async () => { called = true; return response(); });
  home.problem = 'auth';
  await device._pollBattery();
  assert.strictEqual(called, false);
});

test('temporary errors ("Circuit breaker open"): warning only after 3 in a row, cleared on success', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let fail = false;
  const { device } = await batteryDevice(async () => {
    if (fail) throw new Error('GraphQL: Circuit breaker open; Circuit breaker open');
    return response();
  });
  await device._pollBattery();
  assert.strictEqual(device.getCapabilityValue('battery_savings_today'), 3.21);

  fail = true;
  await device._pollBattery();
  await device._pollBattery();
  assert.ok(!device.warning, 'no warning after 2 failures');
  assert.strictEqual(device.getCapabilityValue('battery_savings_today'), 3.21, 'last values are kept');
  await device._pollBattery();
  assert.match(device.warning, /Could not read battery details/);

  fail = false;
  await device._pollBattery();
  assert.strictEqual(device.warning, null);
  assert.ok(device.logs.some((l) => /OK again after 3 failed/.test(l)));
});

test('a single temporary error is only logged', async () => {
  let calls = 0;
  const { device } = await batteryDevice(async () => {
    calls += 1;
    if (calls === 1) throw new Error('GraphQL: Circuit breaker open');
    return response();
  });
  await device._pollBattery();
  await device._pollBattery();
  assert.ok(!device.warning);
  assert.ok(device.logs.some((l) => /failed \(1 in a row\): GraphQL: Circuit breaker open/.test(l)));
});

// --- Faster battery update when the Grid Rewards status changes (#27) ---

const flexInfo = (gridState) => ({
  id: 'b1', kind: 'battery', gridState, reasonCodes: [], pluggedIn: null, smartEnabled: true,
});
const soonTimers = (homey) => homey.timers.filter((x) => !x.cleared && x.ms !== 5 * 60 * 1000 && x.ms !== 60 * 1000 && x.ms !== 15 * 1000);

test('battery status change: details are fetched after 10 s, only one pending fetch', async (t) => {
  let now = NOW;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const { homey, device } = await batteryDevice(async () => { calls += 1; return response(); });
  await device.onFlexStatus(flexInfo('available'));
  await device.onFlexStatus(flexInfo('delivering'));
  await device.onFlexStatus(flexInfo('available'));
  const pending = soonTimers(homey);
  assert.strictEqual(pending.length, 1);
  assert.strictEqual(pending[0].ms, 10 * 1000);
  pending[0].fn();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(calls, 1);
  assert.ok(device.logs.some((l) => /Fetching battery details in 10 s \(battery status changed\)/.test(l)));
});

test('never more than one extra fetch per minute', async (t) => {
  let now = NOW;
  t.mock.method(Date, 'now', () => now);
  const { homey, device } = await batteryDevice(async () => response());
  await device._pollBattery(); // a regular poll just now
  now += 20 * 1000;
  device.pollSoon('test');
  assert.strictEqual(soonTimers(homey)[0].ms, 40 * 1000); // 60 s after the last poll
});

test('the car never fetches battery details', async () => {
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = { getDevices: () => [] };
  const car = new FlexDevice({ homey, data: { id: 'v1', homeId: 'h1', kind: 'vehicle' } });
  await car.onInit();
  car.pollSoon('test');
  assert.strictEqual(car.pollSoonTimer, undefined);
  await car.onUninit();
});

test('a regular poll and a soon poll never run at the same time', async () => {
  let release;
  let calls = 0;
  const { device } = await batteryDevice(() => { calls += 1; return new Promise((r) => { release = () => r(response()); }); });
  const first = device._pollBattery();
  await device._pollBattery(); // skipped while the first is running
  release();
  await first;
  assert.strictEqual(calls, 1);
});

// --- Planned charge level (#15) ---

test('parsePlan: charge level and power per quarter, sorted, gaps tolerated', () => {
  assert.deepStrictEqual(parsePlan({
    energyFlow: { items: [{ kind: 'FORECAST', time: '2026-11-17T10:30:00Z', charged: 0, discharged: 300.1 }, null] },
    stateOfCharge: {
      items: [
        { kind: 'FORECAST', time: '2026-11-17T10:30:00Z', stateOfCharge: 55.55 },
        { kind: 'FORECAST', time: '2026-11-17T10:15:00Z', stateOfCharge: 60 },
        { kind: 'FORECAST', time: '2026-11-17T10:45:00Z', stateOfCharge: null },
      ],
    },
  }), [
    { time: '2026-11-17T10:15:00Z', soc: 60, powerW: 0, forecast: true },
    { time: '2026-11-17T10:30:00Z', soc: 55.6, powerW: -1200, forecast: true },
  ]);
  assert.deepStrictEqual(parsePlan(undefined), []);
});

test('the battery keeps its latest plan; the history API shows it in local time', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  let fail = false;
  const { homey, device } = await batteryDevice(async () => {
    if (fail) throw new Error('GraphQL: Circuit breaker open');
    return response();
  });
  assert.deepStrictEqual(device.getPlan(), { points: [], updatedAt: null });
  await device._pollBattery();
  assert.strictEqual(device.getPlan().points.length, 3);
  fail = true;
  await device._pollBattery();
  assert.strictEqual(device.getPlan().points.length, 3, 'a failed poll keeps the last plan');

  device.getName = () => 'Battery';
  homey.drivers.registry['flex-device'] = { getDevices: () => [device] };
  const [b] = history.batteryPlans(homey, 'Europe/Stockholm', 'sv-SE');
  assert.strictEqual(b.name, 'Battery');
  assert.strictEqual(b.updated, '11:07');
  assert.deepStrictEqual(b.points.map((p) => [p.label, p.dayKey, p.soc, p.powerW]), [
    ['11:00', '2026-11-17', null, 3000],
    ['11:15', '2026-11-17', null, 40],
    ['14:30', '2026-11-17', 81.3, -2500],
  ]);
  await device.onUninit();
});

test('a car has no plan on the history page', () => {
  const homey = makeHomey();
  const car = { getData: () => ({ id: 'v1', kind: 'vehicle' }), getPlan: () => ({ points: [] }) };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  assert.deepStrictEqual(history.batteryPlans(homey, 'Europe/Stockholm', 'sv-SE'), []);
});

test('nextPlanned: a forecast that has already passed is not planned (#88)', () => {
  const r = response();
  r.me.home.batteryTimeline.energyFlow.items.unshift({ kind: 'FORECAST', time: '2026-11-17T04:00:00Z', charged: 1250, discharged: 0 });
  assert.strictEqual(parseBattery(r, { now: NOW }).nextPlanned.time, '2026-11-17T13:30:00Z');
});

test('#11: the battery shows the lowest reward that pays off, only with prices from the token', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const { device, home } = await batteryDevice(async () => ({}));
  const hourStart = Math.floor(NOW / 3600000) * 3600000;
  // Stockholm: 10:07 UTC is 11:07, so the day goes on to 23:00 UTC. One price for every hour of a day.
  home.getCurrencyUnit = () => 'kr';
  home.getPrices = () => Array.from({ length: 48 }, (_, i) => ({
    startsAt: new Date(hourStart - 12 * 3600000 + i * 3600000).toISOString(), energy: 1, total: 2,
  })).map((p) => (Date.parse(p.startsAt) === hourStart + 6 * 3600000 ? { ...p, energy: 3 } : p));
  await device._showBreakEven(home, NOW);
  assert.strictEqual(device.hasCapability('battery_break_even'), false, 'no token: no value');
  home.priceClient = {};
  await device._showBreakEven(home, NOW);
  assert.ok(device.hasCapability('battery_break_even'));
  // The dearest hour left today is 3 (at 16:00 UTC), the price now is 1: 2 plus the wear of 0.5.
  assert.strictEqual(device.getCapabilityValue('battery_break_even'), 2.5);
  home.priceClient = null;
  await device._showBreakEven(home, NOW);
  assert.strictEqual(device.hasCapability('battery_break_even'), false, 'the token is removed: the value goes');
});

test('#18: the stored value is level × capacity × break-even, and goes with the break-even or a missing capacity', async () => {
  const { storedValue } = require('../lib/profit');
  assert.strictEqual(storedValue(74, 10, 2.5), 19); // 7.4 kWh × 2.5 = 18.5
  assert.strictEqual(storedValue(null, 10, 2.5), null, 'no level');
  assert.strictEqual(storedValue(50, 0, 2.5), null, 'no capacity');
  assert.strictEqual(storedValue(50, 10, 0), null, 'break-even 0');
  assert.strictEqual(storedValue(50, 10, null), null, 'no break-even');
  assert.strictEqual(storedValue(150, 10, 1), 10, 'a level over 100 counts as 100');
  const { device, home } = await batteryDevice(async () => ({}));
  const hourStart = Math.floor(NOW / 3600000) * 3600000;
  home.getCurrencyUnit = () => 'kr';
  home.priceClient = {};
  home.getPrices = () => Array.from({ length: 48 }, (_, i) => ({
    startsAt: new Date(hourStart - 12 * 3600000 + i * 3600000).toISOString(), energy: 1, total: 2,
  })).map((p) => (Date.parse(p.startsAt) === hourStart + 6 * 3600000 ? { ...p, energy: 3 } : p));
  await device.setSettings({ battery_capacity: 10 });
  await device.setCapabilityValue('flex_battery_level', 80);
  await device._showBreakEven(home, NOW);
  // 10 kWh at 5 kW is 2 hours: the break-even is (3 + 1) / 2 − 1 + 0.5 wear = 1.5, so 8 kWh × 1.5.
  assert.strictEqual(device.getCapabilityValue('battery_break_even'), 1.5);
  assert.strictEqual(device.getCapabilityValue('battery_stored_value'), 12);
  home.priceClient = null;
  await device._showBreakEven(home, NOW);
  assert.strictEqual(device.hasCapability('battery_stored_value'), false, 'the token is removed: the value goes');
});

test('#18: a battery has no level of its own: the newest real level of the timeline is used, if it is not old', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const { device, home } = await batteryDevice(async () => ({}));
  const hourStart = Math.floor(NOW / 3600000) * 3600000;
  home.getCurrencyUnit = () => 'kr';
  home.priceClient = {};
  home.getPrices = () => Array.from({ length: 48 }, (_, i) => ({
    startsAt: new Date(hourStart - 12 * 3600000 + i * 3600000).toISOString(), energy: 1, total: 2,
  })).map((p) => (Date.parse(p.startsAt) === hourStart + 6 * 3600000 ? { ...p, energy: 3 } : p));
  await device.setSettings({ battery_capacity: 10 });
  await device.removeCapability('flex_battery_level'); // as on a real battery
  await device._showBreakEven(home, NOW);
  assert.strictEqual(device.hasCapability('battery_stored_value'), false, 'no level yet');
  device._noteChargeLevel([
    { time: new Date(NOW - 3 * 3600000).toISOString(), soc: 20 },
    { time: new Date(NOW - 3600000).toISOString(), soc: 60 },
    { time: 'x', soc: 99 },
  ]);
  await device._showBreakEven(home, NOW);
  assert.strictEqual(device.getCapabilityValue('battery_stored_value'), 9, '60 % of 10 kWh × 1.5');
  device._noteChargeLevel([{ time: new Date(NOW - 5 * 3600000).toISOString(), soc: 30 }]);
  assert.strictEqual(device._chargeLevel(), 60, 'an older quarter does not replace a newer one');
  t.mock.method(Date, 'now', () => NOW + 4 * 3600000);
  assert.strictEqual(device._chargeLevel(), null, 'a level over two hours old is not used');
});

test('#21: the made-up answer has only fields and words that Tibber\'s real answers have', () => {
  const fs = require('fs');
  const path = require('path');
  const walk = (o, p, paths, words) => {
    if (Array.isArray(o)) { o.forEach((x) => walk(x, `${p}[]`, paths, words)); return; }
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      paths.add(`${p}.${k}`);
      if (typeof v === 'string' && ['kind', '__typename', 'key', 'unit'].includes(k)) words.add(`${k}=${v}`);
      walk(v, `${p}.${k}`, paths, words);
    }
  };
  const realPaths = new Set();
  const realWords = new Set();
  for (const file of ['battery-real-2026-12-05.json', 'battery-real-2026-12-01-midnight.json']) {
    for (const poll of JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', file), 'utf8'))) walk(poll.data, '', realPaths, realWords);
  }
  const paths = new Set();
  const words = new Set();
  walk(response(), '', paths, words);
  assert.deepStrictEqual([...paths].filter((p) => !realPaths.has(p)), [], 'fields Tibber does not send');
  assert.deepStrictEqual([...words].filter((w) => !realWords.has(w)), [], 'words Tibber does not send');
});
