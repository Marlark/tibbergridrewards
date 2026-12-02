'use strict';

/**
 * Questions about the spot prices for flow cards (#20). The prices come from
 * lib/prices.js: { startsAt, energy, total }, per hour or per quarter. Everything
 * here works per clock hour (the average of what lies in it), so that "the 5
 * cheapest hours" means the same with hourly and quarterly prices.
 */

const HOUR_MS = 3600 * 1000;

/** The clock hours inside [from, to): [{ start, energy }] with the average price, in time order. */
function hourly(prices, from, to) {
  const hours = new Map();
  for (const p of prices || []) {
    const t = Date.parse(p.startsAt);
    if (!Number.isFinite(t) || !Number.isFinite(p.energy) || t < from || t >= to) continue;
    const start = Math.floor(t / HOUR_MS) * HOUR_MS;
    const h = hours.get(start) || { start, sum: 0, n: 0 };
    h.sum += p.energy;
    h.n += 1;
    hours.set(start, h);
  }
  return [...hours.values()].sort((a, b) => a.start - b.start)
    .map((h) => ({ start: h.start, energy: h.sum / h.n }));
}

/**
 * Is the hour of `now` among the `count` cheapest hours of the day [dayFrom, dayTo)?
 * Equal prices share a place, so a flat day makes every hour "cheapest" rather than
 * an arbitrary few. null when the day's prices do not cover `now`.
 */
function isAmongCheapest(prices, now, count, dayFrom, dayTo) {
  const hours = hourly(prices, dayFrom, dayTo);
  const current = hours.find((h) => h.start === Math.floor(now / HOUR_MS) * HOUR_MS);
  if (!current) return null;
  const n = Math.max(1, Math.round(Number(count)));
  const cheaper = hours.filter((h) => h.energy < current.energy).length;
  return cheaper < n;
}

/** Lowest, highest and average hourly price in [from, to), or null without prices. */
function rangeOfHours(prices, from, to) {
  const hours = hourly(prices, from, to);
  if (!hours.length) return null;
  const energy = hours.map((h) => h.energy);
  return {
    count: hours.length,
    min: Math.min(...energy),
    max: Math.max(...energy),
    avg: energy.reduce((a, b) => a + b, 0) / energy.length,
  };
}

module.exports = { hourly, isAmongCheapest, rangeOfHours };
