'use strict';

/**
 * History as CSV for the settings page (#10): finished sessions (the last 100 per
 * home) or daily totals (about a year per home). All homes in one file, with a
 * column for the home.
 *
 * Spreadsheets read CSV in the user's locale: English gets "," between fields and
 * a decimal point; the other languages get ";" and a decimal comma (as Excel and
 * Numbers expect in Sweden, Norway, Denmark, Germany and the Netherlands).
 * Times are local to Homey's time zone ("YYYY-MM-DD HH:MM").
 */

const { dateFormat } = require('./i18n');
const { reasonText } = require('./reasons');
const { homesOf, homeById } = require('./devices');
const { isDateKey } = require('./periods');
const { partsOf, breakdown } = require('./breakdown');

const KINDS = ['sessions', 'days', 'months'];


function formatFor(language) {
  return language === 'en' ? { sep: ',', comma: false } : { sep: ';', comma: true };
}

/** One field, quoted when it contains the separator, a quote or a line break. */
function field(value, sep) {
  const s = value == null ? '' : String(value);
  return s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * A spreadsheet reads a cell that starts like this as a formula. Only for text (names, reasons), which
 * a restored backup can bring in: a negative number must stay a number.
 */
const text = (s) => (/^[=+@\t\r]|^-./.test(String(s ?? '')) ? `'${s}` : s);

function number(n, comma, decimals = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const s = n.toFixed(decimals);
  return comma ? s.replace('.', ',') : s;
}

/** "YYYY-MM-DD HH:MM" in the given time zone. */
function localTime(ms, timeZone) {
  if (!ms) return '';
  const parts = Object.fromEntries(dateFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function toCsv(header, rows, sep) {
  // Excel needs the BOM to read UTF-8 (å, ä, ö, ø, æ, €).
  return `﻿${[header, ...rows].map((r) => r.map((v) => field(v, sep)).join(sep)).join('\r\n')}\r\n`;
}

/**
 * `from` and `to` (YYYY-MM-DD, both or none, #28) keep only the days, or the sessions that ended on
 * the days, from the first to the last date (both included).
 */
function exportCsv({ homey, kind, from, to, homeId }) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown export: ${kind}`);
  const ranged = from !== undefined || to !== undefined;
  if (ranged && (!isDateKey(from) || !isDateKey(to) || from > to)) throw new Error('Unknown period');
  const inRange = (date) => !ranged || (date >= from && date <= to);
  const language = homey.i18n.getLanguage();
  const { sep, comma } = formatFor(language);
  const timeZone = homey.clock.getTimezone();
  const h = (k) => homey.__(`export.${k}`);
  // One home when a home id is given (the period tab), otherwise all homes.
  const homes = homeId ? [homeById(homey, homeId)].filter(Boolean) : homesOf(homey);
  const unitOf = (d) => (d.getCurrencyUnit ? d.getCurrencyUnit() : 'kr');

  let header;
  let rows;
  if (kind === 'sessions') {
    // The parts of the cost come last, so that the columns of earlier exports keep their places (#11).
    header = [h('home'), h('device'), h('started'), h('ended'), h('minutes'), h('reward'), h('settled'), h('net'), h('currency'), h('reason'),
      h('price'), h('wear'), h('demand'), h('loss'), h('note')];
    rows = homes.flatMap((d) => d.getHistory().filter((s) => inRange(localTime(s.endedAt, timeZone).slice(0, 10))).map((s) => {
      // The same split as the sessions list shows (partsOf works out the wear of an older session); empty for a session that did not save its parts.
      const p = partsOf(s);
      return [
        text(d.getName()),
        text((s.flex || []).map((id) => (d.flexName ? d.flexName(id) : id)).join(' + ')),
        localTime(s.startedAt, timeZone),
        localTime(s.endedAt, timeZone),
        s.minutes,
        number(s.reward, comma),
        s.settled ? number(s.settled, comma) : '',
        typeof s.net === 'number' ? number(s.net, comma) : '',
        unitOf(d),
        text(reasonText(homey, s.reason ? String(s.reason).split(', ') : [])),
        p ? number(p.price, comma) : '',
        p ? number(p.wear, comma) : '',
        p ? number(p.demand, comma) : '',
        p ? number(p.loss, comma) : '',
        text(s.note || ''), // a note of the user's (#7), last so that the columns of earlier exports keep their places
      ];
    }));
    rows.sort((a, b) => (a[3] < b[3] ? -1 : a[3] > b[3] ? 1 : 0)); // oldest first, by end time
  } else if (kind === 'months') {
    // One row per month (#20): the reward and the parts of the cost of the sessions that saved their figures, and the net.
    // The months come from `breakdown`, so the sessions that left the history are in them through the archive.
    const fromMonth = ranged ? from.slice(0, 7) : '';
    const toMonth = ranged ? to.slice(0, 7) : '';
    header = [h('home'), h('month'), h('sessions'), h('reward'), h('price'), h('wear'), h('demand'), h('loss'), h('net'), h('currency')];
    rows = homes.flatMap((d) => {
      const sessions = d.getHistory().map((s) => ({ ...s, date: localTime(s.endedAt, timeZone).slice(0, 10) }));
      const { months } = breakdown(sessions, '', d.getProfitArchive ? d.getProfitArchive() : {});
      return months.filter((m) => !ranged || (m.month >= fromMonth && m.month <= toMonth)).map((m) => [
        text(d.getName()), m.month, m.count, number(m.reward, comma), number(m.price, comma), number(m.wear, comma),
        number(m.demand, comma), number(m.loss, comma), number(m.net, comma), unitOf(d),
      ]);
    });
    rows.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)); // oldest first
  } else {
    header = [h('home'), h('date'), h('sessions'), h('minutes'), h('reward'), h('currency')];
    rows = homes.flatMap((d) => d.getDays().filter((x) => inRange(x.date)).map((x) => [
      text(d.getName()), x.date, x.sessions, x.minutes, number(x.reward, comma), unitOf(d),
    ]));
    rows.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)); // oldest first
  }

  const today = localTime(Date.now(), timeZone).slice(0, 10);
  return {
    filename: ranged ? `grid-rewards-${kind}-${from}-${to}.csv` : `grid-rewards-${kind}-${today}.csv`,
    rows: rows.length,
    csv: toCsv(header, rows, sep),
  };
}

module.exports = {
  exportCsv, field, localTime, KINDS,
};
