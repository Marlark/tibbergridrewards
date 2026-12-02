'use strict';

/**
 * A bar chart as a Homey image for a flow card's image token (#5). Returns null when the
 * picture cannot be made (no values, or a Homey without the images API): the card is then run
 * without the token, so a missing picture never stops a flow.
 */

const { barChartPng } = require('./barChartPng');

async function chartImage(homey, values) {
  try {
    const png = barChartPng(values);
    if (!png || !homey.images || typeof homey.images.createImage !== 'function') return null;
    const image = await homey.images.createImage();
    image.setStream(async (stream) => { stream.end(png); });
    return image;
  } catch (err) {
    return null;
  }
}

/** The reward of each of the dates from the app's daily totals (0 for a day that is not saved). */
function rewardsOn(days, dates) {
  const byDate = new Map(days.map((d) => [d.date, d.reward || 0]));
  return dates.map((date) => byDate.get(date) || 0);
}

module.exports = { chartImage, rewardsOn };
