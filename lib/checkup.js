'use strict';

/**
 * The check tab (IDEBANK #4): what the newest features have done, so that an error can be found
 * without reading the log. Four groups per home: the new values (does each have content?), the time
 * zone check, the chart pictures and the checks in the pairing. Reads only; nothing is changed.
 *
 * A row is { group, name, state, code, detail }: state is 'ok', 'wait', 'warn' or 'off'; code says
 * which text the page shows (labels chk_<code>); detail holds a value or a short fact.
 */

const { flexDevicesOf } = require('./devices');
const { lastResult } = require('./chartImage');

// [capability, what it needs]: 'token' is the personal Tibber token, 'goal' a monthly goal.
const HOME_VALUES = [
  ['grid_reward_forecast_month'], ['grid_reward_goal_share', 'goal'], ['grid_reward_benefit_today'],
  ['grid_reward_missed_today'], ['grid_reward_cost_share', 'token'], ['grid_reward_spot_price', 'token'],
  ['grid_reward_net_month', 'token'], ['grid_reward_profitable_share', 'token'], ['grid_reward_vacation'],
  ['grid_reward_time_zone', 'token'], ['grid_reward_net_forecast', 'token'],
];
const FLEX_VALUES = [
  ['flex_plugged_since'], ['flex_charging_status'], ['flex_reward_per_plugged_hour'], ['flex_charge_window'],
  ['flex_net_month', 'token'], ['flex_profitable_share', 'token'], ['battery_break_even', 'token'], ['battery_stored_value', 'token'],
  ['battery_operation_mode'], ['battery_activity_type'], ['battery_activity_reason'], ['battery_next_activity'],
];

const filled = (v) => v !== null && v !== undefined && v !== '' && v !== '-';

/** The title of a capability in the user's language, from the app's manifest. */
function titleOf(homey, capability, lang) {
  const caps = (homey.manifest && homey.manifest.capabilities) || {};
  const title = caps[capability] && caps[capability].title;
  if (typeof title === 'string') return title;
  // The manifest has plain language codes (sv, no); a full tag such as sv-SE is cut to its first part.
  const code = String(lang || 'en').toLowerCase().split('-')[0];
  const key = code === 'nb' || code === 'nn' ? 'no' : code;
  return (title && (title[key] || title.en)) || capability;
}

function valueRows(homey, device, list, { hasToken, lang, prefix = '' }) {
  const rows = [];
  for (const [capability, needs] of list) {
    if (!device.hasCapability || !device.hasCapability(capability)) continue;
    const value = device.getCapabilityValue(capability);
    const name = prefix + titleOf(homey, capability, lang);
    if (filled(value)) {
      rows.push({
        group: 'values', name, state: 'ok', code: 'value_ok', detail: String(value).slice(0, 40),
      });
    } else if (needs === 'token' && !hasToken) {
      rows.push({ group: 'values', name, state: 'off', code: 'value_token' });
    } else if (needs === 'goal' && !(Number(device.getSetting && device.getSetting('month_goal')) > 0)) {
      rows.push({ group: 'values', name, state: 'off', code: 'value_goal' });
    } else {
      rows.push({ group: 'values', name, state: 'wait', code: 'value_empty' });
    }
  }
  return rows;
}

function timeZoneRow(device, hasToken) {
  const base = { group: 'timezone', name: '' };
  if (!hasToken) return { ...base, state: 'off', code: 'tz_token' };
  const r = device.timeZoneResult;
  if (!r) return { ...base, state: 'wait', code: 'tz_none' };
  if (r.status === 'same') return { ...base, state: 'ok', code: 'tz_same', detail: r.at };
  if (r.status === 'differs') return { ...base, state: 'warn', code: 'tz_differs', detail: `Homey ${r.homey}, Tibber ${r.home}` };
  if (r.status === 'error') return { ...base, state: 'warn', code: 'tz_error', detail: r.at };
  return { ...base, state: 'warn', code: 'tz_unknown', detail: r.at };
}

function chartRow(homey) {
  const base = { group: 'charts', name: '' };
  const r = lastResult(homey);
  if (!r) return { ...base, state: 'wait', code: 'chart_none' };
  if (r.reason === 'made') return { ...base, state: 'ok', code: 'chart_ok', detail: r.at };
  const code = { 'no-values': 'chart_values', 'no-api': 'chart_api' }[r.reason] || 'chart_error';
  return { ...base, state: 'warn', code, detail: r.at };
}

function pairingRow(device) {
  const base = { group: 'pairing', name: '' };
  const r = device.getStoreValue && device.getStoreValue('pairCheck');
  if (!r) return { ...base, state: 'off', code: 'pair_none' };
  if (!r.answered) return { ...base, state: 'warn', code: 'pair_noanswer', detail: r.at };
  const problems = ['device', 'smart', 'active'].filter((k) => r[k] === false);
  if (problems.length) return { ...base, state: 'warn', code: 'pair_problems', detail: problems.join(',') };
  const unknown = ['device', 'smart', 'active'].filter((k) => r[k] === null || r[k] === undefined);
  if (unknown.length) return { ...base, state: 'ok', code: 'pair_partial', detail: unknown.join(',') };
  return { ...base, state: 'ok', code: 'pair_ok', detail: r.at };
}

/** The rows of one home. `at` values are epoch milliseconds: the page formats them. */
function checkupOf(homey, home, lang) {
  const hasToken = Boolean(home.getSetting && home.getSetting('tibber_token'));
  const id = home.getData().id;
  const rows = valueRows(homey, home, HOME_VALUES, { hasToken, lang });
  const flex = flexDevicesOf(homey).filter((d) => d.getData().homeId === id);
  for (const device of flex) {
    rows.push(...valueRows(homey, device, FLEX_VALUES, { hasToken, lang, prefix: `${device.getName()}: ` }));
  }
  rows.push(timeZoneRow(home, hasToken), chartRow(homey), pairingRow(home));
  return rows;
}

module.exports = { checkupOf, titleOf };
