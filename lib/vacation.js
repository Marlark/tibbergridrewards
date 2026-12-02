'use strict';

/**
 * Vacation mode (#6). A setting on the home device ("vacation"). While it is on, the alarms about a
 * home or car that is not available (unavailable for a long time, no session for some days, the
 * plug-in reminder) do not run. The statistics, the values and the other cards go on as before.
 *
 * The watches keep counting while the mode is on. A threshold that passed during the vacation
 * is therefore not run afterwards, as for a threshold that passed while the app was stopped.
 */

const { homeById } = require('./devices');
const { isDateKey } = require('./periods');

/** True when the mode is on for a home device. */
function homeOnVacation(home) {
  return Boolean(home && typeof home.getSetting === 'function' && home.getSetting('vacation') === true);
}

/** True when the mode is on for the home with this Tibber home id. */
function isVacation(homey, homeId) {
  return homeOnVacation(homeById(homey, homeId));
}

/**
 * The last day of the vacation (#29) from text. Empty gives { date: null }. A real date YYYY-MM-DD
 * gives { date }. Anything else gives { error: true }.
 */
function parseUntil(text) {
  const value = String(text === undefined || text === null ? '' : text).trim();
  if (value === '') return { date: null };
  if (!isDateKey(value)) return { error: true };
  return { date: value };
}

/** True when the vacation's last day is before today, so the mode should be turned off. */
function vacationEnded(untilKey, todayKey) {
  return isDateKey(untilKey) && isDateKey(todayKey) && untilKey < todayKey;
}

/**
 * The check of a last day (#38), the same for the card and the settings page: returns the key of the
 * error text ('vacation_date' for something that is not a date, 'vacation_date_past' for a day
 * before today) or null when it is fine. An empty last day is fine.
 */
function untilProblem(text, todayKey) {
  const parsed = parseUntil(text);
  if (parsed.error) return 'vacation_date';
  if (parsed.date && parsed.date < todayKey) return 'vacation_date_past';
  return null;
}

/** The value shown on the home (#39): 'off', 'on' or the last day. */
function vacationValue(homey, on, until) {
  if (on !== true) return homey.__('vacation.off');
  return isDateKey(until) ? homey.__('vacation.until', { date: until }) : homey.__('vacation.on');
}

module.exports = {
  homeOnVacation, isVacation, parseUntil, vacationEnded, untilProblem, vacationValue,
};
