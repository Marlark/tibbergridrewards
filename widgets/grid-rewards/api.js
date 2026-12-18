'use strict';

/**
 * Data for the Grid Rewards dashboard widget. Returns the values of one home
 * device (the one chosen when the widget was added, else the first one) and,
 * if there is one, the battery of the same home. Texts are translated here so
 * the widget page itself needs no locale files.
 */

const { homesOf, flexDevicesOf } = require('../../lib/devices');
const { goalShare } = require('../../lib/forecast');
const { percentText } = require('../../lib/comparison');

const cap = (device, id) => (device.hasCapability(id) ? device.getCapabilityValue(id) : null);

/**
 * All homes in one view (#13): each home's state, today and month, and the sums when the homes
 * use one currency (a sum over kr and € would mean nothing).
 */
function getAllHomes(homey, homes) {
  const rows = homes.map((h) => {
    const state = cap(h, 'grid_reward_state') || 'unknown';
    const available = h.getAvailable ? h.getAvailable() : true;
    return {
      name: h.getName ? h.getName() : '',
      unit: h.getCurrencyUnit ? h.getCurrencyUnit() : 'kr',
      state,
      stateText: available ? homey.__(`widget.state.${state}`) : homey.__('widget.unavailable'),
      today: cap(h, 'grid_reward_today'),
      month: cap(h, 'grid_reward_month'),
    };
  });
  const sameUnit = rows.every((r) => r.unit === rows[0].unit);
  const sum = (key) => {
    const known = rows.filter((r) => typeof r[key] === 'number');
    return sameUnit && known.length ? Math.round(known.reduce((a, r) => a + r[key], 0) * 100) / 100 : null;
  };
  return {
    all: true,
    unit: rows[0].unit,
    today: sum('today'),
    month: sum('month'),
    delivering: rows.filter((r) => r.state === 'delivering').length,
    homes: rows,
    labels: { today: homey.__('widget.today'), month: homey.__('widget.month'), delivering: homey.__('widget.delivering_now') },
  };
}

async function getStatus({ homey, query = {} }) {
  const homes = homesOf(homey);
  if (query.mode === 'all' && homes.length) return getAllHomes(homey, homes);
  const home = homes.find((d) => d.getId && d.getId() === query.deviceId) || homes[0];
  if (!home) return { error: homey.__('error.no_home_device') };

  const state = cap(home, 'grid_reward_state') || 'unknown';
  const comparison = home.getMonthComparison ? home.getMonthComparison() : null;
  const battery = flexDevicesOf(homey, home.getData().id).find((d) => d.getData().kind === 'battery');

  return {
    name: home.getName ? home.getName() : '',
    unit: home.getCurrencyUnit ? home.getCurrencyUnit() : 'kr',
    available: home.getAvailable ? home.getAvailable() : true,
    state,
    stateText: homey.__(`widget.state.${state}`),
    reason: cap(home, 'grid_reward_reason'),
    active: cap(home, 'grid_reward_active') === true,
    today: cap(home, 'grid_reward_today'),
    month: cap(home, 'grid_reward_month'),
    // The net of the month (an estimate, needs a token) and its forecast sentence (#19); null without them.
    net: cap(home, 'grid_reward_net_month'),
    netForecast: cap(home, 'grid_reward_net_forecast'),
    session: cap(home, 'grid_reward_session'),
    estimate: cap(home, 'grid_reward_session_estimate'),
    updated: home.getUpdatedTime ? home.getUpdatedTime() : null,
    lastSession: cap(home, 'grid_reward_last_session'),
    forecast: cap(home, 'grid_reward_forecast_month'),
    comparison: comparison
      ? homey.__('widget.vs_last_month', { change: percentText(comparison.percent) }) : null,
    goal: home.goal || null,
    goalShare: cap(home, 'grid_reward_goal_share'),
    // The forecast is for the reward: it says nothing about a goal for the net (#10).
    forecastShare: home.goalBasis === 'net' ? null : goalShare(cap(home, 'grid_reward_forecast_month'), home.goal),
    sessionsToday: cap(home, 'grid_reward_sessions_today'),
    minutesToday: cap(home, 'grid_reward_minutes_today'),
    battery: battery ? {
      activity: cap(battery, 'battery_activity'),
      savingsToday: cap(battery, 'battery_savings_today'),
    } : null,
    labels: {
      today: homey.__('widget.today'),
      month: homey.__('widget.month'),
      net: homey.__('widget.net'),
      session: homey.__('widget.session'),
      lastSession: homey.__('widget.last_session'),
      sessions: homey.__('widget.sessions'),
      battery: homey.__('widget.battery'),
      savedToday: homey.__('widget.saved_today'),
      unavailable: homey.__('widget.unavailable'),
      updated: homey.__('widget.updated'),
      estimate: homey.__('widget.estimate'),
      forecast: homey.__('widget.forecast'),
      goal: homey.__('widget.goal'),
    },
  };
}

module.exports = { getStatus };
