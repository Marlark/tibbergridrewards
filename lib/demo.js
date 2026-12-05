'use strict';

/**
 * Demo mode (#14): a home that plays made-up Grid Rewards updates instead of connecting to Tibber.
 * For people who want to see how the app works without a Grid Rewards home, and for Athom's reviewers.
 *
 * It is chosen when pairing: log in with the user name "demo" (any password). Nothing is sent to
 * Tibber, and nothing here is real: every figure is made up. A demo home has no token, no prices and
 * no connection to read the battery or the chargers from, so the values that need them stay empty.
 */

const EventEmitter = require('events');

const DEMO_EMAIL = 'demo';
const DEMO_HOME_ID = 'demo-home';
const STEP_MS = 30 * 1000; // one update every 30 seconds

/** True for the user name that asks for the demo. */
const isDemoLogin = (username) => String(username || '').trim().toLowerCase() === DEMO_EMAIL;

/** True for the account a demo home keeps in its store. */
const isDemoStore = (store) => Boolean(store) && store.email === DEMO_EMAIL;

/** The homes the pairing lists for the demo. */
const demoHomes = () => [{ id: DEMO_HOME_ID, title: 'Demo' }];

// One round of the script, one hour long: [grid state, reward added this step]. Shortage = the grid needs power.
// One update, then a session of six steps, then rest: a session an hour, not one every few minutes.
const ROUND = [
  ['available', 0],
  ['delivering', 0.35], ['delivering', 0.4], ['delivering', 0.45], ['delivering', 0.4], ['delivering', 0.3], ['delivering', 0.25],
  ...Array.from({ length: 113 }, () => ['available', 0]),
];

/** The step the clock is at: counted from the start of the month (UTC), so a restart goes on with the same round. */
function clockStep(now = Date.now(), stepMs = STEP_MS) {
  const d = new Date(now);
  return Math.max(0, Math.floor((now - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)) / stepMs));
}

/**
 * The made-up update number `n` (0, 1, 2, …): a home with a car that is plugged in and a battery,
 * and a session in every round. The month and the total only go up.
 */
function demoStatus(n, homeId = DEMO_HOME_ID) {
  const round = Math.floor(n / ROUND.length);
  const perRound = ROUND.reduce((sum, [, add]) => sum + add, 0);
  const upTo = ROUND.slice(0, (n % ROUND.length) + 1).reduce((sum, [, add]) => sum + add, 0);
  const [kind] = ROUND[n % ROUND.length];
  const delivering = kind === 'delivering';
  const state = delivering
    ? { __typename: 'GridRewardDelivering', reason: 'shortage' }
    : { __typename: 'GridRewardAvailable', kind: 'available' };
  const month = Math.round((120 + round * perRound + upTo) * 100) / 100;
  return {
    __typename: 'GridReward',
    homeId,
    state,
    rewardCurrency: 'SEK',
    rewardCurrentMonth: month,
    rewardAllTime: Math.round((1840 + round * perRound + upTo) * 100) / 100,
    flexDevices: [
      {
        __typename: 'GridRewardVehicle',
        kind: 'vehicle',
        vehicleId: 'demo-car',
        shortName: 'Demo car',
        make: 'Demo',
        isPluggedIn: true,
        isSmartChargingEnabled: true,
        state: { __typename: 'GridRewardAvailable', kind: 'available' },
      },
      {
        __typename: 'GridRewardBattery',
        kind: 'battery',
        batteryId: 'demo-battery',
        shortName: 'Demo battery',
        make: 'Demo',
        isSmartModeEnabled: true,
        state,
      },
    ],
  };
}

/**
 * Stands in for GridRewardSubscription: the same events (`connected`, `data`) and the same calls,
 * but the data is the script above, played in a loop.
 */
class DemoSubscription extends EventEmitter {
  constructor({ homey, homeId = DEMO_HOME_ID, stepMs = STEP_MS }) {
    super();
    this.homey = homey;
    this.homeId = homeId;
    this.stepMs = stepMs;
    this.connected = false;
    this._stopped = true;
    this._step = 0;
    this._timer = null;
  }

  addHome() {}

  removeHome() {}

  addVehicle() {}

  removeVehicle() {}

  /** Starts after the device has joined its handlers: the first update comes at once. */
  start() {
    if (!this._stopped) return;
    this._stopped = false;
    this.connected = true;
    this.emit('connected');
    this._send();
    this._timer = this.homey.setInterval(() => this._send(), this.stepMs);
  }

  _send() {
    // The clock decides, but never backwards: a step is never played twice.
    const n = Math.max(this._step, clockStep(Date.now(), this.stepMs));
    this.emit('data', demoStatus(n, this.homeId), this.homeId);
    this._step = n + 1;
  }

  stop() {
    this._stopped = true;
    this.connected = false;
    if (this._timer) this.homey.clearInterval(this._timer);
    this._timer = null;
  }
}

module.exports = {
  DEMO_EMAIL, DEMO_HOME_ID, STEP_MS, ROUND, clockStep, isDemoLogin, isDemoStore, demoHomes, demoStatus, DemoSubscription,
};
