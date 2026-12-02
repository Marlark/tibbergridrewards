'use strict';

/**
 * Data for the one-line widget (#12): the state and today's reward of one home. The same
 * values as the status widget, so this only picks a few of them.
 */

const { getStatus } = require('../grid-rewards/api');

async function getCompact({ homey, query = {} }) {
  const s = await getStatus({ homey, query });
  if (s.error) return { error: s.error };
  return {
    state: s.state,
    stateText: s.available ? s.stateText : s.labels.unavailable,
    unit: s.unit,
    today: s.today,
    todayLabel: s.labels.today,
  };
}

module.exports = { getCompact };
