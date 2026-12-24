'use strict';

/**
 * How sure is the net (#41), and what to do about it (#40). The net is an estimate built on assumptions, so it
 * is also given as a range: what it would be with another battery wear, another battery loss, or another amount
 * of energy for a car whose meter the app does not get. The errors are of the same kind from session to session,
 * so they are added up, not averaged away.
 *
 * What each session adds is summed per month and device (lib/profit.js addToMonth), which covers the whole month,
 * however few sessions the history keeps. Pure functions.
 */

/** The battery's wear may be this share higher or lower than the setting. */
const WEAR_SHARE = 0.5;
/** The battery's loss may be this much higher or lower than the setting (0.05 = 5 percentage points). */
const LOSS_STEP = 0.05;
/** A car whose energy is estimated may have taken this share less, or this share more. */
const CAR_LESS = 0.5;
const CAR_MORE = 0.1;
/** With fewer sessions than this in the month nothing is said about it. */
const MIN_SESSIONS = 5;
/** A range is made when at least this share of the month's sessions saved what it needs; it is then widened for the rest. */
const MIN_COVERED = 0.8;

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

const FIELDS = ['n', 'price', 'wear', 'demand', 'loss', 'downWear', 'upWear', 'downLoss', 'upLoss', 'downCar', 'upCar'];

/**
 * What one device's part of a session adds (a part of calc.parts). up: how much higher the net could be,
 * down: how much lower. lossBase: what the whole of the charged energy cost, so what a loss of 100 % would cost.
 */
function costOf(part) {
  const p = part || {};
  const battery = p.kind === 'battery';
  const estimated = p.kind === 'vehicle' && !p.energyMeasured ? num(p.priceCost) + num(p.demandCost) : 0;
  return {
    n: 1,
    price: num(p.priceCost),
    wear: num(p.wearCost),
    demand: num(p.demandCost),
    loss: num(p.lossCost),
    downWear: battery ? num(p.wearCost) * WEAR_SHARE : 0,
    upWear: battery ? num(p.wearCost) * WEAR_SHARE : 0,
    downLoss: battery ? num(p.lossBase) * LOSS_STEP : 0,
    upLoss: battery ? Math.min(num(p.lossCost), num(p.lossBase) * LOSS_STEP) : 0,
    downCar: estimated * CAR_MORE,
    upCar: estimated * CAR_LESS,
  };
}

/** The sum of two such entries; either may be missing. */
function addCost(a, b) {
  return Object.fromEntries(FIELDS.map((k) => [k, Math.round((num(a && a[k]) + num(b && b[k])) * 10000) / 10000]));
}

const largest = (values) => {
  const [code, value] = Object.entries(values).sort((a, b) => b[1] - a[1])[0];
  return value > 0 ? code : null;
};

/**
 * What to say about one device's month. entry: { net, sessions, cost } as addToMonth keeps it.
 * Returns null without sessions, else { code, cause, net, low, high, counted, sessions } where code is
 * 'plus' (pays off), 'minus' (loses; cause: the largest cost, 'price', 'wear', 'demand' or 'loss'),
 * 'unsure' (the range passes zero; cause: the assumption that decides most, 'wear', 'loss' or 'car') or
 * 'little' (too few sessions) or 'waiting' (too many sessions are from before the figures were saved: the month of
 * an update, or of an old backup). low and high are null when waiting.
 */
function adviceFor(entry) {
  if (!entry || !entry.sessions) return null;
  const c = entry.cost;
  const counted = c ? c.n : 0;
  const base = {
    net: entry.net, low: null, high: null, counted, sessions: entry.sessions, cause: null,
  };
  if (!counted || counted < entry.sessions * MIN_COVERED) {
    return { ...base, code: entry.sessions < MIN_SESSIONS ? 'little' : 'waiting' };
  }
  const scale = Math.max(1, entry.sessions / counted);
  const low = round2(entry.net - (c.downWear + c.downLoss + c.downCar) * scale);
  const high = round2(entry.net + (c.upWear + c.upLoss + c.upCar) * scale);
  const range = { ...base, low, high };
  if (counted < MIN_SESSIONS) return { ...range, code: 'little' };
  if (low > 0) return { ...range, code: 'plus' };
  if (high < 0) {
    return {
      ...range, code: 'minus', cause: largest({
        price: c.price, wear: c.wear, demand: c.demand, loss: c.loss,
      }),
    };
  }
  // Only the way towards zero can change the answer: down for a net above it, up for one below.
  const way = entry.net > 0 ? 'down' : 'up';
  return {
    ...range, code: 'unsure', cause: largest({ wear: c[`${way}Wear`], loss: c[`${way}Loss`], car: c[`${way}Car`] }),
  };
}

/** The rows to show: the home sums up its cars and batteries, so with only one of them it is left out. */
function withoutRepeat(list) {
  return list.length === 2 && list[0].key === 'home' ? list.slice(1) : list;
}

/** The sentences for one device's advice, in the user's language. */
function adviceText(homey, name, a, unit) {
  const money = (v) => round2(v).toFixed(2);
  const out = [a.low === null || a.low === a.high
    ? homey.__('advice.net', { name, net: money(a.net), unit })
    : homey.__('advice.range', {
      name, net: money(a.net), low: money(a.low), high: money(a.high), unit,
    })];
  if (['plus', 'little', 'waiting'].includes(a.code)) out.push(homey.__(`advice.${a.code}`));
  else out.push(homey.__(a.cause ? `advice.${a.code}_${a.cause}` : `advice.${a.code}`));
  if (a.code !== 'waiting' && a.counted && a.counted < a.sessions) out.push(homey.__('advice.partial', { counted: a.counted, sessions: a.sessions }));
  return out.join(' ');
}

module.exports = {
  costOf, addCost, adviceFor, adviceText, withoutRepeat, MIN_SESSIONS, MIN_COVERED, WEAR_SHARE, LOSS_STEP, CAR_LESS, CAR_MORE,
};
