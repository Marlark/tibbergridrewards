'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  Recorder, fileStore, MAX_LINES, MAX_BYTES, MAX_LINES_FILE,
} = require('../lib/recorder');
const { makeHomey } = require('./helpers/homey-stub');

const HOUR = 3600 * 1000;
const status = (extra = {}) => ({ homeId: 'home-secret', rewardCurrentMonth: 1, ...extra });

/** A file in memory, with the same four calls as the real one. */
function memoryFile(initial = '') {
  const f = {
    text: initial, appends: 0, writes: 0, failAppend: false,
    read: () => f.text,
    append: (t) => { if (f.failAppend) throw new Error('EACCES'); f.appends += 1; f.text += t; },
    write: (t) => { f.writes += 1; f.text = t; },
    remove: () => { f.text = ''; },
  };
  return f;
}

test('recording in a file: a line is one small append, and the settings are written rarely', () => {
  const homey = makeHomey();
  let writes = 0;
  const set = homey.settings.set.bind(homey.settings);
  homey.settings.set = (k, v) => { writes += 1; set(k, v); };
  const file = memoryFile();
  const r = new Recorder(homey.settings, file);
  r.start(0);
  const afterStart = writes;
  for (let i = 1; i <= 60; i += 1) r.add({ t: i, tz: 'x', status: status() }, [], i * 10 * 1000); // 10 minutes
  assert.strictEqual(file.appends, 60);
  assert.ok(writes - afterStart <= 3, `${writes - afterStart} writes to the settings`);
  assert.strictEqual(homey.settings.get('recording').lines.length, 0, 'no lines in the settings');
  const s = r.summary(11 * 60 * 1000);
  assert.deepStrictEqual([s.count, s.storage, s.fileError], [60, 'file', null]);
  assert.strictEqual(s.text.split('\n').length, 60);
  assert.ok(!s.text.includes('home-secret'));
});

test('recording in a file: it survives a restart, and clear and stop work', () => {
  const homey = makeHomey();
  const file = memoryFile();
  const r = new Recorder(homey.settings, file);
  r.start(1000);
  r.add({ t: 1, tz: 'x', status: status() }, [], 2000);
  r.summary(2001);
  const again = new Recorder(homey.settings, file);
  assert.strictEqual(again.isActive(3000), true);
  assert.strictEqual(again.summary(3000).count, 1);
  again.add({ t: 2, tz: 'x', status: status({ rewardCurrentMonth: 2 }) }, [], 3000);
  const lines = again.summary(3001).text.split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(lines.map((l) => l.status.homeId), ['home-1', 'home-1']);
  again.stop(4000);
  assert.strictEqual(again.summary(4001).active, false);
  again.clear(5000);
  assert.deepStrictEqual([again.summary(5001).count, again.summary(5001).text], [0, '']);
});

test('recording in a file: a name given to an id is saved at once, so a restart does not give it to another id', () => {
  const homey = makeHomey();
  const file = memoryFile();
  const r = new Recorder(homey.settings, file);
  r.start(0);
  r.add({ t: 1, tz: 'x', status: status({ flexDevices: [{ vehicleId: 'car-a' }] }) }, [], 1000);
  const again = new Recorder(homey.settings, file); // a restart straight after, before any 10 minutes have passed
  again.add({ t: 2, tz: 'x', status: status({ flexDevices: [{ vehicleId: 'car-b' }] }) }, [], 2000);
  const ids = again.summary(2001).text.split('\n').map((l) => JSON.parse(l).status.flexDevices[0].vehicleId);
  assert.deepStrictEqual(ids, ['vehicle-1', 'vehicle-2']);
});

test('recording in a file holds a day of updates that the settings could not', () => {
  const day = Array.from({ length: 1600 }, (_, i) => ({ t: i, tz: 'Europe/Stockholm', status: status({ note: 'x'.repeat(600) }) }));
  const inFile = new Recorder(makeHomey().settings, memoryFile());
  const inSettings = new Recorder(makeHomey().settings);
  inFile.start(0);
  inSettings.start(0);
  day.forEach((rec, i) => { inFile.add(rec, [], 1000 + i); inSettings.add(rec, [], 1000 + i); });
  assert.strictEqual(inFile.summary(1e6).full, false);
  assert.strictEqual(inFile.summary(1e6).count, 1600);
  assert.strictEqual(inSettings.summary(1e6).full, true, 'the old limit is reached');
  assert.ok(MAX_BYTES < 1600 * 700 && MAX_LINES_FILE > MAX_LINES);
});

test('recording: lines kept in the settings by an older version move to the file', () => {
  const homey = makeHomey();
  const old = new Recorder(homey.settings);
  old.start(1000);
  old.add({ t: 1, tz: 'x', status: status() }, [], 2000);
  old.summary(2001);
  assert.strictEqual(homey.settings.get('recording').lines.length, 1);
  const file = memoryFile();
  const r = new Recorder(homey.settings, file);
  assert.strictEqual(r.summary(3000).count, 1);
  assert.strictEqual(file.text.split('\n').filter(Boolean).length, 1);
  assert.strictEqual(homey.settings.get('recording').lines.length, 0, 'no longer in the settings');
  assert.strictEqual(r.isActive(3000), true);
});

test('recording: a file that cannot be written sends the lines back to the settings and loses none', () => {
  const homey = makeHomey();
  const file = memoryFile();
  const r = new Recorder(homey.settings, file);
  r.start(0);
  r.add({ t: 1, tz: 'x', status: status() }, [], 1000);
  file.failAppend = true;
  assert.strictEqual(r.add({ t: 2, tz: 'x', status: status({ rewardCurrentMonth: 2 }) }, [], 2000), true);
  assert.strictEqual(r.add({ t: 3, tz: 'x', status: status({ rewardCurrentMonth: 3 }) }, [], 3000), true);
  const s = r.summary(4000);
  assert.deepStrictEqual([s.count, s.storage, s.fileError], [3, 'settings', 'EACCES']);
  assert.strictEqual(s.text.split('\n').length, 3);
  assert.strictEqual(homey.settings.get('recording').lines.length, 3);
});

test('recording: a file that cannot be read at start falls back to the settings', () => {
  const homey = makeHomey();
  const file = memoryFile();
  file.read = () => { throw new Error('EIO'); };
  const r = new Recorder(homey.settings, file);
  r.start(0);
  assert.strictEqual(r.add({ t: 1, tz: 'x', status: status() }, [], 1000), true);
  assert.deepStrictEqual([r.summary(2000).count, r.summary(2000).storage], [1, 'settings']);
});

test('recording: the file store reads a missing file as empty and is absent without its folder', () => {
  const calls = [];
  const io = {
    existsSync: (p) => p === '/data',
    readFileSync: () => { const e = new Error('no'); e.code = 'ENOENT'; throw e; },
    appendFileSync: (p, t) => calls.push(['append', p, t]),
    writeFileSync: (p, t) => calls.push(['write', p, t]),
    unlinkSync: () => { const e = new Error('no'); e.code = 'ENOENT'; throw e; },
  };
  assert.strictEqual(fileStore('/missing/x.jsonl', io), null);
  const f = fileStore('/data/x.jsonl', io);
  assert.strictEqual(f.read(), '');
  f.append('a\n');
  f.write('');
  f.remove(); // a file that is not there is no error
  assert.deepStrictEqual(calls, [['append', '/data/x.jsonl', 'a\n'], ['write', '/data/x.jsonl', '']]);
});

test('recording: a clear that cannot remove the file leaves no old lines in the recording, also after a restart', () => {
  const homey = makeHomey();
  const file = memoryFile();
  const r = new Recorder(homey.settings, file);
  r.start(0);
  r.add({ t: 1, tz: 'x', status: status() }, [], 1000);
  file.remove = () => { throw new Error('EBUSY'); };
  r.clear(2000);
  assert.deepStrictEqual([r.summary(2001).count, r.summary(2001).text], [0, '']);
  assert.strictEqual(r.summary(2001).storage, 'settings');
  // After a restart the file can be used again: the old line is not part of what comes next.
  const fresh = memoryFile(file.text);
  const again = new Recorder(homey.settings, fresh);
  assert.strictEqual(again.summary(3000).count, 0);
  assert.strictEqual(fresh.text, '');
  again.start(4000);
  again.add({ t: 2, tz: 'x', status: status() }, [], 5000);
  assert.strictEqual(again.summary(5001).count, 1);
});

test('recording: a start that cannot empty the file does not take its old lines along', () => {
  const homey = makeHomey();
  const file = memoryFile('{"old":1}\n');
  file.write = () => { throw new Error('EACCES'); };
  const r = new Recorder(homey.settings, file);
  r.start(1000);
  assert.strictEqual(r.summary(1001).count, 0);
  assert.strictEqual(r.add({ t: 1, tz: 'x', status: status() }, [], 2000), true);
  const s = r.summary(2001);
  assert.deepStrictEqual([s.count, s.storage], [1, 'settings']);
  assert.ok(!s.text.includes('"old"'));
});

test('recording: lines written after a fall back to the settings are there after a restart straight away', () => {
  const homey = makeHomey();
  const file = memoryFile();
  const r = new Recorder(homey.settings, file);
  r.start(0);
  r.add({ t: 1, tz: 'x', status: status() }, [], 1000);
  file.failAppend = true;
  r.add({ t: 2, tz: 'x', status: status({ rewardCurrentMonth: 2 }) }, [], 2000); // the fall back, within 10 minutes
  r.add({ t: 3, tz: 'x', status: status({ rewardCurrentMonth: 3 }) }, [], 3000);
  // A restart now: the file works again.
  const again = new Recorder(homey.settings, file);
  file.failAppend = false;
  assert.strictEqual(again.summary(4000).count, 3);
  assert.strictEqual(again.summary(4000).text.split('\n').length, 3);
});

test('recording: an old recording whose file cannot be emptied keeps its mark when it expires', () => {
  const homey = makeHomey();
  const file = memoryFile();
  const r = new Recorder(homey.settings, file);
  r.start(0);
  r.add({ t: 1, tz: 'x', status: status() }, [], 1000);
  r.stop(2000);
  file.remove = () => { throw new Error('EBUSY'); };
  r.expireOld(40 * 24 * HOUR);
  assert.strictEqual(homey.settings.get('recording').fileStale, true, 'the mark is not deleted with the settings');
  const fresh = memoryFile(file.text);
  const again = new Recorder(homey.settings, fresh);
  assert.strictEqual(again.summary(41 * 24 * HOUR).count, 0);
  assert.strictEqual(fresh.text, '');
  // Without trouble the settings are deleted as before.
  const ok = makeHomey();
  const clean = new Recorder(ok.settings, memoryFile());
  clean.start(0);
  clean.stop(1000);
  clean.expireOld(40 * 24 * HOUR);
  assert.strictEqual(ok.settings.get('recording'), null);
});

test('recording: the state can be asked for without the text, which can be 2 MB', () => {
  const r = new Recorder(makeHomey().settings, memoryFile());
  r.start(0);
  r.add({ t: 1, tz: 'x', status: status() }, [], 1000);
  const s = r.summary(2000, { withText: false });
  assert.deepStrictEqual([s.count, s.text, s.active], [1, '', true]);
  assert.ok(r.summary(2000).text.length > 0);
});
