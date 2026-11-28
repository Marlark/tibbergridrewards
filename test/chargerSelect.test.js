'use strict';

// tools/charger-select.js: the only tool that writes. Fake Tibber only.

require('./helpers/setup');

const test = require('node:test');
const { PassThrough } = require('stream');
const assert = require('node:assert');
const {
  SELECT_MUTATION, readState, makeWriter, makeAliases, runTest, restore, parseArgs, requireTerminal, checkEarlierStart, askLine,
} = require('../tools/charger-select');

const EV = 'ev-id-000001';
const DUMMY = 'dummy-id-0002';

/** works(key, state, value): what this fake Tibber does with a write. */
function fake(works) {
  const state = { selected: EV, saved: EV };
  const sent = [];
  const client = {
    query: async (q, v) => {
      if (/\bmutation\b/.test(q)) {
        assert.strictEqual(q, SELECT_MUTATION);
        const [{ key, value }] = v.settings;
        sent.push(`${key}=${value}`);
        works(key, state, value);
        return {};
      }
      return {
        me: {
          home: {
            vehicleCharger: {
              vehicles: [EV, DUMMY].map((id) => ({ id, name: `name of ${id}`, isPreferred: id === state.selected })),
              userSettings: [{ key: 'preferredVehicleId', value: state.saved }],
            },
          },
        },
      };
    },
  };
  return { client, state, sent };
}

async function run(works, { answers = () => true, dryRun = false } = {}) {
  const f = fake(works);
  const where = { homeId: 'h', chargerId: 'c' };
  const read = () => readState(f.client.query, where);
  const log = [];
  const questions = [];
  const io = {
    say: () => {},
    wait: async () => {},
    confirm: async (q) => { questions.push(q); return answers(questions.length); },
    log: (e) => log.push(e),
  };
  const before = { ...where, selected: [EV], saved: EV };
  const write = makeWriter(f.client, { ...where, allowed: { vehicles: [EV, DUMMY], saved: [EV] } });
  const result = await runTest({
    read, write, io, plugged: () => ({ [EV]: f.state.selected === EV, [DUMMY]: f.state.selected === DUMMY }), before, target: DUMMY, alias: makeAliases([{ id: EV }, { id: DUMMY }]), dryRun,
  });
  return {
    ...f, result, log, questions, io, read, write, before,
  };
}

test('selectPreferredVehicle alone works: B and C are never sent, and it is put back', async () => {
  const r = await run((key, s, v) => { if (key === 'selectPreferredVehicle') s.selected = v; });
  assert.deepStrictEqual(r.sent, [`selectPreferredVehicle=${DUMMY}`, `selectPreferredVehicle=${EV}`]);
  assert.deepStrictEqual(r.result, { changedBy: 'A', switched: { A: { switchedAfterS: 0, wentBackAfterS: null } }, restored: true });
  const a = r.log.filter((e) => e.step === 'A' && 'secondsAfter' in e);
  assert.deepStrictEqual(a.map((e) => e.secondsAfter), [0, 2, 5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 90, 120, 180]);
  assert.deepStrictEqual(r.log.filter((e) => ['before', 'after-pause', 'at-end'].includes(e.step)).map((e) => e.step), ['before', 'after-pause', 'at-end']);
  assert.deepStrictEqual(a[0].selected, ['car-2']);
  assert.deepStrictEqual(a[0].pluggedInGridRewards, { 'car-1': false, 'car-2': true });
  const text = JSON.stringify(r.log);
  assert.ok(!text.includes(EV) && !text.includes(DUMMY) && !text.includes('name of'));
});

test('only the saved car switches it: A, then B, and both values are put back', async () => {
  const r = await run((key, s, v) => {
    if (key === 'preferredVehicleId') {
      s.saved = v;
      s.selected = v;
    }
  });
  assert.deepStrictEqual(r.sent, [`selectPreferredVehicle=${DUMMY}`, `preferredVehicleId=${DUMMY}`, `preferredVehicleId=${EV}`]);
  assert.strictEqual(r.result.changedBy, 'B');
  assert.strictEqual(r.result.restored, true);
});

test('tokko order: it takes B and then C', async () => {
  const r = await run((key, s, v) => {
    if (key === 'preferredVehicleId') s.saved = v;
    else if (s.saved === v) s.selected = v;
  });
  assert.strictEqual(r.result.changedBy, 'C');
  assert.deepStrictEqual(r.sent, [
    `selectPreferredVehicle=${DUMMY}`, `preferredVehicleId=${DUMMY}`, `selectPreferredVehicle=${DUMMY}`,
    `preferredVehicleId=${EV}`, `selectPreferredVehicle=${EV}`,
  ]);
  assert.strictEqual(r.result.restored, true);
});

// As in the real test of 2026-11-28: nothing selected, then the other car, then back.
test('a change that does not last is reported as such', async () => {
  let reads = null;
  const r = await disturbed((ctx, o) => {
    const { read, write } = o;
    o.write = async (key, value) => {
      await write(key, value);
      reads = value === DUMMY && key === 'selectPreferredVehicle' ? 0 : null;
    };
    o.read = async () => {
      const s = await read();
      if (reads === null) return { ...s, selected: [EV] };
      reads += 1;
      if (reads === 1) return { ...s, selected: [] };
      return { ...s, selected: reads <= 6 ? [DUMMY] : [EV] };
    };
    o.io.confirm = async () => true;
  });
  assert.strictEqual(r.result.changedBy, null);
  assert.deepStrictEqual(r.result.switched.A, { switchedAfterS: 2, wentBackAfterS: 25 });
});

test('saying no sends nothing, and so does a dry run', async () => {
  const no = await run(() => {}, { answers: () => false });
  assert.deepStrictEqual(no.sent, []);
  const dry = await run(() => {}, { dryRun: true });
  assert.deepStrictEqual(dry.sent, []);
  assert.deepStrictEqual(dry.questions, []);
  assert.deepStrictEqual(dry.log.filter((e) => e.wouldSend).map((e) => e.wouldSend.key), ['selectPreferredVehicle', 'preferredVehicleId', 'selectPreferredVehicle']);
});

test('saying no to the next step still puts back what was written', async () => {
  const r = await run((key, s, v) => { if (key === 'preferredVehicleId') s.saved = v; }, {
    answers: (n) => n !== 3, // A yes, B yes, C no, then yes to the rest
  });
  assert.deepStrictEqual(r.sent, [`selectPreferredVehicle=${DUMMY}`, `preferredVehicleId=${DUMMY}`, `preferredVehicleId=${EV}`]);
  assert.strictEqual(r.result.restored, true);
});

test('a rejected write is noted, and a way back that fails is reported', async () => {
  const r = await run((key, s, v) => {
    if (v === EV) throw new Error('unknown key');
    if (key === 'selectPreferredVehicle') s.selected = v;
  });
  assert.strictEqual(r.result.restored, false);
  assert.ok(r.log.some((e) => e.error === 'unknown key'));
});

test('--restore puts back the stored state', async () => {
  const r = await run(() => {}, { answers: () => false });
  r.state.selected = DUMMY;
  r.state.saved = DUMMY;
  r.io.confirm = async () => true;
  const works = fake((key, s, v) => { s.selected = v; if (key === 'preferredVehicleId') s.saved = v; });
  works.state.selected = DUMMY;
  works.state.saved = DUMMY;
  const ok = await restore({
    read: () => readState(works.client.query, r.before),
    write: makeWriter(works.client, { homeId: 'h', chargerId: 'c', allowed: { vehicles: [EV, DUMMY], saved: [EV] } }),
    io: r.io,
    before: r.before,
    alias: makeAliases([{ id: EV }, { id: DUMMY }]),
  });
  assert.strictEqual(ok, true);
  assert.deepStrictEqual(works.sent, [`preferredVehicleId=${EV}`]);
});

const works = (key, s, v) => {
  s.selected = v;
  if (key === 'preferredVehicleId') s.saved = v;
};

/** Like run(), but with io and read that can be disturbed. */
async function disturbed(change) {
  const f = fake((key, s, v) => { if (key === 'preferredVehicleId') s.saved = v; else s.selected = v; });
  const where = { homeId: 'h', chargerId: 'c' };
  const ctx = {
    ...f, said: [], before: { ...where, selected: [EV], saved: EV }, stop: false,
  };
  const io = {
    say: (x) => ctx.said.push(x), wait: async () => {}, confirm: async () => true, log: () => {}, stopped: () => ctx.stop,
  };
  const read = () => readState(f.client.query, where);
  const options = {
    read, write: makeWriter(f.client, { ...where, allowed: { vehicles: [EV, DUMMY], saved: [EV] } }), io, plugged: () => null, before: ctx.before, target: DUMMY, alias: makeAliases([{ id: EV }, { id: DUMMY }]),
  };
  change(ctx, options);
  return { ...ctx, result: await runTest(options) };
}

test('a report that cannot be written does not stop the way back', async () => {
  const r = await disturbed((ctx, o) => { o.io.log = () => { throw new Error('EBUSY'); }; });
  assert.strictEqual(r.state.selected, EV);
  assert.strictEqual(r.result.restored, true);
});

test('Ctrl+C during the test: no further test steps, but the way back runs', async () => {
  const r = await disturbed((ctx, o) => { o.io.wait = async () => { ctx.stop = true; }; });
  assert.deepStrictEqual(r.sent, [`selectPreferredVehicle=${DUMMY}`, `selectPreferredVehicle=${EV}`]);
  assert.strictEqual(r.result.restored, true);
});

test('reads that fail do not stop putting back', async () => {
  const f = fake(works);
  f.state.selected = DUMMY;
  f.state.saved = DUMMY;
  let reads = 0;
  const where = { homeId: 'h', chargerId: 'c' };
  const ok = await restore({
    read: () => {
      reads += 1;
      if (reads <= 6) return Promise.reject(new Error('timeout'));
      return readState(f.client.query, where);
    },
    write: makeWriter(f.client, { ...where, allowed: { vehicles: [EV, DUMMY], saved: [EV] } }),
    io: {
      say: () => {}, wait: async () => {}, confirm: async () => true, log: () => {},
    },
    before: { ...where, selected: [EV], saved: EV },
    alias: makeAliases([{ id: EV }, { id: DUMMY }]),
  });
  assert.strictEqual(ok, true);
  assert.deepStrictEqual(f.sent, [`preferredVehicleId=${EV}`, `selectPreferredVehicle=${EV}`]);
});

test('without a saved car, the saved car is never written', async () => {
  const r = await disturbed((ctx, o) => {
    o.before = { ...ctx.before, saved: null };
    o.write = async (key, value) => { ctx.sent.push(`${key}=${value}`); };
  });
  assert.ok(r.sent.every((x) => !x.startsWith('preferredVehicleId')));
});

test('a question closed with Ctrl+C or Ctrl+D ends as "no", it does not stay open', async () => {
  for (const key of ['\x03', '\x04']) {
    const input = new PassThrough();
    let interrupted = 0;
    const answer = askLine('Send? ', () => { interrupted += 1; }, { input, output: new PassThrough() });
    input.write(key);
    assert.strictEqual(await answer, '');
    assert.strictEqual(interrupted, 1);
  }
  const input = new PassThrough();
  let interrupted = 0;
  const answer = askLine('Send? ', () => { interrupted += 1; }, { input, output: new PassThrough() });
  input.write('ja\r');
  assert.strictEqual(await answer, 'ja');
  assert.strictEqual(interrupted, 0);
});

test('--out cannot overwrite the starting state', () => {
  assert.throws(() => parseArgs(['--out', 'recordings/charger-select-before.json']), /starting state/);
});

test('the writer refuses other settings and other values, without calling Tibber', async () => {
  let called = 0;
  const write = makeWriter({ query: async () => { called += 1; } }, { homeId: 'h', chargerId: 'c', allowed: { vehicles: [EV], saved: ['zeros'] } });
  await assert.rejects(write('isCableLockPermanent', EV), /unknown setting/);
  await assert.rejects(write('preferredVehicleId', 'someone-else'), /not a car on this charger/);
  await assert.rejects(write('selectPreferredVehicle', 'zeros'), /not a car on this charger/);
  assert.strictEqual(called, 0);
  await write('preferredVehicleId', 'zeros'); // putting back the saved value
  assert.strictEqual(called, 1);
});

test('arguments, and no writing without a terminal', () => {
  assert.deepStrictEqual(parseArgs(['--dry-run', '--out', 'recordings/x.json']), { dryRun: true, restore: false, out: 'recordings/x.json' });
  assert.throws(() => parseArgs(['--yes']), /Usage/);
  assert.throws(() => parseArgs(['--dry-run', '--restore']), /not both/);
  assert.throws(() => requireTerminal({ isTTY: false }), /terminal/);
  requireTerminal({ isTTY: true });
});

test('an earlier starting state is not overwritten while the charger differs from it', () => {
  const start = { chargerId: 'c', selected: [EV], saved: EV };
  checkEarlierStart(null, start);
  checkEarlierStart(start, start);
  checkEarlierStart({ ...start, chargerId: 'other', saved: DUMMY }, start);
  assert.throws(() => checkEarlierStart(start, { ...start, saved: DUMMY }), /--restore/);
});
