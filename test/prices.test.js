'use strict';

// Spot price via a personal token (#87 step 1)

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const {
  TibberPublicClient, TibberTokenError, parsePrices, priceAt, rangeOf,
} = require('../lib/prices');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');

const p = (startsAt, energy, total = energy + 1) => ({
  startsAt, energy, total, currency: 'SEK',
});
const data = (homes) => ({ viewer: { homes } });
const home = (id, today, tomorrow = []) => ({ id, currentSubscription: { priceInfo: { today, tomorrow } } });

test('parsePrices: today and tomorrow, sorted, for the right home', () => {
  const d = data([
    home('h1', [p('2026-11-24T01:00:00+01:00', 0.5), p('2026-11-24T00:00:00+01:00', 0.4)], [p('2026-11-25T00:00:00+01:00', 0.9)]),
    home('h2', [p('2026-11-24T00:00:00+01:00', 9)]),
  ]);
  const r = parsePrices(d, 'h1');
  assert.strictEqual(r.currency, 'SEK');
  assert.deepStrictEqual(r.prices.map((x) => x.energy), [0.4, 0.5, 0.9]);
  assert.strictEqual(parsePrices(d, 'other'), null, 'several homes: only a matching id');
  assert.strictEqual(parsePrices(data([home('x', [p('2026-11-24T00:00:00+01:00', 1)])]), 'h1').prices.length, 1, 'one home: used');
});

test('priceAt: the price in force until the next one; rangeOf: lowest and highest of a day', () => {
  const prices = [p('2026-11-24T00:00:00Z', 0.4), p('2026-11-24T01:00:00Z', 0.9), p('2026-11-24T01:15:00Z', 0.2)];
  assert.strictEqual(priceAt(prices, Date.parse('2026-11-24T00:59:59Z')).energy, 0.4);
  assert.strictEqual(priceAt(prices, Date.parse('2026-11-24T01:10:00Z')).energy, 0.9, 'also quarter-hour prices');
  assert.strictEqual(priceAt(prices, Date.parse('2026-11-24T02:14:00Z')).energy, 0.2, 'the last lasts an hour');
  assert.strictEqual(priceAt(prices, Date.parse('2026-11-24T03:00:00Z')), null);
  assert.deepStrictEqual(rangeOf(prices, Date.parse('2026-11-24T00:00:00Z'), Date.parse('2026-11-25T00:00:00Z')), { min: 0.2, max: 0.9, count: 3 });
  assert.strictEqual(rangeOf(prices, 0, 1), null);
});

test('the client: Bearer token to api.tibber.com, a wrong token is a TibberTokenError', async () => {
  const calls = [];
  const ok = new TibberPublicClient({
    token: ' abc ',
    fetchFn: async (url, opts) => {
      calls.push({ url, auth: opts.headers.Authorization });
      return { ok: true, status: 200, json: async () => ({ data: data([home('h1', [p('2026-11-24T00:00:00Z', 0.4)])]) }) };
    },
  });
  assert.strictEqual((await ok.getPrices('h1')).prices.length, 1);
  assert.deepStrictEqual(calls, [{ url: 'https://api.tibber.com/v1-beta/gql', auth: 'Bearer abc' }]);
  const bad = new TibberPublicClient({ token: 'x', fetchFn: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(bad.getPrices('h1'), TibberTokenError);
});

// --- On the home device ---

async function setup(t, settings = {}) {
  const now = Date.parse('2026-11-24T10:30:00Z');
  t.mock.method(Date, 'now', () => now);
  subs.length = 0;
  const homey = makeHomey();
  const dev = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@example.com', password: 'pw' } });
  dev.getSetting = (k) => settings[k];
  homey.drivers.registry['grid-reward'] = { getDevices: () => [dev] };
  return { homey, dev };
}

test('without a token there is no spot price on the device', async (t) => {
  const { dev } = await setup(t);
  await dev.onInit();
  assert.strictEqual(dev.hasCapability('grid_reward_spot_price'), false);
  await dev.onUninit();
});

test('with a token: prices are fetched, the current one is shown, a wrong token is refused in the settings', async (t) => {
  let answer = { prices: [p('2026-11-24T10:00:00Z', 0.812), p('2026-11-24T11:00:00Z', 1.2)], currency: 'EUR' };
  t.mock.method(TibberPublicClient.prototype, 'getPrices', async function getPrices() {
    if (this.token === 'wrong') throw new TibberTokenError('Token not accepted (401)');
    return answer;
  });
  const { dev } = await setup(t, { tibber_token: 'good' });
  await dev.onInit();
  await dev._queue;
  assert.strictEqual(dev.hasCapability('grid_reward_spot_price'), true);
  assert.strictEqual(dev.getCapabilityValue('grid_reward_spot_price'), 0.812);
  assert.deepStrictEqual(dev.capabilityOptions.grid_reward_spot_price.units.sv, '€/kWh');
  assert.strictEqual(dev.getPrices().length, 2);
  assert.strictEqual(dev.getStoreValue('prices').length, 2, 'kept for a restart');

  await assert.rejects(
    dev.onSettings({ newSettings: { tibber_token: 'wrong' }, changedKeys: ['tibber_token'] }),
    /did not accept the token/,
  );
  answer = null; // a token without this home
  await assert.rejects(
    dev.onSettings({ newSettings: { tibber_token: 'other' }, changedKeys: ['tibber_token'] }),
    /no access to the home/,
  );

  await dev.onSettings({ newSettings: { tibber_token: '' }, changedKeys: ['tibber_token'] });
  assert.strictEqual(dev.hasCapability('grid_reward_spot_price'), false, 'removed when the token is cleared');
  await dev.onUninit();
});
