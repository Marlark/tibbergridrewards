'use strict';

/**
 * Data for the one-line widget (#12): the state and today's reward of one home. The same
 * values as the status widget, so this only picks a few of them.
 */

const { getStatus } = require('../grid-rewards/api');

const SHOWN = { today: 'today', month: 'month', session: 'session' };

async function getCompact({ homey, query = {} }) {
  const s = await getStatus({ homey, query });
  if (s.error) return { error: s.error };
  // The value on the line (#31): today (the default), this month or the running session.
  const show = SHOWN[query.show] || 'today';
  return {
    show,
    value: typeof s[show] === 'number' ? s[show] : null,
    valueLabel: s.labels[show],
    state: s.state,
    stateText: s.available ? s.stateText : s.labels.unavailable,
    unit: s.unit,
    today: s.today,
    todayLabel: s.labels.today,
  };
}

module.exports = { getCompact };
