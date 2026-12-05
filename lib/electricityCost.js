'use strict';

/**
 * What the electricity cost, and how much of it Grid Rewards paid back (#14). The cost comes
 * from Tibber's official API (the same personal token as the spot prices): one entry a day.
 * The cost is WITHOUT grid fees (nätavgift): checked 2026-12-05 against a real invoice, whole
 * month, with tools/api-check.js. So, without the setting "grid fee", the share is of the
 * electricity bought from Tibber, not of the whole bill, and it is higher than a share of the
 * whole bill would be. With the setting, the fee for each kWh bought is added.
 */

const COST_QUERY = `{
  viewer {
    homes {
      id
      consumption(resolution: DAILY, last: 31) {
        nodes { from cost consumption currency }
      }
      production(resolution: DAILY, last: 31) {
        nodes { from production }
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
  // What the home sold (kWh) on each day, from the meter. A home that sells nothing answers null.
  const sold = new Map(((home.production && home.production.nodes) || [])
    .filter((n) => n && typeof n.from === 'string' && /^\d{4}-\d{2}-\d{2}/.test(n.from) && typeof n.production === 'number' && n.production > 0)
    .map((n) => [n.from.slice(0, 10), n.production]));
  const days = nodes
    .filter((n) => n && typeof n.from === 'string' && /^\d{4}-\d{2}-\d{2}/.test(n.from) && typeof n.cost === 'number')
    .map((n) => ({
      date: n.from.slice(0, 10),
      cost: n.cost,
      kwh: typeof n.consumption === 'number' && n.consumption > 0 ? n.consumption : 0,
      sold: sold.get(n.from.slice(0, 10)) || 0,
      currency: n.currency || null,
    }));
  return { days, currency: (days.find((d) => d.currency) || {}).currency || null };
}

/**
 * The share (whole %) of the month's electricity cost that Grid Rewards covered. Only the days
 * that have a cost in the month are counted on both sides, so a day the cost has not come for
 * yet does not lower the share. dayRewards: the app's daily totals { date, reward }.
 * gridFee: money per kWh that the owner of the grid takes (0 = not set). It is added for each kWh
 * bought, so the share is then of the electricity and the grid fee together.
 * gridBenefit: money per kWh sold that the owner of the grid pays back (nätnytta, 0 = not set). It is
 * taken off for each kWh sold, since it comes back on the bill.
 * Returns { share, cost, reward, days, fee, benefit } or null when what is left to pay is not above 0.
 */
function costShare(costDays, dayRewards, monthKey, gridFee = 0, gridBenefit = 0) {
  const inMonth = (costDays || []).filter((d) => d.date.startsWith(`${monthKey}-`));
  const feePerKwh = Number.isFinite(gridFee) && gridFee > 0 ? gridFee : 0;
  const fee = inMonth.reduce((sum, d) => sum + (d.kwh || 0) * feePerKwh, 0);
  const perSold = Number.isFinite(gridBenefit) && gridBenefit > 0 ? gridBenefit : 0;
  const benefit = inMonth.reduce((sum, d) => sum + (d.sold || 0) * perSold, 0);
  const cost = inMonth.reduce((sum, d) => sum + d.cost, 0) + fee - benefit;
  if (!(cost > 0)) return null;
  const byDate = new Map((dayRewards || []).map((d) => [d.date, d.reward || 0]));
  const reward = inMonth.reduce((sum, d) => sum + (byDate.get(d.date) || 0), 0);
  return {
    share: Math.round((reward / cost) * 100),
    cost: round2(cost),
    reward: round2(reward),
    days: inMonth.length,
    fee: round2(fee),
    benefit: round2(benefit),
  };
}

module.exports = { COST_QUERY, parseCostDays, costShare };
