'use strict';

const Homey = require('homey');
const { TibberAppClient, TibberAuthError } = require('../../lib/TibberAppClient');
const { crossed } = require('../../lib/unavailable');
const { crossed: quietCrossed } = require('../../lib/quiet');
const { crossed: runningCrossed } = require('../../lib/sessionRun');
const { passed: breaksPassed } = require('../../lib/connectionStats');
const { checkHomes } = require('../../lib/pairCheck');
const { accountKey } = require('../../lib/ConnectionPool');
const { homeOnVacation } = require('../../lib/vacation');
const { isDemoLogin, demoHomes, DEMO_EMAIL } = require('../../lib/demo');

/** Returns a logged-in client, or null on wrong credentials. Other errors are thrown. */
async function tryLogin(email, password, log) {
  const client = new TibberAppClient({ email, password, log });
  try {
    await client.getToken();
  } catch (err) {
    if (err instanceof TibberAuthError) return null;
    throw err;
  }
  return client;
}

class GridRewardDriver extends Homey.Driver {

  async onInit() {
    this.homey.flow.getConditionCard('is_delivering')
      .registerRunListener(async ({ device }) => device.getCapabilityValue('grid_reward_active') === true);
    this.homey.flow.getConditionCard('state_is')
      .registerRunListener(async ({ device, state }) => device.getCapabilityValue('grid_reward_state') === state);
    // The device triggers every minute while unavailable; each flow runs once, when its hours pass.
    this.homey.flow.getDeviceTriggerCard('unavailable_for')
      .registerRunListener(async (args, state) => crossed(state, args.hours));

    // A weak or negative session (#8): the home triggers for every weak one; each flow chooses if it wants only the negative.
    this.homey.flow.getDeviceTriggerCard('session_weak')
      .registerRunListener(async (args, state) => args.which !== 'negative' || state.negative === true);

    // Vacation mode (#6): the alarms about a home or car that is not available are paused.
    this.homey.flow.getActionCard('vacation_set')
      .registerRunListener(async ({ device, state }) => device.setVacation(state === 'on'));
    this.homey.flow.getActionCard('vacation_until')
      .registerRunListener(async ({ device, until }) => {
        // A last day is needed here: an empty one would turn the mode on without an end.
        if (!String(until || '').trim()) throw new Error(this.homey.__('error.vacation_date'));
        return device.setVacation(true, until);
      });
    this.homey.flow.getConditionCard('vacation_on')
      .registerRunListener(async ({ device }) => homeOnVacation(device));

    this.homey.flow.getActionCard('reset_counters')
      .registerRunListener(async ({ device, scope }) => device.resetCounters(scope));

    // "No session for X days": the device triggers once a minute past the threshold; each flow runs once.
    this.homey.flow.getDeviceTriggerCard('quiet_for')
      .registerRunListener(async (args, state) => quietCrossed(state, args.days));

    // "The session has lasted X minutes" (#19): the device triggers once a minute with the minutes passed
    // since the last look; each flow runs once, when its number of minutes passes.
    this.homey.flow.getDeviceTriggerCard('session_running')
      .registerRunListener(async (args, state) => runningCrossed(state, args.minutes));

    // "Refresh now" (#10): batteries and cars are read at once, and the connection made again if it is down.
    this.homey.flow.getActionCard('refresh_now')
      .registerRunListener(async ({ device }) => device.refreshNow());

    // Unstable connection (#43): the device triggers at every break with the count in the last hour.
    this.homey.flow.getDeviceTriggerCard('connection_unstable')
      .registerRunListener(async (args, state) => breaksPassed(state.count, args.times));

    // Spot price (#20) and profitability (#21): the device throws a readable error
    // when it has no token, no price or no finished session yet.
    this.homey.flow.getConditionCard('spot_price_below')
      .registerRunListener(async ({ device, price }) => device.spotPriceNow().energy < price);
    this.homey.flow.getConditionCard('spot_cheapest_hours')
      .registerRunListener(async ({ device, hours }) => device.isCheapHour(hours));
    this.homey.flow.getConditionCard('month_profitable')
      .registerRunListener(async ({ device }) => device.netThisMonth() > 0);
    this.homey.flow.getConditionCard('month_net_above')
      .registerRunListener(async ({ device, amount }) => device.netThisMonth() > amount);
    // The latest session was weak or negative (#11): asked by a flow that does not listen to the trigger.
    this.homey.flow.getConditionCard('last_session_weak')
      .registerRunListener(async ({ device, which }) => device.lastSessionWeak(which));

    // Thresholds: the device triggers whenever the amount grows ({from, to}); a flow
    // runs when its amount lies in between, i.e. once per day/month.
    const passed = async (args, state) => state.from < args.amount && args.amount <= state.to;
    this.homey.flow.getDeviceTriggerCard('reward_today_passed').registerRunListener(passed);
    this.homey.flow.getDeviceTriggerCard('reward_month_passed').registerRunListener(passed);
    this.homey.flow.getDeviceTriggerCard('reward_total_passed').registerRunListener(passed);
    this.homey.flow.getDeviceTriggerCard('reward_increased')
      .registerRunListener(async (args, state) => Number(args.amount) === state.amount);
    this.homey.flow.getConditionCard('reward_today_above')
      .registerRunListener(async ({ device, amount }) => (device.getCapabilityValue('grid_reward_today') || 0) > amount);
  }

  async onPair(session) {
    let client = null;
    let creds = null;
    let demo = false;
    // What the checklist said for each home, kept on the device for the check tab (#4).
    const checked = new Map();
    let checkRan = false;

    // Template "login_credentials" sends { username, password }
    session.setHandler('login', async ({ username, password }) => {
      // The demo (#14): the user name "demo" pairs a home of made-up updates; nothing goes to Tibber.
      if (isDemoLogin(username)) {
        demo = true;
        client = { getHomes: async () => demoHomes() };
        creds = { email: DEMO_EMAIL, password: 'demo' };
        return true;
      }
      demo = false;
      client = await tryLogin(username, password, this.log.bind(this));
      if (!client) return false; // shows "wrong credentials"
      creds = { email: username, password };
      return true;
    });

    // The checklist before the homes are listed (#54): what Tibber says about each home now.
    // It never stops the pairing: a failed check only says so.
    session.setHandler('checklist', async () => {
      if (demo) return { ok: true, homes: [] }; // nothing to ask Tibber about
      try {
        const homes = await client.getHomes();
        const found = await checkHomes({
          client, homes, homey: this.homey, log: this.log.bind(this),
        });
        checkRan = true;
        for (const h of found.homes) {
          checked.set(h.homeId, {
            at: Date.now(),
            answered: Boolean(h.result),
            ...(h.result ? { device: h.result.device, smart: h.result.smart, active: h.result.active } : {}),
          });
        }
        return {
          ok: !found.error,
          homes: found.homes.map((h) => ({
            title: h.title,
            result: h.result && {
              device: h.result.device, smart: h.result.smart, active: h.result.active, state: h.result.state,
            },
          })),
        };
      } catch (err) {
        this.error('Pairing check:', err.message);
        checkRan = true; // the check ran and failed: the home is then marked as without an answer
        return { ok: false, homes: [] };
      }
    });

    session.setHandler('list_devices', async () => {
      const homes = await client.getHomes();
      return homes.map((home) => ({
        name: `Grid Rewards – ${home.title || home.id}`,
        data: { id: home.id },
        store: { ...creds, ...(checkRan ? { pairCheck: checked.get(home.id) || { at: Date.now(), answered: false } } : {}) },
      }));
    });
  }

  async onRepair(session, device) {
    session.setHandler('login', async ({ username, password }) => {
      if (isDemoLogin(username)) return false; // the demo has no login to repair, and nothing goes to Tibber
      const client = await tryLogin(username, password, this.log.bind(this));
      if (!client) return false;
      // The new account must still have access to this device's home.
      const homes = await client.getHomes();
      if (!homes.some((h) => h.id === device.getData().id)) {
        throw new Error(this.homey.__('error.home_missing'));
      }
      // Other homes on the same account share its login: give them the new
      // credentials too, if the account still has access to them.
      const oldKey = accountKey(device.getStore().email); // before it is updated
      await device.updateCredentials({ email: username, password });
      const homeIds = new Set(homes.map((h) => h.id));
      for (const other of this.getDevices()) {
        if (other === device || accountKey(other.getStore().email) !== oldKey) continue;
        if (!homeIds.has(other.getData().id)) continue;
        await other.updateCredentials({ email: username, password }).catch(this.error);
      }
      return true;
    });
  }

}

module.exports = GridRewardDriver;
