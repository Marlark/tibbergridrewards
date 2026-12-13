'use strict';

// The prioritised ideas of 2026-12-02: #51 (memory), #54 (the checklist in the pairing),
// #49 (the connection per day), #43 (an unstable connection) and #11 (the timeline).
// (#66 is tested in flexEarnings.test.js.) All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

const subs = [];
GridRewardSubscription.prototype.start = function start() { this._stopped = false; subs.push(this); };

const GridRewardDevice = require('../drivers/grid-reward/device');
const GridRewardDriver = require('../drivers/grid-reward/driver');
const stats = require('../lib/connectionStats');
const { MemoryWatch, MB } = require('../lib/memoryWatch');
const { evaluate, problems } = require('../lib/checklist');
const { checkHomes } = require('../lib/pairCheck');
const { buildDiagnostics } = require('../lib/diagnostics');
const { getHistory } = require('../lib/history');
const { parseBackup } = require('../lib/backup');

const HOME_ID = '11111111-2222-3333-4444-555555555555';
const HOUR = 3600 * 1000;
const MIN = 60 * 1000;

async function setup(t, { at = '2026-11-20T12:00:00Z', settings = {} } = {}) {
  subs.length = 0;
  const clock = { now: Date.parse(at) };
  t.mock.method(Date, 'now', () => clock.now);
  t.mock.timers.enable({ apis: ['Date'], now: clock.now });
  const move = (iso) => { clock.now = Date.parse(iso); t.mock.timers.setTime(clock.now); };
  const homey = makeHomey();
  homey.manifest = { version: '9.9.9' };
  const home = new GridRewardDevice({
    homey, data: { id: HOME_ID }, store: { email: 'a@b.se', password: 'secret-pw' }, settings,
  });
  home.getName = () => 'Grid Rewards – Storgatan 1';
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [] };
  await home.onInit();
  const sub = subs[0];
  const fired = (id) => homey.triggered.filter((x) => x.id === id);
  const status = (typename, month) => ({
    homeId: HOME_ID, state: { __typename: typename }, rewardCurrency: 'SEK', rewardCurrentMonth: month, rewardAllTime: 900,
  });
  const send = async (typename, month) => { sub.emit('data', status(typename, month)); await home._queue; };
  const drop = async (code, iso) => {
    if (iso) move(iso);
    if (home.conn.state !== 'connected') sub.emit('connected'); // a break needs a connection that was up
    sub.emit('disconnected', {
      code, reason: '', at: Date.now(), minutes: 5,
    });
    for (let i = 0; i < 4; i += 1) await new Promise((r) => setImmediate(r));
  };
  const back = async (iso) => { move(iso); sub.emit('connected'); await new Promise((r) => setImmediate(r)); };
  return {
    homey, home, sub, send, move, fired, drop, back,
  };
}

// --- #49: the connection per day ---

const tz = (ms) => new Date(ms).toISOString().slice(0, 10);
const utcDay = {
  dayKeyOf: tz,
  nextDayStart: (ms) => Date.parse(`${tz(ms)}T00:00:00Z`) + 24 * HOUR,
};

test('#49: breaks are counted per day, the unusual ones too', () => {
  let d = stats.addBreak([], '2026-11-20', 1006);
  d = stats.addBreak(d, '2026-11-20', 1001);
  d = stats.addBreak(d, '2026-11-20', null);
  d = stats.addBreak(d, '2026-11-19', 1000);
  assert.deepStrictEqual(d.map((x) => [x.date, x.reconnects, x.abnormal]), [['2026-11-20', 3, 1], ['2026-11-19', 1, 0]]);
  // Only the last 60 days are kept.
  let many = [];
  for (let i = 0; i < 70; i += 1) many = stats.addBreak(many, `2026-0${1 + (i % 9)}-${String(10 + (i % 18)).padStart(2, '0')}`, 1000);
  assert.ok(many.length <= stats.DAYS_MAX);
});

test('#49: the time without a connection is split over the days, the longest break stays on the first', () => {
  const from = Date.parse('2026-11-20T23:30:00Z');
  const to = Date.parse('2026-11-21T00:45:00Z');
  const d = stats.addOutage([], from, to, utcDay);
  assert.deepStrictEqual(d.map((x) => [x.date, x.downMin, x.longestMin]), [['2026-11-21', 45, 0], ['2026-11-20', 30, 75]]);
  assert.deepStrictEqual(stats.addOutage(d, to, to, utcDay), d, 'no time, no change');
  // A second break the same day: the longest is kept, the time is added.
  const again = stats.addOutage(d, Date.parse('2026-11-20T10:00:00Z'), Date.parse('2026-11-20T10:10:00Z'), utcDay);
  const day = again.find((x) => x.date === '2026-11-20');
  assert.deepStrictEqual([day.downMin, day.longestMin], [40, 75]);
});

test('#49: the device counts each break and the time until it is back', async (t) => {
  const s = await setup(t);
  s.sub.emit('connected');
  await s.drop(1006, '2026-11-20T12:00:00Z');
  await s.back('2026-11-20T12:07:00Z');
  await s.drop(1001, '2026-11-20T15:00:00Z');
  await s.back('2026-11-20T15:03:00Z');
  const [day] = s.home.getConnectionDays();
  assert.deepStrictEqual(
    [day.date, day.reconnects, day.abnormal, day.longestMin, day.downMin],
    ['2026-11-20', 2, 1, 7, 10],
  );
  // On the history page, and in the diagnostics.
  const data = getHistory({ homey: s.homey });
  assert.strictEqual(data.homes[0].connection[0].reconnects, 2);
  assert.match(buildDiagnostics(s.homey), /connection per day: 2026-11-20: 2 breaks \(1 unusual\), longest 7 min, 10 min down/);
});

test('#49: kept in the backup', () => {
  const text = JSON.stringify({
    app: 'tibber-grid-rewards', version: 1, homes: { [HOME_ID]: { conndays: [{ date: '2026-11-20', reconnects: 1, abnormal: 0, longestMin: 2, downMin: 2 }] } },
  });
  assert.strictEqual(parseBackup(text).ok, true);
  assert.strictEqual(parseBackup(text.replace('2026-11-20', '<b>')).ok, false);
});

// --- #43: an unstable connection ---

test('#43: a break counts in the last hour, and a flow runs when its number is passed', async (t) => {
  const s = await setup(t);
  s.sub.emit('connected');
  const driver = new GridRewardDriver({ homey: s.homey });
  await driver.onInit();
  const listener = s.homey.triggerListeners.connection_unstable;
  for (let i = 0; i < 4; i += 1) await s.drop(1006, `2026-11-20T12:0${i}:00Z`);
  const events = s.fired('connection_unstable');
  assert.deepStrictEqual(events.map((e) => e.tokens.count), [1, 2, 3, 4]);
  const runs = async (times) => (await Promise.all(events.map((e) => listener({ times }, e.state)))).filter(Boolean).length;
  assert.strictEqual(await runs(2), 1, 'once, at the third break');
  assert.strictEqual(await runs(3), 1);
  assert.strictEqual(await runs(4), 0);
});

test('#43: breaks more than an hour apart do not add up', async (t) => {
  const s = await setup(t);
  await s.drop(1006, '2026-11-20T12:00:00Z');
  await s.drop(1006, '2026-11-20T12:30:00Z');
  await s.drop(1006, '2026-11-20T13:31:00Z');
  assert.deepStrictEqual(s.fired('connection_unstable').map((e) => e.tokens.count), [1, 2, 1], 'the first break is more than an hour old at the third');
});

test('#43: only an unusual code runs the card for it, with its meaning', async (t) => {
  const s = await setup(t);
  await s.drop(1000, '2026-11-20T12:00:00Z');
  await s.drop(1001, '2026-11-20T12:01:00Z');
  assert.strictEqual(s.fired('connection_closed_oddly').length, 0);
  await s.drop(1006, '2026-11-20T12:02:00Z');
  await s.drop(4999, '2026-11-20T12:03:00Z');
  const [a, b] = s.fired('connection_closed_oddly');
  assert.deepStrictEqual([a.tokens.code, b.tokens.code], [1006, 4999]);
  assert.match(a.tokens.meaning, /lost/i);
  assert.ok(b.tokens.meaning && !b.tokens.meaning.startsWith('conn.'));
});

// --- #11: the timeline ---

test('#11: with the setting on, a session and a day are written in the timeline', async (t) => {
  const s = await setup(t, { settings: { timeline: true } });
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 14);
  s.move('2026-11-20T12:34:00Z');
  await s.send('GridRewardAvailable', 14);
  const texts = () => s.homey.notifications.sent.map((n) => n.excerpt);
  assert.strictEqual(texts().length, 1);
  assert.match(texts()[0], /4[.,]00 kr/);
  s.move('2026-11-21T00:00:30+01:00');
  await s.home._enqueue(() => s.home._tickDay());
  assert.strictEqual(texts().length, 2, 'the day too');
  assert.match(texts()[1], /sessions: 1/);
});

test('#11: off by default, and the same texts as in the cards', async (t) => {
  const s = await setup(t);
  await s.send('GridRewardAvailable', 10);
  await s.send('GridRewardDelivering', 10);
  s.move('2026-11-20T12:30:00Z');
  await s.send('GridRewardAvailable', 14);
  s.move('2026-11-20T12:34:00Z');
  await s.send('GridRewardAvailable', 14);
  assert.strictEqual(s.homey.notifications.sent.length, 0);
  assert.strictEqual(s.fired('session_ended').length, 1);
  await s.home.setSettings({ timeline: true });
  s.home.getSetting = (k) => (k === 'timeline' ? true : undefined);
  await s.home._timeline(s.fired('session_ended')[0].tokens.message);
  assert.strictEqual(s.homey.notifications.sent[0].excerpt, s.fired('session_ended')[0].tokens.message);
  await s.home._timeline('');
  assert.strictEqual(s.homey.notifications.sent.length, 1, 'nothing empty');
});

// --- #51: the memory ---

const sample = (hour, heapMb) => ({ t: hour * HOUR, heap: heapMb * MB, rss: heapMb * 2 * MB });

test('#51: steady memory is no warning, growth is', () => {
  const steady = new MemoryWatch();
  for (let h = 0; h < 48; h += 1) assert.strictEqual(steady.add(sample(h, 60 + (h % 3))).warn, false);
  const growing = new MemoryWatch();
  let last;
  for (let h = 0; h < 30; h += 1) last = growing.add(sample(h, 50 + h * 3));
  assert.strictEqual(last.warn, true);
  assert.strictEqual(last.heapMb, 137);
  assert.match(growing.describe(), /GROWING/);
  assert.match(steady.describe(), /stable/);
});

test('#51: nothing is judged in the first hours, and one high sample is not growth', () => {
  const w = new MemoryWatch();
  for (let h = 0; h < 8; h += 1) assert.strictEqual(w.add(sample(h, 40 + h * 20)).warn, false, 'too early');
  const spike = new MemoryWatch();
  for (let h = 0; h < 20; h += 1) spike.add(sample(h, 50));
  assert.strictEqual(spike.add(sample(20, 300)).warn, false, 'one sample');
  assert.strictEqual(new MemoryWatch().describe(), 'no samples yet');
  assert.strictEqual(new MemoryWatch().growing(), false);
});

test('#51: the app samples every hour and warns once a week', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-20T00:00:00Z') });
  const App = require('../app');
  const homey = makeHomey();
  const app = new App();
  app.homey = homey;
  app.log = () => {};
  const errors = [];
  app.error = (...a) => errors.push(a.join(' '));
  await app.onInit();
  assert.strictEqual(app.memory.samples.length, 1);
  assert.strictEqual(homey.timers.at(-1).ms, HOUR);
  // Make the memory look like it has grown: the app asks the watch.
  app.memory.growing = () => true;
  app._sampleMemory();
  app._sampleMemory();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(homey.notifications.sent.length, 1, 'once');
  assert.match(homey.notifications.sent[0].excerpt, /memory use keeps growing \(\d+ MB\)/);
  await app.onUninit();
  assert.strictEqual(homey.timers.at(-1).cleared, true);
});

test('#51: the heap is sampled also when the system does not give the process figure', async (t) => {
  t.mock.method(process.memoryUsage, 'rss', () => { throw new Error('rss refused'); });
  const App = require('../app');
  const app = new App();
  app.homey = makeHomey();
  app.log = () => {};
  app.error = () => {};
  await app.onInit();
  assert.strictEqual(app.memory.samples.length, 1);
  assert.match(app.memory.describe(), /^heap \d+ MB, rss not readable \(rss refused\); /);
  await app.onUninit();
});

test('#51: the diagnostics have the memory', async (t) => {
  const s = await setup(t);
  s.homey.app = { memory: { describe: () => 'heap 55 MB, stable' } };
  assert.match(buildDiagnostics(s.homey), /Memory: heap 55 MB, stable/);
});

// --- #54: the checklist in the pairing ---

const flex = (extra) => ({
  kind: 'vehicle', vehicleId: 'v1', shortName: 'Car', isPluggedIn: true, isSmartChargingEnabled: true, state: { __typename: 'GridRewardAvailable' }, ...extra,
});
const homeStatus = (flexDevices, typename = 'GridRewardAvailable') => ({
  homeId: HOME_ID, state: { __typename: typename }, flexDevices,
});

test('#54: all three are fine with a car that has smart charging on', () => {
  const r = evaluate(homeStatus([flex()]));
  assert.deepStrictEqual([r.device, r.smart, r.active, r.state, r.cars], [true, true, true, 'available', 1]);
  assert.deepStrictEqual(problems(r), []);
});

test('#54: no car or battery, smart charging off, and a status Tibber has not sent', () => {
  const none = evaluate(homeStatus([]));
  assert.deepStrictEqual([none.device, none.smart], [false, null]);
  assert.deepStrictEqual(problems(none), ['device']);
  const off = evaluate(homeStatus([flex({ isSmartChargingEnabled: false })]));
  assert.deepStrictEqual(problems(off), ['smart']);
  // One of two with smart on is enough.
  assert.strictEqual(evaluate(homeStatus([flex({ isSmartChargingEnabled: false }), flex({ vehicleId: 'v2' })])).smart, true);
  // A battery: smart mode.
  const battery = evaluate(homeStatus([{
    kind: 'battery', batteryId: 'b1', isSmartModeEnabled: true, state: { __typename: 'GridRewardAvailable' },
  }]));
  assert.deepStrictEqual([battery.device, battery.smart, battery.batteries], [true, true, 1]);
  // Tibber does not say: not a failure.
  const silent = evaluate(homeStatus([flex({ isSmartChargingEnabled: undefined })]));
  assert.deepStrictEqual([silent.smart, problems(silent)], [null, []]);
  assert.strictEqual(evaluate(homeStatus([flex()], 'SomethingNew')).active, false);
  assert.deepStrictEqual(evaluate(null), {
    device: null, smart: null, active: null, state: 'unknown',
  });
});

/** A connection that gives each home's first update when told to. */
function fakeSubscription(updates, { fail = null } = {}) {
  return class Fake extends EventEmitter {
    constructor({ homeId }) { super(); this.homeIds = new Set([homeId]); this.stopped = false; }

    addHome(id) { this.homeIds.add(id); }

    start() {
      setImmediate(() => {
        if (fail) { this.emit('error', new Error(fail)); return; }
        for (const [id, status] of Object.entries(updates)) this.emit('data', status, id);
      });
    }

    stop() { this.stopped = true; Fake.last = this; }
  };
}

test('#54: the check reads the first update of every home and closes the connection', async () => {
  const homey = makeHomey();
  const Subscription = fakeSubscription({ h1: homeStatus([flex()]), h2: homeStatus([]) });
  const out = await checkHomes({
    client: {}, homes: [{ id: 'h1', title: 'Villa' }, { id: 'h2', title: 'Stuga' }], homey, Subscription,
  });
  assert.strictEqual(out.error, null);
  assert.deepStrictEqual(out.homes.map((h) => [h.title, h.result.device]), [['Villa', true], ['Stuga', false]]);
  assert.strictEqual(Subscription.last.stopped, true);
});

test('#54: a home that is silent gives no result, and a failed connection says so', async () => {
  const homey = makeHomey();
  const quietOne = fakeSubscription({ h1: homeStatus([flex()]) });
  const timer = checkHomes({
    client: {}, homes: [{ id: 'h1' }, { id: 'h2' }], homey, Subscription: quietOne, timeoutMs: 20000,
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  homey.timers.at(-1).fn(); // the 20 seconds pass
  const out = await timer;
  assert.deepStrictEqual(out.homes.map((h) => h.result !== null), [true, false]);
  const failed = await checkHomes({
    client: {}, homes: [{ id: 'h1' }], homey, Subscription: fakeSubscription({}, { fail: 'login failed' }),
  });
  assert.strictEqual(failed.error, 'login failed');
  assert.strictEqual(failed.homes[0].result, null);
});

test('#54: the pairing has the step, the handler never stops it, and the page is safe', async () => {
  const compose = require('../drivers/grid-reward/driver.compose.json');
  const ids = compose.pair.map((p) => p.id);
  assert.deepStrictEqual(ids, ['login_credentials', 'checklist', 'list_devices', 'add_devices']);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'drivers', 'grid-reward', 'pair', 'checklist.html')));

  const homey = makeHomey();
  const driver = new GridRewardDriver({ homey });
  driver.log = () => {};
  const errors = [];
  driver.error = (...a) => errors.push(a.join(' '));
  const handlers = {};
  const session = { setHandler: (name, fn) => { handlers[name] = fn; } };
  await driver.onPair(session);
  assert.ok(handlers.checklist);
  // Not logged in yet: the answer says it failed; it does not throw.
  assert.deepStrictEqual(await handlers.checklist(), { ok: false, homes: [] });
  assert.strictEqual(errors.length, 1);
});

test('#54: the page escapes what it shows, and every text it uses exists in every language', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'drivers', 'grid-reward', 'pair', 'checklist.html'), 'utf8');
  assert.match(html, /esc\(home\.title\)/);
  assert.ok(!/innerHTML\s*=\s*[^;]*home\.title(?!\))/.test(html.replace(/esc\(home\.title\)/g, '')));
  const keys = [...html.matchAll(/'(pair\.[a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length >= 10);
  for (const lang of ['en', 'sv', 'no', 'da', 'de', 'nl']) {
    const texts = require(`../locales/${lang}.json`);
    for (const key of keys) assert.ok(key.split('.').reduce((o, k) => (o || {})[k], texts), `${lang} ${key}`);
  }
  // The script runs: with no answer it says the check failed and still lets you continue.
  const script = /<script[^>]*>([\s\S]*?)<\/script>/.exec(html)[1];
  const els = {};
  const el = (id) => (els[id] = els[id] || { textContent: '', innerHTML: '', addEventListener: (e, fn) => { el(id).click = fn; } });
  let next = 0;
  const context = vm.createContext({
    document: { getElementById: el },
    Homey: {
      setTitle() {}, __: (k) => k, nextView: () => { next += 1; }, emit: (name, data, cb) => cb(null, {
        ok: true, homes: [{ title: '<img src=x>', result: { device: false, smart: null, active: true, state: 'available' } }],
      }),
    },
  });
  vm.runInContext(script, context);
  assert.ok(els['cl-list'].innerHTML.includes('&lt;img src=x&gt;'), 'the title is escaped');
  assert.ok(els['cl-list'].innerHTML.includes('✗') && els['cl-list'].innerHTML.includes('pair.hint_device'));
  assert.ok(!els['cl-list'].innerHTML.includes('pair.hint_smart'), 'no hint for what is not known');
  els['cl-next'].click();
  assert.strictEqual(next, 1);
});

// --- Found in the review ---

test('review: failed tries to connect again are not new breaks', async (t) => {
  const s = await setup(t);
  s.sub.emit('connected');
  await s.drop(1001, '2026-11-20T12:00:00Z');
  for (let i = 1; i <= 5; i += 1) {
    s.move(`2026-11-20T12:0${i}:00Z`);
    s.sub.emit('disconnected', {
      code: 1006, reason: '', at: Date.now(), minutes: null,
    });
    await new Promise((r) => setImmediate(r));
  }
  assert.strictEqual(s.home.getConnectionDays()[0].reconnects, 1);
  assert.strictEqual(s.fired('connection_unstable').length, 1);
  assert.strictEqual(s.fired('connection_closed_oddly').length, 0);
});

test('review: closing the socket oneself (1005) is not an unusual code', () => {
  assert.strictEqual(stats.isUnusual(1005), false);
  assert.strictEqual(stats.isUnusual(1006), true);
});

test('review: the memory base is kept after the first samples are dropped', () => {
  const w = new MemoryWatch();
  for (let h = 0; h < 120; h += 1) w.add(sample(h, 60));
  assert.strictEqual(w.growing(), false);
  w.add(sample(120, 160));
  w.add(sample(121, 160));
  assert.strictEqual(w.growing(), false, 'two high samples are not enough');
  w.add(sample(122, 160));
  assert.strictEqual(w.growing(), true, 'three are');
  assert.match(w.describe(), /first heap 60 MB/);
});

test('review: an account without homes is answered at once', async () => {
  const out = await checkHomes({ client: {}, homes: [], homey: makeHomey(), Subscription: fakeSubscription({}) });
  assert.deepStrictEqual(out, { error: null, homes: [] });
});

test('review: two checks for tomorrow at the same time run the card once', async (t) => {
  const s = await setup(t, { at: '2026-11-20T10:00:00+01:00' });
  s.home.prices = [
    ...[0, 1, 2].map((h) => ({ startsAt: new Date(Date.parse('2026-11-21T00:00:00+01:00') + h * HOUR).toISOString(), energy: 1, total: 1 })),
  ];
  await Promise.all([s.home._checkTomorrowPrices(), s.home._checkTomorrowPrices()]);
  assert.strictEqual(s.fired('tomorrow_prices_arrived').length, 1);
});
