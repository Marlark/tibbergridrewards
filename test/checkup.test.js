'use strict';

// The check tab (#4): what the newest features have done. All figures are made up.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardSubscription = require('../lib/GridRewardSubscription');

GridRewardSubscription.prototype.start = function start() { this._stopped = false; };

const GridRewardDevice = require('../drivers/grid-reward/device');
const FlexDevice = require('../drivers/flex-device/device');
const { chartImage, lastResult } = require('../lib/chartImage');
const { checkupOf } = require('../lib/checkup');
const history = require('../lib/history');

const HOME_ID = 'home-1';

async function setup(t, { settings = {}, store = {} } = {}) {
  const homey = makeHomey();
  const home = new GridRewardDevice({
    homey, data: { id: HOME_ID }, store: { email: 'a@b.se', password: 'pw', ...store }, settings,
  });
  const car = new FlexDevice({ homey, data: { id: 'car-1', homeId: HOME_ID, kind: 'vehicle' } });
  homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
  homey.drivers.registry['flex-device'] = { getDevices: () => [car] };
  await home.onInit();
  await car.onInit();
  t.after(async () => { await car.onUninit(); await home.onUninit(); });
  return { homey, home, car };
}

const row = (rows, group, name) => rows.find((r) => r.group === group && (name === undefined || r.name.includes(name)));

test('#4: capability titles come in the language of the user, also from a full tag such as sv-SE', () => {
  const { titleOf } = require('../lib/checkup');
  const homey = { manifest: { capabilities: { x: { title: { en: 'Forecast', sv: 'Prognos', no: 'Prognose' } } } } };
  assert.strictEqual(titleOf(homey, 'x', 'sv-SE'), 'Prognos');
  assert.strictEqual(titleOf(homey, 'x', 'nb-NO'), 'Prognose');
  assert.strictEqual(titleOf(homey, 'x', 'de-DE'), 'Forecast', 'a missing language: English');
  assert.strictEqual(titleOf({}, 'x', 'sv'), 'x', 'no manifest: the id');
  const real = require('../app.json');
  assert.notStrictEqual(titleOf({ manifest: real }, 'grid_reward_forecast_month', 'sv-SE'), titleOf({ manifest: real }, 'grid_reward_forecast_month', 'en'));
});

test('#4: chart pictures: the latest try says what happened', async () => {
  const homey = makeHomey();
  assert.strictEqual(lastResult(homey), null, 'nothing tried yet');
  await chartImage(homey, [1, 2, 3]);
  assert.strictEqual(lastResult(homey).reason, 'no-api');
  await chartImage(homey, []);
  assert.strictEqual(lastResult(homey).reason, 'no-values');
  homey.images = { createImage: async () => ({ setStream(fn) { fn({ end() {} }); } }) };
  await chartImage(homey, [1, 2]);
  assert.strictEqual(lastResult(homey).reason, 'made');
  homey.images = { createImage: async () => { throw new Error('no'); } };
  await chartImage(homey, [1]);
  assert.strictEqual(lastResult(homey).reason, 'error');
  assert.strictEqual(lastResult(makeHomey()), null, 'each Homey has its own');
});

test('#4: the time zone check is remembered: same, different, no answer and an error', async (t) => {
  const s = await setup(t, { settings: { tibber_token: 'secret-token' } });
  s.homey.notifications = { createNotification: async () => {} };
  const ask = async (zone) => {
    s.home.timeZoneCheckedAt = 0;
    await s.home._checkTimeZone({ getTimeZone: async () => zone }).catch(() => {});
    return s.home.timeZoneResult;
  };
  assert.strictEqual(await ask('Europe/Oslo').then((r) => r.status), 'same');
  const differs = await ask('Europe/London');
  assert.deepStrictEqual([differs.status, differs.home], ['differs', 'Europe/London']);
  assert.strictEqual((await ask(null)).status, 'unknown');
  s.home.timeZoneCheckedAt = 0;
  await assert.rejects(s.home._checkTimeZone({ getTimeZone: async () => { throw new Error('no'); } }));
  assert.strictEqual(s.home.timeZoneResult.status, 'error');
});

test('#4: the rows: values with and without content, and what each group says', async (t) => {
  const s = await setup(t);
  let rows = checkupOf(s.homey, s.home, 'en');
  const forecast = row(rows, 'values', 'orecast');
  assert.ok(forecast, 'a value the home has');
  assert.strictEqual(forecast.state, 'wait');
  assert.strictEqual(forecast.code, 'value_empty');
  await s.home.setCapabilityValue('grid_reward_forecast_month', 123.5);
  rows = checkupOf(s.homey, s.home, 'en');
  assert.deepStrictEqual([row(rows, 'values', 'orecast').state, row(rows, 'values', 'orecast').detail], ['ok', '123.5']);
  assert.ok(rows.some((r) => r.group === 'values' && r.name.startsWith('car-1') === false), 'the car has its own rows too');

  // Without a token the figures that need it are "not in use", not "empty".
  if (s.home.hasCapability('grid_reward_cost_share')) {
    assert.strictEqual(row(rows, 'values', 'lectricity').code, 'value_token');
  }
  assert.deepStrictEqual([row(rows, 'timezone').state, row(rows, 'timezone').code], ['off', 'tz_token']);
  assert.deepStrictEqual([row(rows, 'charts').state, row(rows, 'charts').code], ['wait', 'chart_none']);
  assert.deepStrictEqual([row(rows, 'pairing').state, row(rows, 'pairing').code], ['off', 'pair_none']);
});

test('#4: with a token: the time zone and the chart rows follow the results', async (t) => {
  const s = await setup(t, { settings: { tibber_token: 'secret-token' } });
  let rows = checkupOf(s.homey, s.home, 'en');
  assert.strictEqual(row(rows, 'timezone').code, 'tz_none');
  s.home.timeZoneResult = { at: 5, status: 'differs', homey: 'Europe/Stockholm', home: 'Europe/London' };
  assert.deepStrictEqual(
    [row(checkupOf(s.homey, s.home, 'en'), 'timezone').state, row(checkupOf(s.homey, s.home, 'en'), 'timezone').code],
    ['warn', 'tz_differs'],
  );
  s.home.timeZoneResult = { at: 5, status: 'same', homey: 'a', home: 'b' };
  assert.strictEqual(row(checkupOf(s.homey, s.home, 'en'), 'timezone').state, 'ok');
  s.homey.images = { createImage: async () => ({ setStream(fn) { fn({ end() {} }); } }) };
  await chartImage(s.homey, [1, 2]);
  rows = checkupOf(s.homey, s.home, 'en');
  assert.deepStrictEqual([row(rows, 'charts').state, row(rows, 'charts').code], ['ok', 'chart_ok']);
});

test('#4: the pairing row: all good, something missing, not known, no answer', async (t) => {
  const s = await setup(t);
  const of = (record) => {
    s.home.getStoreValue = (k) => (k === 'pairCheck' ? record : null);
    return row(checkupOf(s.homey, s.home, 'en'), 'pairing');
  };
  assert.deepStrictEqual([of({ at: 1, answered: true, device: true, smart: true, active: true }).code], ['pair_ok']);
  const problem = of({ at: 1, answered: true, device: true, smart: false, active: true });
  assert.deepStrictEqual([problem.state, problem.code, problem.detail], ['warn', 'pair_problems', 'smart']);
  const partial = of({ at: 1, answered: true, device: true, smart: null, active: true });
  assert.deepStrictEqual([partial.state, partial.code, partial.detail], ['ok', 'pair_partial', 'smart']);
  assert.deepStrictEqual([of({ at: 1, answered: false }).state, of({ at: 1, answered: false }).code], ['warn', 'pair_noanswer']);
});

test('#4: the history has the rows and every text, and no secret gets in', async (t) => {
  const s = await setup(t, { settings: { tibber_token: 'secret-token' } });
  const { homes, labels } = history.getHistory({ homey: s.homey });
  assert.ok(homes[0].checkup.length > 0);
  for (const k of ['chk_title', 'chk_note', 'chk_values', 'chk_timezone', 'chk_charts', 'chk_pairing',
    'chk_value_empty', 'chk_tz_same', 'chk_chart_ok', 'chk_pair_ok', 'chk_p_device']) {
    assert.ok(labels[k] && !labels[k].includes('history.'), k);
  }
  const json = JSON.stringify(homes[0].checkup);
  for (const secret of ['secret-token', 'a@b.se', 'pw']) assert.ok(!json.includes(`"${secret}"`));
});

test('#4: the page shows each group, marks, and escapes what it is given', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const script = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]).find((x) => x.includes('function onHomeyReady'));
  const context = { console };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(script, context);
  const L = { ...require('../locales/en.json').history };
  const home = {
    checkup: [
      { group: 'values', name: 'Forecast <b>', state: 'ok', code: 'value_ok', detail: '12.5' },
      { group: 'values', name: 'Cost', state: 'off', code: 'value_token' },
      { group: 'timezone', name: '', state: 'warn', code: 'tz_differs', detail: 'Homey A, Tibber B' },
      { group: 'charts', name: '', state: 'ok', code: 'chart_ok', detail: '1700000000000' },
      { group: 'pairing', name: '', state: 'warn', code: 'pair_problems', detail: 'device,smart' },
    ],
  };
  const out = context.renderCheck(home, L);
  assert.ok(out.includes('Forecast &lt;b&gt;') && !out.includes('<b>'));
  assert.ok(out.includes(L.chk_value_token));
  assert.ok(out.includes(`${L.chk_tz_differs}: Homey A, Tibber B`));
  assert.ok(out.includes(L.chk_p_device) && out.includes(L.chk_p_smart));
  assert.match(out, /check-warn/);
  assert.strictEqual(context.renderCheck({ checkup: [] }, L), '');
});
