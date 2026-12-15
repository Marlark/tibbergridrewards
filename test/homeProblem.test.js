'use strict';

// #33: when the home cannot log in to Tibber, its cars and batteries say that they are not read.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');
const { TibberAuthError, TibberApiChangedError } = require('../lib/TibberAppClient');
const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');

const HOME_ID = '11111111-2222-3333-4444-555555555555';
const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const status = (typename = 'GridRewardAvailable', flexDevices = []) => ({
  __typename: 'GridReward',
  homeId: HOME_ID,
  state: { __typename: typename },
  rewardCurrency: 'SEK',
  rewardCurrentMonth: 10,
  rewardAllTime: 900,
  flexDevices,
});

const carStatus = () => ({
  __typename: 'GridRewardVehicle', kind: 'vehicle', vehicleId: 'v1', shortName: 'Car', isPluggedIn: true, isSmartChargingEnabled: true, state: { __typename: 'GridRewardAvailable' },
});

async function setup(t, { withCar = true } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse('2026-12-14T12:00:00Z') });
  subs.length = 0;
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: HOME_ID }, store: { email: 'a@b.c', password: 'pw' }, settings: {} });
  home.getName = () => 'Home';
  const devices = [];
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => devices };
  await home.onInit();
  let car = null;
  if (withCar) {
    car = new FlexDevice({ homey, data: { id: 'v1', homeId: HOME_ID, kind: 'vehicle' }, settings: {} });
    car.getName = () => 'My car';
    car.getSetting = () => undefined;
    devices.push(car);
    await car.onInit();
  }
  const sub = subs[0];
  const send = async (data) => { sub.emit('data', data); await home._queue; };
  return {
    homey, home, car, sub, send,
  };
}

const settle = () => new Promise((r) => setImmediate(r));

test('#33: a login problem at the home puts a warning on the car, which stays available for its flows, once', async (t) => {
  const { home, car, sub } = await setup(t);
  sub.emit('error', new TibberAuthError('login failed'));
  assert.strictEqual(home.problem, 'auth');
  await settle();
  assert.strictEqual(car.getAvailable(), true, 'the flow card for the charger meter must go on working');
  assert.match(car.warning, /login of the home device failed/);
  const calls = [];
  const set = car.setWarning.bind(car);
  car.setWarning = (m) => { calls.push(m); return set(m); };
  sub.emit('error', new TibberAuthError('login failed')); // the hourly retry
  await settle();
  assert.deepStrictEqual(calls, [], 'the same problem is not written again');
});

test('#33: a changed API has its own warning, and a reading home takes it away', async (t) => {
  const { home, car, sub, send } = await setup(t);
  sub.emit('error', new TibberApiChangedError('field missing'));
  await settle();
  assert.strictEqual(home.problem, 'api');
  assert.match(car.warning, /changed its API/);
  await send(status('GridRewardAvailable', [carStatus()])); // data from Tibber clears the home's problem
  await settle();
  assert.strictEqual(home.problem, null);
  assert.strictEqual(car.warning, null);
});

test('#33: the home warning wins over a smaller warning of the car, and the smaller one comes back after it', async (t) => {
  const { home, car, sub } = await setup(t);
  car.vehicleRejected = true;
  await car._updateCarWarning();
  assert.match(car.warning, /does not give the app this car/);
  sub.emit('error', new TibberAuthError('login failed'));
  await settle();
  assert.match(car.warning, /login of the home device failed/);
  home._clearProblem();
  await settle();
  assert.match(car.warning, /does not give the app this car/);
});

test('#33: a battery gets the same warning, and loses it when the home reads again', async (t) => {
  const { home, homey, sub } = await setup(t, { withCar: false });
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: HOME_ID, kind: 'battery' }, settings: {} });
  battery.getName = () => 'My battery';
  battery.getSetting = () => undefined;
  homey.drivers.registry['flex-device'] = { getDevices: () => [battery] };
  t.after(() => battery.onUninit());
  await battery.onInit();
  sub.emit('error', new TibberAuthError('login failed'));
  await settle();
  assert.match(battery.warning, /login of the home device failed/);
  assert.strictEqual(battery.getAvailable(), true);
  home._clearProblem();
  await settle();
  assert.strictEqual(battery.warning, null);
});

test('#33: a car that starts while the home has a problem says so at once', async (t) => {
  const { home, homey } = await setup(t, { withCar: false });
  home.problem = 'auth';
  const car = new FlexDevice({ homey, data: { id: 'v1', homeId: HOME_ID, kind: 'vehicle' }, settings: {} });
  car.getName = () => 'My car';
  car.getSetting = () => undefined;
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  await car.onInit();
  assert.match(car.warning, /login of the home device failed/);
});

test('#33: deleting the home tells its cars that nothing reads them, and a home added again starts clean', async (t) => {
  const { home, car, sub, send } = await setup(t);
  sub.emit('error', new TibberAuthError('login failed'));
  await settle();
  await home.onDeleted();
  await settle();
  assert.strictEqual(car.getAvailable(), false);
  assert.match(car.unavailableMessage, /Add a Grid Rewards home device first/);
  assert.strictEqual(car.warning, null);
  assert.strictEqual(car.homeProblem, null);
  await car.onFlexStatus({
    id: 'v1', kind: 'vehicle', gridState: 'available', reasonCodes: [], pluggedIn: true, smartEnabled: true,
  }); // a new home reads the car
  assert.strictEqual(car.getAvailable(), true);
  await car.onHomeProblem('auth'); // and its first login failure is shown
  assert.match(car.warning, /login of the home device failed/);
  assert.ok(send);
});
