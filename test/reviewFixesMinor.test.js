'use strict';

// The smaller faults from the code review.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { levelOf } = require('../lib/carChecks');
const { anonymize } = require('../lib/anonymize');
const { exportCsv } = require('../lib/csv');
const { makeHomey } = require('./helpers/homey-stub');
const GridRewardDevice = require('../drivers/grid-reward/device');

test('no level is not 0 %', () => {
  for (const value of [null, undefined, '', '  ', false, true, 'x']) assert.strictEqual(levelOf(value), null, String(value));
  assert.deepStrictEqual([levelOf(0), levelOf('0'), levelOf('55.4'), levelOf(120)], [0, 0, 55, 100]);
});

test('a new kind of device is anonymised too', () => {
  const [out] = anonymize([{
    t: 1,
    tz: 'Europe/Stockholm',
    status: { homeId: 'home-abc', flexDevices: [{ kind: 'heatpump', heatPumpId: 'hp-serial-4711', shortName: 'Storgatan 5' }] },
  }]);
  assert.deepStrictEqual(out.status.flexDevices[0], { kind: 'heatpump', heatPumpId: 'device-1', shortName: 'Device' });
});

test('a text in the CSV file is not read as a formula, and a negative number stays', () => {
  const homey = makeHomey();
  homey.drivers.registry['grid-reward'] = {
    getDevices: () => [{
      getName: () => '=1+1',
      getData: () => ({ id: 'h1' }),
      getHistory: () => [{
        startedAt: 1e12, endedAt: 1e12 + 60000, reward: 1, minutes: 1, reason: '@SUM(A1)', net: -2,
      }],
    }],
  };
  const row = exportCsv({ homey, kind: 'sessions' }).csv.split('\r\n')[1];
  assert.ok(row.startsWith("'=1+1,"), row);
  assert.match(row, /,-2\.00,/);
  assert.match(row, /,'@/i);
});

test('yesterday is the date before today, also the night the clocks go forward', async (t) => {
  // 00:30 on 29 March 2027 in Stockholm: 24 hours back is still the 27th.
  t.mock.method(Date, 'now', () => Date.parse('2027-03-28T22:30:00Z'));
  const homey = makeHomey();
  const home = new GridRewardDevice({ homey, data: { id: 'h1' }, capabilities: {} });
  home.hasCapability = () => true;
  home.getDays = () => [{ date: '2027-03-28', reward: 7 }, { date: '2027-03-27', reward: 3 }];
  await home._initYesterday();
  assert.strictEqual(home.getCapabilityValue('grid_reward_yesterday'), 7);
});
