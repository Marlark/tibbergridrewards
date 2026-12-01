'use strict';

// Ideas #46 (unknown codes), #30 (the battery's activity), #24 (plugged in since)
// and #2 (beside last month). All figures are made up.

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
const { KNOWN_ACTIVITIES } = require('../lib/battery');
const { DIRECTIONS, REASONS, typeOf } = require('../lib/batteryDay');
const { sameDaysLastMonth, wholeMonth, percentText } = require('../lib/comparison');
const { noteUnknown, forgetKnown, unknownText, MAX } = require('../lib/unknownCodes');
const { monthMessage } = require('../lib/notifyText');

/** Daily totals for the first `count` days of a month. */
const daysOf = (month, count, reward) => Array.from({ length: count }, (_, i) => ({
  date: `${month}-${String(i + 1).padStart(2, '0')}`, reward,
}));

// --- #2 ---

test('#2: the month so far beside the same days last month, today left out', () => {
  const days = [...daysOf('2026-11', 30, 10), ...daysOf('2026-12', 4, 12)];
  assert.deepStrictEqual(sameDaysLastMonth(days, '2026-12-05'), {
    percent: 20, current: 48, previous: 40, previousMonth: '2026-11',
  });
  assert.strictEqual(sameDaysLastMonth(days, '2026-12-02'), null); // too early
});

test('#2: a missing day on either side, or nothing last month, gives no comparison', () => {
  const november = daysOf('2026-11', 30, 10);
  const december = daysOf('2026-12', 4, 12);
  assert.strictEqual(sameDaysLastMonth([...november.slice(1), ...december], '2026-12-05'), null);
  assert.strictEqual(sameDaysLastMonth([...november, ...december.slice(1)], '2026-12-05'), null);
  assert.strictEqual(sameDaysLastMonth([...daysOf('2026-11', 30, 0), ...december], '2026-12-05'), null);
});

test('#2: after a shorter month, both sides have as many days as it had', () => {
  const days = [...daysOf('2027-02', 28, 10), ...daysOf('2027-03', 30, 10)];
  assert.deepStrictEqual(sameDaysLastMonth(days, '2027-03-31'), {
    percent: 0, current: 280, previous: 280, previousMonth: '2027-02',
  });
});

test('#2: whole months, across a year, and the texts', () => {
  const days = [...daysOf('2026-12', 31, 20), ...daysOf('2027-01', 31, 15)];
  assert.strictEqual(wholeMonth(days, '2027-01').percent, -25);
  assert.strictEqual(wholeMonth(days.slice(1), '2027-01'), null);
  assert.deepStrictEqual([12, -8, 0].map(percentText), ['+12 %', '−8 %', '±0 %']);
  const homey = makeHomey();
  const message = monthMessage(homey, {
    month: '2027-01', reward: 465, sessions: 3, minutes: 90, comparison: wholeMonth(days, '2027-01'), unit: 'kr',
  });
  assert.strictEqual(message, 'Grid Rewards 2027-01: 465.00 kr, sessions: 3, 90 min. −25 % compared with 2026-12');
});

// --- the devices ---

async function setup(t, { kind = 'vehicle', store = {} } = {}) {
  const state = { now: Date.parse('2026-11-17T08:00:00Z') };
  t.mock.method(Date, 'now', () => state.now);
  t.mock.timers.enable({ apis: ['Date'], now: state.now });
  const setNow = (iso) => { state.now = Date.parse(iso); t.mock.timers.setTime(state.now); };
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  const flex = new FlexDevice({
    homey, data: { id: 'f1', homeId: 'h1', kind }, store,
  });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [flex] };
  await home.onInit();
  await flex.onInit();
  t.after(async () => { await flex.onUninit(); await home.onUninit(); });
  return {
    homey, home, flex, setNow, sub: subs[0],
  };
}

const plug = (pluggedIn) => ({
  id: 'f1', kind: 'vehicle', gridState: 'available', reasonCodes: [], pluggedIn, smartEnabled: true,
});

// --- #24 ---

test('#24: no time for the first value, then the time of each change', async (t) => {
  const { flex, setNow } = await setup(t);
  await flex.onFlexStatus(plug(true));
  assert.strictEqual(flex.getCapabilityValue('flex_plugged_since'), '-');
  setNow('2026-11-17T17:42:00Z'); // 18:42 in Stockholm
  await flex.onFlexStatus(plug(false));
  assert.strictEqual(flex.getCapabilityValue('flex_plugged_since'), 'Unplugged since 18:42');
  await flex.onFlexStatus(plug(false));
  await flex.onFlexStatus(plug(null));
  assert.strictEqual(flex.getCapabilityValue('flex_plugged_since'), 'Unplugged since 18:42');
  setNow('2026-11-18T06:00:00Z');
  await flex._showPlugSince();
  assert.match(flex.getCapabilityValue('flex_plugged_since'), /^Unplugged since 17 Nov.* 18:42$/);
});

test('#24: a change while the app was stopped gets no time', async (t) => {
  const { flex } = await setup(t, { store: { plugSince: { pluggedIn: true, at: Date.parse('2026-11-16T10:00:00Z') } } });
  await flex.onFlexStatus(plug(false));
  assert.strictEqual(flex.getCapabilityValue('flex_plugged_since'), '-');
  assert.deepStrictEqual(flex.getStoreValue('plugSince'), { pluggedIn: false, at: null });
});

test('#24: the kept time survives a restart without a change', async (t) => {
  const { flex } = await setup(t, { store: { plugSince: { pluggedIn: true, at: Date.parse('2026-11-17T07:09:00Z') } } });
  await flex.onFlexStatus(plug(true));
  assert.strictEqual(flex.getCapabilityValue('flex_plugged_since'), 'Plugged in since 08:09');
});

// --- #30 ---

test('#30: the dropdown has exactly the activities the app knows', () => {
  const cards = require('../drivers/flex-device/driver.flow.compose.json');
  const card = cards.conditions.find((c) => c.id === 'battery_activity_is');
  const arg = card.args.find((a) => a.name === 'activity');
  assert.deepStrictEqual(arg.values.map((v) => v.id), KNOWN_ACTIVITIES);
});

const fired = (homey) => homey.triggered.map((x) => x.id).filter((id) => id.startsWith('battery_'));

test('#30: the condition and the cards go by the code', async (t) => {
  const { homey, flex } = await setup(t, { kind: 'battery' });
  await new FlexDeviceDriver({ homey }).onInit();
  const is = (activity) => homey.conditions.battery_activity_is({ device: flex, activity });
  await assert.rejects(is('IdleForGridRewards'), /activity is not known/);
  await flex._updateActivity('IdleForGridRewards', 'Idle');
  assert.deepStrictEqual(fired(homey), []); // the first one is not a change
  assert.strictEqual(await is('IdleForGridRewards'), true);
  await flex._updateActivity('DischargingForGridRewards', 'Discharging');
  await flex._updateActivity('DischargingForGridRewards', 'Discharging');
  assert.deepStrictEqual(fired(homey), ['battery_activity_changed', 'battery_discharging_for_grid_rewards']);
  assert.strictEqual(await is('IdleForGridRewards'), false);
  await flex._updateActivity('DischargingAtHighPrice', 'Discharging');
  assert.strictEqual(fired(homey).filter((id) => id === 'battery_discharging_for_grid_rewards').length, 1);
  assert.strictEqual(flex.getStoreValue('activityCode'), 'DischargingAtHighPrice');
});

test('#30: no activity from Tibber is "no", also after a restart', async (t) => {
  const { flex } = await setup(t, { kind: 'battery', store: { activityCode: '' } });
  assert.strictEqual(flex.isActivity('IdleForGridRewards'), false);
});

test('#30: a change while the app was stopped runs the cards', async (t) => {
  const { homey, flex } = await setup(t, { kind: 'battery', store: { activityCode: 'IdleForGridRewards' } });
  await flex._updateActivity('DischargingForGridRewards', 'Discharging');
  assert.deepStrictEqual(fired(homey), ['battery_activity_changed', 'battery_discharging_for_grid_rewards']);
});

// --- #31 ---

test('#31: the dropdowns have exactly the types and reasons the app uses', () => {
  const cards = require('../drivers/flex-device/driver.flow.compose.json');
  const values = (id, name) => cards.conditions.find((c) => c.id === id)
    .args.find((a) => a.name === name).values.map((v) => v.id);
  assert.deepStrictEqual(values('battery_activity_type_is', 'type'), DIRECTIONS);
  assert.deepStrictEqual(values('battery_activity_reason_is', 'reason'), REASONS);
});

test('#31: every language names every type and reason', () => {
  for (const lang of ['en', 'sv', 'no', 'da', 'de', 'nl']) {
    const locale = require(`../locales/${lang}.json`);
    assert.deepStrictEqual(Object.keys(locale.battery_type), DIRECTIONS, lang);
    assert.deepStrictEqual(Object.keys(locale.battery_reason), REASONS, lang);
  }
  assert.deepStrictEqual(KNOWN_ACTIVITIES.filter((code) => !typeOf(code)), []);
});

test('#31: the parts in the tokens and conditions; an unknown code keeps its type', async (t) => {
  const { homey, flex } = await setup(t, { kind: 'battery' });
  await new FlexDeviceDriver({ homey }).onInit();
  const type = (value) => homey.conditions.battery_activity_type_is({ device: flex, type: value });
  const reason = (value) => homey.conditions.battery_activity_reason_is({ device: flex, reason: value });
  await assert.rejects(type('idle'), /activity is not known/);
  await assert.rejects(reason('other'), /activity is not known/);

  await flex._updateActivity('IdleForGridRewards', 'Idle');
  assert.deepStrictEqual([await type('idle'), await reason('gridRewards'), await reason('price')], [true, true, false]);

  await flex._updateActivity('DischargingToHome', 'Discharging to home');
  assert.deepStrictEqual([await type('discharging'), await reason('other')], [true, true]);
  const { tokens } = homey.triggered.find((x) => x.id === 'battery_activity_changed');
  assert.deepStrictEqual([tokens.activity_type, tokens.activity_reason], ['Discharging', 'Other']);

  // A start that says nothing is no type; no activity is no type and no reason.
  await flex._updateActivity('Standby', 'Standby');
  assert.deepStrictEqual(await Promise.all(DIRECTIONS.map(type)), [false, false, false]);
  assert.deepStrictEqual(flex._activityParts('Standby'), { type: '-', reason: 'Other' });
  await flex._updateActivity('', '-');
  assert.deepStrictEqual(await Promise.all(REASONS.map(reason)), [false, false, false, false]);
  assert.deepStrictEqual(flex._activityParts(''), { type: '-', reason: '-' });
});

// --- #63 ---

/** A session that has ended and waits for Tibber's settlement. */
async function endedSession(t) {
  const s = await setup(t);
  const send = async (typename, month) => {
    s.sub.emit('data', {
      homeId: 'h1',
      state: { __typename: typename },
      rewardCurrentMonth: month,
      flexDevices: [{ vehicleId: 'f1', state: { __typename: typename } }],
    });
    await s.home._queue;
  };
  await send('GridRewardAvailable', 10);
  await send('GridRewardDelivering', 10);
  s.setNow('2026-11-17T08:30:00Z');
  await send('GridRewardAvailable', 14);
  const errors = [];
  s.home.error = (...args) => errors.push(args.join(' '));
  const saved = [];
  const addSession = s.home.store.addSession.bind(s.home.store);
  s.home.store.addSession = (ev) => { saved.push(ev.reward); addSession(ev); };
  const ended = () => s.homey.triggered.filter((x) => x.id === 'session_ended').length;
  return {
    ...s, send, errors, saved, ended,
  };
}

/** From now on the device cannot write this value. */
function failWrites(device, capability) {
  const write = device.setCapabilityValue.bind(device);
  device.setCapabilityValue = async (k, v) => {
    if (k === capability) throw new Error('write failed');
    return write(k, v);
  };
}

for (const [name, breakIt] of [
  ['a value cannot be written', (home) => failWrites(home, 'grid_reward_month')],
  ['a later step of the update fails', (home) => { home._updateEstimate = async () => { throw new Error('boom'); }; }],
  ['the tracker cannot be saved', (home) => { home.setStoreValue = async () => { throw new Error('boom'); }; }],
  ['a statistics value fails', (home) => { home._publishStats = async () => { throw new Error('boom'); }; }],
]) {
  test(`#63: the session is kept and its cards run when ${name}`, async (t) => {
    const s = await endedSession(t);
    breakIt(s.home);
    await s.send('GridRewardAvailable', 15);
    assert.deepStrictEqual([s.saved, s.ended()], [[5], 1]);
    assert.strictEqual(s.flex.getCapabilityValue('flex_reward_today'), 5);
    assert.ok(s.errors.length, 'the failure is logged');
  });
}

test('#63: a failed write at midnight does not lose the day or the settled session', async (t) => {
  const s = await endedSession(t);
  await s.send('GridRewardAvailable', 15);
  failWrites(s.home, 'grid_reward_today');
  const days = [];
  s.home.store.addDay = (day) => days.push([day.date, day.reward]);
  s.setNow('2026-11-18T00:00:00Z');
  await s.home._enqueue(() => s.home._tickDay());
  assert.deepStrictEqual(days, [['2026-11-17', 5]]);
  assert.ok(s.homey.triggered.some((x) => x.id === 'daily_summary'));
});

test('#63: smart control that cannot be written runs its cards once', async (t) => {
  const { homey, flex } = await setup(t, { kind: 'battery' });
  await flex._updateOperationMode('SMART_EARNINGS');
  await flex._updateOperationMode('SMART_EARNINGS');
  failWrites(flex, 'flex_smart_enabled');
  flex.error = () => {};
  const count = () => homey.triggered.filter((x) => x.id === 'flex_smart_turned_off').length;
  await flex._updateOperationMode('BASIC');
  await flex._updateOperationMode('BASIC');
  assert.strictEqual(count(), 1);
});

test('#63: one failing event does not stop the next', async (t) => {
  const s = await endedSession(t);
  s.home.store.addDay = () => { throw new Error('boom'); };
  await s.home._fireEvents([
    {
      type: 'day_ended', date: '2026-11-16', reward: 1, sessions: 0, minutes: 0,
    },
    {
      type: 'session_ended', reward: 2, minutes: 3, startedAt: 0, endedAt: 1,
    },
  ]);
  assert.deepStrictEqual([s.saved, s.ended()], [[2], 1]);
});

// --- #46 ---

test('#46: unknown state types and reasons are kept, shown and in the diagnostics', async (t) => {
  const { home, flex, sub } = await setup(t);
  sub.emit('data', {
    homeId: 'h1',
    state: { __typename: 'GridRewardPaused', reason: 'moonPhase' },
    rewardCurrentMonth: 1,
    flexDevices: [{ vehicleId: 'f1', state: { __typename: 'GridRewardUnavailable', reasons: ['noVehiclesPluggedIn', 'tooCold'] } }],
  });
  await home._queue;
  const expected = 'reason: moonPhase; reason: tooCold; grid_state: GridRewardPaused';
  assert.strictEqual(unknownText(home), expected);
  assert.strictEqual(home.getDiagnostics()['unknown codes'], expected);
  home._publishConnection({ force: true });
  assert.strictEqual(home.getSetting('unknown_codes'), expected);
  await flex._showUnknownCodes();
  assert.strictEqual(flex.getSetting('unknown_codes'), 'reason: tooCold');
});

test('#46: nothing unknown shows a dash, and known codes are not kept', async (t) => {
  const { home, flex, sub } = await setup(t);
  sub.emit('data', {
    homeId: 'h1', state: { __typename: 'GridRewardDelivering', reason: 'excess' }, rewardCurrentMonth: 1,
  });
  await home._queue;
  home._publishConnection({ force: true });
  assert.strictEqual(home.getSetting('unknown_codes'), '–');
  assert.strictEqual(flex.getSetting('unknown_codes'), '–');
});

test('#46: the list is bounded, and a code the app has learnt is forgotten', async () => {
  const store = {};
  const device = {
    getStoreValue: (k) => store[k],
    setStoreValue: async (k, v) => { store[k] = v; },
    log: () => {},
    error: () => {},
  };
  assert.strictEqual(noteUnknown(device, 'reason', 'a'), true);
  assert.strictEqual(noteUnknown(device, 'reason', 'a'), false);
  for (let i = 0; i < MAX + 5; i += 1) noteUnknown(device, 'reason', `c${i}`);
  assert.strictEqual(store.unknownCodes.length, MAX);
  await forgetKnown(device, (group, code) => group === 'reason' && code !== 'a');
  assert.deepStrictEqual(store.unknownCodes, ['reason: a']);
});
