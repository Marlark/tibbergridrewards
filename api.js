'use strict';

/**
 * App API, used by the settings page (settings/index.html).
 * Homey treats every function exported here as an endpoint, so each one needs an
 * entry under "api" in .homeycompose/app.json. Helpers belong in lib/.
 */

const history = require('./lib/history');
const csv = require('./lib/csv');
const { homeById } = require('./lib/devices');
const { buildDiagnostics } = require('./lib/diagnostics');
const { recorderFor } = require('./lib/recorder');
const {
  buildBackup, parseBackup, restoreBackup, receivePart,
} = require('./lib/backup');

const uploads = new Map(); // restores that are still coming in parts

module.exports = {
  async getHistory({ homey }) {
    return history.getHistory({ homey });
  },

  // The totals of a chosen period (#1). query: { homeId, from, to }
  async getPeriod({ homey, query = {} }) {
    return history.getPeriod({ homey, query });
  },

  // The net of the saved sessions with another wear and demand charge (#8). query: { homeId, wear, demandCharge }
  async getRecalc({ homey, query = {} }) {
    return history.getRecalc({ homey, query });
  },

  // CSV of the sessions or the daily totals (#10). query.kind: 'sessions' | 'days'.
  // Optional: homeId, and from + to (YYYY-MM-DD) for a period (#28).
  async getExport({ homey, query = {} }) {
    return csv.exportCsv({
      homey, kind: query.kind, from: query.from, to: query.to, homeId: query.homeId,
    });
  },

  // A note on one saved session (#7). body: { homeId, startedAt, endedAt, text }. Returns { ok, note }.
  async postNote({ homey, body = {} }) {
    const home = homeById(homey, body.homeId);
    const time = (v) => (v === null || v === undefined ? null : v);
    const ended = body.endedAt;
    const started = time(body.startedAt);
    if (!home || !home.setSessionNote || typeof body.text !== 'string' || typeof ended !== 'number' || (started !== null && typeof started !== 'number')) {
      return { ok: false };
    }
    const note = home.setSessionNote(started, ended, body.text);
    return note === null ? { ok: false } : { ok: true, note };
  },

  // A text for a bug report, without names, ids or e-mail addresses.
  async getDiagnostics({ homey }) {
    return { text: buildDiagnostics(homey) };
  },

  // "Record for 24 hours" (#48): the anonymised updates so far, and the state.
  // With ?text=0 only the state: the page asks that way every time it opens, and the text can be 2 MB.
  async getRecording({ homey, query = {} }) {
    return recorderFor(homey).summary(Date.now(), { withText: !(query && query.text === '0') });
  },

  // body.action: 'start' | 'stop' | 'clear'
  async postRecording({ homey, body = {} }) {
    const recorder = recorderFor(homey);
    if (body.action === 'start') recorder.start();
    else if (body.action === 'stop') recorder.stop();
    else if (body.action === 'clear') recorder.clear();
    return recorder.summary(Date.now(), { withText: false });
  },

  // Backup of the history (#42) as a JSON text.
  async getBackup({ homey }) {
    const backup = buildBackup(homey);
    const text = JSON.stringify(backup);
    return {
      // Checked as a restore would (#37): a file that cannot come back is told about now.
      // 4 000 000 characters is also the most the page sends back (settings/index.html).
      restorable: text.length <= 4000000 && parseBackup(text).ok,
      filename: `grid-rewards-backup-${backup.createdAt.slice(0, 10)}.json`,
      homes: Object.keys(backup.homes).length,
      text,
    };
  },

  // body.text: a backup text, or one part of it ({ id, part, parts, text }, #68). Checked as a
  // whole first; a bad one changes nothing.
  async postRestore({ homey, body = {} }) {
    let { text } = body;
    if (body.parts !== undefined) {
      const got = receivePart(uploads, body);
      if (!got.ok) return { ok: false, reason: got.reason };
      if (!got.done) return { ok: true, waiting: true, received: got.received };
      text = got.text;
    }
    const parsed = parseBackup(text);
    if (!parsed.ok) return { ok: false, reason: parsed.reason };
    return { ok: true, ...restoreBackup(homey, parsed.backup) };
  },
};
