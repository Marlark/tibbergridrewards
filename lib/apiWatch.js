'use strict';

/**
 * Tibber's API changes without notice (#6). When an answer says that a field or a type is gone, the
 * app names it: logged once, kept in the device's list of unknown codes (so that the device settings,
 * the diagnostics and the check page show it), and, if the home's setting "Notify when Tibber
 * changes its API" is on, sent as a notification once for each field and day.
 *
 * Only the names of the field and the type are kept, taken from the message by a pattern that lets
 * through plain identifiers: never an id, a name or an address that the message may carry.
 *
 * Also: `unknownKinds` lists the kinds of a timeline that the app does not read. A word that Tibber
 * changed (as ACTUAL became HISTORICAL) otherwise leaves the answer empty without a single error.
 */

const { noteUnknown } = require('./unknownCodes');

const IDENT = '([_A-Za-z][_0-9A-Za-z]{0,59})';

const inFlight = new WeakMap(); // home -> Set of field|dayKey already being sent

/** What Tibber says is gone, as 'Type.field', 'type Name', 'Field(argument)' or 'login endpoint'; null if the message names nothing. */
function goneField(message) {
  const text = String(message || '');
  let m = new RegExp(`Cannot query field "${IDENT}" on type "${IDENT}"`).exec(text);
  if (m) return `${m[2]}.${m[1]}`;
  m = new RegExp(`Unknown type "${IDENT}"`).exec(text);
  if (m) return `type ${m[1]}`;
  m = new RegExp(`Unknown argument "${IDENT}" on field "${IDENT}"`).exec(text);
  if (m) return `${m[2]}(${m[1]})`;
  if (/Login endpoint gone/.test(text)) return 'login endpoint';
  return null;
}

/**
 * Names what the error says is gone. device: the car, battery or home that got the answer (its list of
 * unknown codes keeps it). home: the home device, which has the setting and remembers what was sent;
 * without it, or with notify false, there is no notification. text(field): the notification's text.
 * Returns { field, first, notified }.
 */
async function reportApiChange({
  device, home, err, dayKey, notify = true, text, send,
}) {
  const field = goneField(err && err.message) || 'unspecified';
  const first = noteUnknown(device, 'API field', field);
  const result = { field, first, notified: false };
  if (!notify || !home || !home.getSetting || home.getSetting('notify_api_change') !== true) return result;
  const sent = home.getStoreValue('apiNotified') || {};
  // Cars and batteries report at the same moment: noted here before the store's write is waited for.
  const key = `${field}|${dayKey}`;
  const sending = inFlight.get(home) || new Set();
  if (sent[field] === dayKey || sending.has(key)) return result;
  inFlight.set(home, sending.add(key));
  // Only today's fields are kept, so that the list stays small.
  const today = Object.fromEntries(Object.entries({ ...sent, [field]: dayKey }).filter(([, day]) => day === dayKey));
  try {
    await home.setStoreValue('apiNotified', today);
  } finally {
    sending.delete(key); // stored, `sent` answers from here; not stored, the next report tries again
  }
  await send(text(field));
  result.notified = true;
  return result;
}

/** The kinds in a timeline's items that are not in `known`, each once. */
function unknownKinds(items, known) {
  const out = new Set();
  for (const i of items || []) {
    if (i && typeof i.kind === 'string' && i.kind && !known.includes(i.kind)) out.add(i.kind.slice(0, 40));
  }
  return [...out];
}

module.exports = { goneField, reportApiChange, unknownKinds };
