'use strict';

/**
 * Everything the app keeps per Tibber home in its settings: session history,
 * daily totals, records, sessions per reason, and what each car/battery earned.
 *
 * Kept in the app's settings under the Tibber home id, not in the device store,
 * so it survives removing and adding the home device again. It is only lost if
 * the app itself is uninstalled. The keys ("history:<homeId>", …) are the same as
 * before this class existed.
 *
 * No flow cards or capabilities here: methods return what happened (e.g. broken
 * records) and the device acts on it.
 */

const records = require('./records');
const reasonStats = require('./reasonStats');
const {
  splitSession, splitCredit, liveShares, earningsOf, resetEarnings,
} = require('./flexEarnings');
const profit = require('./profit');
const { cleanNote } = require('./sessionNote');

const HISTORY_MAX = 100;
const DAYS_MAX = 800; // daily totals: more than two years, for the comparison with the year before
const periods = require('./periods');
const { foldSessions } = require('./breakdown');
const PLUG_DAYS_MAX = 60; // twice what the figure per plugged-in hour uses

class HomeStore {
  /**
   * settings: homey.settings. monthOf(ms) -> 'YYYY-MM' in Homey's time zone.
   */
  constructor({ settings, homeId, monthOf }) {
    this.settings = settings;
    this.homeId = homeId;
    this.monthOf = monthOf;
  }

  _key(kind) {
    return `${kind}:${this.homeId}`;
  }

  _get(kind, empty) {
    return this.settings.get(this._key(kind)) || empty;
  }

  _set(kind, value) {
    this.settings.set(this._key(kind), value);
  }

  /** At start-up: move old data and fill what an update added, from the history. */
  init({ oldHistory = null } = {}) {
    if (Array.isArray(oldHistory) && oldHistory.length && !this.settings.get(this._key('history'))) {
      this._set('history', oldHistory);
    }
    this._seedRecords();
    this._seedReasons();
  }

  // --- Sessions and days ---

  /** Finished sessions, newest first. */
  getHistory() {
    return this._get('history', []);
  }

  addSession(ev) {
    const entry = {
      startedAt: ev.startedAt,
      endedAt: ev.endedAt,
      reward: ev.reward,
      minutes: ev.minutes,
      reason: ev.reason,
      ...(ev.flex ? { flex: ev.flex } : {}),
      ...(ev.settled ? { settled: ev.settled, settledAfter: ev.settledAfter } : {}),
    };
    const all = [entry, ...this.getHistory()];
    // The history is written first: a stop between the two writes then loses one session from the sums,
    // and never counts it twice.
    this._set('history', all.slice(0, HISTORY_MAX));
    // A session that falls out of the history is folded into the total of its month (#22), not lost.
    if (all.length > HISTORY_MAX) {
      this._set('profitmonths', foldSessions(this.getProfitArchive(), all.slice(HISTORY_MAX), (ms) => this.monthOf(ms)));
    }
    this._set('reasons', reasonStats.addSession(this.getReasonStats(), {
      reason: ev.reason, reward: ev.reward, minutes: ev.minutes, monthKey: this.monthOf(ev.endedAt || Date.now()),
    }));
  }

  /** The split of the reward for the months of sessions that left the history: { 'YYYY-MM': sums } (lib/breakdown.js). */
  getProfitArchive() {
    return this._get('profitmonths', {});
  }

  /** Daily totals { date, reward, sessions, minutes }, newest first. */
  getDays() {
    return this._get('days', []);
  }

  addDay(ev) {
    const day = {
      date: ev.date, reward: ev.reward, sessions: ev.sessions, minutes: ev.minutes,
    };
    // The cars' day (lib/carDays.js), when it was observed.
    for (const key of ['carObservedMs', 'carAvailableMs', 'noCarPluggedMs', 'carReward']) {
      if (Number.isFinite(ev[key])) day[key] = ev[key];
    }
    if (ev.incomplete) day.incomplete = true;
    const rest = this.getDays().filter((d) => d.date !== day.date);
    const all = [day, ...rest];
    // A day that does not fit any more is folded into its month's total (#5), not lost.
    if (all.length > DAYS_MAX) this._set('daymonths', periods.foldDays(this.getDayArchive(), all.slice(DAYS_MAX)));
    this._set('days', all.slice(0, DAYS_MAX));
  }

  /** The days that fell out of the daily totals, one total per month: { 'YYYY-MM': { reward, sessions, minutes, days, incomplete } }. */
  getDayArchive() {
    return this._get('daymonths', {});
  }

  /**
   * A day whose total is not the whole day's, because data is missing (#64). It
   * stays, but comparisons and the cars' rates leave it out.
   */
  markDayIncomplete(date) {
    const mark = (d) => (d.date === date ? { ...d, incomplete: true } : d);
    if (this.getDays().some((d) => d.date === date)) this._set('days', this.getDays().map(mark));
    const plug = this._get('plugdays', {});
    if (Object.values(plug).some((list) => list.some((d) => d.date === date))) {
      this._set('plugdays', Object.fromEntries(Object.entries(plug).map(([id, list]) => [id, list.map(mark)])));
    }
  }

  // --- Each car's plugged-in time per day (lib/carDays.js) ---

  /** { date, pluggedMs, observedMs, reward }, newest first. */
  getPlugDays(flexId) {
    return this._get('plugdays', {})[flexId] || [];
  }

  addPlugDay(flexId, day) {
    const rest = this.getPlugDays(flexId).filter((d) => d.date !== day.date);
    this._set('plugdays', {
      ...this._get('plugdays', {}), [flexId]: [day, ...rest].slice(0, PLUG_DAYS_MAX),
    });
  }

  /** The cars' and batteries' figures for today or this month start from 0 (#50). */
  resetFlexCounters(scope, dayKey) {
    this._set('flexearn', resetEarnings(this._get('flexearn', {}), scope, dayKey));
  }

  /** What a car/battery earned on a date, if that is the latest day it earned. */
  flexRewardOn(flexId, date) {
    const e = this._get('flexearn', {})[flexId];
    return e && e.dayKey === date ? Math.round((e.today || 0) * 100) / 100 : 0;
  }

  // --- Sessions per reason (#17) ---

  /** { 'YYYY-MM': { reason: { sessions, reward, minutes } } } */
  getReasonStats() {
    return this._get('reasons', {});
  }

  _seedReasons() {
    if (this.settings.get(this._key('reasons'))) return;
    this._set('reasons', reasonStats.seed(this.getHistory(), this.monthOf));
  }

  // --- Records (#31, #73) ---

  /** { home: rec, [flexId]: rec } */
  getRecords() {
    return this._get('records', {});
  }

  /** First start with records: take them from the saved history, without triggers. */
  _seedRecords() {
    if (this.settings.get(this._key('records'))) return;
    const sessions = this.getHistory();
    const all = { home: records.seed({ sessions, days: this.getDays() }) };
    for (const id of new Set(sessions.flatMap((s) => s.flex || []))) {
      all[id] = records.seed({ sessions, flexId: id });
    }
    this._set('records', all);
  }

  /** A finished session. Returns the broken records [{ type, value, previous, id }] (id null = home). */
  recordSession(ev) {
    const all = { ...this.getRecords() };
    const found = [];
    const home = records.onSession(all.home, ev);
    all.home = home.rec;
    found.push(...home.broken.map((b) => ({ ...b, id: null })));
    for (const id of ev.flex || []) {
      const r = records.onSession(all[id], { ...ev, reward: ev.reward / ev.flex.length });
      all[id] = r.rec;
      found.push(...r.broken.map((b) => ({ ...b, id })));
    }
    this._set('records', all);
    return found;
  }

  /** A finished day, for the home and each car/battery that earned that day. */
  recordDay(ev) {
    const all = { ...this.getRecords() };
    const found = [];
    const home = records.onDay(all.home, ev);
    all.home = home.rec;
    found.push(...home.broken.map((b) => ({ ...b, id: null })));
    for (const [id, e] of Object.entries(this._get('flexearn', {}))) {
      if (e.dayKey !== ev.date) continue;
      const r = records.onDay(all[id], { reward: Math.round(e.today * 100) / 100, date: ev.date });
      all[id] = r.rec;
      found.push(...r.broken.map((b) => ({ ...b, id })));
    }
    this._set('records', all);
    return found;
  }

  // --- Did the sessions pay off? (#87) ---

  /** { 'YYYY-MM': { home | flexId: { net, sessions, profitable } } } */
  getProfit() {
    return this._get('profit', {});
  }

  /** Sessions whose net is not known yet, e.g. until the battery's last quarter is. */
  getPendingProfit() {
    const list = this._get('profitpending', []);
    // Anything else would stay in the queue for ever, or stop the session's event.
    return (Array.isArray(list) ? list : []).filter((ev) => ev && Array.isArray(ev.flex)
      && Number.isFinite(ev.startedAt) && Number.isFinite(ev.endedAt));
  }

  setPendingProfit(list) {
    this._set('profitpending', list);
  }

  /** A year that ended while some of its sessions still waited for their net: { year, since }, or null (#32). Not in the backup. */
  getYearWaiting() {
    const w = this._get('yearwaiting', null);
    return w && Number.isFinite(w.year) && Number.isFinite(w.since) ? w : null;
  }

  setYearWaiting(waiting) {
    this._set('yearwaiting', waiting);
  }

  /** Write a session's net to the history. */
  setSessionNet(ev, { net, cost, calc }) {
    // calc: the parts of the cost (lib/recalc.js), so that the net can be counted again later (#8).
    const history = this.getHistory();
    if (!history.some((s) => s.startedAt === ev.startedAt && s.endedAt === ev.endedAt)) {
      // The session left the history before its net was known (more than 100 sessions ended meanwhile):
      // it was never counted in the archive, so it goes in now, with its net.
      this._set('profitmonths', foldSessions(this.getProfitArchive(), [{
        reward: ev.reward, net, calc, endedAt: ev.endedAt, startedAt: ev.startedAt,
      }], (ms) => this.monthOf(ms)));
      return;
    }
    this._set('history', history.map((s) => (
      s.startedAt === ev.startedAt && s.endedAt === ev.endedAt ? { ...s, net, cost, ...(calc ? { calc } : {}) } : s)));
  }

  /**
   * Why a session got no net: 'prices', 'energy', 'device' or 'error' (lib/profit.js). Kept on the session in the
   * history, so that the page can say it. A session that is no longer in the history has nothing to write to.
   * Never replaces a net that is there.
   */
  setSessionNetMissing(ev, code) {
    if (!['prices', 'energy', 'device', 'error'].includes(code)) return;
    const history = this.getHistory();
    if (!history.some((s) => s.startedAt === ev.startedAt && s.endedAt === ev.endedAt && typeof s.net !== 'number')) return;
    this._set('history', history.map((s) => (
      s.startedAt === ev.startedAt && s.endedAt === ev.endedAt && typeof s.net !== 'number' ? { ...s, netMissing: code } : s)));
  }

  /**
   * A note on one saved session (#7). An empty text takes the note away. Returns the saved text, or null when the
   * session is not in the history (it may have left it, with more than 100 sessions since).
   */
  setSessionNote(startedAt, endedAt, text) {
    const note = cleanNote(text);
    const same = (s) => (s.startedAt || null) === (startedAt || null) && s.endedAt === endedAt;
    const history = this.getHistory();
    if (!history.some(same)) return null;
    this._set('history', history.map((s) => {
      if (!same(s)) return s;
      const { note: previous, ...rest } = s; // eslint-disable-line no-unused-vars
      return note ? { ...rest, note } : rest;
    }));
    return note;
  }

  /** nets: { home: number, [flexId]: number } for one session. */
  addProfit(monthKey, nets, parts) {
    let all = this.getProfit();
    for (const [key, net] of Object.entries(nets)) all = profit.addToMonth(all, monthKey, key, net, parts);
    this._set('profit', all);
  }

  /** { net, share, profitable } this month, or null without sessions. */
  profitOf(monthKey, key) {
    return profit.monthValues(this.getProfit(), monthKey, key);
  }

  // --- The connection per day (lib/connectionStats.js) ---

  /** [{ date, reconnects, abnormal, longestMin, downMin }], newest first. */
  getConnectionDays() {
    return this._get('conndays', []);
  }

  setConnectionDays(list) {
    this._set('conndays', list);
  }

  // --- Tibber's totals per month (lib/monthlyRewards.js) ---

  /** { months: { 'YYYY-MM': { total, battery, vehicle, currency, at } } } */
  getTibberMonths() {
    return this._get('tibbermonths', { months: {} });
  }

  setTibberMonths(cache) {
    this._set('tibbermonths', cache);
  }

  // --- What each car/battery earned ---

  /** Give a finished session's reward to the cars/batteries that delivered (dayKey: the home's today). */
  creditFlex(ev, dayKey) {
    if (!ev.flex || !ev.flex.length) return;
    this._set('flexearn', splitSession(this._get('flexearn', {}), ev, dayKey));
  }

  /** Money to cars/batteries before their session ended (see splitCredit). */
  creditFlexPart(ev) {
    this._set('flexearn', splitCredit(this._get('flexearn', {}), ev));
  }

  /** Ids of the cars/batteries that earned on a day (the latest day each one earned). */
  earnersOn(date) {
    return Object.entries(this._get('flexearn', {}))
      .filter(([, e]) => e.dayKey === date && e.today > 0)
      .map(([id]) => id);
  }

  /** What a car/battery earned (flexEarnings.earningsOf), with the running session from the tracker. */
  flexEarnings(flexId, dayKey, tracker) {
    return earningsOf(this._get('flexearn', {}), flexId, dayKey, liveShares(tracker));
  }
}

module.exports = HomeStore;
module.exports.HISTORY_MAX = HISTORY_MAX;
module.exports.DAYS_MAX = DAYS_MAX;
