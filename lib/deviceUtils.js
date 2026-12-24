'use strict';

/**
 * Helpers shared by the home device and the car/battery device.
 */

const unavailable = require('./unavailable');
const { unitFor } = require('./currency');

/**
 * Set capability values, but only those that changed. A real day had 1 463 writes
 * of which 365 changed something; every write is a call into Homey.
 * values: { capabilityId: value }. null/undefined and missing capabilities are skipped.
 * A failed write is logged, never thrown: whatever follows it, such as a session's
 * flow cards, must still run (#63). The value differs then, so it is written again
 * with the next call.
 */
async function setIfChanged(device, values) {
  const writes = Object.entries(values)
    .filter(([cap, v]) => v !== null && v !== undefined
      && device.hasCapability(cap) && device.getCapabilityValue(cap) !== v)
    .map(([cap, v]) => Promise.resolve()
      .then(() => device.setCapabilityValue(cap, v))
      .catch((err) => device.error(`Could not write ${cap}:`, err.message)));
  await Promise.all(writes);
  return writes.length;
}

/**
 * Show money capabilities in Tibber's currency. code: 'SEK', 'EUR', ... or an
 * already readable unit ('kr'). Remembered in the store per capability, so each is set
 * once, also one that gets its unit later: a second list, or one added by an app upgrade.
 */
async function applyCurrency(device, capabilities, code) {
  if (!code) return;
  const unit = /^[A-Z]{3}$/.test(code) ? unitFor(code) : code;
  const known = device.getStoreValue('currencyUnits') || {};
  const set = {};
  for (const cap of capabilities) {
    if (!device.hasCapability(cap) || known[cap] === unit) continue;
    try {
      await device.setCapabilityOptions(cap, { units: { en: unit } });
      set[cap] = unit;
    } catch (err) {
      device.error(err); // tried again with the next call
    }
  }
  if (Object.keys(set).length) {
    // Kept in memory too: another call for this device may still be writing its capabilities.
    device._currencyUnits = { ...device.getStoreValue('currencyUnits'), ...device._currencyUnits, ...set };
    await device.setStoreValue('currencyUnits', device._currencyUnits);
  }
  // The device's currency, for history, export and texts.
  if (unit !== device.getStoreValue('currencyUnit')) await device.setStoreValue('currencyUnit', unit);
}

/**
 * "Unavailable for X hours" for one device: keeps the period's start in the
 * store (so it survives restarts) and triggers the device's flow card.
 */
class UnavailableWatch {
  /** muted: a function that is true while the card must not run (vacation mode, #6). */
  constructor(device, cardId, muted = () => false) {
    this.device = device;
    this.cardId = cardId;
    this.muted = muted;
    const paused = device.getStoreValue('unavailablePausedAt');
    this.watch = unavailable.restore(device.getStoreValue('unavailableSince'), typeof paused === 'number' ? paused : Date.now());
    this.paused = typeof paused === 'number';
    this.checkedAt = null;
  }

  /** Contact is lost: remember up to when the time was looked at, so that a restart does not skip the rest. */
  async pause() {
    if (this.paused || this.checkedAt === null || this.watch.since === null) return;
    this.paused = true;
    await this.device.setStoreValue('unavailablePausedAt', this.checkedAt);
  }

  /** reason: { text, code } shown in the card's tokens. */
  async check(gridState, reason) {
    this.checkedAt = Date.now();
    if (this.paused) {
      this.paused = false;
      await this.device.setStoreValue('unavailablePausedAt', null);
    }
    const r = unavailable.step(this.watch, gridState, Date.now());
    if (r.watch.since !== this.watch.since) await this.device.setStoreValue('unavailableSince', r.watch.since);
    this.watch = r.watch;
    if (!r.fire || this.muted()) return;
    await this.device.homey.flow.getDeviceTriggerCard(this.cardId)
      .trigger(this.device, {
        hours: Math.round((r.fire.toMin / 60) * 10) / 10,
        reason: reason.text,
        reason_code: reason.code,
      }, r.fire)
      .catch(this.device.error);
  }
}

/**
 * Tell open dashboard widgets that something changed, so they reload at once
 * instead of polling (they still reload every 5 min in case an event is missed).
 * what: 'home', 'battery' or 'car', so that a widget that shows something else stays.
 */
const WIDGET_EVENT = 'grid-rewards-changed';
function notifyWidgets(homey, what) {
  if (!homey.api || typeof homey.api.realtime !== 'function') return;
  Promise.resolve(homey.api.realtime(WIDGET_EVENT, what ? { what } : null)).catch(() => {});
}

/**
 * Record raw data only during development: `homey app run` sets DEBUG=1, a
 * published app never does. Turn it off with "RECORD_RAW": "0" in env.json.
 * env: Homey.env (it warns when an unset variable is read, so check the key first).
 */
function isRecording(env) {
  if (process.env.DEBUG !== '1') return false;
  const e = env || {};
  return !Object.keys(e).includes('RECORD_RAW') || e.RECORD_RAW !== '0';
}

/**
 * Set a money unit on capabilities that come and go while the app runs. Remembered
 * in memory, so it is set once per start, without changing the device's currency.
 */
async function setMoneyUnit(device, capabilities, code) {
  if (!code) return;
  const unit = /^[A-Z]{3}$/.test(code) ? unitFor(code) : code;
  device._moneyUnits = device._moneyUnits || {};
  for (const cap of capabilities) {
    if (!device.hasCapability(cap) || device._moneyUnits[cap] === unit) continue;
    device._moneyUnits[cap] = unit;
    await device.setCapabilityOptions(cap, { units: { en: unit } }).catch(device.error);
  }
}

module.exports = {
  setMoneyUnit,
  setIfChanged, applyCurrency, UnavailableWatch, isRecording, notifyWidgets, WIDGET_EVENT,
};
