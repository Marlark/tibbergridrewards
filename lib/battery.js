'use strict';

/**
 * Home battery details from Tibber's app API (HTTP POST /v4/gql), polled every 5 min.
 * The query is the same as the Home Assistant integration
 * JohNan/homeassistant-tibber_grid_rewards (battery_blocks.py / query_blocks.py).
 * Pure functions: no Homey dependency, so they can be tested.
 */

const { reasonOf } = require('./batteryDay');
const { unknownKinds } = require('./apiWatch');
// The activities the app knows. Any other could be a Grid Rewards one.
const KNOWN_ACTIVITIES = Object.keys(require('../locales/en.json').battery_activity);

const POLL_MS = 5 * 60 * 1000;
// The minutes a user can choose between two reads of the battery (#10).
const POLL_MINUTES = [2, 5, 10];

/** The time between two reads of the battery, from the setting (2, 5 or 10 minutes; else 5). */
function pollIntervalMs(minutes) {
  const n = Number(minutes);
  return POLL_MINUTES.includes(n) ? n * 60 * 1000 : POLL_MS;
}
const PLANNED_POWER_THRESHOLD_W = 100;

/**
 * Tibber's energy per quarter (charged, discharged) is Wh in that quarter, checked 2026-12-05
 * against a real battery: the sum for a day equals the inverter's own counter, and a planned
 * 2625 per quarter is the battery's 10.5 kW. The same list has no kind ACTUAL: what has
 * happened is HISTORICAL. Both words count, so a change of word on Tibber's side only
 * has to be added here.
 */
const QUARTERS_TO_W = 4; // Wh in a quarter of an hour -> average W
const REALIZED_KINDS = ['ACTUAL', 'HISTORICAL'];
const isRealized = (i) => Boolean(i) && REALIZED_KINDS.includes(i.kind);
/** Every kind that the parsing reads. Another one is reported (lib/apiWatch.js): a word that Tibber changes leaves the answer empty without an error. */
const KNOWN_KINDS = [...REALIZED_KINDS, 'FORECAST'];
const quarterW = (wh) => (wh || 0) * QUARTERS_TO_W;

const BATTERY_QUERY = `
query GetBatteryDetails($homeId: String!, $deviceId: String!, $activityFrom: DateTime!, $activityTo: DateTime!, $timelineFrom: DateTime!, $timelineTo: DateTime!, $resolution: BatteryTimelineResolution!) {
  me {
    home(id: $homeId) {
      battery(id: $deviceId) {
        aggregatedHistory {
          periods {
            key
            batteryValueItems {
              value
              unit
              kind
            }
          }
        }
      }
      batteryActivityHistory(id: $deviceId, from: $activityFrom, to: $activityTo) {
        items {
          from
          to
          reason {
            __typename
          }
          secondaryReason {
            __typename
          }
        }
      }
      batteryTimeline(
        id: $deviceId,
        from: $timelineFrom,
        to: $timelineTo,
        resolution: $resolution
      ) {
        energyFlow {
          items {
            kind
            time
            charged
            discharged
          }
        }
        stateOfCharge {
          items {
            kind
            time
            stateOfCharge
          }
        }
      }
    }
  }
}`;

// A query of its own: an error for this field must not stop the battery's other details.
const BATTERY_MODE_QUERY = `
query GetBatteryOperationMode($homeId: String!, $deviceId: String!) {
  me {
    home(id: $homeId) {
      battery(id: $deviceId) {
        currentOperationMode {
          value
        }
      }
    }
  }
}`;

// Sets the operation mode (the flow card), as Donkie/better-tibber does. Tried on a
// real battery with tools/battery-mode.js.
const SET_BATTERY_MODE = `
mutation SetBatteryOperationMode($homeId: String!, $deviceId: String!, $operationMode: HomeBatteryOperationMode!) {
  me {
    home(id: $homeId) {
      battery(id: $deviceId) {
        setCurrentOperationMode(operationMode: $operationMode) {
          currentOperationMode
        }
      }
    }
  }
}`;

const SUPPORTED_QUERY = `query SupportedModes($homeId: String!, $deviceId: String!) {
  me { home(id: $homeId) { battery(id: $deviceId) { supportedOperationModes { value enabled } } } }
}`;

const MODE_CODE = /^[A-Z][A-Z_]{0,60}$/;

/** The modes Tibber allows for the battery. */
function parseSupportedModes(data) {
  const battery = data && data.me && data.me.home && data.me.home.battery;
  return ((battery && battery.supportedOperationModes) || [])
    .filter((m) => m && m.enabled === true && MODE_CODE.test(m.value)).map((m) => m.value);
}

/**
 * The activity now (parseBattery's result): its main reason, and every other sign
 * of what the battery does, i.e. the second reason and each interval running now.
 */
function activityNow(details, now) {
  const current = (details && details.activity) || {};
  const running = ((details && details.intervals) || [])
    .filter((i) => Date.parse(i.from) <= now && (!i.to || Date.parse(i.to) > now)).map((i) => i.code);
  return { activity: current.code || '', others: [current.secondary || '', ...running].filter(Boolean) };
}

/**
 * Why a Grid Rewards session cannot be ruled out, or null:
 * { why: 'gridRewards' | 'unknown', code }. An activity the app does not know counts.
 */
function gridRewardsBusy({ activity, others = [] }) {
  const busy = [activity, ...others].find((c) => reasonOf(c) === 'gridRewards' || /GridReward/i.test(c));
  if (busy) return { why: 'gridRewards', code: busy };
  if (!KNOWN_ACTIVITIES.includes(activity)) return { why: 'unknown', code: activity };
  return null;
}

/** The operation mode, e.g. 'SMART_EARNINGS', or null when Tibber sends none. */
function parseOperationMode(data) {
  const battery = data && data.me && data.me.home && data.me.home.battery;
  const value = battery && battery.currentOperationMode && battery.currentOperationMode.value;
  return typeof value === 'string' && value ? value : null;
}

/**
 * Is smart control on in this operation mode? null for a mode the app does not
 * know. Off is BASIC, as seen on a real battery. Tibber's isSmartModeEnabled did
 * not change there when smart control was turned off and on.
 */
function smartControlOf(mode) {
  if (mode === 'BASIC') return false;
  if (mode === 'SMART_EARNINGS' || mode === 'SMART_SELF_CONSUMPTION') return true;
  return null;
}

/** "YYYY-MM-DDTHH:MM:SSZ" in UTC, as the API expects. */
function isoSeconds(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * dayStart (local midnight, optional): also fetch today's activity and actual
 * energy from midnight, for the battery's day (#29, #48). Just after midnight they
 * reach six hours back instead, so a session across midnight keeps its energy (#88).
 */
function batteryVariables({
  homeId, batteryId, now, dayStart = null,
}) {
  const tomorrow = new Date(now + 24 * 3600 * 1000);
  tomorrow.setUTCHours(23, 59, 59, 0);
  const sixHoursAgo = now - 6 * 3600 * 1000;
  const from = dayStart === null ? sixHoursAgo : Math.min(sixHoursAgo, dayStart);
  return {
    homeId,
    deviceId: batteryId,
    activityFrom: isoSeconds(from),
    activityTo: isoSeconds(now + 3600 * 1000),
    timelineFrom: isoSeconds(dayStart === null ? now : from),
    timelineTo: isoSeconds(tomorrow.getTime()),
    resolution: 'QUARTER_HOURLY',
  };
}

/**
 * The battery's plan from the timeline: one point per quarter,
 * { time, soc (percent or null), powerW (+ charging, - discharging), forecast }, sorted by time.
 */
function parsePlan(timeline) {
  const points = new Map();
  const at = (time) => {
    if (!points.has(time)) points.set(time, { time, soc: null, powerW: 0, forecast: true });
    return points.get(time);
  };
  for (const i of (timeline && timeline.energyFlow && timeline.energyFlow.items) || []) {
    if (!i || !i.time) continue;
    const p = at(i.time);
    p.powerW = Math.round(quarterW((i.charged || 0) - (i.discharged || 0)));
    if (isRealized(i)) p.forecast = false;
  }
  for (const i of (timeline && timeline.stateOfCharge && timeline.stateOfCharge.items) || []) {
    if (!i || !i.time || typeof i.stateOfCharge !== 'number') continue;
    const p = at(i.time);
    p.soc = Math.round(i.stateOfCharge * 10) / 10;
    if (isRealized(i)) p.forecast = false;
  }
  return [...points.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

/**
 * A period's savings: { value, unit, own, gridRewards }, or null without a total.
 * value is Tibber's TOTAL. It is the sum of its two parts: own (EARNING_SAVINGS)
 * and the battery's Grid Rewards (GRID_REWARD_INCL_VAT). When Tibber sends only
 * one part, and no kind the app does not know, the other is the rest of the total.
 * Otherwise a part Tibber does not send is null.
 */
function savingsFor(periods, key) {
  const period = (periods || []).find((p) => p && p.key === key);
  const item = (kind) => {
    const found = period && (period.batteryValueItems || []).find((i) => i && i.kind === kind);
    return found && typeof found.value === 'number' ? found : null;
  };
  const total = item('TOTAL');
  if (!total) return null;
  const own = item('EARNING_SAVINGS');
  const gridRewards = item('GRID_REWARD_INCL_VAT');
  const onlyKnown = (period.batteryValueItems || [])
    .every((i) => !i || ['TOTAL', 'EARNING_SAVINGS', 'GRID_REWARD_INCL_VAT'].includes(i.kind));
  // Rounded, so that a difference of nothing is not shown as -0.000000000001.
  const rest = (other) => (onlyKnown && other ? Math.round((total.value - other.value) * 1e6) / 1e6 || 0 : null);
  return {
    value: total.value,
    unit: total.unit || '',
    own: own ? own.value : rest(gridRewards),
    gridRewards: gridRewards ? gridRewards.value : rest(own),
  };
}

/**
 * The periods Tibber sent without a total, e.g. an empty list for TODAY. Their
 * figures are not known: what was shown before belongs to an earlier day, week
 * or month and must be cleared. A period that is not in the response at all is
 * not listed, so its values are kept.
 */
function emptyPeriods(periods, parsed) {
  return Object.entries({ today: 'TODAY', week: 'WEEK', month: 'MONTH' })
    .filter(([name, key]) => !parsed[name] && (periods || []).some((p) => p && p.key === key))
    .map(([name]) => name);
}

/** 'HomeBatteryChargingForGridRewards' -> 'ChargingForGridRewards' */
function activityCode(typename) {
  return typename ? String(typename).replace(/^HomeBattery/, '') : '';
}

/** 'ChargingForGridRewards' or 'not_charging' -> readable words (fallback when there is no translation) */
function humanize(code) {
  const words = code.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Parse the GetBatteryDetails response. Returns
 * { savingsToday, savingsWeek, savingsMonth, savingsParts: { today, week, month }
 *   (each { own, gridRewards }, or null without a total), unit,
 *   activity: {code, secondary, since} | null,
 *   nextPlanned: {time, action, powerW, stateOfCharge} | null, plan: see parsePlan }
 */
function parseBattery(data, { now = null } = {}) {
  const home = data && data.me && data.me.home;
  if (!home) return null;

  const periods = home.battery && home.battery.aggregatedHistory && home.battery.aggregatedHistory.periods;
  const today = savingsFor(periods, 'TODAY');
  const week = savingsFor(periods, 'WEEK');
  const month = savingsFor(periods, 'MONTH');

  const activityList = home.batteryActivityHistory && home.batteryActivityHistory.items;
  const items = activityList || [];
  const current = items.find((i) => i && !i.to) || items[items.length - 1] || null;
  const activity = current ? {
    code: activityCode(current.reason && current.reason.__typename),
    secondary: activityCode(current.secondaryReason && current.secondaryReason.__typename),
    since: current.from || null,
  } : null;

  const timeline = home.batteryTimeline || {};
  const flow = (timeline.energyFlow && timeline.energyFlow.items) || [];
  const soc = (timeline.stateOfCharge && timeline.stateOfCharge.items) || [];
  // The timeline may start before now: a forecast that has passed is not planned.
  const ahead = (time) => now === null || Date.parse(time) + 15 * 60 * 1000 > now;
  const next = flow.find((i) => i && i.kind === 'FORECAST' && ahead(i.time)
    && (quarterW(i.charged) >= PLANNED_POWER_THRESHOLD_W || quarterW(i.discharged) >= PLANNED_POWER_THRESHOLD_W));
  let nextPlanned = null;
  if (next) {
    const charging = (next.charged || 0) >= (next.discharged || 0);
    const socItem = soc.find((s) => s && s.time === next.time);
    nextPlanned = {
      time: next.time,
      action: charging ? 'charge' : 'discharge',
      powerW: Math.round(quarterW(charging ? next.charged : next.discharged)),
      stateOfCharge: socItem && typeof socItem.stateOfCharge === 'number'
        ? Math.round(socItem.stateOfCharge * 10) / 10 : null,
    };
  }

  return {
    savingsToday: today ? today.value : null,
    savingsWeek: week ? week.value : null,
    savingsMonth: month ? month.value : null,
    savingsParts: Object.fromEntries(Object.entries({ today, week, month })
      .map(([key, s]) => [key, s ? { own: s.own, gridRewards: s.gridRewards } : null])),
    savingsEmpty: emptyPeriods(periods, { today, week, month }),
    unit: (today || month || week || {}).unit || '',
    activity,
    nextPlanned,
    // False when Tibber sent no list at all, which is not the same as an empty one.
    hasActivity: Array.isArray(activityList),
    hasTimeline: Array.isArray(timeline.energyFlow && timeline.energyFlow.items),
    // The plan from the current quarter on (the timeline may start at midnight).
    plan: parsePlan(timeline).filter((p) => ahead(p.time)),
    // For the battery's day (lib/batteryDay.js).
    intervals: items.filter((i) => i && i.from).map((i) => ({
      from: i.from, to: i.to || null, code: activityCode(i.reason && i.reason.__typename),
    })),
    actual: flow.filter((i) => isRealized(i) && i.time)
      .map((i) => ({ time: i.time, charged: i.charged || 0, discharged: i.discharged || 0 })),
    // The kinds of the timeline that are not read (see KNOWN_KINDS).
    unknownKinds: unknownKinds([...flow, ...soc], KNOWN_KINDS),
    // For the check of the energy's unit (lib/energyCheck.js).
    actualSoc: soc.filter((i) => isRealized(i) && i.time && typeof i.stateOfCharge === 'number')
      .map((i) => ({ time: i.time, soc: i.stateOfCharge })),
  };
}

module.exports = {
  POLL_MS,
  POLL_MINUTES,
  pollIntervalMs,
  BATTERY_QUERY,
  BATTERY_MODE_QUERY,
  SET_BATTERY_MODE,
  SUPPORTED_QUERY,
  MODE_CODE,
  KNOWN_ACTIVITIES,
  parseSupportedModes,
  activityNow,
  gridRewardsBusy,
  parseOperationMode,
  smartControlOf,
  batteryVariables,
  parseBattery,
  parsePlan,
  activityCode,
  humanize,
  isoSeconds,
};
