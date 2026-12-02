'use strict';

/**
 * A bar chart as a Homey image for a flow card's image token (#5). Returns null when the
 * picture cannot be made (no values, or a Homey without the images API): the card is then run
 * without the token, so a missing picture never stops a flow.
 */

const { barChartPng } = require('./barChartPng');

// An image stays registered in Homey until it is unregistered (#34). A flow may still use a picture
// for a while after the card ran, so one is unregistered only when it is a day old.
const KEEP_MS = 24 * 60 * 60 * 1000;
const made = new WeakMap(); // homey -> [{ image, at }]
const results = new WeakMap(); // homey -> { at, reason } of the latest try, for the check tab (#4)

const note = (homey, reason) => { results.set(homey, { at: Date.now(), reason }); };

/** { at, reason } of the latest picture tried: reason is 'made', 'no-values', 'no-api' or 'error'. */
function lastResult(homey) {
  return results.get(homey) || null;
}

function dropOld(homey, now) {
  const keep = [];
  for (const entry of made.get(homey) || []) {
    if (now - entry.at < KEEP_MS) { keep.push(entry); continue; }
    try {
      const result = typeof entry.image.unregister === 'function' ? entry.image.unregister() : null;
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch (err) { /* already gone */ }
  }
  made.set(homey, keep);
}

async function chartImage(homey, values) {
  try {
    const png = barChartPng(values);
    if (!png) { note(homey, 'no-values'); return null; }
    if (!homey.images || typeof homey.images.createImage !== 'function') { note(homey, 'no-api'); return null; }
    const image = await homey.images.createImage();
    image.setStream(async (stream) => { stream.end(png); });
    const now = Date.now();
    dropOld(homey, now);
    made.get(homey).push({ image, at: now });
    note(homey, 'made');
    return image;
  } catch (err) {
    note(homey, 'error');
    return null;
  }
}

/** The reward of each of the dates from the app's daily totals (0 for a day that is not saved). */
function rewardsOn(days, dates) {
  const byDate = new Map(days.map((d) => [d.date, d.reward || 0]));
  return dates.map((date) => byDate.get(date) || 0);
}

module.exports = { chartImage, rewardsOn, lastResult };
