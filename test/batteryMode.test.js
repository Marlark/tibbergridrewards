'use strict';

// The tool that tries the battery mode write (tools/battery-mode.js).

require('./helpers/setup');

const test = require('node:test');
const assert = require('node:assert');
const {
  BATTERY_QUERY, BATTERY_MODE_QUERY, SET_BATTERY_MODE,
} = require('../lib/battery');
const {
  SUPPORTED_QUERY, NOT_A_MODE, READ_BACK_TRIES, makeSend, run, parseArgs,
} = require('../tools/battery-mode');

const BATTERY = { id: 'dddddddd-1111-2222-3333-444444444444', homeId: 'aaaaaaaa-1111-2222-3333-444444444444' };
const ok = (data) => ({ status: 200, data, errors: [] });
const refused = (message, status = 200) => ({ status, data: null, errors: [{ message }] });
const inBattery = (battery, home = {}) => ok({ me: { home: { battery, ...home } } });

/**
 * A pretend Tibber. onWrite(mode, n) may return an answer or throw; by default the
 * write is accepted and carried out.
 */
function fakeTibber({
  mode = 'SMART_EARNINGS', allowed = ['BASIC', 'SMART_EARNINGS'], activity = 'IdleWithUpcomingLowPrice', onWrite = () => null,
  secondary = null, earlier = null,
} = {}) {
  const state = { mode, activity, writes: [] };
  const send = async (query, variables) => {
    if (query === BATTERY_MODE_QUERY) return inBattery({ currentOperationMode: { value: state.mode } });
    if (query === SUPPORTED_QUERY) {
      return inBattery({ supportedOperationModes: allowed.map((value) => ({ value, enabled: true })) });
    }
    if (query === BATTERY_QUERY) {
      const item = (code, from, second) => ({
        from, to: null, reason: { __typename: `HomeBattery${code}` }, secondaryReason: second ? { __typename: `HomeBattery${second}` } : null,
      });
      // The first open interval is the current activity; an earlier one may still run.
      const items = state.activity ? [item(state.activity, '2026-11-30T19:00:00Z', secondary)] : [];
      if (earlier) items.push(item(earlier, '2026-11-30T18:00:00Z'));
      return inBattery({}, { batteryActivityHistory: { items } });
    }
    assert.strictEqual(query, SET_BATTERY_MODE);
    assert.deepStrictEqual([variables.homeId, variables.deviceId], [BATTERY.homeId, BATTERY.id]);
    state.writes.push(variables.operationMode);
    const own = onWrite(variables.operationMode, state.writes.length, state);
    if (own) return own;
    state.mode = variables.operationMode;
    return ok({ me: { home: { battery: { setCurrentOperationMode: { currentOperationMode: state.mode } } } } });
  };
  return { send, state };
}

async function go(step, tibber, { typed = null } = {}) {
  const lines = [];
  const asked = [];
  const guards = [];
  const result = await run({
    step,
    send: tibber.send,
    battery: BATTERY,
    log: (text) => lines.push(text),
    confirm: async (question) => {
      asked.push(question);
      return typed === null ? question.split(' ')[1] : typed;
    },
    pause: async () => {},
    clock: () => Date.parse('2026-11-30T19:30:00Z'),
    guard: (on) => guards.push(on),
  });
  return {
    result, text: lines.join('\n'), asked, guards,
  };
}

const coercion = (m) => refused(`Variable "$operationMode" got invalid value "${m}"`, 400);

test('check sends only a mode that does not exist, after the typed word, and reads the mode again', async () => {
  const good = fakeTibber({ onWrite: coercion });
  const r = await go('check', good);
  assert.deepStrictEqual(good.state.writes, [NOT_A_MODE]);
  assert.strictEqual(r.result, true);
  assert.match(r.text, /Mode before: SMART_EARNINGS\. Mode after: SMART_EARNINGS/);
  assert.match(r.text, /form of the write looks right/);

  for (const options of [{ typed: 'yes' }, { typed: '' }]) {
    const quiet = fakeTibber({ onWrite: coercion });
    await go('check', quiet, options);
    assert.deepStrictEqual(quiet.state.writes, []);
  }
  const busy = fakeTibber({ activity: 'ChargingForGridRewards' });
  await go('check', busy);
  assert.deepStrictEqual(busy.state.writes, []);

  const wrongForm = fakeTibber({ onWrite: () => refused('Cannot query field "setCurrentOperationMode" on type "HomeBattery".', 400) });
  assert.match((await go('check', wrongForm)).text, /Do not go on/);
  // An error from running it, not from checking the input.
  const ran = fakeTibber({ onWrite: (m) => ({ status: 200, data: null, errors: [{ message: `failed for ${m}`, path: ['me'] }] }) });
  assert.strictEqual((await go('check', ran)).result, false);
  const changed = fakeTibber({
    onWrite: (m, n, state) => {
      state.mode = 'BASIC';
      return coercion(m);
    },
  });
  const moved = await go('check', changed);
  assert.strictEqual(moved.result, false);
  assert.match(moved.text, /CHECK THE BATTERY.*TURN ON SMART CONTROL/);
  const accepted = fakeTibber({ onWrite: () => ok({ me: {} }) });
  assert.match((await go('check', accepted)).text, /UNEXPECTED/);
});

test('nothing is written unless the mode is typed exactly', async () => {
  for (const step of ['same', 'toggle']) {
    for (const typed of ['', 'y', 'yes', 'basic', 'smart_earnings']) {
      const tibber = fakeTibber();
      const r = await go(step, tibber, { typed });
      assert.deepStrictEqual(tibber.state.writes, [], `${step} "${typed}"`);
      assert.strictEqual(r.result, false);
    }
  }
});

test('refused: during Grid Rewards, with an unknown mode, activity or target', async () => {
  const cases = [
    [{ activity: 'DischargingForGridRewards' }, /works for Grid Rewards/],
    [{ activity: 'IdleForGridRewards' }, /works for Grid Rewards/],
    [{ activity: 'DischargingForGridReward' }, /works for Grid Rewards/],
    [{ secondary: 'ChargingForGridRewards' }, /works for Grid Rewards/],
    [{ earlier: 'ChargingForGridRewards' }, /works for Grid Rewards/],
    [{ activity: 'SomethingNew' }, /does not know the activity/],
    [{ activity: '' }, /cannot be ruled out/],
    [{ mode: null }, /does not say which mode/],
    [{ allowed: ['BASIC'] }, /may not be possible to switch back/],
    [{ allowed: ['SMART_EARNINGS'] }, /no single other mode/],
  ];
  for (const [options, why] of cases) {
    const tibber = fakeTibber(options);
    const r = await go('toggle', tibber);
    assert.deepStrictEqual(tibber.state.writes, [], String(why));
    assert.match(r.text, why);
    assert.strictEqual(r.asked.length, 0, 'not even asked');
  }
});

test('a session that starts while the question is open stops the write', async () => {
  const tibber = fakeTibber();
  const lines = [];
  await run({
    step: 'same',
    send: tibber.send,
    battery: BATTERY,
    log: (text) => lines.push(text),
    confirm: async () => {
      tibber.state.activity = 'ChargingForGridRewards';
      return 'SMART_EARNINGS';
    },
    pause: async () => {},
  });
  assert.deepStrictEqual(tibber.state.writes, []);
  assert.match(lines.join('\n'), /works for Grid Rewards/);
});

test('same writes the current mode once', async () => {
  const tibber = fakeTibber();
  const r = await go('same', tibber);
  assert.deepStrictEqual(tibber.state.writes, ['SMART_EARNINGS']);
  assert.strictEqual(r.result, true);

  const no = fakeTibber({ onWrite: () => refused('Not allowed') });
  const failed = await go('same', no);
  assert.deepStrictEqual(no.state.writes, ['SMART_EARNINGS'], 'not tried again');
  assert.strictEqual(failed.result, false);
  assert.match(failed.text, /Not allowed/);
});

test('toggle switches and switches back', async () => {
  const tibber = fakeTibber();
  const r = await go('toggle', tibber);
  assert.deepStrictEqual(tibber.state.writes, ['BASIC', 'SMART_EARNINGS']);
  assert.strictEqual(tibber.state.mode, 'SMART_EARNINGS');
  assert.strictEqual(r.result, true);
  assert.deepStrictEqual(r.guards, [true, false]);
  assert.match(r.text, /may be in BASIC. Keep this window open/);
  assert.ok(!r.text.includes('NOT CONFIRMED'));
});

test('toggle: a switch that never shows is reported, and the switch back still runs', async () => {
  const tibber = fakeTibber({ onWrite: (m, n) => (n === 1 ? ok({ me: {} }) : null) }); // accepted, not carried out
  const r = await go('toggle', tibber);
  assert.deepStrictEqual(tibber.state.writes, ['BASIC', 'SMART_EARNINGS']);
  assert.strictEqual(r.result, false);
  assert.match(r.text, /BASIC did not show/);
});

test('toggle: no answer to the first write still switches back', async () => {
  const tibber = fakeTibber({
    onWrite: (m, n, state) => {
      if (n !== 1) return null;
      state.mode = m; // carried out, but the answer was lost
      throw new Error('timeout');
    },
  });
  const r = await go('toggle', tibber);
  assert.deepStrictEqual(tibber.state.writes, ['BASIC', 'SMART_EARNINGS']);
  assert.strictEqual(tibber.state.mode, 'SMART_EARNINGS');
  assert.strictEqual(r.result, false);
});

test('toggle: a failed switch back is tried once and says what to do by hand', async () => {
  const tibber = fakeTibber({ onWrite: (m, n) => (n === 2 ? refused('Down') : null) });
  const r = await go('toggle', tibber);
  assert.deepStrictEqual(tibber.state.writes, ['BASIC', 'SMART_EARNINGS']);
  assert.strictEqual(r.result, false);
  assert.match(r.text, /TURN ON SMART CONTROL IN THE TIBBER APP NOW.*SMART_EARNINGS/);
});

test('toggle: a first write that arrives after the switch back is noticed', async () => {
  let reads = 0;
  const tibber = fakeTibber({ onWrite: (m, n) => (n === 1 ? ok({ me: {} }) : null) });
  const send = async (query, variables) => {
    // The late write lands a few reads after the switch back.
    if (query === BATTERY_MODE_QUERY && tibber.state.writes.length === 2) {
      reads += 1;
      if (reads === 5) tibber.state.mode = 'BASIC';
    }
    return tibber.send(query, variables);
  };
  const r = await go('toggle', { send });
  assert.strictEqual(r.result, false);
  assert.match(r.text, /changed to BASIC[\s\S]*THE SWITCH BACK IS NOT CONFIRMED\. TURN ON/);
});

test('toggle from BASIC: the text says to turn smart control off', async () => {
  const tibber = fakeTibber({ mode: 'BASIC', onWrite: (m, n) => (n === 2 ? refused('Down') : null) });
  const r = await go('toggle', tibber);
  assert.deepStrictEqual(tibber.state.writes, ['SMART_EARNINGS', 'BASIC']);
  assert.match(r.text, /THE SWITCH BACK IS NOT CONFIRMED\. TURN OFF SMART CONTROL.*BASIC/);
});

test('reading back also ends after about a minute when Tibber is slow', async () => {
  const tibber = fakeTibber({ onWrite: () => ok({ me: {} }) });
  let now = Date.parse('2026-11-30T19:30:00Z');
  let reads = 0;
  await run({
    step: 'toggle',
    send: async (query, variables) => {
      if (query === BATTERY_MODE_QUERY && tibber.state.writes.length === 1) {
        reads += 1;
        now += 15000;
      }
      return tibber.send(query, variables);
    },
    battery: BATTERY,
    log: () => {},
    confirm: async () => 'BASIC',
    pause: async () => {},
    clock: () => now,
  });
  assert.strictEqual(reads, 5);
});

test('toggle: reading that keeps failing after the write still switches back', async () => {
  const tibber = fakeTibber();
  let broken = false;
  let reads = 0;
  const send = async (query, variables) => {
    if (query === SET_BATTERY_MODE) broken = variables.operationMode === 'BASIC';
    if (broken && query === BATTERY_MODE_QUERY) {
      reads += 1;
      return refused('Circuit breaker open');
    }
    return tibber.send(query, variables);
  };
  const r = await go('toggle', { send });
  assert.strictEqual(reads, READ_BACK_TRIES);
  assert.deepStrictEqual(tibber.state.writes, ['BASIC', 'SMART_EARNINGS']);
  assert.strictEqual(r.result, false);
});

test('ids in Tibber\'s texts are hidden', async () => {
  const tibber = fakeTibber({ onWrite: () => refused(`No battery ${BATTERY.id} for anna@example.com`) });
  const r = await go('same', tibber);
  assert.ok(!r.text.includes('dddddddd') && !r.text.includes('anna@'), r.text);
});

test('only the one mutation gets through, and Tibber\'s text is kept on HTTP 400', async () => {
  let fetched = 0;
  const send = makeSend({ getToken: async () => 'token' }, async () => {
    fetched += 1;
    return { status: 400, json: async () => ({ errors: [{ message: 'bad value' }] }) };
  });
  await assert.rejects(send('mutation X { me { setVehicleSettings { __typename } } }'), /no other mutation/);
  assert.strictEqual(fetched, 0);
  assert.deepStrictEqual(await send(SET_BATTERY_MODE, {}), { status: 400, data: null, errors: [{ message: 'bad value' }] });
});

test('arguments: one step or --dry-run, nothing else', () => {
  assert.deepStrictEqual(parseArgs(['toggle']), { step: 'toggle', dryRun: false });
  assert.deepStrictEqual(parseArgs(['--dry-run']), { step: null, dryRun: true });
  for (const bad of [[], ['write'], ['same', 'toggle'], ['toggle', '--yes']]) {
    assert.throws(() => parseArgs(bad), /Usage/);
  }
});
