'use strict';

/**
 * One shared tick for everything that has to look at the clock once a minute (#18): the home's
 * day roll and quiet period, and each car's and battery's checks. Before, every device had a timer
 * of its own. The tick is made with homey.setInterval, so Homey clears it when the app stops, and it
 * is removed when the last job is.
 *
 * Every job runs on its own: one that fails or hangs does not stop the next, and a job that is still
 * running is not started again. A failure goes to the job's own error handler.
 */

const tickers = new WeakMap();

class MinuteTick {
  constructor(homey, intervalMs = 60 * 1000) {
    this.homey = homey;
    this.intervalMs = intervalMs;
    this.jobs = new Set();
    this.timer = null;
  }

  /**
   * Adds a job. fn may be async. onError(err) gets what it throws. Returns the function that
   * removes the job again.
   */
  add(name, fn, onError = () => {}) {
    const job = {
      name, fn, onError, busy: false,
    };
    this.jobs.add(job);
    if (!this.timer) this.timer = this.homey.setInterval(() => this.run(), this.intervalMs);
    return () => this._remove(job);
  }

  _remove(job) {
    this.jobs.delete(job);
    if (!this.jobs.size && this.timer) {
      this.homey.clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Starts every job that is not still running. Resolves when all started have finished. */
  async run() {
    await Promise.all([...this.jobs].map(async (job) => {
      if (job.busy) return;
      job.busy = true;
      try {
        await job.fn();
      } catch (err) {
        try { job.onError(err); } catch (ignored) { /* a failing handler must not stop the tick */ }
      } finally {
        job.busy = false;
      }
    }));
  }

  get size() {
    return this.jobs.size;
  }
}

/** The tick of this app (one for each Homey object). */
function tickFor(homey) {
  if (!tickers.has(homey)) tickers.set(homey, new MinuteTick(homey));
  return tickers.get(homey);
}

module.exports = { MinuteTick, tickFor };
