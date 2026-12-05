'use strict';

/**
 * What the electricity cost, and how much of it Grid Rewards paid back (#14). The cost comes
 * from Tibber's official API (the same personal token as the spot prices): one entry a day.
 * The cost is WITHOUT grid fees (nätavgift): checked 2026-12-05 against a real invoice, whole
 * month, with tools/api-check.js. So the share is of the electricity bought from Tibber, not of
 * the whole bill, and it is higher than a share of the whole bill would be.
 */

const COST_QUERY = `{
  viewer {
    homes {
      id
      consumption(resolution: DAILY, last: 31) {
        nodes { from cost consumption currency }
      }
    }
  }
}`;

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * The days of one home from the answer: [{ date, cost }] with the date taken from the entry's
 * own start (it carries the offset of the home's time zone). Days without a cost are left out.
 * Returns null when the home is not on this token, as parsePrices does.
 */
function parseCostDays(data, homeId) {
  const homes = (data && data.viewer && data.viewer.homes) || [];
  const home = homes.find((h) => h && h.id === homeId) || (homes.length === 1 ? homes[0] : null);
  if (!home) return null;
  const nodes = (home.consumption && home.consumption.nodes) || [];
  const days = nodes
    .filter((n) => n && typeof n.from === 'string' && /^\d{4}-\d{2}-\d{2}/.test(n.from) && typeof n.cost === 'number')
    .map((n) => ({ date: n.from.slice(0, 10), cost: n.cost, currency: n.currency || null }));
  return { days, currency: (days.find((d) => d.currency) || {}).currency || null };
}

/**
 * The share (whole %) of the month's electricity cost that Grid Rewards covered. Only the days
 * that have a cost in the month are counted on both sides, so a day the cost has not come for
 * yet does not lower the share. dayRewards: the app's daily totals { date, reward }.
 * Returns { share, cost, reward, days } or null without a cost.
 */
function costShare(costDays, dayRewards, monthKey) {
  const inMonth = (costDays || []).filter((d) => d.date.startsWith(`${monthKey}-`));
  const cost = inMonth.reduce((sum, d) => sum + d.cost, 0);
  if (!(cost > 0)) return null;
  const byDate = new Map((dayRewards || []).map((d) => [d.date, d.reward || 0]));
  const reward = inMonth.reduce((sum, d) => sum + (byDate.get(d.date) || 0), 0);
  return {
    share: Math.round((reward / cost) * 100),
    cost: round2(cost),
    reward: round2(reward),
    days: inMonth.length,
  };
}

module.exports = { COST_QUERY, parseCostDays, costShare };
