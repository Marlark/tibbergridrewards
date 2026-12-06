'use strict';

const Homey = require('homey');
const { crossed } = require('../../lib/unavailable');
const { homesOf } = require('../../lib/devices');
const planFlow = require('../../lib/batteryPlanFlow');
const { passedPrice } = require('../../lib/profit');

// What the car/battery earned, its sessions and its share (shown on both kinds).
const EARNED = [
  'flex_reward_today', 'flex_reward_month', 'flex_reward_total', 'flex_reward_share',
  'grid_reward_sessions_today', 'grid_reward_minutes_today', 'grid_reward_sessions_month', 'grid_reward_availability',
];

/**
 * Cars and batteries (Tibber "flex devices"). They need no login of their own:
 * the Grid Rewards home device receives them in its subscription and forwards
 * every update (see GridRewardDevice._updateFlexDevices).
 */
// The battery's day (#29, #48).
const BATTERY_DAY = [
  'battery_hours_grid_rewards', 'battery_hours_price', 'battery_hours_solar',
  'battery_charged_today', 'battery_discharged_today',
];

class FlexDeviceDriver extends Homey.Driver {

  async onInit() {
    this.homey.flow.getActionCard('flex_set_battery_level')
      .registerRunListener(async ({ device, level }) => device.setTibberBatteryLevel(level));
    const select = this.homey.flow.getActionCard('flex_select_on_charger');
    select.registerRunListener(async ({ device, charger }) => device.selectOnCharger((charger && charger.id) || null));
    select.registerArgumentAutocompleteListener('charger', async (query, { device }) => {
      const text = String(query || '').toLowerCase();
      return (await device.chargerChoices()).filter((c) => c.name.toLowerCase().includes(text));
    });
    this.homey.flow.getDeviceTriggerCard('battery_plan_soon')
      .registerRunListener(async (args, state) => args.kind === state.kind && planFlow.passed(state, args.minutes));
    // "Planned charging starts in X minutes" (#27): the car triggers whenever the time drops; a flow runs once.
    this.homey.flow.getDeviceTriggerCard('flex_car_charging_soon')
      .registerRunListener(async (args, state) => planFlow.passed(state, args.minutes));
    this.homey.flow.getConditionCard('battery_planned_level_above')
      .registerRunListener(async ({ device, hour, level }) => device.plannedLevelAtHour(hour) > level);
    this.homey.flow.getConditionCard('battery_break_even_below')
      .registerRunListener(async ({ device, price }) => {
        const value = device.getCapabilityValue('battery_break_even');
        return typeof value === 'number' && value < Number(price);
      });
    this.homey.flow.getDeviceTriggerCard('battery_break_even_crossed')
      .registerRunListener(async (args, state) => passedPrice(state.previous, state.value, args.price, args.direction));
    this.homey.flow.getActionCard('flex_set_charger_power')
      .registerRunListener(async ({ device, watts }) => device.setChargerPower(watts));
    this.homey.flow.getActionCard('flex_set_charger_meter')
      .registerRunListener(async ({ device, kwh }) => device.setChargerMeter(kwh));
    this.homey.flow.getActionCard('flex_charger_reported')
      .registerRunListener(async ({ device, plugged }) => device.onChargerReported(plugged === 'yes'));
    this.homey.flow.getConditionCard('flex_plugged_in')
      .registerRunListener(async ({ device }) => device.getCapabilityValue('flex_plugged_in') === true);
    this.homey.flow.getConditionCard('flex_on_charger')
      .registerRunListener(async ({ device }) => device.isSelectedOnCharger());
    this.homey.flow.getConditionCard('flex_available')
      .registerRunListener(async ({ device }) => ['available', 'delivering']
        .includes(device.getCapabilityValue('grid_reward_state')));
    this.homey.flow.getConditionCard('flex_smart_is_on')
      .registerRunListener(async ({ device }) => device.getCapabilityValue('flex_smart_enabled') === true);
    this.homey.flow.getConditionCard('flex_state_is')
      .registerRunListener(async ({ device, state }) => device.getCapabilityValue('grid_reward_state') === state);
    const setMode = this.homey.flow.getActionCard('battery_set_operation_mode');
    setMode.registerRunListener(async ({ device, mode }) => device.setOperationMode(mode && mode.id));
    setMode.registerArgumentAutocompleteListener('mode', async (query, { device }) => {
      const text = String(query || '').toLowerCase();
      return (await device.modeChoices()).filter((m) => m.name.toLowerCase().includes(text));
    });
    this.homey.flow.getConditionCard('battery_operation_mode_is')
      .registerRunListener(async ({ device, mode }) => device.isOperationMode(mode));
    this.homey.flow.getConditionCard('battery_activity_is')
      .registerRunListener(async ({ device, activity }) => device.isActivity(activity));
    this.homey.flow.getConditionCard('battery_activity_type_is')
      .registerRunListener(async ({ device, type }) => device.isActivityType(type));
    this.homey.flow.getConditionCard('battery_activity_reason_is')
      .registerRunListener(async ({ device, reason }) => device.isActivityReason(reason));
    this.homey.flow.getDeviceTriggerCard('flex_unavailable_for')
      .registerRunListener(async (args, state) => crossed(state, args.hours));
  }

  /**
   * Two cars or batteries with the same name cannot be told apart in a flow card's
   * device list. They get the home's name added, or the end of their Tibber id
   * when the home does not tell them apart.
   */
  _distinctNames(entries) {
    const byName = new Map();
    for (const e of entries) {
      if (!byName.has(e.device.name)) byName.set(e.device.name, []);
      byName.get(e.device.name).push(e);
    }
    for (const same of byName.values()) {
      if (same.length < 2) continue;
      const homeNames = same.map((e) => e.homeName);
      const byHome = homeNames.every(Boolean) && new Set(homeNames).size === same.length;
      for (const e of same) {
        e.device.name = `${e.device.name} – ${byHome ? e.homeName : String(e.device.data.id).slice(-4)}`;
      }
    }
    return entries.map((e) => e.device);
  }

  async onPairListDevices() {
    const homes = homesOf(this.homey);
    if (!homes.length) throw new Error(this.homey.__('error.no_home_device'));

    const list = [];
    for (const home of homes) {
      for (const f of home.getFlexDevices()) {
        const capabilities = f.kind === 'vehicle'
          ? ['grid_reward_state', 'grid_reward_reason', ...EARNED, 'flex_plugged_in', 'flex_plugged_since',
            'flex_plugged_hours_today', 'flex_reward_per_plugged_hour', 'flex_smart_enabled',
            'flex_battery_level', 'flex_tibber_online', 'flex_charger',
            'flex_charging_status', 'flex_smart_charging_status', 'flex_charge_window']
          : ['grid_reward_state', 'grid_reward_reason', ...EARNED, 'flex_smart_enabled',
            'battery_savings_today', 'battery_savings_week', 'battery_savings_month',
            'battery_savings_own_today', 'battery_savings_own_week', 'battery_savings_own_month',
            'battery_savings_gridrewards_today', 'battery_savings_gridrewards_week', 'battery_savings_gridrewards_month',
            'battery_activity', 'battery_activity_type', 'battery_activity_reason', 'battery_next_activity',
            'battery_operation_mode', ...BATTERY_DAY];
        list.push({
          homeName: home.getName ? home.getName() : '',
          device: {
            name: f.name && f.make && f.name !== f.make ? `${f.name} (${f.make})` : (f.name || f.make || f.kind),
            data: { id: f.id, homeId: home.getData().id, kind: f.kind },
            capabilities,
            // Its own icon, so the car and the battery are easy to tell apart (#71).
            icon: f.kind === 'vehicle' ? '/vehicle.svg' : '/battery.svg',
          },
        });
      }
    }
    if (!list.length) throw new Error(this.homey.__('error.no_flex_devices'));
    return this._distinctNames(list);
  }

}

module.exports = FlexDeviceDriver;
