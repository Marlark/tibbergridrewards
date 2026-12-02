'use strict';

/**
 * Makes a recording safe to share (#48): replaces the home, car and battery ids
 * with home-1 / vehicle-1 / battery-1 and the user-given names (shortName, often
 * an address) with "Car" / "Battery". Amounts, makes, times and the time zone stay,
 * since the replay and the tests need them.
 *
 * Used by tools/anonymize-recording.js and by the recording on the settings page.
 * Only {t, tz, status} records are handled: nothing else is copied into the output.
 */

class Anonymizer {
  constructor() {
    this.aliases = new Map();
    this.counts = { home: 0, vehicle: 0, battery: 0 };
  }

  alias(kind, value) {
    if (value === undefined || value === null) return value;
    if (!this.aliases.has(value)) {
      this.counts[kind] += 1;
      this.aliases.set(value, `${kind}-${this.counts[kind]}`);
    }
    return this.aliases.get(value);
  }

  /**
   * A clean copy of one record: { t, tz, status } only. Throws if one of the
   * original values, or one of `secrets` (e-mail, password, token, ids), is still
   * in it: the caller must then drop the record.
   */
  record(r, secrets = []) {
    const status = JSON.parse(JSON.stringify((r && r.status) || {}));
    if (status.homeId) status.homeId = this.alias('home', status.homeId);
    for (const f of status.flexDevices || []) {
      if (f.vehicleId) {
        f.vehicleId = this.alias('vehicle', f.vehicleId);
        f.shortName = 'Car';
      }
      if (f.batteryId) {
        f.batteryId = this.alias('battery', f.batteryId);
        f.shortName = 'Battery';
      }
      delete f.imgUrl; // may point at the user's own picture
    }
    const out = { t: r.t, tz: r.tz, status };
    const text = JSON.stringify(out);
    const hidden = [...this.aliases.keys(), ...secrets]
      .filter((v) => typeof v === 'string' ? v.length >= 4 : v !== undefined && v !== null);
    const leaked = hidden.filter((v) => text.includes(String(v)));
    if (leaked.length) throw new Error(`Anonymisation failed: ${leaked.length} original value(s) remain`);
    return out;
  }
}

/** Anonymise a list of records. Throws (without naming the values) if anything remains. */
function anonymize(records, secrets = []) {
  const anonymizer = new Anonymizer();
  return records.map((r) => anonymizer.record(r, secrets));
}

module.exports = { Anonymizer, anonymize };
