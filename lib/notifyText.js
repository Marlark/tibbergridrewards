'use strict';

/**
 * Ready-made notification texts (idea #11), for the "message" token on the
 * session and day cards, so that a notification flow needs only one card.
 */

const { localeFor } = require('./i18n');
const { reasonText } = require('./reasons');
const { percentText } = require('./comparison');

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

/** "My car plugged in 14.5 h", one for each car. */
const pluggedText = (homey, cars) => (cars || []).map((c) => `. ${homey.__('notify.plugged', {
  name: c.name,
  hours: Number(c.hours).toLocaleString(localeFor(homey.i18n.getLanguage()), { maximumFractionDigits: 1 }),
})}`).join('');

/** ". Net … after …" for a day or week (#8, #9), or '' when no session saved its figures. profit: lib/breakdown.js rangeOf. */
const netText = (homey, profit, unit) => (profit && profit.count > 0 ? `. ${homey.__('notify.year_net', {
  net: money(homey, profit.net, unit),
  price: money(homey, profit.price, unit),
  wear: money(homey, profit.wear, unit),
  demand: money(homey, profit.demand, unit),
  loss: money(homey, profit.loss, unit),
  count: profit.count,
})}` : '');

/**
 * The finished day. The date is written out: after a restart the card may come
 * days late, so "yesterday" could be wrong.
 */
function dayMessage(homey, {
  date, reward, sessions, minutes, names = [], plugged = [], missed = null, profit = null, unit,
}) {
  const text = homey.__('notify.day', {
    date, reward: money(homey, reward, unit), sessions, minutes,
  });
  // Under a tenth of a krona or euro is not worth a line.
  const lost = missed >= 0.1 ? `. ${homey.__('notify.missed', { reward: money(homey, missed, unit) })}` : '';
  return `${text}${fromText(homey, names)}${pluggedText(homey, plugged)}${lost}${netText(homey, profit, unit)}`;
}

/** The ended month. comparison: lib/comparison.js wholeMonth, or null. */
function monthMessage(homey, {
  month, reward, sessions, minutes, comparison = null, cost = null, unit,
}) {
  const text = homey.__('notify.month', {
    month, reward: money(homey, reward, unit), sessions, minutes,
  });
  const parts = [text];
  if (comparison) {
    parts.push(homey.__('notify.month_change', { change: percentText(comparison.percent), previous: comparison.previousMonth }));
  }
  // The share of the electricity cost (#32), from lib/electricityCost.js costShare.
  if (cost) parts.push(homey.__(cost.fee > 0 || cost.benefit > 0 ? 'notify.month_cost_fee' : 'notify.month_cost', { share: cost.share, days: cost.days }));
  return parts.join('. ');
}

/** The finished week (#12). summary: lib/periods.js weekSummary. */
function weekMessage(homey, { summary, unit, profit = null }) {
  const text = homey.__('notify.week', {
    from: summary.from,
    to: summary.to,
    reward: money(homey, summary.reward, unit),
    sessions: summary.sessions,
    minutes: summary.minutes,
  });
  const net = netText(homey, profit, unit);
  if (!summary.comparison) return `${text}${net}`;
  return `${text}${net}. ${homey.__('notify.week_change', { change: percentText(summary.comparison.percent) })}`;
}

/** The finished year (#14). summary: lib/periods.js yearSummary; profit: lib/breakdown.js yearOf (#13), or null. */
function yearMessage(homey, { summary, unit, profit = null }) {
  const text = homey.__('notify.year', {
    year: summary.year,
    reward: money(homey, summary.reward, unit),
    sessions: summary.sessions,
    minutes: summary.minutes,
  });
  // The net of the year and its parts (#13), when some sessions saved their figures.
  const net = profit && profit.count > 0 ? `. ${homey.__('notify.year_net', {
    net: money(homey, profit.net, unit),
    price: money(homey, profit.price, unit),
    wear: money(homey, profit.wear, unit),
    demand: money(homey, profit.demand, unit),
    loss: money(homey, profit.loss, unit),
    count: profit.count,
  })}` : '';
  if (!summary.comparison) return `${text}${net}`;
  return `${text}${net}. ${homey.__('notify.year_change', {
    change: percentText(summary.comparison.percent), previous: summary.comparison.previousYear,
  })}`;
}

module.exports = {
  money, sessionMessage, dayMessage, monthMessage, weekMessage, yearMessage,
};
