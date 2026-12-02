'use strict';

/**
 * The checklist in the pairing (#54): what is needed for Grid Rewards to do anything,
 * read from the first update Tibber sends for a home.
 *
 *   device: a car or battery was found in the update
 *   smart:  smart charging (car) or smart mode (battery) is on for at least one; null when
 *           Tibber does not say
 *   active: the home has a status that the app knows and that is not "unknown"
 *
 * Each is true, false or null (not known). Pure.
 */

const { parseStatus, parseFlex } = require('./RewardTracker');

function evaluate(status) {
  if (!status) return { device: null, smart: null, active: null, state: 'unknown' };
  const flex = (Array.isArray(status.flexDevices) ? status.flexDevices : []).map(parseFlex).filter((f) => f.id);
  const { gridState } = parseStatus(status);
  const flags = flex.map((f) => f.smartEnabled).filter((v) => typeof v === 'boolean');
  let smart = null;
  if (flags.length) smart = flags.some(Boolean);
  return {
    device: flex.length > 0,
    smart: flex.length ? smart : null,
    active: gridState !== 'unknown',
    state: gridState,
    cars: flex.filter((f) => f.kind === 'vehicle').length,
    batteries: flex.filter((f) => f.kind === 'battery').length,
  };
}

/** Which of the three still needs something (false), in the order they are shown. */
function problems(result) {
  return ['device', 'smart', 'active'].filter((k) => result[k] === false);
}

module.exports = { evaluate, problems };
