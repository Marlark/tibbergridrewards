'use strict';

const Homey = require('homey');
const { MemoryWatch } = require('./lib/memoryWatch');

const MEMORY_EVERY_MS = 60 * 60 * 1000;
const WARN_EVERY_MS = 7 * 24 * 60 * 60 * 1000; // one notification a week at most

class TibberGridRewardsApp extends Homey.App {

  async onInit() {
    this.log('Tibber Grid Rewards started');
    // The memory, once an hour (#51). Read by the diagnostics through homey.app.memory.
    this.memory = new MemoryWatch();
    this._sampleMemory();
    this.memoryTimer = this.homey.setInterval(() => this._sampleMemory(), MEMORY_EVERY_MS);
  }

  async onUninit() {
    if (this.memoryTimer) this.homey.clearInterval(this.memoryTimer);
  }

  _sampleMemory() {
    try {
      const usage = process.memoryUsage();
      const r = this.memory.add({ t: Date.now(), heap: usage.heapUsed, rss: usage.rss });
      if (!r.warn) return;
      this.error(`Memory keeps growing: ${this.memory.describe()}`);
      const last = this.homey.settings.get('memoryWarnedAt');
      if (typeof last === 'number' && Date.now() - last < WARN_EVERY_MS) return;
      this.homey.settings.set('memoryWarnedAt', Date.now());
      this.homey.notifications.createNotification({ excerpt: this.homey.__('notification.memory', { mb: r.heapMb }) })
        .catch((err) => this.error(err));
    } catch (err) {
      this.error('Memory sample:', err.message);
    }
  }

}

module.exports = TibberGridRewardsApp;
