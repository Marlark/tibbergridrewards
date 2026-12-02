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

/** True when the mode is on for a home device. */
function homeOnVacation(home) {
  return Boolean(home && typeof home.getSetting === 'function' && home.getSetting('vacation') === true);
}

/** True when the mode is on for the home with this Tibber home id. */
function isVacation(homey, homeId) {
  return homeOnVacation(homeById(homey, homeId));
}

module.exports = { homeOnVacation, isVacation };
