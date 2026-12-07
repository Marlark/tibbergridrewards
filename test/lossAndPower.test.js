'use strict';

// #16 the battery's measured loss, and #13 the car's charging power from the charger's meter. Made-up figures.

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const { makeHomey } = require('./helpers/homey-stub');
const batteryLoss = require('../lib/batteryLoss');
const {
  addReading, dayPeaks, keepPeaks, suggestedKw,
} = require('../lib/chargerMeter');
const FlexDevice = require('../drivers/flex-device/device');

const Q = 15 * 60 * 1000;
const H = 3600 * 1000;
const DAY = Date.parse('2026-12-06T23:00:00Z'); // local midnight in Stockholm
const iso = (ms) => new Date(ms).toISOString();

/** A day of quarters: charge 2 kWh/quarter for 8 quarters, then discharge; 10 kWh battery, 10 % loss. */
function day(start, { cap = 10, loss = 0.1, socStart = 20 } = {}) {
  const flow = [];
  const soc = [];
  let level = socStart;
  for (let i = 0; i < 24; i += 1) {
    const t = start + i * Q;
    soc.push({ time: iso(t), soc: level });
    if (i < 8) {
      flow.push({ time: iso(t), charged: 1000, discharged: 0 }); // Wh
      level += ((1 * (1 - loss)) / cap) * 100;
    } else if (i < 16) {
      flow.push({ time: iso(t), charged: 0, discharged: 900 });
      level -= (0.9 / cap) * 100;
    } else {
      flow.push({ time: iso(t), charged: 0, discharged: 0 });
    }
  }
  soc.push({ time: iso(start + 24 * Q), soc: level });
  return { flow, soc };
}

test('#16: a day\'s sample counts only quarters with a charge level at both ends, and only in the day', () => {
  const { flow, soc } = day(DAY);
  const s = batteryLoss.sampleOf({ flow, soc, now: DAY + 2 * 24 * H, from: DAY, to: DAY + 24 * H });
  assert.deepStrictEqual(s, { charged: 8, discharged: 7.2, socChange: 0, quarters: 24 });
  // A missing charge level drops the quarters on either side of it, not the whole day.
  const gap = batteryLoss.sampleOf({ flow, soc: soc.filter((_, i) => i !== 3), now: DAY + 2 * 24 * H });
  assert.strictEqual(gap.quarters, 22);
  assert.strictEqual(gap.charged, 6);
  // Quarters less than 30 minutes old may still change: not counted yet.
  assert.strictEqual(batteryLoss.sampleOf({ flow, soc, now: DAY + 3 * Q }).quarters, 1);
  assert.strictEqual(batteryLoss.sampleOf({ flow, soc, now: DAY + 2 * 24 * H, from: DAY + H }).quarters, 20);
});

test('#16: the loss over the days, and why there is none', () => {
  const one = { charged: 8, discharged: 7.2, socChange: 0 };
  const days = Array.from({ length: 5 }, (_, i) => ({ date: `2026-12-0${i + 1}`, ...one }));
  assert.deepStrictEqual(batteryLoss.lossOf(days, 10, true), { loss: 0.1, percent: 10, days: 5, charged: 40 });
  assert.strictEqual(batteryLoss.lossOf(days, 10, null).percent, 10, 'a unit check not done yet does not block');
  // Energy still in the battery is not loss: 5 days × 7.2 % points of 10 kWh = 3.6 kWh stored.
  const stored = days.map((d) => ({ ...d, discharged: 6.48, socChange: 7.2 }));
  assert.strictEqual(batteryLoss.lossOf(stored, 10, true).percent, 10);
  assert.deepStrictEqual(batteryLoss.lossOf(days, 0, true), { unclear: 'capacity' });
  assert.deepStrictEqual(batteryLoss.lossOf(days, 10, false), { unclear: 'unit' });
  assert.strictEqual(batteryLoss.lossOf(days.slice(0, 4), 10, true).unclear, 'days');
  assert.strictEqual(batteryLoss.lossOf(days.map((d) => ({ ...d, charged: 3, discharged: 2.7 })), 10, true).unclear, 'days', 'too little energy');
  // A wrong capacity: more out than in.
  assert.strictEqual(batteryLoss.lossOf(days.map((d) => ({ ...d, socChange: 20 })), 10, true).unclear, 'range');
  assert.strictEqual(batteryLoss.lossOf([null, 'x', ...days], 10, true).days, 5, 'damaged samples are skipped');
});

test('#16: samples are kept per day, today replaced, at most 30, newest first', () => {
  let kept = [];
  for (let i = 1; i <= 35; i += 1) kept = batteryLoss.keep(kept, `2026-11-${String(i).padStart(2, '0')}`, { charged: 1, discharged: 1, socChange: 0, quarters: 4 });
  assert.strictEqual(kept.length, 30);
  assert.strictEqual(kept[0].date, '2026-11-35');
  kept = batteryLoss.keep(kept, '2026-11-35', { charged: 9, discharged: 1, socChange: 0, quarters: 8 });
  assert.strictEqual(kept[0].charged, 9);
  assert.strictEqual(kept.length, 30);
  assert.strictEqual(batteryLoss.keep(kept, '2026-12-01', { charged: 0, discharged: 0, socChange: 0, quarters: 0 }).length, 30, 'an empty day adds nothing');
  assert.deepStrictEqual(batteryLoss.keep('broken', '2026-12-01', null), []);
});

test('#16: the battery measures from its poll, shows the result in its settings, and never changes battery_loss', async () => {
  const homey = makeHomey();
  const battery = new FlexDevice({
    homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, settings: { battery_capacity: 10, battery_loss: 0 },
  });
  for (let i = 0; i < 5; i += 1) {
    const start = DAY - (4 - i) * 24 * H;
    const { flow, soc } = day(start);
    await battery._measureLoss({ actual: flow, actualSoc: soc }, { now: start + 2 * 24 * H, dayStart: start });
  }
  assert.strictEqual(battery.getStoreValue('lossSamples').length, 5);
  assert.deepStrictEqual(battery._lossResult(), { loss: 0.1, percent: 10, days: 5, charged: 40 });
  assert.ok(String(battery.getSetting('loss_check')).includes('10'), 'the text in the settings');
  assert.strictEqual(battery.getSetting('battery_loss'), 0, 'the setting is left alone');
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' }, settings: {} });
  await car._showLossCheck();
  assert.strictEqual(car.getSetting('loss_check'), undefined, 'a car shows no loss');
});

test('#13: the charging power per day from the meter, only windows of 15 minutes and 1 kWh', () => {
  let list = [];
  // 4.2 kW: 0.7 kWh every 10 minutes for two hours.
  for (let i = 0; i <= 12; i += 1) list = addReading(list, DAY + 8 * H + i * 10 * 60000, 100 + i * 0.7);
  const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
  assert.deepStrictEqual(dayPeaks(list, dayOf), [{ date: '2026-12-07', kw: 4.2 }]);
  // A short top-up (0.4 kWh) says nothing.
  let small = [];
  small = addReading(small, DAY, 50);
  small = addReading(small, DAY + 20 * 60000, 50.4);
  assert.deepStrictEqual(dayPeaks(small, dayOf), []);
  // A burst of delayed readings: 2 kWh in 5 minutes is not a 15-minute window.
  let burst = addReading([], DAY, 10);
  burst = addReading(burst, DAY + 5 * 60000, 12);
  assert.deepStrictEqual(dayPeaks(burst, dayOf), []);
  assert.deepStrictEqual(dayPeaks('broken', dayOf), []);
});

test('#13: the suggestion is the median of the days, kept for 14 days, damaged entries dropped', () => {
  let kept = {};
  for (let i = 1; i <= 20; i += 1) kept = keepPeaks(kept, [{ date: `2026-11-${String(i).padStart(2, '0')}`, kw: i % 2 ? 4 : 4.4 }]);
  assert.strictEqual(Object.keys(kept).length, 14);
  assert.deepStrictEqual(suggestedKw(kept), { kw: 4.2, days: 14 });
  assert.strictEqual(keepPeaks({ '2026-11-20': 6 }, [{ date: '2026-11-20', kw: 5 }])['2026-11-20'], 5, 'the new figure of a day replaces the old one');
  assert.deepStrictEqual(keepPeaks({ a: 'x', b: -1, c: 99 }, []), {});
  assert.strictEqual(suggestedKw({}), null);
  assert.deepStrictEqual(suggestedKw({ a: 3, b: 4, c: 11 }), { kw: 4, days: 3 });
});

test('#13: the car keeps the peaks from the meter card, shows the suggestion, and never changes car_kw', async () => {
  const homey = makeHomey();
  const car = new FlexDevice({ homey, data: { id: 'c1', homeId: 'h1', kind: 'vehicle' }, settings: { car_kw: 11 } });
  await car._showCarKwCheck();
  assert.strictEqual(car.getSetting('car_kw_check'), homey.__('car_kw_check.waiting'));
  const realNow = Date.now;
  try {
    for (let i = 0; i <= 12; i += 1) {
      Date.now = () => DAY + 8 * H + i * 10 * 60000;
      await car.setChargerMeter(100 + i * 0.7);
    }
  } finally {
    Date.now = realNow;
  }
  const peaks = car.getStoreValue('chargePeaks');
  assert.deepStrictEqual(Object.values(peaks), [4.2]);
  assert.ok(String(car.getSetting('car_kw_check')).includes('4.2') || String(car.getSetting('car_kw_check')).includes('4,2'));
  assert.strictEqual(car.getSetting('car_kw'), 11, 'the setting is left alone');
  const battery = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, settings: {} });
  await battery._showCarKwCheck();
  assert.strictEqual(battery.getSetting('car_kw_check'), undefined, 'a battery shows no charging power');
});

test('review #13: a reading that came late does not lift the day, since the day is the median of its windows', () => {
  let list = [];
  // 11 kW for two hours, a reading every 5 minutes; one reading is stamped 4 minutes late.
  for (let i = 0; i <= 24; i += 1) list = addReading(list, DAY + i * 5 * 60000 + (i === 12 ? 4 * 60000 : 0), 200 + (i * 11) / 12);
  const [{ kw }] = dayPeaks(list, () => 'd');
  assert.ok(kw >= 10.8 && kw <= 11.2, String(kw));
});

test('review #16: a unit check that fits another unit than Wh gives no figure', () => {
  const homey = makeHomey();
  const b = new FlexDevice({ homey, data: { id: 'b1', homeId: 'h1', kind: 'battery' }, settings: { battery_capacity: 10 } });
  b._store.lossSamples = Array.from({ length: 5 }, (_, i) => ({ date: `2026-12-0${i + 1}`, charged: 8, discharged: 7.2, socChange: 0 }));
  b._store.kwhSample = { date: '2026-12-05', swing: 40, raw: 4 }; // 4 kWh over 40 % of 10 kWh: the figure is kWh
  assert.deepStrictEqual(b._lossResult(), { unclear: 'unit' });
});
