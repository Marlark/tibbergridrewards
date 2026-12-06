'use strict';

/**
 * Why was a session weak? (#3) A session with a net that is zero or below, or that kept less than a
 * quarter of its reward, gets a short list of reasons, from the parts of its cost that it saved
 * (`calc`): the part that took the most of the cost, a second part if it took a third or more, and
 * "short" for a session of under ten minutes. The page turns each reason into a sentence.
 *
 * Only what is saved with the session is used. Whether smart control was on is not saved per session,
 * so it is not a reason here.
 *
 * Pure function.
 */

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** A session of fewer minutes than this is called short. */
const SHORT_MINUTES = 10;
/** A net below this share of the reward is weak. */
const WEAK_SHARE = 0.25;
/** A second part is named when it took at least this share of the cost. */
const SECOND_SHARE = 1 / 3;
/** Why a net was not counted, as lib/profit.js says it and HomeStore keeps it on the session. */
const NO_NET_CODES = ['prices', 'energy', 'device', 'error'];

/** The parts of the cost of a session as { price, wear, demand, loss }, or null when it did not save them. */
function costParts(s) {
  const c = s && s.calc;
  if (!c || !finite(c.priceCost) || !finite(s.reward) || !finite(s.net)) return null;
  const demand = finite(c.demandCost) ? c.demandCost : 0;
  const loss = finite(c.lossCost) ? c.lossCost : 0;
  // A session from before the wear was kept apart: the wear is what is left of the cost.
  const wear = finite(c.wearCost) ? c.wearCost : Math.max(0, s.reward - c.priceCost - demand - loss - s.net);
  return {
    price: c.priceCost, wear, demand, loss,
  };
}

/**
 * null for a session that went well (or has no net, and no saved reason for it). Else { weak: true, negative, reasons }
 * where reasons is a list of { code, pct?, minutes? } with the codes 'price', 'wear', 'demand', 'loss',
 * 'short' and 'unknown' (the session saved no parts of its cost). pct is whole percent of the cost.
 * A session with no net that saved why gets { missing: true, weak: false, reasons: [{ code }] } with
 * 'no_prices', 'no_energy', 'no_device' or 'no_error' (#9).
 */
function explainSession(s) {
  if (!s || !finite(s.reward)) return null;
  // No net: the session saved why (lib/profit.js), if it was let go without one (#9). An older session did not.
  if (!finite(s.net)) {
    return NO_NET_CODES.includes(s.netMissing)
      ? { weak: false, missing: true, negative: false, reasons: [{ code: `no_${s.netMissing}` }] }
      : null;
  }
  if (s.net > 0 && s.net >= s.reward * WEAK_SHARE) return null;
  const reasons = [];
  const parts = costParts(s);
  if (!parts) {
    reasons.push({ code: 'unknown' });
  } else {
    const cost = parts.price + parts.wear + parts.demand + parts.loss;
    if (cost > 0) {
      const ranked = Object.entries(parts).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
      ranked.forEach(([code, v], i) => {
        if (i === 0 || (i === 1 && v / cost >= SECOND_SHARE)) reasons.push({ code, pct: Math.round((v / cost) * 100) });
      });
    }
  }
  if (finite(s.minutes) && s.minutes < SHORT_MINUTES) reasons.push({ code: 'short', minutes: Math.round(s.minutes) });
  if (!reasons.length) return null;
  return { weak: true, negative: s.net <= 0, reasons };
}

/**
 * For the flow card "a session turned out weak or negative" (#8): null for a session that is not weak, else
 * { code, pct, negative } with the main reason (code as in explainSession, pct 0 when it has none).
 * The card's own choice (only negative, or also weak) is made by the card's run listener on `negative`.
 */
function weakCard(s) {
  const why = explainSession(s);
  if (!why || !why.weak) return null;
  const main = why.reasons[0];
  return { code: main.code, pct: finite(main.pct) ? main.pct : 0, negative: why.negative };
}

module.exports = { explainSession, weakCard, SHORT_MINUTES, WEAK_SHARE };
