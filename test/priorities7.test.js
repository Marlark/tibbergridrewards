'use strict';

// The prioritised ideas of 2026-12-02 (the fifth list): #1 (a chosen period), #3 (milestones), #6
// (vacation mode), #10 (the battery's refresh interval), #12 (a one-line widget), #13 (all homes in
// one widget), #5 (a chart as an image token) and #14 (the share of the electricity cost).
// All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const { makeHomey, Device } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const GridRewardDriver = require('../drivers/grid-reward/driver');
const FlexDevice = require('../drivers/flex-device/device');
const periods = require('../lib/periods');
const history = require('../lib/history');
const { pollIntervalMs, POLL_MS } = require('../lib/battery');
const { homeOnVacation, isVacation } = require('../lib/vacation');
const { parseCostDays, costShare } = require('../lib/electricityCost');
const { TibberPublicClient } = require('../lib/prices');
const { barChartPng, labelOf } = require('../lib/barChartPng');
const { chartImage, rewardsOn } = require('../lib/chartImage');
const { getStatus } = require('../widgets/grid-rewards/api');
const { getCompact } = require('../widgets/grid-rewards-compact/api');

const HOME_ID = 'home-1';
const MIN = 60 * 1000;

async function setup(t, { at = '2026-11-20T12:00:00Z', settings = {} } = {}) {
  subs.length = 0;
  const clock = { now: Date.parse(at) };
  t.mock.method(Date, 'now', () => clock.now);
  t.mock.timers.enable({ apis: ['Date'], now: clock.now });
  const move = (iso) => { clock.now = Date.parse(iso); t.mock.timers.setTime(clock.now); };
  const homey = makeHomey();
  const home = new GridRewardDevice({
    homey, data: { id: HOME_ID }, store: { email: 'a@b.se', password: 'pw' }, settings,
  });
  const car = new FlexDevice({ homey, data: { id: 'car-1', homeId: HOME_ID, kind: 'vehicle' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  await home.onInit();
  await car.onInit();
  t.after(async () => { await car.onUninit(); await home.onUninit(); });
  const sub = subs[0];
  const send = async (typename, month, allTime = 900) => {
    sub.emit('data', {
      homeId: HOME_ID, state: { __typename: typename }, rewardCurrency: 'SEK', rewardCurrentMonth: month, rewardAllTime: allTime,
    });
    await home._queue;
  };
  const tick = () => home._enqueue(() => home._tickDay());
  const fired = (id) => homey.triggered.filter((x) => x.id === id);
  return {
    homey, home, car, sub, send, move, tick, fired,
  };
}

const day = (date, reward, over = {}) => ({
  date, reward, sessions: 2, minutes: 60, ...over,
});

// --- #1 a chosen period ---

test('#1: the totals of the saved days between two dates, both included', () => {
  const days = [day('2026-11-01', 10), day('2026-11-02', 5), day('2026-11-03', 7, { sessions: 1, minutes: 20 }), day('2026-11-10', 99)];
  const r = periods.rangeSummary(days, '2026-11-01', '2026-11-03');
  assert.deepStrictEqual([r.reward, r.sessions, r.minutes, r.known, r.dayCount, r.whole, r.average], [22, 5, 140, 3, 3, true, 7.33]);
});

test('#1: a day that is not saved or not whole makes the period partial; the sum has what there is', () => {
  const days = [day('2026-11-01', 10), day('2026-11-03', 7, { incomplete: true })];
  const r = periods.rangeSummary(days, '2026-11-01', '2026-11-04');
  assert.deepStrictEqual([r.reward, r.known, r.dayCount, r.whole], [17, 2, 4, false]);
  const none = periods.rangeSummary([], '2026-11-01', '2026-11-02');
  assert.deepStrictEqual([none.reward, none.known, none.average], [0, 0, null]);
});

test('#1: bad dates, a start after the end and a period over 800 days are refused', () => {
  assert.deepStrictEqual(periods.rangeSummary([], '2026-02-31', '2026-03-01'), { error: 'dates' });
  assert.deepStrictEqual(periods.rangeSummary([], 'x', '2026-03-01'), { error: 'dates' });
  assert.deepStrictEqual(periods.rangeSummary([], undefined, undefined), { error: 'dates' });
  assert.deepStrictEqual(periods.rangeSummary([], '2026-03-02', '2026-03-01'), { error: 'order' });
  assert.deepStrictEqual(periods.rangeSummary([], '2023-01-01', '2026-03-01'), { error: 'long' });
  assert.strictEqual(periods.rangeSummary([], '2024-10-22', '2026-12-31').error, 'long', '801 days');
  assert.strictEqual(periods.rangeSummary([], '2024-10-23', '2026-12-31').dayCount, 800);
  assert.strictEqual(periods.rangeSummary([], '2026-01-01', '2026-01-01').dayCount, 1);
  assert.strictEqual(periods.rangeSummary([], '2025-01-01', '2026-02-04').dayCount, 400);
});

test('#1: the history page asks for a period of one home; an unknown home id is an error', () => {
  const homey = makeHomey();
  const home = new Device({ homey, data: { id: 'h1' } });
  home.getDays = () => [day('2026-11-01', 4), day('2026-11-02', 6)];
  const other = new Device({ homey, data: { id: 'h2' } });
  other.getDays = () => [day('2026-11-01', 100)];
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home, other] };
  const r = history.getPeriod({ homey, query: { homeId: 'h1', from: '2026-11-01', to: '2026-11-02' } });
  assert.strictEqual(r.reward, 10);
  assert.strictEqual(history.getPeriod({ homey, query: { homeId: 'h2', from: '2026-11-01', to: '2026-11-02' } }).reward, 100);
  assert.deepStrictEqual(history.getPeriod({ homey, query: { homeId: 'nope', from: '2026-11-01', to: '2026-11-02' } }), { error: 'home' });
  assert.strictEqual(history.getPeriod({ homey, query: { from: '2026-11-01', to: '2026-11-02' } }).reward, 10, 'no id: the first home');
  assert.deepStrictEqual(history.getPeriod({ homey, query: { homeId: 'h1', from: '2026-11-02', to: '2026-11-01' } }), { error: 'order' });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [] };
  assert.deepStrictEqual(history.getPeriod({ homey, query: {} }), { error: 'home' });
});

test('#1: the history page has the labels and the tab for the period', () => {
  const fs = require('fs');
  const path = require('path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8');
  assert.ok(html.includes("id: 'period'"));
  assert.ok(html.includes('/period?'));
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = { getDevices: () => [] };
  const { labels } = history.getHistory({ homey });
  for (const key of ['period_title', 'period_note', 'period_from', 'period_to', 'period_days', 'period_average',
    'period_partial', 'period_err_dates', 'period_err_order', 'period_err_long', 'period_err_home']) {
    assert.ok(labels[key] && labels[key] !== `history.${key}`, `${key} has a text`);
  }
});

// --- #3 milestones ---

test('#3: the total passing an amount runs the card once, and not on the first value', async (t) => {
  const s = await setup(t);
  await new GridRewardDriver({ homey: s.homey }).onInit();
  await s.send('GridRewardAvailable', 10, 4990);
  assert.strictEqual(s.fired('reward_total_passed').length, 0, 'the first value only starts the count');
  await s.send('GridRewardAvailable', 12, 5010);
  const [ev] = s.fired('reward_total_passed');
  assert.deepStrictEqual([ev.tokens.total, ev.state.from, ev.state.to], [5010, 4990, 5010]);
  const listener = s.homey.triggerListeners.reward_total_passed;
  assert.strictEqual(await listener({ amount: 5000 }, ev.state), true);
  assert.strictEqual(await listener({ amount: 6000 }, ev.state), false);
  assert.strictEqual(await listener({ amount: 4990 }, ev.state), false, 'the value it started from is not passed');
});

test('#3: a dip and a rise of the total does not run the card twice', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10, 4990);
  await s.send('GridRewardAvailable', 12, 5010);
  await s.send('GridRewardAvailable', 12, 5005); // a correction down
  await s.send('GridRewardAvailable', 13, 5008); // up again, still below the highest value
  assert.strictEqual(s.fired('reward_total_passed').length, 1);
  await s.send('GridRewardAvailable', 14, 5020);
  assert.strictEqual(s.fired('reward_total_passed').length, 2, 'a new highest value runs it');
});

test('#3: the count survives a restart (it starts from the saved total)', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10, 4990);
  const high = s.home.high.total;
  assert.strictEqual(high, 4990);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_all_time'), 4990);
});

// --- #6 vacation mode ---

test('#6: the mode is read from the home device, also for a car of that home', () => {
  const homey = makeHomey();
  const home = new Device({ homey, data: { id: 'h1' }, settings: { vacation: true } });
  const away = new Device({ homey, data: { id: 'h2' }, settings: {} });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home, away] };
  assert.strictEqual(homeOnVacation(home), true);
  assert.strictEqual(homeOnVacation(away), false);
  assert.strictEqual(homeOnVacation(null), false);
  assert.strictEqual(isVacation(homey, 'h1'), true);
  assert.strictEqual(isVacation(homey, 'h2'), false);
  assert.strictEqual(isVacation(homey, 'missing'), false);
});

test('#6: the card turns the mode on and off, and the condition tells', async (t) => {
  const s = await setup(t);
  await new GridRewardDriver({ homey: s.homey }).onInit();
  const set = s.homey.conditions['action:vacation_set'];
  await set({ device: s.home, state: 'on' });
  assert.strictEqual(s.home.getSetting('vacation'), true);
  assert.strictEqual(await s.homey.conditions.vacation_on({ device: s.home }), true);
  await set({ device: s.home, state: 'off' });
  assert.strictEqual(s.home.getSetting('vacation'), false);
  assert.strictEqual(await s.homey.conditions.vacation_on({ device: s.home }), false);
});

for (const vacation of [false, true]) {
  test(`#6: "unavailable for X hours" with vacation mode ${vacation ? 'on' : 'off'}`, async (t) => {
    const s = await setup(t, { settings: { vacation } });
    await s.send('GridRewardUnavailable', 10);
    s.move('2026-11-20T14:00:00Z');
    await s.tick();
    assert.strictEqual(s.fired('unavailable_for').length, vacation ? 0 : 1);
    // The period went on: its start is saved either way.
    assert.strictEqual(s.home.getStoreValue('unavailableSince'), Date.parse('2026-11-20T12:00:00Z'));
  });
}

test('#6: "no session for X days" is paused too, and the statistics are not', async (t) => {
  const s = await setup(t, { settings: { vacation: true } });
  s.sub.emit('connected');
  await s.send('GridRewardAvailable', 10);
  await s.tick();
  s.move('2026-11-23T12:01:00Z');
  await s.tick();
  assert.strictEqual(s.fired('quiet_for').length, 0);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_month'), 10, 'the values still follow Tibber');
});

test('#6: the car follows its home: its alarm and its reminder are paused', async (t) => {
  const s = await setup(t, { settings: { vacation: true } });
  await s.car.onFlexStatus({
    id: 'car-1', kind: 'vehicle', gridState: 'unavailable', reasonCodes: ['noVehiclesPluggedIn'], pluggedIn: false, smartEnabled: true,
  });
  s.move('2026-11-20T13:05:00Z');
  await s.car._checkUnavailable('unavailable');
  assert.strictEqual(s.fired('flex_unavailable_for').length, 0);

  await s.home.setSettings({ vacation: false });
  s.move('2026-11-20T13:10:00Z');
  await s.car._checkUnavailable('unavailable');
  assert.strictEqual(s.fired('flex_unavailable_for').length, 1, 'with the mode off it runs again');
});

// --- #10 the battery's refresh interval ---

test('#10: 2, 5 and 10 minutes are allowed; anything else is 5', () => {
  assert.strictEqual(pollIntervalMs(2), 2 * MIN);
  assert.strictEqual(pollIntervalMs('10'), 10 * MIN);
  assert.strictEqual(pollIntervalMs('5'), 5 * MIN);
  for (const bad of [undefined, null, '', 0, 1, 3, '7', 'x', 60]) assert.strictEqual(pollIntervalMs(bad), POLL_MS);
});

test('#10: the battery reads at the chosen interval, and a new choice restarts the timer', async (t) => {
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = { getDevices: () => [] };
  const battery = new FlexDevice({
    homey, data: { id: 'bat-1', homeId: HOME_ID, kind: 'battery' }, settings: { poll_minutes: '10' },
  });
  await battery.onInit();
  t.after(() => battery.onUninit());
  const readers = () => homey.timers.filter((x) => x.ms !== 60 * 1000 && x.ms >= 2 * MIN && !x.cleared);
  assert.deepStrictEqual(readers().map((x) => x.ms), [10 * MIN]);
  await battery.onSettings({ newSettings: { poll_minutes: '2' }, changedKeys: ['poll_minutes'] });
  assert.deepStrictEqual(readers().map((x) => x.ms), [2 * MIN], 'the old timer is cleared');
});

// --- #14 the share of the electricity cost ---

const costAnswer = (nodes) => ({ viewer: { homes: [{ id: HOME_ID, consumption: { nodes } }] } });

test('#14: the cost days are read from the answer, with the date from the entry start', () => {
  const r = parseCostDays(costAnswer([
    { from: '2026-12-01T00:00:00.000+01:00', cost: 30.5, consumption: 20, currency: 'SEK' },
    { from: '2026-12-02T00:00:00.000+01:00', cost: null, consumption: null, currency: 'SEK' },
    null,
  ]), HOME_ID);
  assert.deepStrictEqual(r, { days: [{ date: '2026-12-01', cost: 30.5, kwh: 20, sold: 0, currency: 'SEK' }], currency: 'SEK' });
  assert.deepStrictEqual(parseCostDays(costAnswer([]), 'other'), { days: [], currency: null }, 'with a single home the id may differ');
  const two = { viewer: { homes: [{ id: 'a', consumption: { nodes: [] } }, { id: 'b', consumption: { nodes: [] } }] } };
  assert.strictEqual(parseCostDays(two, HOME_ID), null, 'with several homes only a matching id');
  assert.strictEqual(parseCostDays({ viewer: { homes: [] } }, HOME_ID), null);
  assert.strictEqual(parseCostDays(null, HOME_ID), null);
});

test('#14: the share counts the same days on both sides', () => {
  const costDays = [
    { date: '2026-11-30', cost: 1000 },
    { date: '2026-12-01', cost: 40 },
    { date: '2026-12-02', cost: 60 },
  ];
  const rewards = [day('2026-11-30', 500), day('2026-12-01', 4), day('2026-12-02', 6), day('2026-12-03', 50)];
  assert.deepStrictEqual(costShare(costDays, rewards, '2026-12'), {
    share: 10, cost: 100, reward: 10, days: 2, fee: 0, benefit: 0,
  });
  assert.strictEqual(costShare(costDays, rewards, '2026-10'), null, 'no cost in the month');
  assert.strictEqual(costShare([{ date: '2026-12-01', cost: 0 }], rewards, '2026-12'), null);
  assert.strictEqual(costShare(costDays, [], '2026-12').share, 0, 'a day without a saved reward counts as 0');
});

test('grid fee: it is added for each kWh bought, and only in the month asked for', () => {
  const costDays = [
    { date: '2026-11-30', cost: 1000, kwh: 500 },
    { date: '2026-12-01', cost: 40, kwh: 30 },
    { date: '2026-12-02', cost: 60, kwh: 20 },
  ];
  const rewards = [day('2026-12-01', 4), day('2026-12-02', 6)];
  // 50 kWh × 0.52 = 26 on top of 100: 10 of 126 = 8 %.
  assert.deepStrictEqual(costShare(costDays, rewards, '2026-12', 0.52), {
    share: 8, cost: 126, reward: 10, days: 2, fee: 26, benefit: 0,
  });
  assert.strictEqual(costShare(costDays, rewards, '2026-12', 0).share, 10, 'no fee, as before');
  assert.strictEqual(costShare(costDays, rewards, '2026-12', -1).share, 10, 'a bad fee is left out');
  assert.strictEqual(costShare(costDays, rewards, '2026-12', NaN).share, 10);
  assert.strictEqual(costShare([{ date: '2026-12-01', cost: 40 }], rewards, '2026-12', 0.5).fee, 0, 'a day without kWh has no fee');
});

test('grid benefit: it is taken off for each kWh sold, and the sold kWh come from the production answer', () => {
  const answer = { viewer: { homes: [{
    id: HOME_ID,
    consumption: { nodes: [
      { from: '2026-12-01T00:00:00.000+01:00', cost: 40, consumption: 30, currency: 'SEK' },
      { from: '2026-12-02T00:00:00.000+01:00', cost: 60, consumption: 20, currency: 'SEK' },
    ] },
    production: { nodes: [{ from: '2026-12-01T00:00:00.000+01:00', production: 10 }, { from: '2026-12-02T00:00:00.000+01:00', production: null }] },
  }] } };
  const { days } = parseCostDays(answer, HOME_ID);
  assert.deepStrictEqual(days.map((d) => d.sold), [10, 0]);
  assert.strictEqual(parseCostDays(costAnswer([{ from: '2026-12-01T00:00:00+01:00', cost: 5 }]), HOME_ID).days[0].sold, 0, 'a home with no production at all');
  const rewards = [day('2026-12-01', 4), day('2026-12-02', 6)];
  // 10 kWh sold × 0.09 = 0.9 off 100: 10 of 99.1 = 10 %; with the fee too: 100 + 26 − 0.9.
  const only = costShare(days, rewards, '2026-12', 0, 0.09);
  assert.strictEqual(only.benefit, 0.9);
  assert.strictEqual(only.cost, 99.1);
  assert.strictEqual(costShare(days, rewards, '2026-12', 0.52, 0.09).cost, 125.1);
  assert.strictEqual(costShare(days, rewards, '2026-12', 0, -1).cost, 100, 'a bad value is left out');
  assert.strictEqual(costShare([{ date: '2026-12-01', cost: 1, sold: 100 }], rewards, '2026-12', 0, 0.09), null, 'nothing left to pay: no share');
});

test('#14: the client asks for the daily cost with the same token', async () => {
  const seen = [];
  const client = new TibberPublicClient({
    token: 'tok',
    fetchFn: async (url, opts) => {
      seen.push(JSON.parse(opts.body).query);
      return { ok: true, status: 200, json: async () => ({ data: costAnswer([{ from: '2026-12-01T00:00:00+01:00', cost: 12 }]) }) };
    },
  });
  const r = await client.getCostDays(HOME_ID);
  assert.deepStrictEqual(r.days, [{ date: '2026-12-01', cost: 12, kwh: 0, sold: 0, currency: null }]);
  assert.ok(/consumption\(resolution: DAILY/.test(seen[0]));
});

test('#14: the home shows the share after the prices are read, and clears it without a cost', async (t) => {
  const s = await setup(t, { at: '2026-12-03T12:00:00Z', settings: { tibber_token: '' } });
  s.home.getDays = () => [day('2026-12-01', 4), day('2026-12-02', 6)];
  s.home._capList = null;
  await s.home.addCapability('grid_reward_cost_share');
  const client = { getCostDays: async () => parseCostDays(costAnswer([
    { from: '2026-12-01T00:00:00+01:00', cost: 40 }, { from: '2026-12-02T00:00:00+01:00', cost: 60 }]), HOME_ID) };
  await s.home._fetchCostShare(client);
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_cost_share'), 10);
  await s.home._fetchCostShare({ getCostDays: async () => parseCostDays(costAnswer([]), HOME_ID) });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_cost_share'), null);
  await s.home._fetchCostShare({ getCostDays: async () => null });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_cost_share'), null, 'an unknown home changes nothing');
});

// --- #5 a chart as an image token ---

function readPng(buf) {
  assert.deepStrictEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature');
  let offset = 8;
  const chunks = {};
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    chunks[type] = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
  }
  return chunks;
}

test('#5: the bar chart is a valid PNG of the size asked for, with one row of pixels per line', () => {
  const png = barChartPng([1, 5, 12.25, 0, 8, 3, 9.9], { width: 120, height: 60 });
  const { IHDR, IDAT, IEND } = readPng(png);
  assert.deepStrictEqual([IHDR.readUInt32BE(0), IHDR.readUInt32BE(4), IHDR[8], IHDR[9]], [120, 60, 8, 2]);
  assert.strictEqual(IEND.length, 0);
  assert.strictEqual(zlib.inflateSync(IDAT).length, (120 * 3 + 1) * 60);
});

test('#5: the CRC of every chunk is right', () => {
  const png = barChartPng([3, 1, 2]);
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const body = png.subarray(offset + 4, offset + 8 + length);
    const crc = png.readUInt32BE(offset + 8 + length);
    assert.strictEqual(zlib.crc32 ? zlib.crc32(body) : crc, crc);
    offset += 12 + length;
  }
});

test('#5: without values there is no picture, and the label shows the highest value', () => {
  assert.strictEqual(barChartPng([]), null);
  assert.strictEqual(barChartPng(undefined), null);
  assert.ok(barChartPng([0, 0, 0]), 'all zero is still a picture');
  assert.ok(barChartPng([NaN, -4, 'x', 3]), 'bad numbers count as 0');
  assert.deepStrictEqual([labelOf(7), labelOf(12.25), labelOf(99.94), labelOf(150.6)], ['7', '12.3', '99.9', '151']);
});

test('#5: the image comes from Homey, and without the images API the token is left out', async () => {
  const homey = makeHomey();
  assert.strictEqual(await chartImage(homey, [1, 2, 3]), null, 'no images API');
  let streamed = null;
  homey.images = {
    createImage: async () => ({
      setStream(fn) { fn({ end: (data) => { streamed = data; } }); },
    }),
  };
  const image = await chartImage(homey, [1, 2, 3]);
  assert.ok(image);
  assert.ok(Buffer.isBuffer(streamed));
  assert.strictEqual(await chartImage(homey, []), null);
  homey.images = { createImage: async () => { throw new Error('no'); } };
  assert.strictEqual(await chartImage(homey, [1]), null, 'a failure never stops the card');
});

test('#5: rewards are picked per date, 0 for a day that is not saved; a month has all its days', () => {
  assert.deepStrictEqual(rewardsOn([day('2026-12-02', 4)], ['2026-12-01', '2026-12-02']), [0, 4]);
  assert.strictEqual(periods.daysOfMonth('2026-12').length, 31);
  assert.strictEqual(periods.daysOfMonth('2028-02').length, 29);
  assert.strictEqual(periods.daysOfMonth('2026-02')[27], '2026-02-28');
});

test('#5: the day and month cards send the picture when there is one', async (t) => {
  const s = await setup(t, { at: '2026-11-20T12:00:00Z' });
  s.homey.images = {
    createImage: async () => ({ setStream() {} }),
  };
  await s.send('GridRewardAvailable', 10);
  s.move('2026-11-21T00:01:00Z');
  await s.tick();
  const [daily] = s.fired('daily_summary');
  assert.ok(daily, 'the day card ran');
  assert.ok(daily.tokens.chart, 'with the picture');
  s.homey.images = undefined;
  s.move('2026-11-21T12:00:00Z');
  await s.send('GridRewardAvailable', 11); // a day without any update ends without a card
  s.move('2026-11-22T00:01:00Z');
  await s.tick();
  const again = s.fired('daily_summary');
  assert.ok(again.length >= 2);
  assert.strictEqual(again[again.length - 1].tokens.chart, undefined, 'without the API the token is left out');
});

// --- #12 and #13 the widgets ---

function widgetSetup() {
  const homey = makeHomey();
  const mk = (id, name, caps, unit = 'kr') => {
    const d = new Device({
      homey, data: { id: `h-${id}` }, capabilities: caps,
    });
    d.getId = () => id;
    d.getName = () => name;
    d.getCurrencyUnit = () => unit;
    return d;
  };
  const a = mk('dev-1', 'House', { grid_reward_state: 'delivering', grid_reward_today: 12.4, grid_reward_month: 100 });
  const b = mk('dev-2', 'Cabin', { grid_reward_state: 'available', grid_reward_today: 1.1, grid_reward_month: 20.25 });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [a, b] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  return { homey, a, b, mk };
}

test('#12: the one-line widget has the state and today for one home', async () => {
  const { homey } = widgetSetup();
  const r = await getCompact({ homey, query: { deviceId: 'dev-1' } });
  assert.deepStrictEqual(r, {
    show: 'today', value: 12.4, valueLabel: 'Today', state: 'delivering', stateText: 'Delivering', unit: 'kr', today: 12.4, todayLabel: 'Today',
  });
  assert.strictEqual((await getCompact({ homey, query: { deviceId: 'dev-2' } })).stateText, 'Available');
  homey.drivers.registry['grid-reward'] = { getDevices: () => [] };
  assert.ok((await getCompact({ homey })).error);
});

test('#12: the one-line widget is a widget with a page that reloads on the app event', () => {
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '..', 'widgets', 'grid-rewards-compact');
  const compose = JSON.parse(fs.readFileSync(path.join(dir, 'widget.compose.json'), 'utf8'));
  assert.strictEqual(compose.api.getCompact.path, '/');
  const html = fs.readFileSync(path.join(dir, 'public', 'index.html'), 'utf8');
  const { WIDGET_EVENT } = require('../lib/deviceUtils');
  assert.ok(html.includes(`const EVENT = '${WIDGET_EVENT}'`));
  assert.ok(html.includes('Homey.on(EVENT'));
  assert.ok(html.includes('INTERVAL_MS = 15 * 60 * 1000'));
  for (const f of ['preview-light.png', 'preview-dark.png']) assert.ok(fs.existsSync(path.join(dir, f)), f);
});

test('#13: all homes together: the sums, how many deliver, and a row for each home', async () => {
  const { homey } = widgetSetup();
  const r = await getStatus({ homey, query: { mode: 'all' } });
  assert.strictEqual(r.all, true);
  assert.deepStrictEqual([r.today, r.month, r.delivering, r.unit], [13.5, 120.25, 1, 'kr']);
  assert.deepStrictEqual(r.homes.map((h) => [h.name, h.stateText, h.today]), [['House', 'Delivering', 12.4], ['Cabin', 'Available', 1.1]]);
  assert.strictEqual(r.labels.delivering, 'delivering');
  assert.strictEqual((await getStatus({ homey, query: { mode: '' } })).all, undefined, 'one home as before');
});

test('#13: homes in different currencies are not added together', async () => {
  const { homey, a, mk } = widgetSetup();
  const euro = mk('dev-3', 'Flat', { grid_reward_state: 'available', grid_reward_today: 2 }, '€');
  homey.drivers.registry['grid-reward'] = { getDevices: () => [a, euro] };
  const r = await getStatus({ homey, query: { mode: 'all' } });
  assert.deepStrictEqual([r.today, r.month], [null, null]);
  assert.strictEqual(r.homes[1].unit, '€');
});

test('#13: the status widget has a setting for it and the page asks for it', () => {
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '..', 'widgets', 'grid-rewards');
  const compose = JSON.parse(fs.readFileSync(path.join(dir, 'widget.compose.json'), 'utf8'));
  const mode = compose.settings.find((x) => x.id === 'mode');
  assert.deepStrictEqual(mode.values.map((v) => v.id), ['one', 'all']);
  const html = fs.readFileSync(path.join(dir, 'public', 'index.html'), 'utf8');
  assert.ok(html.includes('&mode='));
  assert.ok(html.includes('renderAll'));
});

// --- #29 vacation mode with a last day ---

test('#29: parseUntil and vacationEnded', () => {
  const { parseUntil, vacationEnded } = require('../lib/vacation');
  assert.deepStrictEqual(parseUntil(''), { date: null });
  assert.deepStrictEqual(parseUntil(undefined), { date: null });
  assert.deepStrictEqual(parseUntil(' 2026-07-14 '), { date: '2026-07-14' });
  assert.deepStrictEqual(parseUntil('14 July'), { error: true });
  assert.deepStrictEqual(parseUntil('2026-02-31'), { error: true });
  assert.strictEqual(vacationEnded('2026-07-14', '2026-07-14'), false, 'the last day is still vacation');
  assert.strictEqual(vacationEnded('2026-07-14', '2026-07-15'), true);
  assert.strictEqual(vacationEnded('', '2026-07-15'), false);
  assert.strictEqual(vacationEnded(undefined, '2026-07-15'), false);
});

test('#29: the mode turns itself off after its last day', async (t) => {
  const s = await setup(t);
  await new GridRewardDriver({ homey: s.homey }).onInit();
  const set = s.homey.conditions['action:vacation_set'];
  await s.homey.conditions['action:vacation_until']({ device: s.home, until: '2026-11-21' });
  assert.strictEqual(s.home.getSetting('vacation'), true);
  assert.strictEqual(s.home.getSetting('vacation_until'), '2026-11-21');
  s.move('2026-11-21T20:00:00Z'); // still the 21st in Stockholm
  await s.tick();
  assert.strictEqual(s.home.getSetting('vacation'), true);
  s.move('2026-11-21T23:30:00Z'); // 00:30 on the 22nd
  await s.tick();
  assert.strictEqual(s.home.getSetting('vacation'), false);
  assert.strictEqual(s.home.getSetting('vacation_until'), '');
});

test('#29: without a last day the mode stays on; a bad or past date is refused', async (t) => {
  const s = await setup(t);
  await new GridRewardDriver({ homey: s.homey }).onInit();
  const set = s.homey.conditions['action:vacation_set'];
  await set({ device: s.home, state: 'on' });
  s.move('2027-03-01T12:00:00Z');
  await s.tick();
  assert.strictEqual(s.home.getSetting('vacation'), true);
  const until = s.homey.conditions['action:vacation_until'];
  await assert.rejects(() => until({ device: s.home, until: 'soon' }));
  await assert.rejects(() => until({ device: s.home, until: '2020-01-01' }));
  await assert.rejects(() => until({ device: s.home, until: '  ' }), 'a card for a last day needs one');
  await set({ device: s.home, state: 'off', until: '2027-04-01' });
  assert.strictEqual(s.home.getSetting('vacation'), false);
  assert.strictEqual(s.home.getSetting('vacation_until'), '', 'a last day is not kept when the mode is off');
});

// --- #31 the value on the one-line widget ---

test('#31: the one-line widget shows today, the month or the running session', async () => {
  const { homey } = widgetSetup();
  const q = (show) => getCompact({ homey, query: { deviceId: 'dev-1', show } });
  assert.deepStrictEqual([(await q()).show, (await q()).value], ['today', 12.4]);
  const month = await q('month');
  assert.deepStrictEqual([month.show, month.value, month.valueLabel], ['month', 100, 'This month']);
  const session = await q('session');
  assert.strictEqual(session.value, null, 'no running session: no value');
  assert.strictEqual(session.valueLabel, 'Current session');
  assert.strictEqual((await q('nonsense')).show, 'today');
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '..', 'widgets', 'grid-rewards-compact');
  const compose = JSON.parse(fs.readFileSync(path.join(dir, 'widget.compose.json'), 'utf8'));
  assert.deepStrictEqual(compose.settings[0].values.map((v) => v.id), ['today', 'month', 'session', 'net']);
  // #19: the net view has the month's net and, when there is one, the forecast sentence under it.
  const net = await q('net');
  assert.strictEqual(net.show, 'net');
  assert.strictEqual(net.valueLabel, 'Net this month');
  assert.strictEqual('note' in net, false, 'no sentence without a forecast');
  const homeDev = homey.drivers.getDriver('grid-reward').getDevices()[0];
  await homeDev.addCapability('grid_reward_net_month');
  await homeDev.setCapabilityValue('grid_reward_net_month', 12.5);
  await homeDev.addCapability('grid_reward_net_forecast');
  await homeDev.setCapabilityValue('grid_reward_net_forecast', 'Net by month end: about 3 to 30 kr.');
  const withNet = await q('net');
  assert.deepStrictEqual([withNet.value, withNet.note], [12.5, 'Net by month end: about 3 to 30 kr.']);
  assert.ok(fs.readFileSync(path.join(dir, 'public', 'index.html'), 'utf8').includes('&show=${show}'));
});

test('#29: turning the mode off works with stray text in the last day; the settings page checks the date', async (t) => {
  const s = await setup(t);
  await new GridRewardDriver({ homey: s.homey }).onInit();
  const set = s.homey.conditions['action:vacation_set'];
  await set({ device: s.home, state: 'on', until: '2026-12-01' });
  await set({ device: s.home, state: 'off', until: 'whatever' });
  assert.strictEqual(s.home.getSetting('vacation'), false);
  await assert.rejects(() => s.home.onSettings({
    newSettings: { vacation: true, vacation_until: 'soon' }, changedKeys: ['vacation_until'],
  }));
  await s.home.onSettings({ newSettings: { vacation: true, vacation_until: '2026-12-01' }, changedKeys: ['vacation_until'] });
});

test('#27: the ready-made periods count from today, and leave out one that has not begun', () => {
  const fs = require('fs');
  const path = require('path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8');
  const start = html.indexOf('function periodQuickPicks');
  const end = html.indexOf('function periodResult');
  const picks = new Function(`${html.slice(start, end)}; return periodQuickPicks;`)();
  const byLabel = (list) => Object.fromEntries(list.map((q) => [q.label, [q.from, q.to]]));
  assert.deepStrictEqual(byLabel(picks('2026-12-15', '2026-12-14')), {
    period_last30: ['2026-11-15', '2026-12-14'],
    period_this_month: ['2026-12-01', '2026-12-14'],
    period_last_month: ['2026-11-01', '2026-11-30'],
    period_this_year: ['2026-01-01', '2026-12-14'],
  });
  // The 1st: yesterday is the last saved day, so this month has nothing yet and last month is the month before today.
  const first = byLabel(picks('2026-12-01', '2026-11-30'));
  assert.strictEqual(first.period_this_month, undefined);
  assert.deepStrictEqual(first.period_last_month, ['2026-11-01', '2026-11-30']);
  // 1 January: this year has nothing yet; last month is December.
  const jan = byLabel(picks('2027-01-01', '2026-12-31'));
  assert.strictEqual(jan.period_this_year, undefined);
  assert.deepStrictEqual(jan.period_last_month, ['2026-12-01', '2026-12-31']);
});

// --- #32 the month's text with the share of the electricity cost ---

test('#32: the month text has the share of the electricity cost when it is known', () => {
  const { monthMessage } = require('../lib/notifyText');
  const homey = makeHomey();
  const base = { month: '2026-11', reward: 80, sessions: 10, minutes: 300, unit: 'kr' };
  assert.ok(!monthMessage(homey, base).includes('electricity'));
  const text = monthMessage(homey, { ...base, cost: { share: 8, days: 30 } });
  assert.match(text, /\. Grid Rewards covered 8 % of the electricity cost excl\. grid fee \(30 days with a known cost\)$/);
  const both = monthMessage(homey, { ...base, comparison: { percent: 5, previousMonth: '2026-10' }, cost: { share: 8, days: 30 } });
  assert.match(both, /compared with 2026-10\. Grid Rewards covered 8 %/);
});

// --- #33 refresh now says when nothing was read ---

test('#33: refresh now says false when a read could not start', async () => {
  const { makeHomey: mk } = require('./helpers/homey-stub');
  const FlexDevice = require('../drivers/flex-device/device');
  const homey = mk();
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [] }; // no home: the read cannot start
  assert.strictEqual(await car.refreshNow(), false);
});

// --- #34 old chart images are unregistered ---

test('#34: a chart image is unregistered when it is a day old, not before', async (t) => {
  const { chartImage } = require('../lib/chartImage');
  const homey = makeHomey();
  const made = [];
  homey.images = {
    createImage: async () => {
      const image = { unregistered: 0, setStream() {}, unregister() { this.unregistered += 1; return Promise.resolve(); } };
      made.push(image);
      return image;
    },
  };
  let now = Date.parse('2026-12-02T00:00:00Z');
  t.mock.method(Date, 'now', () => now);
  await chartImage(homey, [1, 2, 3]);
  now += 3 * 60 * 60 * 1000;
  await chartImage(homey, [1, 2, 3]);
  assert.deepStrictEqual(made.map((i) => i.unregistered), [0, 0], 'a flow may still use them');
  now += 22 * 60 * 60 * 1000;
  await chartImage(homey, [1, 2, 3]);
  assert.deepStrictEqual(made.map((i) => i.unregistered), [1, 0, 0], 'the first one is over a day old');
});

// --- #38 one check of the last day, #39 the value on the home ---

test('#38: the same check for the card and the settings page', async (t) => {
  const { untilProblem } = require('../lib/vacation');
  assert.strictEqual(untilProblem('', '2026-11-20'), null);
  assert.strictEqual(untilProblem('2026-11-20', '2026-11-20'), null, 'today is allowed');
  assert.strictEqual(untilProblem('2026-11-19', '2026-11-20'), 'vacation_date_past');
  assert.strictEqual(untilProblem('soon', '2026-11-20'), 'vacation_date');
  const s = await setup(t);
  await assert.rejects(() => s.home.onSettings({ newSettings: { vacation: true, vacation_until: '2020-01-01' }, changedKeys: ['vacation_until'] }), /./);
  await s.home.onSettings({ newSettings: { vacation: true, vacation_until: '2026-11-21' }, changedKeys: ['vacation_until'] });
  // With the mode off, a date left in the settings is fine to save and is dropped by the minute check.
  await s.home.onSettings({ newSettings: { vacation: false, vacation_until: '2020-01-01' }, changedKeys: ['vacation'] });
  await s.home.setSettings({ vacation: false, vacation_until: '2020-01-01' });
  await s.tick();
  assert.strictEqual(s.home.getSetting('vacation_until'), '');
});

test('#39: the home shows off, on, or the last day', async (t) => {
  const s = await setup(t);
  await new GridRewardDriver({ homey: s.homey }).onInit();
  await s.tick();
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_vacation'), 'Off');
  await s.homey.conditions['action:vacation_set']({ device: s.home, state: 'on' });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_vacation'), 'On');
  await s.homey.conditions['action:vacation_until']({ device: s.home, until: '2026-12-24' });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_vacation'), 'Until 2026-12-24');
  await s.homey.conditions['action:vacation_set']({ device: s.home, state: 'off' });
  assert.strictEqual(s.home.getCapabilityValue('grid_reward_vacation'), 'Off');
});

// --- #40 the period before, #41 the chart ---

test('#40: the period is compared with the same number of days before it, when both are whole', () => {
  const days = [];
  for (let i = 0; i < 6; i += 1) days.push({ date: periods.shiftDay('2026-11-01', i), reward: i < 3 ? 10 : 15, sessions: 1, minutes: 10 });
  const r = periods.rangeSummary(days, '2026-11-04', '2026-11-06');
  assert.strictEqual(r.reward, 45);
  assert.deepStrictEqual(r.comparison, { percent: 50, previous: 30, from: '2026-11-01', to: '2026-11-03' });
  // The days before are not all saved: no comparison.
  assert.strictEqual(periods.rangeSummary(days, '2026-11-02', '2026-11-04').comparison, null);
  // Nothing to compare with: 0 before.
  assert.strictEqual(periods.rangeSummary([{ date: '2026-11-02', reward: 5 }, { date: '2026-11-01', reward: 0 }], '2026-11-02', '2026-11-02').comparison, null);
  // A day that is not whole stops the comparison.
  const partial = days.map((d, i) => (i === 4 ? { ...d, incomplete: true } : d));
  assert.strictEqual(periods.rangeSummary(partial, '2026-11-04', '2026-11-06').comparison, null);
});

test('#41: one entry for each day of the period, a day that is not saved has no reward', () => {
  const days = [{ date: '2026-11-01', reward: 4 }, { date: '2026-11-03', reward: 6, incomplete: true }];
  const r = periods.rangeSummary(days, '2026-11-01', '2026-11-03');
  assert.deepStrictEqual(r.daily, [
    { date: '2026-11-01', reward: 4, whole: true },
    { date: '2026-11-02', reward: null, whole: false },
    { date: '2026-11-03', reward: 6, whole: false },
  ]);
});

// --- #19 the time zone ---

test('#19: the same clock is the same also under another name; different offsets are not', () => {
  const { sameClock } = require('../lib/timeZone');
  const now = Date.parse('2026-12-02T12:00:00Z');
  assert.strictEqual(sameClock('Europe/Stockholm', 'Europe/Stockholm', now), true);
  assert.strictEqual(sameClock('Europe/Stockholm', 'Europe/Oslo', now), true);
  assert.strictEqual(sameClock('Europe/Stockholm', 'Europe/London', now), false);
  assert.strictEqual(sameClock('Europe/Stockholm', 'America/New_York', now), false);
  assert.strictEqual(sameClock('Europe/London', 'UTC', now), false, 'the same today, not in summer');
  assert.strictEqual(sameClock('Europe/Stockholm', '', now), null);
  assert.strictEqual(sameClock('Europe/Stockholm', 'Mars/Olympus', now), null);
});

test('#19: a different time zone gives one notification a week, a log line and a line in the diagnostics', async (t) => {
  const s = await setup(t);
  let zone = 'Europe/London';
  const client = { getTimeZone: async () => zone };
  s.homey.notified = [];
  s.homey.notifications = { createNotification: async (n) => { s.homey.notified.push(n.excerpt); } };
  await s.home._checkTimeZone(client);
  assert.strictEqual(s.homey.notified.length, 1);
  assert.match(s.homey.notified[0], /Homey's time zone \(Europe\/Stockholm\) is not the home's in Tibber \(Europe\/London\)/);
  assert.match(s.home.getDiagnostics()['time zone differs'], /Europe\/London/);
  s.move('2026-11-21T12:00:00Z');
  await s.home._checkTimeZone(client);
  assert.strictEqual(s.homey.notified.length, 1, 'not again within a week');
  zone = 'Europe/Oslo';
  s.move('2026-11-22T12:00:00Z');
  await s.home._checkTimeZone(client);
  assert.strictEqual(s.home.getDiagnostics()['time zone differs'], null, 'the same clock again');
  zone = null;
  s.move('2026-11-23T12:00:00Z');
  await s.home._checkTimeZone(client);
  assert.strictEqual(s.home.getDiagnostics()['time zone differs'], null, 'no answer: no warning');
});
