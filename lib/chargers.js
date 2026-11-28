'use strict';

/**
 * The home's chargers and which car is selected on each, from Tibber's app API.
 * "Selected" (isPreferred) is the car Tibber uses on that charger; it does not by
 * itself mean the car is plugged in. The one thing written is that selection, for
 * the flow card (selectCar). The saved default car (preferredVehicleId) is never
 * written.
 */

const CHARGER_POLL_MS = 5 * 60 * 1000;
// Chargers are added rarely. A home without one is asked again sooner.
const REDISCOVER_MS = 6 * 60 * 60 * 1000;
const REDISCOVER_NONE_MS = 60 * 60 * 1000;

const GIZMOS_QUERY = `{ me { homes { id gizmos {
  ... on Gizmo { id type }
  ... on GizmoGroup { gizmos { id type } }
} } } }`;

const CHARGER_QUERY = `query Charger($homeId: String!, $chargerId: String!) {
  me { home(id: $homeId) { vehicleCharger(id: $chargerId) { id name vehicles { id isPreferred } } } }
}`;

// Changes the selected car at once. Tested on a real account on 2026-11-28: the
// charger showed the new car within 2 s and kept it; the saved car was unchanged.
const SELECT_MUTATION = `mutation SetVehicleChargerSettings($homeId: String!, $chargerId: String!, $settings: [SettingsItemInput!]) {
  me { home(id: $homeId) {
    setVehicleChargerSettings(id: $chargerId, homeId: $homeId, settings: $settings) { __typename }
  } }
}`;

/**
 * Select a car on a charger. charger: from a reading just made; a car it does not
 * offer is refused before anything is sent.
 */
function selectCar(query, { homeId, charger, vehicleId }) {
  if (!charger.vehicles.some((v) => v.id === vehicleId)) {
    return Promise.reject(new Error('The charger does not offer this car'));
  }
  return query(SELECT_MUTATION, {
    homeId, chargerId: charger.id, settings: [{ key: 'selectPreferredVehicle', value: vehicleId }],
  });
}

/** Is this car, and no other, selected on the charger? */
function isOnlySelected(charger, vehicleId) {
  const selected = charger.vehicles.filter((v) => v.isPreferred === true);
  return selected.length === 1 && selected[0].id === vehicleId;
}

/** The ids of the chargers among a home's gizmos, also those inside groups. */
function chargerIds(gizmos) {
  const out = [];
  for (const g of gizmos || []) {
    if (!g) continue;
    if (Array.isArray(g.gizmos)) out.push(...chargerIds(g.gizmos));
    else if (g.type === 'EV_CHARGER' && g.id) out.push(g.id);
  }
  return out;
}

/** The names of the chargers a car is selected on ('' for a charger without a name). */
function selectedOn(chargers, vehicleId) {
  return (chargers || [])
    .filter((c) => c.vehicles.some((v) => v.id === vehicleId && v.isPreferred === true))
    .map((c) => c.name);
}

/** One home's chargers. query(query, variables) resolves to the response's data. */
class ChargerDirectory {
  constructor({ homeId, query }) {
    this.homeId = homeId;
    this.query = query;
    this.ids = null;
    this.foundAt = 0;
    this.readable = new Set(); // chargers that have been read at least once
    this.partial = false;
  }

  /**
   * { chargers: [{ id, name, vehicles: [{ id, isPreferred }] }], partial }. Empty
   * when the home has no charger. partial: a charger that could be read before
   * could not be read now, so "not selected" is not certain. A charger that has
   * never been readable is left out. Throws when no charger could be read.
   */
  async read() {
    // Chargers are looked for again sooner when there is none or one fails.
    const settled = this.ids && this.ids.length && !this.partial;
    const maxAge = settled ? REDISCOVER_MS : REDISCOVER_NONE_MS;
    // This reading keeps its own list: another one may run at the same time.
    const ids = !this.ids || Date.now() - this.foundAt >= maxAge ? await this._discover() : this.ids;
    const results = await Promise.allSettled(ids.map((id) => this._charger(id)));
    const chargers = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    if (ids.length && !chargers.length) {
      this.ids = null; // e.g. the charger was replaced: look again next time
      throw results[0].reason;
    }
    for (const c of chargers) this.readable.add(c.id);
    const partial = ids.some((id, i) => results[i].status === 'rejected' && this.readable.has(id));
    this.partial = partial;
    return { chargers, partial };
  }

  async _discover() {
    const data = await this.query(GIZMOS_QUERY);
    const homes = (data && data.me && data.me.homes) || [];
    const home = homes.find((h) => h && h.id === this.homeId);
    if (!home) throw new Error('The home is not in the response');
    this.ids = chargerIds(home.gizmos);
    this.foundAt = Date.now();
    this.partial = false;
    this.readable = new Set(this.ids.filter((id) => this.readable.has(id)));
    return this.ids;
  }

  async _charger(chargerId) {
    const data = await this.query(CHARGER_QUERY, { homeId: this.homeId, chargerId });
    const c = data && data.me && data.me.home && data.me.home.vehicleCharger;
    if (!c || !Array.isArray(c.vehicles)) throw new Error('No charger data in the response');
    return { id: chargerId, name: c.name || '', vehicles: c.vehicles.filter(Boolean) };
  }
}

module.exports = {
  ChargerDirectory, chargerIds, selectedOn, selectCar, isOnlySelected,
  GIZMOS_QUERY, CHARGER_QUERY, SELECT_MUTATION,
  CHARGER_POLL_MS, REDISCOVER_MS, REDISCOVER_NONE_MS,
};
