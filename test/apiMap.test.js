'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  PROBES, DISCOVERY_QUERY, TYPE_QUERY, MAX_REQUESTS,
  buildQuery, periodRange, assertReadOnly, makeSend, suggestions, classify, findDevices,
  collect, redact, buildReport, summary, parseArgs, safeMessage, prune, deliver,
} = require('../tools/api-map');

const HOME_A = 'aaaaaaaa-1111-2222-3333-444444444444';
const HOME_B = 'bbbbbbbb-1111-2222-3333-444444444444';
const CAR = 'cccccccc-1111-2222-3333-444444444444';
const BATTERY = 'dddddddd-1111-2222-3333-444444444444';
const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);

const DISCOVERY = {
  me: {
    homes: [
      { id: HOME_A, gizmos: [{ id: CAR, type: 'ELECTRIC_VEHICLE' }] },
      {
        id: HOME_B,
        gizmos: [{ id: 'gr', type: 'GR_EARNINGS' }, { gizmos: [{ id: CAR, type: 'ELECTRIC_VEHICLE' }, { id: BATTERY, type: 'BATTERY' }] }],
      },
    ],
  },
};

const ok = (data) => ({ status: 200, data, errors: [] });
const errors = (...messages) => ({ status: 200, data: null, errors: messages.map((message) => ({ message })) });
const probe = (id) => PROBES.find((p) => p.id === id);

/** A pretend Tibber. answer(query, variables) may return nothing for the default. */
function fakeApi(answer = () => null) {
  const sent = [];
  const send = async (query, variables) => {
    assertReadOnly(query);
    sent.push({ query, variables });
    const own = answer(query, variables, sent.length);
    if (own) return own;
    if (query === DISCOVERY_QUERY) return ok(DISCOVERY);
    if (query === TYPE_QUERY) return ok({ __type: null });
    return errors('Cannot query field "x" on type "Home".');
  };
  return { send, sent };
}
const run = (api) => collect({ send: api.send, now: NOW, pause: async () => {} });

test('every probe is a query that declares exactly the variables it uses', () => {
  for (const p of PROBES) {
    const q = buildQuery(p);
    assert.doesNotThrow(() => assertReadOnly(q), p.id);
    assert.ok(q.startsWith('query Probe'), p.id);
    const header = q.slice(0, q.indexOf('{'));
    const declared = [...header.matchAll(/\$(\w+):/g)].map((m) => m[1]).sort();
    const used = [...new Set([...q.slice(header.length).matchAll(/\$(\w+)/g)].map((m) => m[1]))].sort();
    assert.deepStrictEqual(used, declared, p.id);
    assert.strictEqual(q.split('{').length, q.split('}').length, p.id);
  }
  assert.strictEqual(new Set(PROBES.map((p) => p.id)).size, PROBES.length);
});

test('nothing but a query gets through, and no request is made for anything else', async () => {
  assert.throws(() => assertReadOnly('mutation X { me { a } }'), /only reads/);
  assert.throws(() => assertReadOnly('subscription { vehicleState(vehicleId: "x") { id } }'), /only reads/);
  let fetched = 0;
  const send = makeSend({ getToken: async () => 'token' }, async () => { fetched += 1; });
  await assert.rejects(send('mutation { me { setVehicleSettings { __typename } } }'), /only reads/);
  assert.strictEqual(fetched, 0);
});

test('the answer is kept whole, also when Tibber says no with HTTP 400', async () => {
  const send = makeSend({ getToken: async () => 'token' }, async () => ({
    status: 400, json: async () => ({ errors: [{ message: 'Cannot query field "wallet" on type "Me".' }] }),
  }));
  const answer = await send('{ me { wallet { __typename } } }');
  assert.strictEqual(classify(probe('wallet'), answer), 'no such field');
  const html = makeSend({ getToken: async () => 'token' }, async () => ({ status: 500, json: async () => { throw new Error('not JSON'); } }));
  assert.strictEqual(classify(probe('wallet'), await html('{ me { id } }')), 'HTTP 500');
});

test('answers are sorted into what they say about the field', () => {
  const range = probe('car-range');
  const car = (battery) => ok({ me: { vehicle: { battery } } });
  assert.strictEqual(classify(range, car({ __typename: 'B', level: 50, estimatedRange: 210 })), 'ok');
  assert.strictEqual(classify(range, car({ __typename: 'B', level: null, estimatedRange: null })), 'exists, no value');
  assert.strictEqual(classify(range, car(null)), 'exists, no value');
  assert.strictEqual(classify(range, errors('Cannot query field "estimatedRange" on type "Battery".')), 'no such field');
  assert.match(classify(range, errors('Field "x" argument "id" of type "String!" is required, but it was not provided.')), /other arguments/);
  assert.match(classify(range, errors('Field "wallet" of type "Wallet" must have a selection of subfields.')), /other arguments/);
  assert.strictEqual(classify(range, errors('Home is not allowed to fetch this data')), 'not allowed');
  assert.strictEqual(classify(range, errors('gRPC service unavailable')), 'error while reading');
  assert.strictEqual(classify(range, { ...errors('boom'), data: { me: { vehicle: { battery: { level: 5 } } } } }), 'partly: some of it gave an error');
  assert.strictEqual(classify(probe('wallet'), ok({ me: { wallet: { __typename: 'Wallet' } } })), 'ok');
  assert.strictEqual(classify(probe('wallet'), ok({ me: { wallet: null } })), 'exists, no value');
});

test('names Tibber suggests are collected', () => {
  assert.deepStrictEqual(suggestions([
    { message: 'Cannot query field "payouts" on type "Home". Did you mean "payments" or "pushouts"?' },
    { message: 'Cannot query field "x" on type "Home".' },
  ]), ['payments', 'pushouts']);
});

test('months and the last day are the periods asked for', () => {
  assert.deepStrictEqual(periodRange('this', NOW), { from: '2026-11-01T00:00:00Z', to: '2026-12-01T00:00:00Z' });
  assert.deepStrictEqual(periodRange('last', Date.UTC(2027, 0, 3)), { from: '2026-12-01T00:00:00Z', to: '2027-01-01T00:00:00Z' });
  assert.deepStrictEqual(periodRange('day', NOW), { from: '2026-11-28T12:00:00Z', to: '2026-11-29T12:00:00Z' });
});

test('each car and battery is asked about once, in the home that has the most', async () => {
  const found = findDevices(DISCOVERY);
  assert.deepStrictEqual(found.vehicle, [{ id: CAR, homeId: HOME_B }]);
  assert.deepStrictEqual(found.battery, [{ id: BATTERY, homeId: HOME_B }]);
  const api = fakeApi();
  const collected = await run(api);
  const count = (scope) => collected.results.filter((r) => r.probe.scope === scope && !r.probe.needs).length;
  const probes = (scope) => PROBES.filter((p) => p.scope === scope && !p.needs).length;
  assert.strictEqual(count('vehicle'), probes('vehicle'));
  assert.strictEqual(count('home'), 2 * probes('home'));
  assert.strictEqual(count('battery'), probes('battery'));
  assert.strictEqual(collected.stopped, null);
  assert.ok(collected.requests < MAX_REQUESTS);
  const energy = api.sent.find((s) => s.query.includes('batteryTimeline'));
  assert.deepStrictEqual(energy.variables, {
    homeId: HOME_B, deviceId: BATTERY, from: '2026-11-28T12:00:00Z', to: '2026-11-29T12:00:00Z',
  });
});

test('the tool stops when Tibber says slow down or no longer lets it in', async () => {
  for (const status of [429, 401, 403]) {
    const api = fakeApi((q, v, n) => (n === 3 ? { status, data: null, errors: [] } : null));
    const collected = await run(api);
    assert.strictEqual(api.sent.length, 3);
    assert.match(collected.stopped, new RegExp(String(status)));
    assert.match(summary(buildReport(collected)), /NOT COMPLETE/);
  }
});

test('three requests without an answer end the run, a single one does not', async () => {
  const once = fakeApi();
  let calls = 0;
  const flaky = {
    send: async (q, v) => {
      calls += 1;
      if (calls === 3) throw new Error('timeout');
      return once.send(q, v);
    },
  };
  const collected = await run(flaky);
  assert.strictEqual(collected.stopped, null);
  assert.strictEqual(collected.results.filter((r) => r.result === 'no answer').length, 1);

  let tries = 0;
  const dead = {
    send: async (q) => {
      tries += 1;
      if (q === DISCOVERY_QUERY) return ok(DISCOVERY);
      throw new Error('offline');
    },
  };
  const ended = await run(dead);
  assert.strictEqual(tries, 4);
  assert.match(ended.stopped, /3 times/);
});

test('repeated server errors and a rate limit text also end the run', async () => {
  const broken = fakeApi((q) => (q === DISCOVERY_QUERY ? null : { status: 500, data: null, errors: [] }));
  assert.match((await run(broken)).stopped, /3 times/);
  assert.strictEqual(broken.sent.length, 4);
  const busy = fakeApi((q, v, n) => (n === 3 ? errors('Too many requests') : null));
  assert.match((await run(busy)).stopped, /too many/);
  assert.strictEqual(busy.sent.length, 3);
});

test('an argument or sub-type error is not called a missing field', () => {
  const p = probe('rewards-this-month');
  assert.match(classify(p, errors('Value "monthly" does not exist in "Resolution" enum. Did you mean the enum value "MONTHLY"?')), /other arguments/);
  assert.match(classify(p, errors('Variable "$from" of type "String!" used in position expecting type "DateTime!".')), /other arguments/);
  assert.match(classify(probe('car-state'), errors('Cannot query field "isAlive" on type "Vehicle". Did you mean to use an inline fragment on "ElectricVehicle"?')), /sub-type/);
});

test('a missing home or car, and an empty list, are not taken for an answer', () => {
  assert.match(classify(probe('car-range'), ok({ me: { vehicle: null } })), /not found/);
  assert.match(classify(probe('battery-info'), ok({ me: { home: null } })), /not found/);
  assert.strictEqual(classify(probe('invoices'), ok({ me: { home: { invoices: [] } } })), 'exists, no value');
  assert.strictEqual(classify(probe('invoices'), ok({ me: { home: { invoices: [{ __typename: 'Invoice' }] } } })), 'ok');
});

test('only a plain field can be taken out of a query', () => {
  const field = 'battery { __typename level estimatedRange canReadLevel }';
  assert.strictEqual(prune(field, ['canReadLevel']), 'battery { __typename level estimatedRange }');
  assert.strictEqual(prune(field, ['level', 'estimatedRange']), 'battery { __typename canReadLevel }');
  assert.strictEqual(prune(field, ['battery']), null);
  assert.strictEqual(prune('wallet { __typename }', ['wallet']), null);
  assert.strictEqual(prune('a { b }', ['b']), null);
  assert.strictEqual(prune('x(from: $from) { from to }', ['from']), 'x(from: $from) { to }');
});

test('one unknown field does not hide the others: the query is asked again without it', async () => {
  const api = fakeApi((query) => {
    if (!query.includes('estimatedRange')) return null;
    if (query.includes('canReadLevel')) return errors('Cannot query field "canReadLevel" on type "VehicleBattery".');
    return ok({ me: { vehicle: { battery: { __typename: 'VehicleBattery', level: 50, estimatedRange: 200 } } } });
  });
  const report = buildReport(await run(api));
  const range = report.probes.find((p) => p.id === 'car-range');
  assert.strictEqual(range.result, 'ok');
  assert.deepStrictEqual(range.noSuchField, ['canReadLevel']);
  assert.strictEqual(range.value.battery.estimatedRange, 200);
  assert.match(summary(report), /no such field: canReadLevel/);
});

test('a car is asked about directly under me, a battery under its home', () => {
  assert.ok(buildQuery(probe('car-range')).startsWith('query Probe($deviceId: String!) { me { vehicle(id: $deviceId) {'));
  assert.ok(buildQuery(probe('battery-info')).includes('me { home(id: $homeId) { battery(id: $deviceId) {'));
});

test('a field that cannot be taken out of the query is still named', async () => {
  const api = fakeApi((query) => (query.includes('vehicle(id') ? errors('Cannot query field "vehicle" on type "Me".') : null));
  const report = buildReport(await run(api));
  const range = report.probes.find((p) => p.id === 'car-range');
  assert.deepStrictEqual([range.result, range.noSuchField], ['no such field', ['vehicle']]);
  assert.match(summary(report), /car-range .*no such field: vehicle/);
});

test('a word as a device id does not stop the report', async () => {
  const data = { me: { homes: [{ id: HOME_A, gizmos: [{ id: 'consumption', type: 'CONSUMPTION' }, { id: CAR, type: 'ELECTRIC_VEHICLE' }] }] } };
  const report = buildReport(await run(fakeApi((q) => (q === DISCOVERY_QUERY ? ok(data) : null))));
  assert.ok(report.probes.some((p) => p.id === 'consumption-month'));
  assert.strictEqual(report.idsRemovedLate, undefined);
});

test('an id that slips through is replaced at the last check, and the run is kept', async () => {
  // A type list is passed on as Tibber wrote it: here with a car's id as a field name.
  const api = fakeApi((query, variables) => (query === TYPE_QUERY && variables.name === 'Query'
    ? ok({ __type: { name: 'Query', fields: [{ name: `car_${CAR}`, args: [], type: null }] } }) : null));
  const report = buildReport(await run(api));
  assert.ok(!JSON.stringify(report).includes(CAR));
  assert.strictEqual(report.types.Query[0].name, 'car_vehicle-1');
  assert.deepStrictEqual(report.idsRemovedLate, ['report.types.Query[0].name']);
  assert.match(summary(report), /replaced by its alias.*types.Query/);
});

test('strange answers do not lose the report', async () => {
  const api = fakeApi((query) => {
    if (query === TYPE_QUERY) return ok({ __type: { name: 'X', fields: [null, { name: 'a', args: [null], type: null }] } });
    if (query.includes('wallet')) return { status: 200, data: null, errors: [null, 'text'] };
    return null;
  });
  const collected = await run(api);
  assert.deepStrictEqual(collected.types.Query, [{ name: 'a', type: '?', args: [] }]);
  assert.doesNotThrow(() => buildReport(collected));
});

test('a report that cannot be saved is printed', () => {
  const printed = [];
  const quiet = { print: (t) => printed.push(t), warn: () => {} };
  assert.strictEqual(deliver('r', 'x.json', { ...quiet, write: () => {} }), true);
  assert.deepStrictEqual(printed, []);
  assert.strictEqual(deliver('r', 'x.json', { ...quiet, write: () => { throw new Error('locked'); } }), false);
  assert.strictEqual(deliver('r', null, quiet), false);
  assert.deepStrictEqual(printed, ['r', 'r']);
});

test('neither an id in a code field nor free text from Tibber is shown', async () => {
  const aliases = new Map([[CAR, 'vehicle-1']]);
  assert.strictEqual(redact(CAR, 'action', aliases), 'vehicle-1');
  assert.match(redact(`stop:${CAR}`, 'action', aliases), /hidden/);
  assert.match(redact('99999999-1111-2222-3333-444444444444', 'key', aliases), /hidden/);
  assert.match(redact('Anna Svensson', 'action', aliases), /hidden/);
  assert.strictEqual(redact('%', 'unit', aliases), '%');
  assert.match(safeMessage('Wallet of Anna Svensson is locked'), /hidden/);
  assert.match(safeMessage('Field day of Anna Svensson'), /hidden/);
  assert.strictEqual(safeMessage('Variable "$from" got invalid value "Storgatan"; bad'), 'Variable "$from" got invalid value <hidden>; bad');
  assert.strictEqual(safeMessage('Cannot query field "range" on type "Battery".'), 'Cannot query field "range" on type "Battery".');
  const api = fakeApi((q) => (q.includes('wallet') ? errors('Wallet of Anna Svensson is locked. Did you mean "Anna"?') : null));
  assert.ok(!JSON.stringify(buildReport(await run(api))).includes('Anna'));
});

test('the modes of the battery are asked for and their codes shown, all of them', () => {
  assert.ok(buildQuery(probe('battery-modes')).includes('battery(id: $deviceId) { currentOperationMode { value } supportedOperationModes { value enabled } }'));
  const codes = ['BASIC', 'SMART_EARNINGS', 'SMART_SELF_CONSUMPTION', 'ANOTHER_ONE'];
  const answer = {
    currentOperationMode: { value: 'SMART_EARNINGS' },
    supportedOperationModes: codes.map((value) => ({ value, enabled: value !== 'BASIC' })),
  };
  assert.deepStrictEqual(redact(answer), answer);
  // Only there: any other "value" stays hidden, and so does text that is not a code.
  assert.match(redact({ userSettings: [{ value: 'ANNA' }] }).userSettings[0].value, /hidden/);
  assert.match(redact({ currentOperationMode: { value: 'Anna Svensson' } }).currentOperationMode.value, /hidden/);
});

test('without the homes there is nothing to map', async () => {
  await assert.rejects(run({ send: async () => errors('gRPC service unavailable') }), /Could not read the homes: gRPC service unavailable/);
  await assert.rejects(run({ send: async () => errors('Access denied for Anna Svensson') }), (err) => !err.message.includes('Anna'));
  await assert.rejects(run({ send: async () => ({ status: 200, data: { me: { homes: [null] } }, errors: [null] }) }), /Could not read the homes/);
});

test('field lists are asked for the types met, and given up after two refusals', async () => {
  const answered = fakeApi((query, variables) => {
    if (query.includes('chargingStatus smartChargingStatus')) return ok({ me: { vehicle: { __typename: 'ElectricVehicle', isAlive: true } } });
    if (query !== TYPE_QUERY) return null;
    if (variables.name !== 'ElectricVehicle') return ok({ __type: null });
    return ok({
      __type: {
        name: 'ElectricVehicle',
        fields: [{
          name: 'trips', args: [{ name: 'from' }], type: { kind: 'NON_NULL', ofType: { kind: 'LIST', ofType: { kind: 'OBJECT', name: 'Trip' } } },
        }],
      },
    });
  });
  const collected = await run(answered);
  assert.deepStrictEqual(collected.types, { ElectricVehicle: [{ name: 'trips', type: '[Trip]!', args: ['from'] }] });
  assert.strictEqual(collected.typeError, null);

  const refused = fakeApi((query) => (query === TYPE_QUERY ? { status: 500, data: null, errors: [] } : null));
  const without = await run(refused);
  assert.strictEqual(refused.sent.filter((s) => s.query === TYPE_QUERY).length, 2);
  assert.strictEqual(without.typeError, 'HTTP 500');
});

test('only codes, units and times are shown as text', () => {
  assert.deepStrictEqual(redact({
    __typename: 'Period',
    kind: 'TOTAL',
    unit: 'kWh',
    currency: 'SEK',
    startAt: '2026-11-28T20:00:00+01:00',
    energy: 7.4,
    name: 'Anna',
    address: 'Storgatan 1',
    userSettings: [{ key: 'offline.vehicle.batteryLevel', value: '12345' }],
    from: 'Home of Anna',
    list: [1, 2, 3, 4, 5],
  }), {
    __typename: 'Period',
    kind: 'TOTAL',
    unit: 'kWh',
    currency: 'SEK',
    startAt: '2026-11-28T20:00:00+01:00',
    energy: 7.4,
    name: '<hidden, 4 characters>',
    address: '<hidden, 11 characters>',
    userSettings: [{ key: 'offline.vehicle.batteryLevel', value: '<hidden, 5 characters>' }],
    from: '<hidden, 12 characters>',
    list: [1, 2, 3, '… 2 more'],
  });
});

test('the shared report has no ids, e-mail or long numbers; --raw has the real ones', async () => {
  const api = fakeApi((query) => {
    if (query.includes('wallet')) return errors(`Field "wallet" is closed for anna@example.com, customer 123456789, home ${HOME_A}, car ${CAR}`);
    if (query.includes('userSettings')) return ok({ me: { vehicle: { userSettings: [{ key: 'k', value: HOME_A }] } } });
    return null;
  });
  const collected = await run(api);
  const text = JSON.stringify(buildReport(collected));
  for (const secret of [HOME_A, HOME_B, CAR, BATTERY, 'anna@', '123456789']) assert.ok(!text.includes(secret), secret);
  assert.match(text, /vehicle-1/);
  assert.match(text, /home-1/);
  const raw = JSON.stringify(buildReport(collected, { raw: true }));
  assert.ok(raw.includes(CAR) && raw.includes('anna@example.com'));
});

test('arguments', () => {
  assert.deepStrictEqual(parseArgs([]), { raw: false, out: null, dryRun: false });
  assert.deepStrictEqual(parseArgs(['--raw', '--out', 'a.json', '--dry-run']), { raw: true, out: 'a.json', dryRun: true });
  assert.throws(() => parseArgs(['--out']), /Usage/);
  assert.throws(() => parseArgs(['--write']), /Usage/);
});
