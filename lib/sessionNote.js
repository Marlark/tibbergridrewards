'use strict';

/**
 * A note on one session (#7): one short line of text, such as "the car was full". It is saved with the session in
 * the history, so it goes into the backup and back. Pure functions.
 *
 * The text is cut to MAX_LENGTH characters and loses line breaks, control characters and < and >: a backup refuses
 * those two (lib/backup.js clean), and the settings page shows the text with esc() as well.
 */

const MAX_LENGTH = 120;

/** The text as it is saved ('' when nothing is left). */
function cleanNote(text) {
  if (typeof text !== 'string') return '';
  const plain = text.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(plain).slice(0, MAX_LENGTH).join('').trim();
}

/** Whether a session's note contains the words of the query (every word, upper or lower case). */
function noteMatches(session, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const note = String((session && session.note) || '').toLowerCase();
  return words.every((w) => note.includes(w));
}

module.exports = { cleanNote, noteMatches, MAX_LENGTH };
