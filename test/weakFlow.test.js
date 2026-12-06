'use strict';

// The highest wear that still pays (#7) and the card for a weak session (#8). All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };

const GridRewardDevice = require('../drivers/grid-reward/device');
const { recalc, maxWearOf } = require('../lib/recalc');
const { weakCard } = require('../lib/explain');

const part = (over = {}) => ({
  id: 'b1', kind: 'battery', reward: 10, priceCost: 2, wearCost: 4, demandCost: 0, lossCost: 0, discharged: 8, chargeKw: 0, wear: 0.5, ...over,
});
const session = (parts) => ({
  reward: parts.reduce((s, p) => s + p.reward, 0),
  net: parts.reduce((s, p) => s + p.reward - p.priceCost - p.wearCost - p.demandCost - p.lossCost, 0),
  calc: {
    priceCost: parts.reduce((s, p) => s + p.priceCost, 0), wearCost: 0, discharged: parts.reduce((s, p) => s + p.discharged, 0), chargeKw: 0, parts,
  },
});

// --- #7 ---

test('#7: the highest wear is the net with no wear divided by the kWh discharged', () => {
  // Reward 10 − price 2 = 8 with no wear, over 8 kWh: 1 per kWh. At that wear the net is exactly 0.
  const r = recalc([session([part()])], { wears: { b1: 0.5 } });
  assert.strictEqual(r.noWear, 8);
  assert.strictEqual(r.maxWear, 1);
  assert.strictEqual(recalc([session([part()])], { wears: { b1: 1 } }).net, 0);
});

test('#7: the answer does not depend on the wear that is tried', () => {
  const list = [session([part()])];
  assert.strictEqual(recalc(list, { wears: { b1: 0.1 } }).maxWear, recalc(list, { wears: { b1: 3 } }).maxWear);
});

test('#7: a car\'s net counts, but only a battery\'s kWh carry the wear', () => {
  const car = part({
    id: 'c1', kind: 'car', reward: 2, priceCost: 0, wearCost: 0, discharged: 0, wear: 0,
  });
  const r = recalc([session([part(), car])], { wears: { b1: 0.5 } });
  assert.strictEqual(r.noWear, 10);
  assert.strictEqual(r.maxWear, 1.25);
});

test('#7: a session from before the parts uses its own discharged kWh', () => {
  const old = { reward: 10, net: 4, calc: { priceCost: 2, wearCost: 4, discharged: 8, chargeKw: 0 } };
  assert.strictEqual(recalc([old], { wear: 0.5 }).maxWear, 1);
});

test('#7: no value when even no wear does not pay, with no discharge, or with nothing to count', () => {
  assert.strictEqual(recalc([session([part({ reward: 1 })])], { wears: { b1: 0.5 } }).maxWear, null);
  assert.strictEqual(recalc([], {}).maxWear, null);
  assert.strictEqual(maxWearOf(5, 0), null);
  assert.strictEqual(maxWearOf(0.001, 10), null, 'under 0.01 is no value');
});

test('#7: rounded down, so that "under" is true at the figure shown', () => {
  assert.strictEqual(maxWearOf(10, 3), 3.33);
});

// --- #8 ---

const weakSession = (over = {}) => ({
  reward: 10, net: -2, minutes: 40, calc: { priceCost: 2, wearCost: 9, demandCost: 0, lossCost: 1 }, ...over,
});

test('#8: a session that went well gives no card, a weak one gives the main reason', () => {
  assert.strictEqual(weakCard({ reward: 10, net: 8, minutes: 40, calc: { priceCost: 2 } }), null);
  assert.deepStrictEqual(weakCard(weakSession()), { code: 'wear', pct: 75, negative: true });
  assert.deepStrictEqual(weakCard(weakSession({ net: 2, calc: { priceCost: 2, wearCost: 5, demandCost: 0, lossCost: 1 } })),
    { code: 'wear', pct: 63, negative: false }, 'weak: kept 20 % of the reward');
});

test('#8: no card for a session with no net, or without saved parts of the cost it still says "unknown"', () => {
  assert.strictEqual(weakCard({ reward: 3, minutes: 60, netMissing: 'prices' }), null);
  assert.deepStrictEqual(weakCard({ reward: 10, net: -1, minutes: 40 }), { code: 'unknown', pct: 0, negative: true });
});

const make = async (t) => {
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, store: { email: 'a@b.se', password: 'pw' }, settings: {} });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  await home.onInit();
  t.after(async () => { await home.onUninit(); });
  return { homey, home };
};
const settle = async () => { await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); };
const ev = { startedAt: Date.parse('2026-12-05T10:00:00Z'), endedAt: Date.parse('2026-12-05T10:40:00Z'), reward: 10 };

test('#8: the device fires the card with the tokens and with whether the net was negative', async (t) => {
  const { homey, home } = await make(t);
  home._fireSessionWeak(ev, { net: -2, calc: weakSession().calc });
  await settle();
  const fired = homey.triggered.filter((x) => x.id === 'session_weak');
  assert.strictEqual(fired.length, 1);
  assert.strictEqual(fired[0].tokens.net, -2);
  assert.strictEqual(fired[0].tokens.reward, 10);
  assert.strictEqual(fired[0].tokens.minutes, 40);
  assert.strictEqual(fired[0].tokens.percent, 75);
  assert.strictEqual(typeof fired[0].tokens.reason, 'string');
  assert.deepStrictEqual(fired[0].state, { negative: true });
});

test('#8: a good session fires nothing', async (t) => {
  const { homey, home } = await make(t);
  home._fireSessionWeak(ev, { net: 8, calc: { priceCost: 2, wearCost: 0, demandCost: 0, lossCost: 0 } });
  await settle();
  assert.strictEqual(homey.triggered.filter((x) => x.id === 'session_weak').length, 0);
});

test('#7: a figure that is exact is not lost to rounding (2.9 over 10 kWh is 0.29)', () => {
  assert.strictEqual(maxWearOf(2.9, 10), 0.29);
});

test('#7: demand charges tried in the fields move the answer', () => {
  const p = part({ chargeKw: 2, demandCharge: 0 });
  const s = session([p]);
  const base = recalc([s], { wears: { b1: 0.5 } }).maxWear;
  const more = recalc([s], { wears: { b1: 0.5 }, demands: { b1: 1 } }).maxWear;
  assert.ok(more < base, `${more} should be below ${base}`);
});

test('#8: the card runs for every weak session, or only the negative ones, and a flow saved without the choice runs', async (t) => {
  const homey = makeHomey();
  const Driver = require('../drivers/grid-reward/driver');
  const driver = new Driver({ homey });
  await driver.onInit();
  const run = homey.triggerListeners.session_weak;
  assert.strictEqual(await run({ which: 'weak' }, { negative: false }), true);
  assert.strictEqual(await run({ which: 'negative' }, { negative: false }), false);
  assert.strictEqual(await run({ which: 'negative' }, { negative: true }), true);
  assert.strictEqual(await run({}, { negative: false }), true, 'no choice saved: runs');
  t.diagnostic('ok');
});
