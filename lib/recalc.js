'use strict';

/**
 * The net of the saved sessions counted again with another wear and demand charge (#8, #22).
 *
 * A session keeps, besides its net, the parts of its cost (`calc`). From the version that has `calc.parts`
 * there is one part for each car or battery of the session, with the wear and the demand charge that
 * were used: the cost that comes from the prices alone, the energy discharged and the charging power.
 * The wear and the demand charge are linear in those, so for each part
 *
 *   net = reward − priceCost − wear × discharged − demandCharge × chargeKw − lossCost
 *
 * (lossCost, the energy lost in the battery, is not changed here: it is kept as it was saved, 0 before it was counted).
 *
 * and the net of the session is the sum of its parts. A part keeps the wear it was saved with unless a
 * new one is given for its device (`wears`, `demands`: by device id), so counting again with nothing
 * changed gives the saved net. A session from before the parts (only sums in `calc`) uses the one wear
 * and demand charge given for all.
 *
 * The charging power of a car (which sets how many hours of the day it is compared with) needs the
 * prices of that day, which are not kept, so it is left as it was.
 */

const round2 = (n) => Math.round(n * 100) / 100;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** The parts of a session, one per device, or [] when it has none (or a damaged one). */
function deviceParts(s) {
  const parts = s && s.calc && Array.isArray(s.calc.parts) ? s.calc.parts : [];
  if (!parts.length) return [];
  const ok = parts.every((p) => p && typeof p.id === 'string' && finite(p.reward) && finite(p.priceCost)
    && finite(p.discharged) && finite(p.chargeKw) && finite(p.wearCost) && typeof p.kind === 'string');
  return ok ? parts : [];
}

/** True for a session that saved its parts and its net. */
const hasCalc = (s) => Boolean(s) && finite(s.reward) && finite(s.net) && Boolean(s.calc)
  && finite(s.calc.priceCost) && finite(s.calc.discharged) && finite(s.calc.chargeKw);

/** What one part had to give per kWh discharged, and what it got (null without a discharge). */
function perKwhOf(part, wear) {
  if (!(part.discharged > 0)) return null;
  return {
    got: part.reward / part.discharged,
    need: (part.priceCost + (finite(part.lossCost) ? part.lossCost : 0) + wear * part.discharged) / part.discharged,
  };
}

/** The wear per kWh that these sessions can carry and still end at 0 or more (#7), or null. */
function maxWearOf(noWear, kwh) {
  if (!(kwh > 0) || !(noWear > 0)) return null;
  return Math.floor((noWear / kwh) * 100 + 1e-9) / 100 || null; // under 0.01 is no value either
}

/**
 * sessions: a home's history. Returns { count, net, saved, noWear, maxWear, perKwh, total }:
 * `net` with the given values, `saved` the sum of the nets as saved (same sessions), `noWear` with no
 * wear at all, `perKwh` what the batteries' discharges gave and needed per kWh (null with none), and
 * `total` the number of sessions in the history.
 * options: { wear, demandCharge } for sessions without parts; { wears, demands } by device id.
 */
function recalc(sessions, {
  wear = 0, demandCharge = 0, wears = {}, demands = {},
} = {}) {
  const list = (sessions || []).filter(hasCalc);
  let net = 0;
  let noWear = 0;
  let got = 0;
  let need = 0;
  let kwh = 0;
  let wearKwh = 0; // the kWh that the wear is counted on (a battery's discharge)
  for (const s of list) {
    const parts = deviceParts(s);
    if (!parts.length) {
      const lost = finite(s.calc.lossCost) ? s.calc.lossCost : 0;
      net += s.reward - s.calc.priceCost - lost - wear * s.calc.discharged - demandCharge * s.calc.chargeKw;
      noWear += s.reward - s.calc.priceCost - lost - demandCharge * s.calc.chargeKw;
      wearKwh += s.calc.discharged;
      if (s.calc.discharged > 0) {
        got += s.reward;
        need += s.calc.priceCost + lost + wear * s.calc.discharged;
        kwh += s.calc.discharged;
      }
      continue;
    }
    // The saved net plus what each new value changes: with nothing changed it is exactly the saved net.
    let sessionNet = s.net;
    let sessionNoWear = s.net;
    for (const p of parts) {
      const savedWear = p.kind === 'battery' && finite(p.wear) ? p.wear : 0;
      const savedDemand = finite(p.demandCharge) ? p.demandCharge : 0;
      const w = p.kind === 'battery' && finite(wears[p.id]) ? wears[p.id] : savedWear;
      const d = finite(demands[p.id]) ? demands[p.id] : savedDemand;
      sessionNet -= (w - savedWear) * p.discharged + (d - savedDemand) * p.chargeKw;
      sessionNoWear += savedWear * p.discharged - (d - savedDemand) * p.chargeKw;
      if (p.kind === 'battery') wearKwh += p.discharged;
      // Only a battery's own reward and cost per its own kWh: a car's share is not mixed in.
      if (p.kind === 'battery' && p.discharged > 0) {
        got += p.reward;
        need += p.priceCost + (finite(p.lossCost) ? p.lossCost : 0) + w * p.discharged;
        kwh += p.discharged;
      }
    }
    net += sessionNet;
    noWear += sessionNoWear;
  }
  const saved = list.reduce((sum, s) => sum + s.net, 0);
  return {
    count: list.length,
    net: round2(net),
    saved: round2(saved),
    noWear: round2(noWear),
    // #7: the wear per kWh at which the net of these sessions is exactly 0; null without a discharge or when even no wear does not pay.
    maxWear: maxWearOf(noWear, wearKwh),
    perKwh: kwh > 0 ? { reward: round2(got / kwh), breakEven: round2(need / kwh) } : null,
    total: (sessions || []).length,
  };
}

module.exports = {
  maxWearOf, recalc, hasCalc, deviceParts, perKwhOf,
};
