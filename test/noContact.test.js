'use strict';

// The card "No contact with Tibber", the notification for a failed login, and what waits without contact.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const { withoutRepeat } = require('../lib/advice');
const { UnavailableWatch } = require('../lib/deviceUtils');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };
const GridRewardDevice = require('../drivers/grid-reward/device');

async function setup(t) {
  let now = Date.parse('2026-12-24T08:00:00Z');
  t.mock.method(Date, 'now', () => now);
  t.mock.timers.enable({ apis: ['Date'], now });
  const later = (minutes) => { now += minutes * 60000; t.mock.timers.setTime(now); };
  const homey = makeHomey();
  const notes = [];
  homey.notifications = { createNotification: async (n) => { notes.push(n.excerpt); } };
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  await home.onInit();
  t.after(async () => { await home.onUninit(); });
  const data = () => home._onStatus({ state: { __typename: 'GridRewardAvailable' } });
  const cards = (id) => homey.triggered.filter((x) => x.id === id);
  return {
    home, later, data, cards, notes,
  };
}

test('no contact is counted from when it is lost, and starts over after it is back', async (t) => {
  const { home, later, data, cards } = await setup(t);
  await data();
  await home._checkContact();
  home.conn.state = 'reconnecting';
  await home._checkContact();
  later(90);
  await home._checkContact();
  assert.strictEqual(cards('no_contact_for').length, 1);
  assert.deepStrictEqual(cards('no_contact_for')[0].tokens, { hours: 1.5, home: 'Device h1' });
  home.conn.state = 'connected';
  await home._checkContact();
  assert.strictEqual(home.getStoreValue('noContactSince'), null);
  later(90);
  await home._checkContact();
  assert.strictEqual(cards('no_contact_for').length, 1);
});

test('a failed login is told once', async (t) => {
  const { home, notes } = await setup(t);
  home._setProblem('auth');
  home._setProblem('auth');
  assert.strictEqual(notes.length, 1);
});

test('with one car or battery the home row is left out', () => {
  const home = { key: 'home' };
  assert.deepStrictEqual(withoutRepeat([home, { key: 'b1' }]), [{ key: 'b1' }]);
  assert.strictEqual(withoutRepeat([home, { key: 'b1' }, { key: 'c1' }]).length, 3);
});

test('a removed battery is named as its sessions were saved, never by its id', async (t) => {
  const { home } = await setup(t);
  home.store._set('history', [{ calc: { parts: [{ id: 'b9', name: 'Old battery' }] } }]);
  assert.strictEqual(home.flexName('b9'), 'Old battery');
  assert.notStrictEqual(home.flexName('gone'), 'gone');
});

test('the card runs also when the login has failed and the device is unavailable', async (t) => {
  const { home, later, cards } = await setup(t);
  home._setProblem('auth');
  await home._checkContact();
  later(30);
  await home._checkContact();
  assert.strictEqual(cards('no_contact_for').length, 1);
});

test('two homes of one account give one notification', async (t) => {
  const { home, notes } = await setup(t);
  const other = new GridRewardDevice({ homey: home.homey, data: { id: 'h2' }, store: { email: 'a@example.com', password: 'pw' } });
  await other.onInit();
  t.after(async () => { await other.onUninit(); });
  home._setProblem('auth');
  other._setProblem('auth');
  assert.strictEqual(notes.length, 1);
});

test('a restart during a break does not use up the hours of "unavailable for"', async (t) => {
  const { later } = await setup(t);
  const store = {};
  const fired = [];
  const device = {
    getStoreValue: (k) => store[k],
    setStoreValue: async (k, v) => { store[k] = v; },
    homey: { flow: { getDeviceTriggerCard: () => ({ trigger: async (d, tokens, state) => { fired.push(state); } }) } },
  };
  const reason = { text: '', code: '' };
  const first = new UnavailableWatch(device, 'unavailable_for');
  await first.check('unavailable', reason);
  later(60);
  await first.check('unavailable', reason);
  await first.pause();
  later(180);
  const again = new UnavailableWatch(device, 'unavailable_for');
  later(5);
  await again.check('unavailable', reason);
  assert.deepStrictEqual(fired[fired.length - 1], { fromMin: 60, toMin: 245 });
});

test('a session first seen without contact is still counted from its start', async (t) => {
  const { home, later, cards } = await setup(t);
  home.tracker.session = { startedAt: Date.now() };
  await home._checkSessionRunning();
  later(10);
  await home._checkSessionRunning();
  assert.strictEqual(cards('session_running').length, 0);
  home.liveData = true;
  await home._checkSessionRunning();
  assert.deepStrictEqual(cards('session_running').map((c) => c.state), [{ fromMin: 0, toMin: 10 }]);
});
