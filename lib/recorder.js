'use strict';

/**
 * "Record for 24 hours" on the settings page (#48): users without `homey app run`
 * can hand over real data. Each update from Tibber is anonymised (lib/anonymize.js)
 * when it arrives, so no original is kept. The result is the same JSONL as
 * tools/extract-recording.js makes, one {t, tz, status} per line, which
 * tools/replay.js reads at once.
 *
 * Kept in the app settings under 'recording', written at most every FLUSH_MS and
 * when it stops, so it adds few writes. A restart loses at most FLUSH_MS of it;
 * the end time survives, so the 24 hours go on.
 */

const { Anonymizer } = require('./anonymize');

const KEY = 'recording';
const DURATION_MS = 24 * 3600 * 1000;
const FLUSH_MS = 10 * 60 * 1000;
const KEEP_MS = 7 * 24 * 3600 * 1000; // an old recording is deleted by itself
const MAX_LINES = 3000;
const MAX_BYTES = 400 * 1024; // the app settings are one file: keep it small

class Recorder {
  constructor(settings) {
    this.settings = settings;
    const saved = settings.get(KEY);
    this.data = saved && typeof saved === 'object' ? {
      startedAt: saved.startedAt || 0,
      until: saved.until || 0,
      lines: Array.isArray(saved.lines) ? saved.lines : [],
      dropped: saved.dropped || 0,
      full: saved.full === true,
    } : { startedAt: 0, until: 0, lines: [], dropped: 0, full: false };
    this.bytes = this.data.lines.reduce((sum, l) => sum + l.length + 1, 0);
    this.flushedAt = 0;
    this.dirty = false;
    // The aliases must not change over a restart, or ids would not match earlier lines.
    this.anonymizer = new Anonymizer();
    if (Array.isArray(saved && saved.aliases)) {
      this.anonymizer.aliases = new Map(saved.aliases);
      this.anonymizer.counts = { ...this.anonymizer.counts, ...(saved.counts || {}) };
    }
  }

  /** A recording that ended long ago is deleted: it would only make every later write to the settings larger. */
  expireOld(now = Date.now()) {
    if (!this.data.until || now - this.data.until <= KEEP_MS) return;
    this.clear(now);
    this.settings.set(KEY, null);
  }

  isActive(now = Date.now()) {
    return this.data.until > now && !this.data.full;
  }

  start(now = Date.now()) {
    this.anonymizer = new Anonymizer();
    this.data = {
      startedAt: now, until: now + DURATION_MS, lines: [], dropped: 0, full: false,
    };
    this.bytes = 0;
    this._flush(now, true);
  }

  stop(now = Date.now()) {
    if (this.data.until > now) this.data.until = now;
    this._flush(now, true);
  }

  clear(now = Date.now()) {
    this.anonymizer = new Anonymizer();
    this.data = {
      startedAt: 0, until: 0, lines: [], dropped: 0, full: false,
    };
    this.bytes = 0;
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
    if (this.data.lines.length >= MAX_LINES || this.bytes + line.length + 1 > MAX_BYTES) {
      this.data.full = true;
      this._flush(now, true);
      return false;
    }
    this.data.lines.push(line);
    this.bytes += line.length + 1;
    this.dirty = true;
    this._flush(now);
    return true;
  }

  _flush(now, force = false) {
    if (!force && (!this.dirty || now - this.flushedAt < FLUSH_MS)) return;
    this.settings.set(KEY, {
      ...this.data, aliases: [...this.anonymizer.aliases], counts: this.anonymizer.counts,
    });
    this.flushedAt = now;
    this.dirty = false;
  }

  /** What the settings page shows. text: the recording, one JSON per line. */
  summary(now = Date.now()) {
    this._flush(now, this.dirty); // what is on screen should also be what is saved
    return {
      active: this.isActive(now),
      full: this.data.full,
      startedAt: this.data.startedAt,
      until: this.data.until,
      count: this.data.lines.length,
      dropped: this.data.dropped,
      text: this.data.lines.join('\n'),
    };
  }
}

const recorders = new WeakMap();

/** The one recorder of an app (api.js and the devices share it). */
function recorderFor(homey) {
  const key = homey.settings;
  if (!recorders.has(key)) {
    const recorder = new Recorder(key);
    recorder.expireOld();
    recorders.set(key, recorder);
  }
  return recorders.get(key);
}

module.exports = {
  Recorder, recorderFor, DURATION_MS, MAX_LINES, MAX_BYTES,
};
