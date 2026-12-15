'use strict';

/**
 * "Record for 24 hours" on the settings page (#48): users without `homey app run`
 * can hand over real data. Each update from Tibber is anonymised (lib/anonymize.js)
 * when it arrives, so no original is kept. The result is the same JSONL as
 * tools/extract-recording.js makes, one {t, tz, status} per line, which
 * tools/replay.js reads at once.
 *
 * The lines are appended to a file in the app's own folder (/userdata), so an update
 * costs one small write and the recording can hold a whole day. Where that folder
 * cannot be written, the lines are kept in the app settings instead (the old way: the
 * whole recording is written again each time, so it is kept small). The rest (the
 * end time, the names given to ids) is in the app settings under 'recording', written
 * at most every FLUSH_MS and when it stops. A restart loses at most FLUSH_MS of that;
 * the end time survives, so the 24 hours go on.
 */

const fs = require('fs');
const path = require('path');
const { Anonymizer } = require('./anonymize');

const KEY = 'recording';
const DURATION_MS = 24 * 3600 * 1000;
const FLUSH_MS = 10 * 60 * 1000;
const KEEP_MS = 7 * 24 * 3600 * 1000; // an old recording is deleted by itself
const MAX_LINES = 3000;
const MAX_BYTES = 400 * 1024; // the app settings are one file: keep it small
const MAX_LINES_FILE = 6000; // a day of updates every 55 s is about 1 600 lines
const MAX_BYTES_FILE = 2 * 1024 * 1024;
const FILE = '/userdata/recording.jsonl';

/**
 * The recording's file, or null when its folder does not exist (a computer for development, a test).
 * { read(): text, append(text), write(text), remove() }; they throw when the file cannot be used.
 */
function fileStore(file = FILE, io = fs) {
  if (!io.existsSync(path.dirname(file))) return null;
  return {
    read: () => {
      try {
        return io.readFileSync(file, 'utf8');
      } catch (err) {
        if (err.code === 'ENOENT') return '';
        throw err;
      }
    },
    append: (text) => io.appendFileSync(file, text),
    write: (text) => io.writeFileSync(file, text),
    remove: () => {
      try {
        io.unlinkSync(file);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    },
  };
}

const countLines = (text) => text.split('\n').filter(Boolean).length;

class Recorder {
  constructor(settings, files = null) {
    this.settings = settings;
    this.files = files;
    this.fileError = null;
    const saved = settings.get(KEY);
    this.data = saved && typeof saved === 'object' ? {
      startedAt: saved.startedAt || 0,
      until: saved.until || 0,
      lines: Array.isArray(saved.lines) ? saved.lines : [],
      dropped: saved.dropped || 0,
      full: saved.full === true,
      fileStale: saved.fileStale === true, // the file could not be emptied: its lines are not part of this recording
    } : { startedAt: 0, until: 0, lines: [], dropped: 0, full: false, fileStale: false };
    this.flushedAt = 0;
    this.dirty = false;
    this.mustFlush = false; // set when the way the lines are kept has changed: written at once
    // The aliases must not change over a restart, or ids would not match earlier lines.
    this.anonymizer = new Anonymizer();
    if (Array.isArray(saved && saved.aliases)) {
      this.anonymizer.aliases = new Map(saved.aliases);
      this.anonymizer.counts = { ...this.anonymizer.counts, ...(saved.counts || {}) };
    }
    this.aliasCount = this.anonymizer.aliases.size;
    this._openLines();
  }

  /**
   * Lines kept in the settings by an older version move to the file. count and bytes are what is kept now.
   * A file that cannot be used sends the lines back to the settings.
   */
  _openLines() {
    const old = this.data.lines;
    if (this.files) {
      try {
        if (this.data.fileStale) {
          this.files.write(''); // what an earlier clear or start could not remove
          this.data.fileStale = false;
          this.dirty = true;
        }
        if (old.length) {
          this.files.write(`${old.join('\n')}\n`);
          this.data.lines = [];
          this.dirty = true;
        }
        const text = this.files.read();
        this.count = countLines(text);
        this.bytes = text.length;
        if (this.dirty) this._flush(Date.now(), true); // the lines are no longer in the settings
        return;
      } catch (err) {
        this._useSettings(err, old);
        return;
      }
    }
    this.count = old.length;
    this.bytes = old.reduce((sum, l) => sum + l.length + 1, 0);
  }

  /**
   * The file cannot be used: from now on the lines are kept in the settings. What was in the file is taken
   * along, unless the recording was just emptied (emptyFile): then the file is marked, and emptied when it can be.
   */
  _useSettings(err, known = [], { emptyFile = false } = {}) {
    let lines = known;
    if (emptyFile) this.data.fileStale = true;
    else {
      try {
        if (this.files && !lines.length) lines = this.files.read().split('\n').filter(Boolean);
      } catch (readErr) { /* what cannot be read is lost */ }
    }
    this.fileError = err && err.message ? err.message : String(err);
    this.files = null;
    this.data.lines = lines;
    this.count = lines.length;
    this.bytes = lines.reduce((sum, l) => sum + l.length + 1, 0);
    this.dirty = true;
    this.mustFlush = true; // a restart must find the lines (and the mark) where they are now
  }

  /** A recording that ended long ago is deleted: it would only make every later write to the settings larger. */
  expireOld(now = Date.now()) {
    if (!this.data.until || now - this.data.until <= KEEP_MS) return;
    this.clear(now);
    // A file that could not be emptied keeps its mark: without it, a restart would count its old lines again.
    if (!this.data.fileStale) this.settings.set(KEY, null);
  }

  isActive(now = Date.now()) {
    return this.data.until > now && !this.data.full;
  }

  start(now = Date.now()) {
    this.anonymizer = new Anonymizer();
    this.data = {
      startedAt: now, until: now + DURATION_MS, lines: [], dropped: 0, full: false, fileStale: false,
    };
    this._emptyLines();
    this._flush(now, true);
  }

  /** No lines. In a file, an empty one. */
  _emptyLines() {
    this.count = 0;
    this.bytes = 0;
    if (!this.files) return;
    try {
      this.files.write('');
    } catch (err) {
      this._useSettings(err, [], { emptyFile: true });
    }
  }

  stop(now = Date.now()) {
    if (this.data.until > now) this.data.until = now;
    this._flush(now, true);
  }

  clear(now = Date.now()) {
    this.anonymizer = new Anonymizer();
    this.data = {
      startedAt: 0, until: 0, lines: [], dropped: 0, full: false, fileStale: false,
    };
    this.count = 0;
    this.bytes = 0;
    if (this.files) {
      try {
        this.files.remove();
      } catch (err) {
        this._useSettings(err, [], { emptyFile: true });
      }
    }
    this._flush(now, true);
  }

  /**
   * One update from Tibber: { t, tz, status }. secrets: values that must not
   * be in the result (e-mail, password, token, ids). An update that cannot be
   * made clean is dropped and counted.
   */
  add(record, secrets, now = Date.now()) {
    if (!this.isActive(now)) return false;
    let line;
    try {
      line = JSON.stringify(this.anonymizer.record(record, secrets));
    } catch (err) {
      this.data.dropped += 1;
      this.dirty = true;
      this._flush(now);
      return false;
    }
    const maxLines = this.files ? MAX_LINES_FILE : MAX_LINES;
    const maxBytes = this.files ? MAX_BYTES_FILE : MAX_BYTES;
    if (this.count >= maxLines || this.bytes + line.length + 1 > maxBytes) {
      this.data.full = true;
      this._flush(now, true);
      return false;
    }
    if (this.files) {
      try {
        this.files.append(`${line}\n`);
      } catch (err) {
        this._useSettings(err);
      }
    }
    if (!this.files) this.data.lines.push(line);
    this.count += 1;
    this.bytes += line.length + 1;
    this.dirty = true;
    // A new name for an id must not be lost: a line with it is already written.
    this._flush(now, this.anonymizer.aliases.size !== this.aliasCount);
    return true;
  }

  _flush(now, force = false) {
    if (!force && !this.mustFlush && (!this.dirty || now - this.flushedAt < FLUSH_MS)) return;
    this.settings.set(KEY, {
      ...this.data, aliases: [...this.anonymizer.aliases], counts: this.anonymizer.counts,
    });
    this.aliasCount = this.anonymizer.aliases.size;
    this.flushedAt = now;
    this.dirty = false;
    this.mustFlush = false;
  }

  /** What the settings page shows. text: the recording, one JSON per line (left out with withText false: it can be 2 MB). */
  summary(now = Date.now(), { withText = true } = {}) {
    this._flush(now, this.dirty); // what is on screen should also be what is saved
    let text;
    if (this.files && withText) {
      try {
        text = this.files.read().replace(/\n$/, '');
      } catch (err) {
        this._useSettings(err);
      }
    }
    if (text === undefined) text = withText ? this.data.lines.join('\n') : '';
    return {
      active: this.isActive(now),
      full: this.data.full,
      startedAt: this.data.startedAt,
      until: this.data.until,
      count: this.count,
      dropped: this.data.dropped,
      text,
      storage: this.files ? 'file' : 'settings',
      fileError: this.fileError,
    };
  }
}

const recorders = new WeakMap();

/** The one recorder of an app (api.js and the devices share it). */
function recorderFor(homey) {
  const key = homey.settings;
  if (!recorders.has(key)) {
    const recorder = new Recorder(key, fileStore());
    recorder.expireOld();
    recorders.set(key, recorder);
  }
  return recorders.get(key);
}

module.exports = {
  Recorder, recorderFor, fileStore, DURATION_MS, MAX_LINES, MAX_BYTES, MAX_LINES_FILE, MAX_BYTES_FILE,
};
