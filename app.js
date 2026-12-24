'use strict';

const v8 = require('v8');
const Homey = require('homey');
const { MemoryWatch } = require('./lib/memoryWatch');
const { crossed } = require('./lib/unavailable');

const MEMORY_EVERY_MS = 60 * 60 * 1000;
const WARN_EVERY_MS = 7 * 24 * 60 * 60 * 1000; // one notification a week at most

class TibberGridRewardsApp extends Homey.App {

  async onInit() {
    this.log('Tibber Grid Rewards started');
    this.homey.flow.getTriggerCard('no_contact_for')
      .registerRunListener(async (args, state) => crossed(state, args.hours));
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
      // The heap from V8 itself: process.memoryUsage() asks the system for the whole process too, and
      // gave no sample at all on Homey. That figure (rss) is taken when it can be had.
      const heap = v8.getHeapStatistics().used_heap_size;
      let rss = null;
      try {
        rss = process.memoryUsage.rss();
      } catch (err) {
        this.memory.error = err.message;
      }
      const r = this.memory.add({ t: Date.now(), heap, rss });
      if (!r.warn) return;
      this.error(`Memory keeps growing: ${this.memory.describe()}`);
      const last = this.homey.settings.get('memoryWarnedAt');
      if (typeof last === 'number' && Date.now() - last < WARN_EVERY_MS) return;
      this.homey.settings.set('memoryWarnedAt', Date.now());
      this.homey.notifications.createNotification({ excerpt: this.homey.__('notification.memory', { mb: r.heapMb }) })
        .catch((err) => this.error(err));
    } catch (err) {
      this.memory.error = err.message;
      this.error('Memory sample:', err.message);
    }
  }

}

module.exports = TibberGridRewardsApp;
