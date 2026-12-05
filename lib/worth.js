'use strict';

/**
 * With and without Grid Rewards (#4). Standing outside the programme gives no reward and no extra cost,
 * so the net of the sessions is what taking part gave on top of that. For this month and for everything:
 * the reward, what the sessions cost (price difference, wear, demand charge and loss), the net, and how
 * many times the reward covered the cost. For the months: how many of them ended below zero.
 *
 * What the battery or the car would have earned by itself without the programme (for example on spot
 * prices alone) is not known, so it is not part of the comparison. The page says so.
 *
 * Input: the result of lib/breakdown.js. Pure function.
 */

const round2 = (n) => Math.round(n * 100) / 100;
/** How many months lib/breakdown.js lists at most. */
const MAX_MONTHS = 24;

/** The comparison of one entry (month or all) or null when no session could be split. */
function side(e) {
  if (!e || !e.count) return null;
  const cost = round2(e.price + e.wear + e.demand + (e.loss || 0));
  return {
    reward: e.reward,
    cost,
    net: e.net,
    // How many times the reward covered the cost; null when there was no cost.
    cover: cost > 0 ? Math.round((e.reward / cost) * 10) / 10 : null,
  };
}

/**
 * { month, all, months, badMonths, verdict } or null with nothing to compare. verdict is 'better' (the net of
 * all sessions is above zero), 'worse' (below) or 'even'. months: months with sessions that could be split.
 */
function worthOf(profit) {
  if (!profit || !profit.all || !profit.all.count) return null;
  const counted = (profit.months || []).filter((m) => m.count > 0);
  // The breakdown lists at most 24 months. With that many, older months are left out of the list but are in "all",
  // so a count of months below zero would not fit the total: it is not given (months: 0).
  const complete = (profit.months || []).length < MAX_MONTHS;
  const net = profit.all.net;
  return {
    month: side(profit.month),
    all: side(profit.all),
    months: complete ? counted.length : 0,
    badMonths: complete ? counted.filter((m) => m.net < 0).length : 0,
    verdict: net > 0.005 ? 'better' : (net < -0.005 ? 'worse' : 'even'),
  };
}

module.exports = { worthOf };
