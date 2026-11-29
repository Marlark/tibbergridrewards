'use strict';

/**
 * Ready-made notification texts (idea #11), for the "message" token on the
 * session and day cards, so that a notification flow needs only one card.
 */

const { localeFor } = require('./i18n');
const { reasonText } = require('./reasons');

/** "2,53 kr" or "€2.53", in Homey's language. */
function money(homey, value, unit) {
  const n = Number(value || 0).toLocaleString(localeFor(homey.i18n.getLanguage()), {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  return unit === '€' ? `€${n}` : `${n} ${unit || 'kr'}`;
}

const fromText = (homey, names) => (names && names.length
  ? ` ${homey.__('notify.from', { names: names.join(' + ') })}` : '');

/**
 * "Grid Rewards: 2,53 kr in 50 min from My car (Excess power in the grid)".
 * names: the cars/batteries that delivered; reason: Tibber's codes ("excess").
 */
function sessionMessage(homey, {
  reward, minutes, names = [], reason = '', unit,
}) {
  const text = homey.__('notify.session', { reward: money(homey, reward, unit), minutes });
  const why = reasonText(homey, reason ? String(reason).split(', ') : []);
  return `${text}${fromText(homey, names)}${why ? ` (${why})` : ''}`;
}

/**
 * The finished day. The date is written out: after a restart the card may come
 * days late, so "yesterday" could be wrong.
 */
function dayMessage(homey, {
  date, reward, sessions, minutes, names = [], unit,
}) {
  const text = homey.__('notify.day', {
    date, reward: money(homey, reward, unit), sessions, minutes,
  });
  return `${text}${fromText(homey, names)}`;
}

module.exports = { money, sessionMessage, dayMessage };
