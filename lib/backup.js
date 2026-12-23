'use strict';

/**
 * Backup of the history (#42): everything the app keeps per Tibber home in its
 * settings (lib/HomeStore.js, and each battery's finished days), as one JSON text,
 * and the way back.
 *
 * Left out on purpose: the device's running counters (today, session, month), which
 * belong to the moment and would be wrong after a restore, and the Tibber login.
 *
 * The file is checked as a whole before anything is written, so a bad file changes nothing.
 */

const { homesOf } = require('./devices');
const { archiveOk } = require('./breakdown');

const APP = 'tibber-grid-rewards';
const VERSION = 1;
// What HomeStore keeps, and what each kind must look like.
const KINDS = {
  history: 'array',
  days: 'array',
  daymonths: 'object',
  profitmonths: 'object',
  plugdays: 'any',
  conndays: 'array',
  reasons: 'object',
  records: 'object',
  flexearn: 'object',
  profit: 'any',
  profitpending: 'array',
  tibbermonths: 'object',
};
// Each battery's days are kept per battery (batterydays:<homeId>:<batteryId>), and are one
// entry in the file: batterydays: { <batteryId>: [days] }.
const BATTERY_DAYS = 'batterydays';
const MAX_BYTES = 4 * 1024 * 1024;
const HOME_ID = /^[\w-]{1,100}$/;

const matches = (type, v) => {
  if (type === 'array') return Array.isArray(v);
  if (type === 'object') return v !== null && typeof v === 'object' && !Array.isArray(v);
  return v !== undefined;
};

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * The settings page writes some of these values into its HTML. So no text may hold
 * markup, every number must be a number, and no key may be one that changes an object's prototype.
 */
function clean(v, depth = 0) {
  if (depth > 8) return false;
  if (typeof v === 'string') return v.length <= 300 && !/[<>]/.test(v);
  if (typeof v === 'number') return Number.isFinite(v);
  if (v === null || typeof v === 'boolean') return true;
  if (Array.isArray(v)) return v.length <= 2000 && v.every((x) => clean(x, depth + 1));
  if (isObj(v)) {
    const keys = Object.keys(v);
    return keys.length <= 2000 && keys.every((k) => !BAD_KEYS.has(k) && k.length <= 100 && !/[<>]/.test(k) && clean(v[k], depth + 1));
  }
  return false;
}

/**
 * A session keeps the names of its cars and batteries (calc.parts), and a user may name one "Car <3".
 * clean() refuses < and >, so they are written as ‹ and › instead: in a new backup, and in one that was
 * made before this. Returns a copy; what is stored is not changed.
 */
function plainNames(history) {
  if (!Array.isArray(history)) return history;
  const plain = (name) => name.replace(/</g, '‹').replace(/>/g, '›').slice(0, 300);
  return history.map((s) => {
    if (!isObj(s) || !isObj(s.calc) || !Array.isArray(s.calc.parts)) return s;
    const parts = s.calc.parts.map((p) => (isObj(p) && typeof p.name === 'string' ? { ...p, name: plain(p.name) } : p));
    return { ...s, calc: { ...s.calc, parts } };
  });
}

// What the page and the statistics read as numbers must be numbers.
const NUMBERS = {
  history: ['startedAt', 'endedAt', 'reward', 'minutes', 'net', 'cost', 'settled', 'settledAfter'],
  days: ['reward', 'sessions', 'minutes'],
  conndays: ['reconnects', 'abnormal', 'longestMin', 'downMin', 'errors', 'lasting'],
};

const realDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const realMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const realTime = (v) => isNum(v) && v >= 0 && v < 1e13; // ms: before the year 2286
const each = (value, test) => isObj(value) && Object.entries(value).every(([key, v]) => test(v, key));

// The other kinds: what would stop the history page or the end of a day if it had another shape.
const SHAPES = {
  reasons: (v) => each(v, (month, key) => realMonth(key) && each(month, isObj)),
  records: (v) => each(v, (rec) => each(rec, (r) => isObj(r) && (realTime(r.at) || realDate(r.at)))),
  tibbermonths: (v) => v.months === undefined || each(v.months, (m, key) => realMonth(key) && isObj(m)),
  plugdays: (v) => each(v, (list) => Array.isArray(list) && list.every((d) => isObj(d) && realDate(d.date))),
  flexearn: (v) => each(v, isObj),
};

function entriesOk(kind, list) {
  const numbers = NUMBERS[kind];
  if (!numbers) return true;
  return list.every((e) => isObj(e)
    && numbers.every((k) => e[k] === undefined || e[k] === null || isNum(e[k]))
    && (kind !== 'history' || (realTime(e.endedAt) && isNum(e.reward) && isNum(e.minutes)
      && (e.startedAt === undefined || e.startedAt === null || realTime(e.startedAt))
      && (e.note === undefined || (typeof e.note === 'string' && e.note.length <= 120 && !/[\u0000-\u001f]/.test(e.note)))
      && (e.flex === undefined || (Array.isArray(e.flex) && e.flex.every((id) => typeof id === 'string')))))
    && (kind !== 'conndays' || /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(e.date))
    && (kind !== 'days' || (realDate(e.date) && isNum(e.reward))));
}

/**
 * The months folded away from the daily totals (#5): { 'YYYY-MM': { reward, sessions, minutes, days,
 * incomplete } }. Every figure must be a number, since the year's totals add them up.
 */
function dayMonthsOk(value) {
  return Object.entries(value).every(([key, m]) => /^\d{4}-\d{2}$/.test(key) && isObj(m)
    && ['reward', 'sessions', 'minutes', 'days', 'incomplete'].every((k) => isNum(m[k]) && m[k] >= 0)
    && m.days <= 31 && m.incomplete <= m.days);
}

const numbersOk = (o) => isObj(o) && Object.values(o).every(isNum);

/** One finished day of a battery: { date, hours, kwh, savings }. */
const batteryDayOk = (d) => isObj(d) && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && numbersOk(d.hours) && numbersOk(d.kwh)
  && (d.savings === undefined || d.savings === null || isNum(d.savings)) && clean(d);

/** { <batteryId>: [days] }. */
function batteryDaysOk(value) {
  return isObj(value) && clean(value) && Object.values(value).every((days) => Array.isArray(days) && days.every(batteryDayOk));
}

/** The backup of every home: { app, version, createdAt, homes: { <homeId>: { <kind>: value } } }. */
function buildBackup(homey, now = Date.now()) {
  const homes = {};
  const keys = homey.settings.getKeys();
  for (const device of homesOf(homey)) {
    const id = device.getData().id;
    const data = {};
    for (const kind of Object.keys(KINDS)) {
      const value = homey.settings.get(`${kind}:${id}`);
      if (value !== null && value !== undefined) data[kind] = kind === 'history' ? plainNames(value) : value;
    }
    // Read from the settings, not the devices: a battery that was removed keeps its days.
    const prefix = `${BATTERY_DAYS}:${id}:`;
    for (const key of keys.filter((k) => k.startsWith(prefix) && clean({ [k.slice(prefix.length)]: 0 }))) {
      const stored = homey.settings.get(key);
      // Only what a restore accepts: one damaged day must not make the whole file unusable.
      const days = Array.isArray(stored) ? stored.filter(batteryDayOk) : [];
      if (days.length) data[BATTERY_DAYS] = { ...data[BATTERY_DAYS], [key.slice(prefix.length)]: days };
    }
    homes[id] = data;
  }
  return {
    app: APP, version: VERSION, createdAt: new Date(now).toISOString(), homes,
  };
}

/**
 * Checks a backup text. Returns { ok: true, backup } or { ok: false, reason } with a
 * code the page can translate: 'format' (not a backup from this app) or 'size'.
 */
function parseBackup(text) {
  if (typeof text !== 'string' || text.length > MAX_BYTES) return { ok: false, reason: 'size' };
  let backup;
  try {
    backup = JSON.parse(text);
  } catch (err) {
    return { ok: false, reason: 'format' };
  }
  if (!backup || backup.app !== APP || backup.version !== VERSION
    || !backup.homes || typeof backup.homes !== 'object' || Array.isArray(backup.homes)) {
    return { ok: false, reason: 'format' };
  }
  for (const [id, data] of Object.entries(backup.homes)) {
    if (BAD_KEYS.has(id) || !HOME_ID.test(id) || !data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, reason: 'format' };
    for (const [kind, value] of Object.entries(data)) {
      if (kind === BATTERY_DAYS) {
        if (!batteryDaysOk(value)) return { ok: false, reason: 'format' };
        continue;
      }
      if (kind === 'history') data[kind] = plainNames(value);
      if (!Object.hasOwn(KINDS, kind) || !matches(KINDS[kind], value) || !clean(data[kind])) return { ok: false, reason: 'format' };
      if (Array.isArray(value) && !entriesOk(kind, value)) return { ok: false, reason: 'format' };
      if (Object.hasOwn(SHAPES, kind) && !SHAPES[kind](value)) return { ok: false, reason: 'format' };
      if (kind === 'daymonths' && !dayMonthsOk(value)) return { ok: false, reason: 'format' };
      if (kind === 'profitmonths' && !archiveOk(value)) return { ok: false, reason: 'format' };
    }
  }
  return { ok: true, backup };
}

/**
 * Writes a checked backup. Only the homes this Homey has as devices are restored:
 * { restored: number of homes, skipped: ids not paired here }. Every kind the backup
 * has replaces what is there; a kind it does not have is left alone.
 */
function restoreBackup(homey, backup) {
  const here = new Set(homesOf(homey).map((d) => d.getData().id));
  let restored = 0;
  let skipped = 0;
  for (const [id, data] of Object.entries(backup.homes)) {
    if (!here.has(id)) {
      skipped += 1;
      continue;
    }
    for (const [kind, value] of Object.entries(data)) {
      if (kind !== BATTERY_DAYS) homey.settings.set(`${kind}:${id}`, value);
      else for (const [battery, days] of Object.entries(value)) homey.settings.set(`${kind}:${id}:${battery}`, days);
    }
    // The days and the months folded away from them belong together: an older backup has days
    // that the archive here may already hold, and they would be counted twice (#5).
    if (data.days !== undefined && data.daymonths === undefined) homey.settings.set(`daymonths:${id}`, {});
    // The same for the sessions and the months folded away from them (#22).
    if (data.history !== undefined && data.profitmonths === undefined) homey.settings.set(`profitmonths:${id}`, {});
    restored += 1;
  }
  return { restored, skipped };
}

// A restore comes in parts, so it does not depend on how large a request Homey accepts (#68).
const PART_MAX = 200 * 1024;
const PARTS_MAX = 100;
const UPLOAD_KEEP_MS = 5 * 60 * 1000;

/**
 * Collects the parts of one upload in `uploads` (a Map). body: { id, part, parts, text }.
 * Returns { ok: false, reason }, { ok: true, done: false, received } or
 * { ok: true, done: true, text } when all parts are there. Old and unfinished uploads are dropped.
 */
function receivePart(uploads, body, now = Date.now()) {
  for (const [id, up] of uploads) if (now - up.at > UPLOAD_KEEP_MS) uploads.delete(id);
  const { id, part, parts, text } = body || {};
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || typeof text !== 'string'
    || !Number.isInteger(part) || !Number.isInteger(parts) || parts < 1 || parts > PARTS_MAX
    || part < 0 || part >= parts) return { ok: false, reason: 'format' };
  if (text.length > PART_MAX) return { ok: false, reason: 'size' };
  if (!uploads.has(id) && uploads.size >= 3) return { ok: false, reason: 'size' }; // not a pile of half uploads
  const up = uploads.get(id) || { at: now, parts, chunks: new Map() };
  if (up.parts !== parts) return { ok: false, reason: 'format' };
  // The whole is checked as it grows, not when it is done: 100 parts of 200 kB would be 20 MB.
  let bytes = text.length;
  for (const [i, t] of up.chunks) if (i !== part) bytes += t.length;
  if (bytes > MAX_BYTES) {
    uploads.delete(id);
    return { ok: false, reason: 'size' };
  }
  up.at = now;
  up.chunks.set(part, text);
  uploads.set(id, up);
  if (up.chunks.size < parts) return { ok: true, done: false, received: up.chunks.size };
  uploads.delete(id);
  let all = '';
  for (let i = 0; i < parts; i += 1) all += up.chunks.get(i);
  return { ok: true, done: true, text: all };
}

module.exports = {
  receivePart, PART_MAX,
  buildBackup, parseBackup, restoreBackup, KINDS, APP, VERSION, MAX_BYTES,
};
