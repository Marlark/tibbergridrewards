'use strict';

/**
 * Translate Tibber reason codes (e.g. 'excess', 'noVehiclesPluggedIn') with the
 * texts in locales/*.json under "reason". Unknown codes are shown as they are,
 * so a new code from Tibber is still visible (and can be added to the locales).
 */
function translationOf(homey, code) {
  const key = `reason.${code}`;
  let text;
  try {
    text = homey.__(key);
  } catch (err) {
    text = null;
  }
  return !text || text === key ? null : text;
}

function reasonText(homey, codes) {
  return (codes || []).map((code) => translationOf(homey, code) || code).join(', ');
}

/** The codes without a text, i.e. new ones from Tibber. */
const unknownReasons = (homey, codes) => (codes || []).filter((code) => !translationOf(homey, code));

module.exports = { reasonText, unknownReasons };
