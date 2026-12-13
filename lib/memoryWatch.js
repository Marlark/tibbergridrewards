'use strict';

/**
 * Watching the app's memory (#51). Homey Pro limits the memory of an app, and the
 * history, records and daily totals grow slowly. The app takes a sample once an
 * hour; this keeps the last two days and says when the memory has grown a lot.
 *
 * A sample is { t, heap, rss } in bytes; rss is null when the system does not give it. Pure: the
 * app reads the figures, and sets `error` to why one could not be read.
 */

const MB = 1024 * 1024;
const KEEP = 48; // two days of hourly samples
const MIN_SAMPLES = 12; // judged after half a day
const GROWTH_MB = 30; // and at least this much more than the lowest of the first hours
const GROWTH_FACTOR = 1.5;

class MemoryWatch {
  constructor() {
    this.samples = [];
    this.first = []; // the first samples stay as the base, also after the others have been dropped
    this.error = null; // why the last figure could not be read
  }

  /** Adds a sample. Returns { warn: boolean, heapMb } (warn: it has grown a lot). */
  add({ t, heap, rss }) {
    this.samples.push({ t, heap, rss });
    if (this.first.length < 3) this.first.push({ t, heap, rss });
    if (this.samples.length > KEEP) this.samples.shift();
    return { warn: this.growing(), heapMb: Math.round(heap / MB) };
  }

  /**
   * Has the memory grown for good? The latest value is compared with the lowest of the
   * first three samples (the app has just started and is smallest then). A single high
   * sample (a garbage collection that has not run) does not count: the lowest of
   * the last three must be high.
   */
  growing() {
    const s = this.samples;
    if (s.length < MIN_SAMPLES || this.first.length < 3) return false;
    const base = Math.min(...this.first.map((x) => x.heap));
    const recent = Math.min(...s.slice(-3).map((x) => x.heap));
    return recent > base * GROWTH_FACTOR && recent - base > GROWTH_MB * MB;
  }

  /** Lines for the diagnostics. */
  describe() {
    const s = this.samples;
    const why = this.error ? ` (${this.error})` : '';
    if (!s.length) return `no samples yet${why}`;
    const last = s[s.length - 1];
    const first = this.first[0];
    const hours = Math.round((last.t - first.t) / HOUR_MS_);
    const rss = typeof last.rss === 'number' ? `${Math.round(last.rss / MB)} MB` : `not readable${why}`;
    return `heap ${Math.round(last.heap / MB)} MB, rss ${rss}; `
      + `${s.length} samples over ${hours} h, first heap ${Math.round(first.heap / MB)} MB, `
      + `${this.growing() ? 'GROWING' : 'stable'}`;
  }
}

const HOUR_MS_ = 3600 * 1000;

module.exports = { MemoryWatch, MB };
