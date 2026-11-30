'use strict';

/**
 * Data for the "car charging plan" widget (IDEBANK #27): the chosen car's planned
 * charge level as a ready SVG, drawn like the battery's plan.
 */

const { carPlans } = require('../../lib/history');
const { localeFor } = require('../../lib/i18n');

async function getPlan({ homey, query = {} }) {
  const lang = localeFor(homey.i18n.getLanguage());
  const cars = carPlans(homey, homey.clock.getTimezone(), lang);
  const car = cars.find((x) => x.deviceId && x.deviceId === query.deviceId) || cars[0];
  if (!car) return { error: homey.__('car_plan.no_car') };
  return {
    ...car,
    labels: {
      title: homey.__('car_plan.title'),
      level: homey.__('car_plan.level'),
      charge: homey.__('history.plan_charge'),
    },
  };
}

module.exports = { getPlan };
