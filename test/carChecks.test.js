'use strict';

// The car: plug-in reminder (#74) and check against the charger (#72)

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const {
  minutesOf, reminderDue, mismatchStep, MISMATCH_GRACE_MS,
} = require('../lib/carChecks');
const { meterSilence, SILENT_MS } = require('../lib/chargerMeter');
const FlexDevice = require('../drivers/flex-device/device');
const FlexDeviceDriver = require('../drivers/flex-device/driver');

const MIN = 60 * 1000;

test('minutesOf reads HH:MM', () => {
  assert.strictEqual(minutesOf('20:00'), 1200);
  assert.strictEqual(minutesOf('7:30'), 450);
  assert.strictEqual(minutesOf('24:00'), null);
  assert.strictEqual(minutesOf(''), null);
});

test('reminder: once a day, within 30 min after the time, only when unplugged', () => {
  const base = {
    enabled: true, time: '20:00', dayKey: '2026-11-21', minuteOfDay: 1200, lastDay: null, pluggedIn: false,
  };
  assert.strictEqual(reminderDue(base), true);
  assert.strictEqual(reminderDue({ ...base, minuteOfDay: 1199 }), false, 'too early');
  assert.strictEqual(reminderDue({ ...base, minuteOfDay: 1230 }), false, 'too late, e.g. after a restart');
  assert.strictEqual(reminderDue({ ...base, lastDay: '2026-11-21' }), false, 'already reminded today');
  assert.strictEqual(reminderDue({ ...base, pluggedIn: true }), false);
  assert.strictEqual(reminderDue({ ...base, pluggedIn: null }), false, 'unknown: no reminder');
  assert.strictEqual(reminderDue({ ...base, enabled: false }), false);
});

test('mismatch: starts after the grace period, ends once when they agree', () => {
  let r = mismatchStep(null, { chargerPlugged: true, tibberPlugged: false, now: 0 });
  assert.strictEqual(r.started, false);
  r = mismatchStep(r.state, { chargerPlugged: true, tibberPlugged: false, now: MISMATCH_GRACE_MS - 1 });
  assert.strictEqual(r.started, false);
  r = mismatchStep(r.state, { chargerPlugged: true, tibberPlugged: false, now: MISMATCH_GRACE_MS });
  assert.strictEqual(r.started, true);
  r = mismatchStep(r.state, { chargerPlugged: true, tibberPlugged: false, now: MISMATCH_GRACE_MS + MIN });
  assert.strictEqual(r.started, false, 'only once');
  r = mismatchStep(r.state, { chargerPlugged: true, tibberPlugged: true, now: MISMATCH_GRACE_MS + 2 * MIN });
  assert.strictEqual(r.ended, true);
  r = mismatchStep(r.state, { chargerPlugged: true, tibberPlugged: true, now: MISMATCH_GRACE_MS + 3 * MIN });
  assert.strictEqual(r.ended, false);
  // A short disagreement (Tibber is a bit slower than the charger) is no problem.
  r = mismatchStep({}, { chargerPlugged: true, tibberPlugged: false, now: 0 });
  r = mismatchStep(r.state, { chargerPlugged: true, tibberPlugged: true, now: 2 * MIN });
  assert.deepStrictEqual([r.started, r.ended], [false, false]);
});

// --- On the car device ---

async function setup(t, { at = '2026-11-21T19:00:00Z', settings = {} } = {}) {
  let now = Date.parse(at); // 20:00 in Stockholm
  t.mock.method(Date, 'now', () => now);
  const homey = makeHomey();
  const flex = {
    id: 'v1', kind: 'vehicle', gridState: 'unavailable', reasonCodes: ['noVehiclesPluggedIn'], pluggedIn: false, smartEnabled: true,
  };
  const home = {
    getData: () => ({ id: 'h1' }), getFlexDevices: () => [flex], problem: null,
  };
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  const car = new FlexDevice({
    homey, data: { id: 'v1', homeId: 'h1', kind: 'vehicle' }, settings,
  });
  car.getName = () => 'My car';
  car.getSetting = (k) => settings[k];
  await car.onInit();
  const tick = homey.timers.filter((x) => x.ms === MIN && !x.cleared).pop();
  return {
    homey, car, flex, tick: () => tick.fn(), setNow: (v) => { now = v; }, now: () => now,
  };
}

test('reminder: a notification and a flow at the chosen time, once', async (t) => {
  const { homey, car, tick } = await setup(t, { settings: { reminder_enabled: true, reminder_time: '20:00' } });
  await tick();
  await tick();
  assert.strictEqual(homey.notifications.sent.length, 1);
  assert.match(homey.notifications.sent[0].excerpt, /Plug in My car/);
  assert.strictEqual(homey.triggered.filter((x) => x.id === 'flex_plug_reminder').length, 1);
  await car.onUninit();
});

test('reminder: off by default, and never for a plugged-in car', async (t) => {
  const { homey, car, tick } = await setup(t);
  await tick();
  assert.strictEqual(homey.notifications.sent.length, 0);
  await car.onUninit();
});

test('charger check: the flow card reports, a lasting disagreement warns, agreeing clears it', async (t) => {
  const {
    homey, car, flex, tick, setNow, now,
  } = await setup(t, { at: '2026-11-21T12:00:00Z' });
  const driver = new FlexDeviceDriver({ homey });
  await driver.onInit();
  const report = homey.conditions['action:flex_charger_reported'];
  await report({ device: car, plugged: 'yes' });
  assert.match(car.getSetting('charger_state') || car._settings.charger_state, /Plugged in \(13:00\)/);
  assert.ok(!car.warning, 'no warning straight away');

  setNow(now() + 10 * MIN);
  await tick();
  assert.match(car.warning, /charger says the car is plugged in/);
  assert.strictEqual(homey.triggered.filter((x) => x.id === 'flex_plug_mismatch').length, 1);

  flex.pluggedIn = true;
  await car.onFlexStatus({ ...flex, gridState: 'available', reasonCodes: [] });
  assert.strictEqual(car.warning, null);
  await car.onUninit();
});

test('charger check: a battery ignores the card', async (t) => {
  const { homey } = await setup(t);
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' } });
  battery._pollBattery = async () => {};
  await battery.onInit();
  await battery.onChargerReported(true);
  assert.strictEqual(battery.getStoreValue('charger'), undefined);
  await battery.onUninit();
});

test('diagnostics: when and why Tibber refused the car\'s state, also after it is reported again', async (t) => {
  const { car } = await setup(t, { at: '2026-12-14T18:00:00Z' });
  assert.strictEqual(car.getDiagnostics()['latest car state rejection'], null);
  await car.onVehicleError(new Error('Circuit breaker open for v1 in h1'));
  assert.strictEqual(car.getDiagnostics()['car state rejected'], true);
  await car.onVehicleState({ isAlive: false });
  const d = car.getDiagnostics();
  assert.strictEqual(d['car state rejected'], false);
  assert.match(d['latest car state rejection'], /^2026-12-14T18:00:00\.000Z Circuit breaker open/);
  await car.onUninit();
});

// --- #14: the charger's meter goes silent ---

test('#14: the meter is silent only for a plugged-in car that has had readings, after 10 minutes', () => {
  const list = [{ t: 0, kwh: 5, to: 1000 }];
  const at = (ms, over = {}) => meterSilence(list, { pluggedIn: true, since: 0, now: 1000 + ms, ...over });
  assert.strictEqual(at(SILENT_MS - 1).silent, false);
  assert.strictEqual(at(SILENT_MS).silent, true);
  assert.strictEqual(at(SILENT_MS).minutes, 10);
  assert.strictEqual(at(SILENT_MS, { pluggedIn: false }).silent, false, 'not plugged in');
  assert.strictEqual(at(SILENT_MS, { pluggedIn: null }).silent, false, 'unknown');
  assert.strictEqual(meterSilence([], { pluggedIn: true, since: 0, now: 1e9 }).silent, false, 'a car without the card is not silent');
  assert.strictEqual(meterSilence(list, { pluggedIn: true, since: 1000 + 5 * MIN, now: 1000 + 12 * MIN }).silent, false, 'counts from when the car was plugged in');
  assert.strictEqual(meterSilence(list, { pluggedIn: true, since: 1000 + 5 * MIN, now: 1000 + 16 * MIN }).silent, true);
});

test('#36: a plugged-in car that does not charge is not silent', () => {
  const list = [{ t: 0, kwh: 5, to: 1000 }];
  const base = { pluggedIn: true, since: 0, now: 1000 + 60 * MIN };
  assert.strictEqual(meterSilence(list, { ...base, charging: false }).silent, false, 'resting car');
  assert.strictEqual(meterSilence(list, { ...base, charging: true }).silent, true, 'charging car');
});

test('#14: with the setting on, one notification a day; off by default; the diagnostics say so', async (t) => {
  const { homey, car, tick, setNow, now } = await setup(t, { settings: { meter_alert: true } });
  car.lastPluggedIn = true;
  car.chargingCode = 'charging';
  await car.setChargerMeter(100);
  await tick();
  assert.strictEqual(homey.notifications.sent.length, 0, 'the value is fresh');
  setNow(now() + 11 * MIN);
  await tick();
  await tick();
  assert.strictEqual(homey.notifications.sent.length, 1, 'once');
  assert.match(homey.notifications.sent[0].excerpt, /My car: the charger's meter has given no value for 11 minutes/);
  assert.match((await car.getDiagnostics())['charger meter'], /SILENT for 11 min/);
  await car.setStoreValue('meterAlertDay', '2026-11-20'); // the last one was sent on an earlier day
  await tick();
  assert.strictEqual(homey.notifications.sent.length, 2, 'again on another day');
  await car.onUninit();
});

test('#36: a resting car (plugged in, not charging) gives no alarm, however long the flow is quiet', async (t) => {
  const { homey, car, tick, setNow, now } = await setup(t, { settings: { meter_alert: true } });
  car.lastPluggedIn = true;
  car.chargingCode = 'not_charging';
  await car.setChargerMeter(100);
  await tick();
  setNow(now() + 60 * MIN);
  await tick();
  await tick();
  assert.strictEqual(homey.notifications.sent.length, 0);
  assert.doesNotMatch((await car.getDiagnostics())['charger meter'], /SILENT/);
  await car.onUninit();
});

test('#14: no notification with the setting off, a car that is not plugged in, or a flow that gives a value again', async (t) => {
  const off = await setup(t);
  off.car.lastPluggedIn = true;
  off.car.chargingCode = 'charging';
  await off.car.setChargerMeter(100);
  await off.tick(); // the app sees the car plugged in
  off.setNow(off.now() + 30 * MIN);
  await off.tick();
  assert.strictEqual(off.homey.notifications.sent.length, 0, 'off by default');
  assert.match((await off.car.getDiagnostics())['charger meter'], /SILENT/, 'but the diagnostics still say it');
  await off.car.setChargerMeter(100);
  await off.tick();
  assert.doesNotMatch((await off.car.getDiagnostics())['charger meter'], /SILENT/, 'a value again clears it');
  await off.car.onUninit();
  const un = await setup(t, { settings: { meter_alert: true } });
  un.car.lastPluggedIn = false;
  await un.car.setChargerMeter(100);
  un.setNow(un.now() + 30 * MIN);
  await un.tick();
  assert.strictEqual(un.homey.notifications.sent.length, 0);
  await un.car.onUninit();
});
