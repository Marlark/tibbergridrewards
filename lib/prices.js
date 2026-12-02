'use strict';

/**
 * Spot prices from Tibber's official API (api.tibber.com), which needs a personal
 * token from developer.tibber.com. The app API used for Grid Rewards has no prices.
 * This is step 1 of the profitability idea (#87): the price per hour, so that a
 * session's cost can be estimated later.
 *
 * A price: { startsAt (ISO), energy (spot, per kWh), total (incl. tax/VAT, per kWh) }.
 */

const { COST_QUERY, parseCostDays } = require('./electricityCost');

const PUBLIC_API_URL = 'https://api.tibber.com/v1-beta/gql';
const HOUR_MS = 3600 * 1000;

const PRICE_QUERY = `{
  viewer {
    homes {
      id
      currentSubscription {
        priceInfo {
          today { total energy startsAt currency }
          tomorrow { total energy startsAt currency }
        }
      }
    }
  }
}`;

class TibberTokenError extends Error {}

/**
 * Today's and tomorrow's prices for a home, sorted by time. With one home on the
 * account it is used even if the ids differ; with several, only a matching id.
 * Returns { prices, currency } or null when the home is not on this token.
 */
function parsePrices(data, homeId) {
  const homes = (data && data.viewer && data.viewer.homes) || [];
  const home = homes.find((h) => h && h.id === homeId) || (homes.length === 1 ? homes[0] : null);
  if (!home) return null;
  const info = home.currentSubscription && home.currentSubscription.priceInfo;
  if (!info) return { prices: [], currency: null };
  const list = [...(info.today || []), ...(info.tomorrow || [])]
    .filter((p) => p && p.startsAt && typeof p.energy === 'number')
    .map((p) => ({ startsAt: p.startsAt, energy: p.energy, total: typeof p.total === 'number' ? p.total : null }))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const first = [...(info.today || []), ...(info.tomorrow || [])].find((p) => p && p.currency);
  return { prices: list, currency: first ? first.currency : null };
}

/** Only usable prices, e.g. from a damaged store. */
function validPrices(list) {
  return (Array.isArray(list) ? list : [])
    .filter((p) => p && Number.isFinite(Date.parse(p.startsAt)) && Number.isFinite(p.energy));
}

/**
 * The fresh prices, with older ones from keepFrom kept before them (#88). Tibber
 * only gives today and tomorrow, but a session across midnight also needs the
 * prices of the day it started.
 */
function mergePrices(old, fresh, keepFrom) {
  const valid = validPrices(old);
  if (!fresh.length) return valid;
  const first = Date.parse(fresh[0].startsAt);
  const kept = valid.filter((p) => {
    const start = Date.parse(p.startsAt);
    return start >= keepFrom && start < first;
  });
  return [...kept, ...fresh];
}

/**
 * Prices as time slots: [{ from, to, price }]. A price lasts until the next one,
 * but never more than an hour, so a missing day is not filled with the last price
 * before it. The last one lasts as long as the one before it.
 */
function slots(prices) {
  const starts = (prices || []).map((p) => Date.parse(p.startsAt));
  return starts.map((from, i) => {
    let length = HOUR_MS;
    if (i + 1 < starts.length) length = starts[i + 1] - from;
    else if (i > 0) length = from - starts[i - 1];
    return { from, to: from + Math.min(length, HOUR_MS), price: prices[i] };
  });
}

/** The price in force at time t, or null. */
function priceAt(prices, t) {
  const slot = slots(prices).find((s) => t >= s.from && t < s.to);
  return slot ? slot.price : null;
}

/** Lowest and highest spot price in [from, to), e.g. a local day. */
function rangeOf(prices, from, to) {
  const inside = (prices || []).filter((p) => {
    const s = Date.parse(p.startsAt);
    return s >= from && s < to;
  });
  if (!inside.length) return null;
  const energy = inside.map((p) => p.energy);
  return { min: Math.min(...energy), max: Math.max(...energy), count: inside.length };
}

/** Client for the official API. fetchFn can be replaced in tests. */
class TibberPublicClient {
  constructor({ token, fetchFn = (...a) => fetch(...a) }) {
    this.token = String(token || '').trim();
    this.fetchFn = fetchFn;
  }

  async query(query) {
    const res = await this.fetchFn(PUBLIC_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new TibberTokenError(`Token not accepted (${res.status})`);
    }
    if (!res.ok) throw new Error(`Tibber API HTTP ${res.status}`);
    const body = await res.json();
    if (body.errors && body.errors.length) {
      const text = body.errors.map((e) => e.message).join('; ');
      if (/unauthori[sz]ed|token|authenticat/i.test(text)) throw new TibberTokenError(text);
      throw new Error(`Tibber API: ${text}`);
    }
    return body.data;
  }

  async getPrices(homeId) {
    return parsePrices(await this.query(PRICE_QUERY), homeId);
  }

  /** The time zone of the home (#19), e.g. 'Europe/Stockholm', or null when Tibber does not give it. */
  async getTimeZone(homeId) {
    const data = await this.query('{ viewer { homes { id timeZone } } }');
    const homes = (data && data.viewer && data.viewer.homes) || [];
    const home = homes.find((h) => h && h.id === homeId) || (homes.length === 1 ? homes[0] : null);
    return home && typeof home.timeZone === 'string' && home.timeZone ? home.timeZone : null;
  }

  /** The daily electricity cost of the last 31 days (#14): { days: [{ date, cost }], currency } or null. */
  async getCostDays(homeId) {
    return parseCostDays(await this.query(COST_QUERY), homeId);
  }
}

module.exports = {
  TibberPublicClient, TibberTokenError, parsePrices, validPrices, mergePrices, slots, priceAt, rangeOf, PRICE_QUERY, PUBLIC_API_URL,
};
