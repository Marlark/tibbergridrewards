'use strict';

const Homey = require('homey');
const { reasonText, unknownReasons } = require('../../lib/reasons');
const { noteUnknown, forgetKnown, unknownText } = require('../../lib/unknownCodes');
const { localeFor, dateFormat } = require('../../lib/i18n');
const {
  setIfChanged, applyCurrency, setMoneyUnit, UnavailableWatch, isRecording, notifyWidgets,
} = require('../../lib/deviceUtils');
const {
  dayStats, startOfLocalDay, reasonOf, directionOf, typeOf, ENERGY_PER_QUARTER,
} = require('../../lib/batteryDay');
const { TibberApiChangedError } = require('../../lib/TibberAppClient');
const { localDayKey } = require('../../lib/RewardTracker');
const { homeById } = require('../../lib/devices');
const { isVacation } = require('../../lib/vacation');
const { AvailabilityWatch, observedText } = require('../../lib/availability');
const { DayMeter } = require('../../lib/dayMeter');
const {
  CAR_PLAN_QUERY, parseCarPlan, comingPeriods, chargeWindow, nextChargeStart,
} = require('../../lib/carPlan');
const { selectedOn } = require('../../lib/chargers');
const {
  reminderDue, mismatchStep, levelSendPlan, levelOf, SEND_GAP_MS, PENDING_MAX_AGE_MS,
} = require('../../lib/carChecks');
const { SET_VEHICLE_SETTINGS } = require('../../lib/TibberAppClient');
const {
  pollIntervalMs, BATTERY_QUERY, BATTERY_MODE_QUERY, batteryVariables, parseBattery, parseOperationMode, smartControlOf,
  humanize, SET_BATTERY_MODE, SUPPORTED_QUERY, MODE_CODE, parseSupportedModes, activityNow, gridRewardsBusy,
} = require('../../lib/battery');
const planFlow = require('../../lib/batteryPlanFlow');
const periods = require('../../lib/periods');
const energyCheck = require('../../lib/energyCheck');
const { breakEven, breakEvenCurve, storedValue } = require('../../lib/profit');
const batteryPower = require('../../lib/batteryPower');
const autoPause = require('../../lib/autoPause');
const {
  addReading: addMeterReading, energyBetween, dayPeaks, keepPeaks, suggestedKw, meterSilence,
} = require('../../lib/chargerMeter');
const apiWatch = require('../../lib/apiWatch');
const batteryLoss = require('../../lib/batteryLoss');
const { tickFor } = require('../../lib/minuteTick');
const { scrub, iso } = require('../../lib/diagnostics');
const { sessionMessage } = require('../../lib/notifyText');

// Tibber's battery service has short outages ("Circuit breaker open"). Only show a
// warning after this many failed polls in a row (5 min apart, so about 15 min).
const BATTERY_WARN_AFTER = 3;

// When Grid Rewards status changes, fetch battery details soon instead of waiting
// up to 5 min: after POLL_SOON_DELAY_MS (Tibber needs a moment to update the
// activity), and never more often than POLL_SOON_MIN_GAP_MS.
const MODE_READ_EVERY = 3; // the operation mode is read on every third battery poll (#31)
const POLL_SOON_DELAY_MS = 10 * 1000;
const POLL_SOON_MIN_GAP_MS = 60 * 1000;

const SAVINGS_CAPABILITIES = ['battery_savings_today', 'battery_savings_week', 'battery_savings_month'];
// The two parts of each of them: without Grid Rewards, and the battery's Grid Rewards.
const SAVINGS_PERIODS = ['today', 'week', 'month'];
const SAVINGS_PART_CAPABILITIES = [
  ...SAVINGS_PERIODS.map((p) => `battery_savings_own_${p}`),
  ...SAVINGS_PERIODS.map((p) => `battery_savings_gridrewards_${p}`),
];

// What this car/battery earned: its share of the home's sessions (lib/flexEarnings.js).
const EARNED_CAPABILITIES = ['flex_reward_today', 'flex_reward_month', 'flex_reward_total'];
// Added to cars/batteries paired with an older version.
const NEW_CAPABILITIES = [
  ...EARNED_CAPABILITIES,
  'flex_reward_share',
  'grid_reward_sessions_today',
  'grid_reward_minutes_today',
  'grid_reward_sessions_month',
  'grid_reward_availability',
];

const BATTERY_CAPABILITIES = [
  'battery_savings_today',
  'battery_savings_week',
  'battery_savings_month',
  ...SAVINGS_PART_CAPABILITIES,
  'battery_activity',
  'battery_activity_type',
  'battery_activity_reason',
  'battery_next_activity',
  'battery_operation_mode',
  'battery_hours_grid_rewards',
  'battery_hours_price',
  'battery_hours_solar',
  'battery_charged_today',
  'battery_discharged_today',
];

// The flow card that sets the operation mode: how often it may write, and how long
// it waits to see the new mode. The flow waits too.
const MODE_WRITE_GAP_MS = 5 * 60 * 1000;
const MODE_CONFIRM_EVERY_MS = 3000;
const MODE_CONFIRM_TRIES = 6;
const MODE_CONFIRM_MS = 15 * 1000;
const MODE_READ_MS = 10 * 1000; // the reads before the write, together
const MODE_WRITE_MS = 10 * 1000; // then it is read back, also without an answer
// Offered when Tibber cannot be asked while a flow is made. The run checks again.
const MODES_WITHOUT_TIBBER = ['SMART_EARNINGS', 'BASIC'];

const BATTERY_DAYS_MAX = 400; // a bit more than a year
// A day is finished from a fetch of its own, once Tibber's last quarters are final (the last one needs the
// charge level at 00:00, final 30 minutes later). Without an answer by 06:00 the stored figures are used.
const DAY_FINAL_AFTER_MS = 30 * 60 * 1000;
const DAY_GIVE_UP_MS = 6 * 3600 * 1000;
const DAY_REFETCH_MAX_MS = 7 * 24 * 3600 * 1000; // an older day is finished as stored
const DAY_RETRY_MS = 30 * 60 * 1000; // between tries: each one fetches more than a day

/** Each figure the larger of the two: a day only grows, and an empty answer must not zero it. */
const largest = (a = {}, b = {}) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])]
  .map((k) => [k, Math.max(a[k] || 0, b[k] || 0)]));

// Only warn that the charger cannot be read after this many failed readings in a
// row, scheduled or asked for by a flow. After a car is plugged in or out, Tibber
// needs a moment before the chargers are read.
const CHARGER_WARN_AFTER = 3;
const CHARGER_AFTER_PLUG_MS = 30 * 1000;

// After an app restart: give the home time to log in and hear from the car before
// a charge level that was still waiting is sent.
const RESTORED_LEVEL_DELAY_MS = 60 * 1000;

// The car's own state from Tibber (vehicleState): charge level and whether Tibber
// reaches the car's cloud. Added to cars paired with an older version.
// A car's planned charging (IDEBANK #27): read this often, and soon after the car
// is plugged in or out or its status changes, when Tibber makes a new plan.
const CAR_PLAN_POLL_MS = 10 * 60 * 1000;
const CAR_PLAN_FIRST_MS = 15 * 1000;
const CAR_PLAN_SOON_MS = 30 * 1000;
const CAR_PLAN_MIN_GAP_MS = 60 * 1000;
// A car plan that was not read again for this long is no longer trusted (the same as in the widget).
const CAR_PLAN_STALE_MS = 25 * 60 * 1000;
// Flows do not act on a battery plan that no poll has confirmed for this long (the polls are 2–10 min apart).
const BATTERY_PLAN_STALE_MS = 60 * 60 * 1000;

/** A number setting of 0 or more; an emptied field is the fallback, not 0. */
const numberOr = (value, fallback) => {
  const n = value === null || value === '' ? NaN : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const PLUG_HOURS_CAPABILITY = 'flex_plugged_hours_today';
const PLUG_WORTH_CAPABILITY = 'flex_reward_per_plugged_hour';
const PLUG_SINCE_CAPABILITY = 'flex_plugged_since';
const VEHICLE_CAPABILITIES = [
  PLUG_HOURS_CAPABILITY, PLUG_WORTH_CAPABILITY, PLUG_SINCE_CAPABILITY,
  'flex_battery_level', 'flex_tibber_online', 'flex_charger',
  'flex_charging_status', 'flex_smart_charging_status', 'flex_charge_window',
];

/**
 * A car or battery. Grid Rewards status comes from its home's device via
 * onFlexStatus(). A battery also polls its details (savings, activity, plan)
 * every 5 minutes, using the home device's login.
 */
class FlexDevice extends Homey.Device {

  async onInit() {
    const { homeId, id, kind } = this.getData();
    this.lastGridState = this.getCapabilityValue('grid_reward_state');
    this.gridNow = null; // the state that still holds, for "available today" (#38)
    this.lastPluggedIn = this.hasCapability('flex_plugged_in') ? this.getCapabilityValue('flex_plugged_in') : null;
    this.lastSmart = this.hasCapability('flex_smart_enabled') ? this.getCapabilityValue('flex_smart_enabled') : null;
    // Kept over a restart: for the flow condition, and so that a change made
    // while the app was stopped also runs the flow cards.
    this.lastActivityCode = this.getStoreValue('activityCode') ?? null;
    // When each quarter's present values were first seen (#12): kept, so that a restart does not start the wait again.
    const savedSeen = this.getStoreValue('quarterSeen');
    this._quarterSeen = new Map(Object.entries(savedSeen && typeof savedSeen === 'object' ? savedSeen : {})
      .filter(([, v]) => v && typeof v.sig === 'string' && Number.isFinite(v.since)));
    this.lastReason = { text: '', code: '' };
    // "Unavailable for X hours", e.g. the car has not been plugged in.
    this.unavailWatch = new UnavailableWatch(this, 'flex_unavailable_for', () => this._onVacation());
    this.availability = new AvailabilityWatch(this);
    this.stopMinuteTick = tickFor(this.homey).add(`flex-${this.getData().id}`, () => this._minuteTick(), this.error);

    // Cars/batteries paired with an older version lack the "earned" capabilities.
    for (const cap of NEW_CAPABILITIES) {
      if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    }

    if (kind === 'vehicle') {
      for (const cap of VEHICLE_CAPABILITIES) {
        if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
      }
      this.plugMeter = new DayMeter(this, 'plugDay');
      await this._showCarKwCheck(); // the suggested charging power (#13), or that it waits for the meter
      this.plugNow = null; // from the latest update, not from before a restart
      await this._restoreTibberLevel();
      // Not kept over a restart: an old plan must not pass for the current one.
      this.carPlan = null;
      this.carPlanReadAt = null;
      // Not when the car was removed while it started: nothing would clear them.
      if (!this.stopped) {
        this.carPlanTimer = this.homey.setInterval(() => this._pollCarPlan().catch(this.error), CAR_PLAN_POLL_MS);
        this.carPlanKick = this.homey.setTimeout(() => this._pollCarPlan().catch(this.error), CAR_PLAN_FIRST_MS);
      }
    }

    if (kind === 'battery') {
      // Batteries paired with an older version lack the battery capabilities.
      for (const cap of BATTERY_CAPABILITIES) {
        if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
      }
      this._startBatteryTimer(this.getSetting('poll_minutes'));
      // A warning from before a restart: the polls set it again if it still applies.
      await this.unsetWarning().catch(this.error);
      await this._showKwhCheck();
      await this._showLossCheck();
      await this._showBatteryError();
      // First poll shortly after start, when the home device has logged in.
      this.batteryKick = this.homey.setTimeout(() => this._pollBattery().catch(this.error), 15 * 1000);
    }

    await forgetKnown(this, (group, code) => this._knowsCode(group, code));
    await this._showUnknownCodes();
    if (kind === 'vehicle') await this._showPlugSince();

    // Show the latest known values right away instead of waiting for the next update.
    const home = this._home();
    if (!home) {
      await this.setUnavailable(this.homey.__('error.no_home_device')).catch(this.error);
      return;
    }
    const f = home.getFlexDevices().find((x) => x.id === id);
    if (f) await this.onFlexStatus(f, { silent: true });
    if (home.problem) await this.onHomeProblem(home.problem);
    if (kind === 'vehicle' && home.syncVehicles) home.syncVehicles();
    if (home.getFlexEarnings) {
      await this.onEarnings(home.getFlexEarnings(id), home.getCurrencyUnit ? home.getCurrencyUnit() : '');
    }
    if (kind === 'vehicle' && home.getPlugWorth) {
      await this.onPlugWorth(home.getPlugWorth(id), home.getCurrencyUnit()).catch(this.error);
    }
    this.homeId = homeId;
  }

  _home() {
    return homeById(this.homey, this.getData().homeId);
  }

  /**
   * The home cannot log in to Tibber ('auth') or Tibber has changed its API ('api'): nothing is read for this
   * device, so its values may be old. It says so as a warning until the home reads again. A warning, not
   * "unavailable": Homey does not run flow cards on an unavailable device, and the card that gives the
   * charger's meter (a user's flow) has nothing to do with Tibber.
   */
  async onHomeProblem(kind) {
    if (this.homeProblem === kind) return;
    this.homeProblem = kind;
    await this._showHomeProblem();
  }

  async _showHomeProblem() {
    if (this.getData().kind === 'vehicle') {
      await this._updateCarWarning();
    } else if (this.homeProblem) {
      await this.setWarning(this.homey.__(this.homeProblem === 'auth' ? 'error.home_auth' : 'error.home_api_changed')).catch(this.error);
    } else if (!this.batteryWarning && !this.modeWarning) {
      await this.unsetWarning().catch(this.error);
    }
  }

  /** The home device was deleted: nothing reads this device any more, and the problem it had is gone with it. */
  async onHomeGone() {
    this.homeProblem = null;
    await this._showHomeProblem();
    await this.setUnavailable(this.homey.__('error.no_home_device')).catch(this.error);
  }

  /** The home reads again. The first update from Tibber after that gives the device its values (and, if Tibber no longer reports it, says so). */
  async onHomeProblemCleared() {
    if (!this.homeProblem) return;
    this.homeProblem = null;
    await this._showHomeProblem();
  }

  /**
   * f: parsed flex device (RewardTracker.parseFlex) or null when Tibber no longer
   * reports it. silent: update values without triggering flows (used at start-up).
   */
  async onFlexStatus(f, { silent = false } = {}) {
    if (!f) {
      this.plugNow = null;
      this.gridNow = null;
      await this.setUnavailable(this.homey.__('error.flex_missing')).catch(this.error);
      return;
    }
    if (!this.getAvailable()) await this.setAvailable();

    const text = reasonText(this.homey, f.reasonCodes);
    const code = f.reasonCodes.join(', ');
    // A battery takes smart control from its operation mode (_updateOperationMode)
    // once it has had a mode the app knows. Until then, and for a car, from here.
    const fromMode = this.getData().kind === 'battery' && this._smartFromMode();
    const smartEnabled = fromMode ? null : f.smartEnabled;
    this.tibberSmart = f.smartEnabled; // for the diagnostics
    // Car/battery data changed in only 24 of 209 updates on a real day.
    await setIfChanged(this, {
      grid_reward_state: f.gridState,
      grid_reward_reason: text || '-',
      flex_smart_enabled: smartEnabled,
      flex_plugged_in: f.pluggedIn,
    });
    // The car plan widget says when the car is not plugged in or smart charging is off, and both come from here.
    const carShown = `${f.pluggedIn}|${smartEnabled}`;
    if (this.getData().kind === 'vehicle' && carShown !== this.carWidgetShown) {
      this.carWidgetShown = carShown;
      notifyWidgets(this.homey, 'car');
    }

    this.lastReason = { text, code };
    // At start (silent) the home may only have the state stored before the restart: that one is not counted.
    const current = !silent || (this._isLive() && Boolean(this._home().carFlex));
    this.gridNow = current ? f.gridState : null;
    await this.availability.update(this.gridNow, this._dayKey());
    if (current) this.plugNow = f.pluggedIn;
    await this._updatePlugDay();
    if (!silent && this.getData().kind === 'vehicle') await this._updatePlugSince(f.pluggedIn);
    for (const unknown of unknownReasons(this.homey, f.reasonCodes)) this._noteUnknownCode('reason', unknown);
    const stateChanged = f.gridState !== this.lastGridState;
    const plugChanged = f.pluggedIn !== null && this.lastPluggedIn !== null && f.pluggedIn !== this.lastPluggedIn;
    // Grid Rewards needs smart charging / smart mode: tell the user when it changes.
    const smartChanged = smartEnabled !== null && this.lastSmart !== null && smartEnabled !== this.lastSmart;
    this.lastGridState = f.gridState;
    if (f.pluggedIn !== null) this.lastPluggedIn = f.pluggedIn;
    if (smartEnabled !== null) this.lastSmart = smartEnabled;
    if (silent) return;
    if (plugChanged) {
      const home = this.getData().kind === 'vehicle' ? this._home() : null;
      if (home && home.chargersChanged) home.chargersChanged(CHARGER_AFTER_PLUG_MS);
      await this._carChecks();
    }

    if (stateChanged || plugChanged) this.carPlanSoon();

    if (stateChanged) {
      this.pollSoon('battery status changed');
      await this.homey.flow.getDeviceTriggerCard('flex_state_changed')
        .trigger(this, { state: f.gridState, reason: text, reason_code: code })
        .catch(this.error);
    }
    if (plugChanged) {
      await this.homey.flow.getDeviceTriggerCard('flex_plugged_in_changed')
        .trigger(this, { plugged_in: f.pluggedIn })
        .catch(this.error);
    }
    if (smartChanged) {
      await this._triggerSmartChanged(smartEnabled);
    }
    if (current) await this._checkUnavailable(f.gridState);
  }

  _smartFromMode() {
    return Boolean(this.getStoreValue('smartFromMode'))
      || smartControlOf(this.getStoreValue('operationMode')) !== null;
  }

  async _triggerSmartChanged(on) {
    await this.homey.flow.getDeviceTriggerCard('flex_smart_changed')
      .trigger(this, { smart_on: on })
      .catch(this.error);
    if (!on) await this.homey.flow.getDeviceTriggerCard('flex_smart_turned_off').trigger(this, {}).catch(this.error);
  }

  /** Earned, sessions and share, from the home device (lib/flexEarnings.js earningsOf). */
  async onEarnings(e, unit) {
    await applyCurrency(this, EARNED_CAPABILITIES, unit);
    await setIfChanged(this, {
      flex_reward_today: e.today,
      flex_reward_month: e.month,
      flex_reward_total: e.total,
      flex_reward_share: e.share,
      grid_reward_sessions_today: e.sessionsToday,
      grid_reward_minutes_today: e.minutesToday,
      grid_reward_sessions_month: e.sessionsMonth,
    });
  }

  /** A session this device delivered in has been settled; reward is its share. */
  async onSessionEnded({
    reward, minutes, earnedToday, reason = '', unit,
  }) {
    const message = sessionMessage(this.homey, {
      reward, minutes, names: [this.getName()], reason, unit,
    });
    await this.homey.flow.getDeviceTriggerCard('flex_session_ended')
      .trigger(this, {
        reward, minutes, earned_today: earnedToday, message,
      })
      .catch(this.error);
  }

  /** The net of a session this device delivered in is known (#11); net and reward are this device's part. */
  async onSessionNet({ net, reward, minutes }) {
    await this.homey.flow.getDeviceTriggerCard('flex_session_net_ready')
      .trigger(this, { net, reward, minutes });
  }

  async _minuteTick() {
    if (this._isLive() && this.gridNow) await this._checkUnavailable(this.gridNow);
    else await this.unavailWatch.pause();
    await this.availability.update(this._isLive() ? this.gridNow : null, this._dayKey());
    await this._updatePlugDay();
    await this._showPlugSince();
    await this._carChecks();
    await this._showUnknownCodes();
    await this._checkPlanSoon().catch((err) => this.error('plan cards:', err));
    if (this.getData().kind === 'vehicle') {
      await this._showChargeWindow().catch((err) => this.error('charge window:', err));
      await this._checkCarChargingSoon().catch((err) => this.error('car plan cards:', err));
    }
  }

  // --- Car: the planned charging as a value and a card (#27) ---

  /**
   * "HH:MM" in the home's time zone. The weekday is added when the day is not the one of `ref` (not
   * today, when `ref` is now); with `nextOk` the day after `ref` has none either ("22:46–04:30").
   */
  _clockText(ms, ref = Date.now(), nextOk = false) {
    const timeZone = this.homey.clock.getTimezone();
    const lang = localeFor(this.homey.i18n.getLanguage());
    const date = new Date(ms);
    const hm = dateFormat(lang, { timeZone, hour: '2-digit', minute: '2-digit' }).format(date);
    const key = localDayKey(date, timeZone);
    const refKey = localDayKey(new Date(ref), timeZone);
    if (key === refKey || (nextOk && key === periods.shiftDay(refKey, 1))) return hm;
    return `${dateFormat(lang, { timeZone, weekday: 'short' }).format(date)} ${hm}`;
  }

  /** "Charging 22:46–04:30": the next stretch of the plan, or "-". Not changed before the plan is read. */
  async _showChargeWindow() {
    if (!this.hasCapability('flex_charge_window') || !this.carPlan) return;
    const now = Date.now();
    const w = this._carPlanFresh(now) ? chargeWindow(this.carPlan.periods, now) : null;
    let text = '-';
    if (w) {
      text = w.active
        ? this.homey.__('car_plan.window_active', { to: this._clockText(w.stop, now, true) })
        : this.homey.__('car_plan.window', { from: this._clockText(w.start, now), to: this._clockText(w.stop, w.start, true) });
      if (w.more > 0) text += this.homey.__('car_plan.window_more', { more: w.more });
    }
    await setIfChanged(this, { flex_charge_window: text });
  }

  /**
   * "Planned charging starts in X minutes": each minute, the time to the next planned start. The card
   * runs for a flow once, when the time passes its number of minutes. The first look at a start only
   * remembers the time, so a restart does not run it (the same as for the battery).
   */
  async _checkCarChargingSoon() {
    // A plan that was not read for a long time is not trusted: no card, and what was seen is kept.
    if (!this._carPlanFresh(Date.now())) return;
    const next = this.carPlan ? nextChargeStart(this.carPlan.periods, Date.now()) : null;
    const seen = this.carSoonSeen;
    if (!next) {
      // Only forget while there is a plan: a failed read keeps what was known.
      if (this.carPlan) this.carSoonSeen = null;
      return;
    }
    const watched = planFlow.watchStart(seen, next);
    this.carSoonSeen = watched.seen;
    if (watched.from === null) return;
    const { from } = watched;
    await this.homey.flow.getDeviceTriggerCard('flex_car_charging_soon')
      .trigger(this, {
        minutes: next.minutes,
        start: this._clockText(next.at),
        stop: this._clockText(next.stop, next.at, true),
        level: Math.round(next.level),
      }, { from, to: next.minutes })
      .catch(this.error);
  }

  /** "Refresh now" from the home (#10): read this car's plan or this battery's details at once. */
  async refreshNow() {
    // The same gap as for the scheduled reads: a flow that runs this often does not flood Tibber.
    // Returns false when nothing was read: the values were read less than the gap ago (still fresh, #26), or the read could not start (#33).
    if (this.getData().kind === 'battery') {
      if (Date.now() - (this.lastPollAt || 0) < POLL_SOON_MIN_GAP_MS) {
        this.log('Refresh now skipped: the battery was read less than a minute ago');
        return false;
      }
      // A read that does not start (one is running, the home has a problem, the device is stopped)
      // does not set the time of the last read: that tells whether this one ran (#33).
      const before = this.lastPollAt;
      await this._pollBattery();
      return this.lastPollAt !== before;
    }
    if (Date.now() - (this.carPlanPolledAt || 0) < CAR_PLAN_MIN_GAP_MS) {
      this.log('Refresh now skipped: the car plan was read less than a minute ago');
      return false;
    }
    const before = this.carPlanPolledAt;
    await this._pollCarPlan();
    return this.carPlanPolledAt !== before;
  }

  /** True when the car plan is known and was read recently enough to be trusted. */
  _carPlanFresh(now) {
    return Boolean(this.carPlan) && Boolean(this.carPlanReadAt) && now - this.carPlanReadAt <= CAR_PLAN_STALE_MS;
  }

  // --- Battery: the plan in Flow (#29) ---

  /** The planned points that flows may act on: none when the plan is too old. */
  _planForFlows(now = Date.now()) {
    const { points, updatedAt } = this.getPlan();
    return updatedAt && now - updatedAt > BATTERY_PLAN_STALE_MS ? [] : points;
  }

  /**
   * "The battery is planned to charge/discharge in X minutes": each minute, the time to the next
   * planned start. The card runs for a flow once, when the time passes its number of minutes.
   * The first look after a start only remembers the time, so a restart does not run it.
   */
  async _checkPlanSoon() {
    if (this.getData().kind !== 'battery') return;
    const points = this._planForFlows();
    this.planSeen = this.planSeen || {};
    for (const kind of ['charge', 'discharge']) {
      const next = points.length ? planFlow.nextStart(points, Date.now(), kind) : null;
      const seen = this.planSeen[kind];
      if (!next) {
        this.planSeen[kind] = null;
        continue;
      }
      const watched = planFlow.watchStart(seen, next);
      this.planSeen[kind] = watched.seen;
      if (watched.from === null) continue;
      const { from } = watched;
      await this.homey.flow.getDeviceTriggerCard('battery_plan_soon')
        .trigger(this, { minutes: next.minutes, level: next.level === null ? 0 : Math.round(next.level) }, { kind, from, to: next.minutes })
        .catch(this.error);
    }
  }

  /** The planned charge level at the next time the clock shows `hour`; throws while the plan is not known. */
  plannedLevelAtHour(hour) {
    const points = this._planForFlows();
    const tz = this.homey.clock.getTimezone();
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' });
    const level = planFlow.plannedLevelAtHour(points, Math.round(Number(hour)), Date.now(), (ms) => Number(fmt.format(new Date(ms))));
    if (level === null) throw new Error(this.homey.__('error.plan_unknown'));
    return level;
  }

  // --- Car: planned charging (IDEBANK #27) ---

  /** Read the plan again shortly, but not right after the last read. */
  carPlanSoon() {
    if (this.stopped || this.getData().kind !== 'vehicle' || this.carPlanSoonTimer) return;
    const since = Date.now() - (this.carPlanPolledAt || 0);
    this.carPlanSoonTimer = this.homey.setTimeout(() => {
      this.carPlanSoonTimer = null;
      this._pollCarPlan().catch(this.error);
    }, Math.max(CAR_PLAN_SOON_MS, CAR_PLAN_MIN_GAP_MS - since));
  }

  /**
   * A failed read shows only in the widget: the car's warning is used for the
   * charger and the charge level.
   */
  async _pollCarPlan() {
    if (this.stopped || this.carPlanPolling) return;
    const home = this._home();
    if (!home || !home.client || home.problem) return;
    this.carPlanPolling = true;
    this.carPlanPolledAt = Date.now();
    try {
      let plan = null;
      let failure = null;
      try {
        plan = parseCarPlan(await home.client.query(CAR_PLAN_QUERY, { deviceId: this.getData().id }));
        if (!plan) failure = new Error('No car in the response');
      } catch (err) {
        failure = err;
      }
      if (this.stopped) return;
      if (failure) {
        // Logged once, not every 10 minutes.
        if (!this.carPlanError) this.log(`Charging plan not read: ${failure.message}`);
        this.carPlanError = failure.message;
        notifyWidgets(this.homey, 'car');
        return;
      }
      if (this.carPlanError) this.log('Charging plan read again');
      const recovered = Boolean(this.carPlanError);
      this.carPlanError = null;
      this.carPlanReadAt = Date.now();
      const changed = JSON.stringify(plan) !== JSON.stringify(this.carPlan);
      this.carPlan = plan;
      await this._showChargeWindow().catch((err) => this.error('charge window:', err));
      if (changed || recovered) notifyWidgets(this.homey, 'car');
    } finally {
      this.carPlanPolling = false;
    }
  }

  /** For the widget. Periods that have ended since the last read are left out. */
  getCarPlan() {
    const plan = this.carPlan
      ? { ...this.carPlan, periods: comingPeriods(this.carPlan.periods, Date.now()) } : null;
    return {
      plan,
      failed: Boolean(this.carPlanError),
      readAt: this.carPlanReadAt,
      pluggedIn: this.hasCapability('flex_plugged_in') ? this.getCapabilityValue('flex_plugged_in') : null,
      smartEnabled: this.hasCapability('flex_smart_enabled') ? this.getCapabilityValue('flex_smart_enabled') : null,
    };
  }

  /** Whether the last known state still holds, as the home says it (#38). */
  _isLive() {
    const home = this._home();
    return Boolean(home) && (!home.isLive || home.isLive());
  }

  // --- Car: time plugged in (idea #22) ---

  async _updatePlugDay() {
    if (!this.plugMeter) return;
    const flags = !this._isLive() || typeof this.plugNow !== 'boolean' ? null : { plugged: this.plugNow };
    const today = await this.plugMeter.update(flags, this._dayKey());
    if (!this.hasCapability(PLUG_HOURS_CAPABILITY)) return;
    const hours = today.observedMs || flags ? Math.round(((today.ms.plugged || 0) / 3600000) * 10) / 10 : null;
    if (this.getCapabilityValue(PLUG_HOURS_CAPABILITY) !== hours) {
      await this.setCapabilityValue(PLUG_HOURS_CAPABILITY, hours).catch(this.error);
    }
  }

  /** The plugged-in time of a date, for the home when that day has ended. */
  plugTotals(date) {
    return this.plugMeter ? this.plugMeter.totals(date) : null;
  }

  /** Reward per plugged-in hour, from the home device; null: not known yet. */
  async onPlugWorth(value, unit) {
    if (!this.hasCapability(PLUG_WORTH_CAPABILITY)) return;
    if (unit && unit !== this.plugWorthUnit) {
      this.plugWorthUnit = unit;
      await this.setCapabilityOptions(PLUG_WORTH_CAPABILITY, { units: { en: `${unit}/h` } }).catch(this.error);
    }
    if (this.getCapabilityValue(PLUG_WORTH_CAPABILITY) !== value) {
      await this.setCapabilityValue(PLUG_WORTH_CAPABILITY, value).catch(this.error);
    }
  }

  // --- Car: plugged in or out since (idea #24) ---

  /**
   * Keep when the car was plugged in or out. Only a change seen while the app ran
   * gets a time: one found at the first update after a start happened at some
   * unknown time, and a guess would look like a fact.
   */
  async _updatePlugSince(pluggedIn) {
    if (typeof pluggedIn !== 'boolean') return;
    const seenBefore = this.plugSeen;
    this.plugSeen = pluggedIn;
    const kept = this.getStoreValue('plugSince');
    if (kept && kept.pluggedIn === pluggedIn) return;
    const seen = typeof seenBefore === 'boolean' && seenBefore !== pluggedIn;
    await this.setStoreValue('plugSince', { pluggedIn, at: seen ? Date.now() : null });
    await this._showPlugSince();
  }

  /** "Plugged in since 18:42", with the date after that day. "-" without a time. */
  async _showPlugSince() {
    if (!this.hasCapability(PLUG_SINCE_CAPABILITY)) return;
    const kept = this.getStoreValue('plugSince');
    let text = '-';
    if (kept && kept.at) {
      const tz = this.homey.clock.getTimezone();
      const when = new Date(kept.at);
      const today = localDayKey(when, tz) === this._dayKey();
      const time = dateFormat(localeFor(this.homey.i18n.getLanguage()), {
        timeZone: tz, ...(today ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit',
      }).format(when);
      text = this.homey.__(kept.pluggedIn ? 'car.plugged_since' : 'car.unplugged_since', { time });
    }
    await setIfChanged(this, { [PLUG_SINCE_CAPABILITY]: text });
  }

  // --- Car: plug-in reminder (#74) and check against the charger (#72) ---

  /** From the flow card "The charger says the car is …". */
  async onChargerReported(plugged) {
    if (this.getData().kind !== 'vehicle') return;
    const at = Date.now();
    await this.setStoreValue('charger', { plugged, at });
    const time = dateFormat(localeFor(this.homey.i18n.getLanguage()), {
      timeZone: this.homey.clock.getTimezone(), hour: '2-digit', minute: '2-digit',
    }).format(new Date(at));
    await this.setSettings({ charger_state: this.homey.__(plugged ? 'car.plugged' : 'car.unplugged', { time }) })
      .catch(this.error);
    await this._carChecks();
  }

  /** Minutes since local midnight. */
  _minuteOfDay() {
    const parts = Object.fromEntries(dateFormat('en-GB', {
      timeZone: this.homey.clock.getTimezone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(Date.now())).map((p) => [p.type, p.value]));
    return Number(parts.hour) * 60 + Number(parts.minute);
  }

  async _carChecks() {
    if (this.getData().kind !== 'vehicle') return;
    const dayKey = this._dayKey();
    if (!this._onVacation() && reminderDue({
      enabled: this.getSetting('reminder_enabled'),
      time: this.getSetting('reminder_time'),
      dayKey,
      minuteOfDay: this._minuteOfDay(),
      lastDay: this.getStoreValue('reminderDay'),
      pluggedIn: this.lastPluggedIn,
    })) {
      await this.setStoreValue('reminderDay', dayKey);
      this.log('Plug-in reminder: the car is not plugged in');
      await this.homey.notifications.createNotification({ excerpt: this.homey.__('car.notify', { name: this.getName() }) })
        .catch(this.error);
      await this.homey.flow.getDeviceTriggerCard('flex_plug_reminder').trigger(this, {}).catch(this.error);
    }

    const charger = this.getStoreValue('charger');
    const r = mismatchStep(this.mismatch, {
      chargerPlugged: charger ? charger.plugged : null, tibberPlugged: this.lastPluggedIn, now: Date.now(),
    });
    this.mismatch = r.state;
    if (r.started) {
      this.log('The charger says plugged in, but Tibber sees no car');
      await this._updateCarWarning();
      await this.homey.flow.getDeviceTriggerCard('flex_plug_mismatch').trigger(this, {}).catch(this.error);
    } else if (r.ended) {
      this.log('The charger and Tibber agree again');
      await this._updateCarWarning();
    }
    if (this.carWarning === 'retry') await this._updateCarWarning();
    await this._checkMeterSilence().catch((err) => this.error('charger meter check:', err));
  }

  /**
   * The flow that gives the charger's meter has gone silent while the car is plugged in (#14). Only says so: the
   * profit estimate already falls back on minutes × the charging power. One notification a day, only when the setting
   * is on, and not during vacation mode. The state is also in Copy diagnostics.
   */
  async _checkMeterSilence() {
    if (this.getData().kind !== 'vehicle') return;
    const now = Date.now();
    // #36: only a car that charges gives values. An unknown status (none from Tibber yet) counts as not charging, so
    // that a resting car never gives a false alarm. The count starts when the car is plugged in and charging.
    const charging = this.chargingCode === 'charging';
    if (this.lastPluggedIn === true && charging) { if (!this.meterWatchSince) this.meterWatchSince = now; } else this.meterWatchSince = null;
    this.meterSilence = meterSilence(this.chargerMeter || this.getStoreValue('chargerMeter') || [], {
      pluggedIn: this.lastPluggedIn, charging, since: this.meterWatchSince, now,
    });
    if (!this.meterSilence.silent || !this.getSetting('meter_alert') || this._onVacation()) return;
    const dayKey = this._dayKey();
    if (this.getStoreValue('meterAlertDay') === dayKey) return;
    await this.setStoreValue('meterAlertDay', dayKey);
    this.log(`The charger's meter has been silent for ${this.meterSilence.minutes} minutes`);
    await this.homey.notifications.createNotification({
      excerpt: this.homey.__('car.meter_silent', { name: this.getName(), minutes: this.meterSilence.minutes }),
    }).catch(this.error);
  }

  /**
   * A car has several reasons to warn but Homey shows one warning per device, so
   * the most important one is shown, and it is removed only when none is left.
   */
  async _updateCarWarning() {
    let key = null;
    if (this.mismatch && this.mismatch.active) key = 'car.warn';
    else if (this.homeProblem) key = this.homeProblem === 'auth' ? 'error.home_auth' : 'error.home_api_changed';
    else if (this.vehicleRejected) key = 'car.warn_level_rejected';
    else if (this.levelProblem) key = `car.warn_level_${this.levelProblem}`;
    else if (this.chargerWarning) key = 'car.warn_charger';
    if (key === (this.carWarning || null)) return;
    this.carWarning = key;
    try {
      if (key) await this.setWarning(this.homey.__(key));
      else await this.unsetWarning();
    } catch (err) {
      this.carWarning = 'retry'; // not shown: try again at the next change or minute
      this.error('Warning:', err.message);
    }
  }

  _dayKey() {
    return localDayKey(new Date(), this.homey.clock.getTimezone());
  }

  /**
   * The car's own state from Tibber (vehicleState). isAlive false means Tibber has
   * no contact with the car's cloud and only sees it through the charger; for such
   * a car Tibber can be told its charge level (idea #85).
   */
  async onVehicleState(state) {
    if (!state || this.getData().kind !== 'vehicle') return;
    if (isRecording(Homey.env)) {
      this.log('[REC-VEHICLE]', JSON.stringify({ t: Date.now(), state }));
    }
    const level = state.battery && typeof state.battery.level === 'number' ? state.battery.level : null;
    const online = typeof state.isAlive === 'boolean' ? state.isAlive : null;
    if (!this.vehicleSeen) {
      this.vehicleSeen = true;
      this.log(`Car state from Tibber: ${online === false ? 'offline (only seen through the charger)' : online ? 'online' : 'unknown'}, charge level ${level === null ? 'unknown' : `${level} %`}`);
    }
    this.vehicleRejected = false;
    this.tibberReported = level; // this run only: what Tibber has now, not rounded
    // Tibber reads an online car's level itself: nothing is left to send.
    if (online === true) {
      this._clearLevelTimer();
      await this._setLevelProblem(null);
      if (this.levelPending) await this._setPendingLevel(null);
    }
    await this._updateCarWarning();
    await setIfChanged(this, {
      flex_battery_level: level === null ? null : Math.round(level),
      flex_tibber_online: online,
    });
    await this._chargingStatus(state);
  }

  /**
   * What the car does and whether smart charging is on, as Tibber says it. The
   * flow card runs when the charging status changes, not on the first one after
   * a start. "-" when Tibber sends none, so that an old status is not left.
   */
  async _chargingStatus(state) {
    const codeOf = (v) => (typeof v === 'string' && v ? v : null);
    const values = {};
    if ('chargingStatus' in state) {
      const code = codeOf(state.chargingStatus);
      values.flex_charging_status = code ? this._statusText('charging_status', code) : '-';
    }
    if ('smartChargingStatus' in state) {
      const code = codeOf(state.smartChargingStatus);
      values.flex_smart_charging_status = code ? this._statusText('smart_charging_status', code) : '-';
    }
    await setIfChanged(this, values);
    const code = codeOf(state.chargingStatus);
    if (!code) {
      if ('chargingStatus' in state) this.chargingCode = null; // Tibber sent none: unknown, not the old value (#36)
      return;
    }
    const changed = Boolean(this.chargingCode) && code !== this.chargingCode;
    this.chargingCode = code;
    if (!changed) return;
    await this.homey.flow.getDeviceTriggerCard('flex_charging_status_changed')
      .trigger(this, { status: values.flex_charging_status, status_code: code })
      .catch(this.error);
  }

  /** Translated status, or a readable version of a code the app does not know. */
  _statusText(group, code) {
    const key = `${group}.${code}`;
    const t = /^\w+$/.test(code) ? this.homey.__(key) : null;
    if (t && t !== key) return t;
    this._noteUnknownCode(group, code);
    return humanize(code);
  }

  /**
   * Names what a changed Tibber API lost (#6): in the list of unknown codes, and in a notification if the home's
   * setting is on (once for each field and day). Never throws: it must not hide the failure it reports.
   */
  async _reportApiChange(err) {
    try {
      await apiWatch.reportApiChange({
        device: this,
        home: homeById(this.homey, this.getData().homeId),
        err,
        dayKey: localDayKey(new Date(), this.homey.clock.getTimezone()),
        text: (field) => this.homey.__('notification.api_field_gone', { field }),
        send: (excerpt) => this.homey.notifications.createNotification({ excerpt }),
      });
      await this._showUnknownCodes();
    } catch (e) {
      this.error('API change report:', e.message);
    }
  }

  /** A code from Tibber without a translation (lib/unknownCodes.js). */
  _noteUnknownCode(group, code) {
    noteUnknown(this, group, code);
  }

  _knowsCode(group, code) {
    // A gone API field is forgotten at a restart; it is listed again if it is still gone.
    if (group === 'API field') return true;
    if (!/^\w+$/.test(code)) return false;
    const key = `${group}.${code}`;
    const text = this.homey.__(key);
    return Boolean(text) && text !== key;
  }

  /**
   * The unknown codes in the device settings, written when they change. Not from
   * where they are found: Homey allows no setSettings while settings are saved.
   */
  async _showUnknownCodes() {
    const text = unknownText(this) || '–';
    if (text === this.unknownShown) return;
    try {
      await this.setSettings({ unknown_codes: text });
      this.unknownShown = text; // not before: a failed write is tried again
    } catch (err) {
      this.error('Unknown codes:', err.message);
    }
  }

  /**
   * Tibber rejected or ended this car's state subscription. What the device shows
   * may now be old, so nothing is sent until Tibber reports the car again.
   */
  async onVehicleError(err) {
    if (this.getData().kind !== 'vehicle') return;
    this.log(`Tibber does not give this car's state: ${scrub(err.message, [this.getData().id, this.getData().homeId])}`);
    const home = this._home();
    if (home && home.noteQueryError) home.noteQueryError(this.vehicleRejected === true); // #22: per day on the home
    this.vehicleRejected = true;
    // Kept for "Copy diagnostics", also after Tibber reports the car again: it says why and when.
    const error = { text: scrub(err.message, [this.getData().id, this.getData().homeId]), at: Date.now() };
    await this.setStoreValue('carStateError', error).catch(this.error);
    await this._updateCarWarning();
  }

  // --- Which charger this car is selected on ---

  /** From the home device, after reading the chargers (lib/chargers.js). */
  async onChargers({ chargers, partial }) {
    if (this.getData().kind !== 'vehicle') return;
    const names = selectedOn(chargers, this.getData().id)
      .map((n) => n || this.homey.__('car.charger_unnamed'));
    // A charger is missing from the reading: the car may be selected on that one.
    if (partial && !names.length) {
      await this.onChargersFailed(new Error('A charger could not be read'));
      return;
    }
    this.chargerFailures = 0;
    this.chargerWarning = false;
    await this._updateCarWarning();
    await setIfChanged(this, { flex_charger: names.length ? names.join(', ') : '-' });
  }

  /** A failed reading keeps the last value. A changed API is shown at once. */
  async onChargersFailed(err) {
    if (this.getData().kind !== 'vehicle') return;
    this.chargerFailures = (this.chargerFailures || 0) + 1;
    if (!(err instanceof TibberApiChangedError) && this.chargerFailures < CHARGER_WARN_AFTER) return;
    this.chargerWarning = true;
    await this._updateCarWarning();
  }

  /** Flow condition "The car is selected on a charger". */
  async isSelectedOnCharger() {
    const home = this._home();
    if (!home) throw new Error(this.homey.__('error.no_home_device'));
    const { chargers, partial } = await home.getChargersNow();
    const selected = selectedOn(chargers, this.getData().id).length > 0;
    if (!selected && partial) throw new Error(this.homey.__('car.charger_unavailable'));
    return selected;
  }

  /** Flow card "Select this car on the charger". chargerId: null for automatic. */
  async selectOnCharger(chargerId = null) {
    if (this.getData().kind !== 'vehicle') throw new Error(this.homey.__('car.charger_not_listed'));
    const home = this._home();
    if (!home) throw new Error(this.homey.__('error.no_home_device'));
    await home.selectCarOnCharger(this.getData().id, chargerId);
  }

  /** The card's charger list: automatic, then the chargers that offer this car. */
  async chargerChoices() {
    const choices = [{ id: '', name: this.homey.__('car.charger_auto') }];
    const home = this._home();
    if (!home) return choices;
    try {
      const { chargers } = await home.getChargersNow();
      for (const c of chargers) {
        if (c.vehicles.some((v) => v.id === this.getData().id)) {
          choices.push({ id: c.id, name: c.name || this.homey.__('car.charger_unnamed') });
        }
      }
    } catch (err) {
      this.log(`Charger list: ${err.message}`);
    }
    return choices;
  }

  // --- #85: send the car's charge level to Tibber (offline cars only) ---

  /**
   * From the flow card "Set the car's charge level in Tibber to … %". Tibber only
   * uses it for a car it has no contact with (isAlive false), so the card refuses
   * otherwise. Never sent when Tibber already has that level (Tibber answers with an error). Sent only when it changed and at most every 5 min; a newer value
   * within those 5 min is sent when they have passed. A level that could not be
   * sent is tried again every 5 min until it is PENDING_MAX_AGE_MS old.
   */
  async setTibberBatteryLevel(value) {
    if (this.getData().kind !== 'vehicle') throw new Error(this.homey.__('car.level_not_car'));
    const level = levelOf(value);
    if (level === null) throw new Error(this.homey.__('car.level_invalid'));
    if (this.vehicleRejected) throw new Error(this.homey.__('car.level_rejected'));
    const online = this._tibberOnline();
    if (online === true) throw new Error(this.homey.__('car.level_online'));
    if (online !== false) throw new Error(this.homey.__('car.level_unknown'));
    const home = this._home();
    if (!home || !home.client || home.problem) throw new Error(this.homey.__('error.no_home_device'));

    const job = { level, since: Date.now() };
    // One send at a time: it takes care of a newer level when it is done.
    if (this._isSendingLevel()) {
      await this._setPendingLevel(job);
      return;
    }
    const plan = this._levelPlan(level);
    const has = this._tibberHasLevel(level);
    if (has) await this._noteTibberHas(level);
    if (has || plan.action === 'skip') {
      this._clearLevelTimer();
      await this._setLevelProblem(null);
      await this._setPendingLevel(null);
      await this._updateCarWarning();
      return;
    }
    if (plan.action === 'send') {
      this.levelPending = job;
      await this._sendTibberLevel(home);
      return;
    }
    // Within 5 min of the last one: send the newest value when they have passed.
    this._scheduleTibberLevel(plan.at);
    await this._setPendingLevel(job);
    if (this.levelProblem === 'gave_up') await this._setLevelProblem(null); // a new level waits
    await this._updateCarWarning();
  }

  /** Whether Tibber's own figure for the car is this level: sending it again gives an error. */
  _tibberHasLevel(level) {
    return Boolean(this.vehicleSeen) && !this.vehicleRejected && this.tibberReported === level;
  }

  /** Kept as the last level sent, so an earlier one is not taken for unchanged. The 5 minutes stay as they were. */
  async _noteTibberHas(level) {
    const sent = this.getStoreValue('tibberLevel') || {};
    await this.setStoreValue('tibberLevel', { ...sent, level }).catch(this.error);
  }

  /** levelSendPlan, with the 5 minutes counted from the last attempt, failed ones too. */
  _levelPlan(level) {
    const sent = this.getStoreValue('tibberLevel') || {};
    const times = [sent.at, this.getStoreValue('tibberAttemptAt')].filter((x) => typeof x === 'number');
    return levelSendPlan({
      level,
      lastSent: sent.level,
      lastSentAt: times.length ? Math.max(...times) : undefined,
      now: Date.now(),
    });
  }

  async _setLevelProblem(problem) {
    this.levelProblem = problem;
    await this.setStoreValue('tibberProblem', problem).catch(this.error);
  }

  _tibberOnline() {
    return this.hasCapability('flex_tibber_online') ? this.getCapabilityValue('flex_tibber_online') : null;
  }

  _isSendingLevel() {
    return typeof this.levelSending === 'number';
  }

  /** The level waiting to be sent, { level, since } or null. Stored, so a restart keeps it. */
  async _setPendingLevel(job) {
    this.levelPending = job;
    await this.setStoreValue('tibberPending', job).catch(this.error);
  }

  _clearLevelTimer() {
    if (this.levelTimer) this.homey.clearTimeout(this.levelTimer);
    this.levelTimer = null;
  }

  _scheduleTibberLevel(at) {
    this._clearLevelTimer();
    if (this.stopped) return;
    this.levelTimer = this.homey.setTimeout(() => {
      this.levelTimer = null;
      this._flushTibberLevel().catch((err) => this.error('Charge level:', err.message));
    }, Math.max(0, at - Date.now()));
  }

  /** The timer: send the waiting level, if it still may and should be sent. */
  async _flushTibberLevel() {
    const job = this.levelPending;
    if (!job || this._isSendingLevel()) return;
    if (Date.now() - job.since > PENDING_MAX_AGE_MS) {
      this.log(`Gave up sending the car's charge level to Tibber: ${job.level} % is too old`);
      await this._setLevelProblem('gave_up');
      await this._setPendingLevel(null);
      await this._updateCarWarning();
      return;
    }
    // Check again: the car may have changed since the flow ran. After a restart the
    // stored value is old, so wait until Tibber has reported the car.
    const online = this.vehicleSeen && !this.vehicleRejected ? this._tibberOnline() : null;
    if (online === true) {
      await this._setLevelProblem(null);
      await this._setPendingLevel(null);
      await this._updateCarWarning();
      return;
    }
    const home = this._home();
    if (online !== false || !home || !home.client || home.problem) {
      this._scheduleTibberLevel(Date.now() + SEND_GAP_MS);
      return;
    }
    // Also after a restart: not sooner than 5 minutes after the last attempt.
    const plan = this._levelPlan(job.level);
    const has = this._tibberHasLevel(job.level);
    if (has) await this._noteTibberHas(job.level);
    if (!has && plan.action === 'later') {
      this._scheduleTibberLevel(plan.at);
      return;
    }
    if (has || plan.action === 'skip') {
      await this._setLevelProblem(null);
      await this._setPendingLevel(null);
      await this._updateCarWarning();
      return;
    }
    await this._sendTibberLevel(home);
  }

  /** Sends levelPending. On failure it is kept for a new try, and the error is thrown. */
  async _sendTibberLevel(home) {
    const job = this.levelPending;
    if (!job) return;
    this.levelSending = job.level; // set before the first await
    this._clearLevelTimer();
    const { homeId, id } = this.getData();
    try {
      await this._setPendingLevel(this.levelPending); // kept if the app restarts during the send
      await this.setStoreValue('tibberAttemptAt', Date.now());
      await home.client.query(SET_VEHICLE_SETTINGS, {
        vehicleId: id,
        homeId,
        settings: [{ key: 'offline.vehicle.batteryLevel', value: String(job.level) }],
      });
    } catch (err) {
      this.levelSending = null;
      // Tibber got this level meanwhile, so there is nothing to report or try again.
      if (this._tibberHasLevel(job.level) && (!this.levelPending || this.levelPending.level === job.level)) {
        await this._noteTibberHas(job.level);
        await this._setLevelProblem(null);
        await this._setPendingLevel(null);
        await this._updateCarWarning();
        return;
      }
      if (this.vehicleSeen && !this.vehicleRejected && this._tibberOnline() === true) {
        await this._setLevelProblem(null);
        await this._setPendingLevel(null);
      } else {
        this._scheduleTibberLevel(Date.now() + SEND_GAP_MS);
        await this._setPendingLevel(this.levelPending || job); // a newer one wins
        await this._setLevelProblem('failed');
      }
      await this._updateCarWarning();
      throw err;
    }
    const sent = { level: job.level, at: Date.now() };
    await this.setStoreValue('tibberLevel', sent).catch(this.error);
    this.levelSending = null;
    this.levelProblem = null;
    await this.setStoreValue('tibberProblem', null).catch(this.error);
    this.log(`Sent the car's charge level to Tibber: ${job.level} %`);
    // A newer level that arrived during the send waits its 5 minutes.
    const next = this.levelPending;
    if (next && next.level !== job.level) this._scheduleTibberLevel(sent.at + SEND_GAP_MS);
    else await this._setPendingLevel(null);
    await this._updateCarWarning();
    await this._showSentLevel(sent);
  }

  /** The last level sent, in the car's settings. */
  async _showSentLevel({ level, at }) {
    const time = dateFormat(localeFor(this.homey.i18n.getLanguage()), {
      timeZone: this.homey.clock.getTimezone(), day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(new Date(at));
    await this.setSettings({ tibber_level_state: `${level} % (${time})` })
      .catch(this.error);
  }

  /** At start: show the last level sent, and take up one that was still waiting. */
  async _restoreTibberLevel() {
    // A warning from before the restart is shown again only if its reason is stored.
    await this.unsetWarning().catch(this.error);
    this.carWarning = null;
    this.levelProblem = this.getStoreValue('tibberProblem') || null;
    await this._updateCarWarning();
    const sent = this.getStoreValue('tibberLevel');
    if (sent) await this._showSentLevel(sent);
    const job = this.getStoreValue('tibberPending');
    if (job) {
      this.levelPending = job;
      this._scheduleTibberLevel(Date.now() + RESTORED_LEVEL_DELAY_MS);
    }
  }

  async _checkUnavailable(gridState) {
    await this.unavailWatch.check(gridState, this.lastReason);
  }

  /** True while vacation mode (#6) is on for this device's home. */
  _onVacation() {
    return isVacation(this.homey, this.getData().homeId);
  }

  // --- Battery details ---

  /** Fetch battery details soon (battery only). Called when a Grid Rewards status changes. */
  pollSoon(why) {
    if (this.stopped || this.getData().kind !== 'battery' || this.pollSoonTimer) return;
    this.modePolls = 0; // a change of status is a likely moment for a change of mode: the next poll reads it (#31)
    const sinceLast = Date.now() - (this.lastPollAt || 0);
    const delay = Math.max(POLL_SOON_DELAY_MS, POLL_SOON_MIN_GAP_MS - sinceLast);
    this.log(`Fetching battery details in ${Math.round(delay / 1000)} s (${why})`);
    this.pollSoonTimer = this.homey.setTimeout(() => {
      this.pollSoonTimer = null;
      this._pollBattery().catch(this.error);
    }, delay);
  }

  async _pollBattery() {
    if (this.stopped) return;
    const home = this._home();
    // No home device, or it can't log in / the API changed: it already says so.
    if (!home || !home.client || home.problem) return;
    // A regular poll and a "soon" poll must not run at the same time.
    if (this.polling) return;
    this.polling = true;
    this.lastPollAt = Date.now();
    try {
      await this._pollBatteryNow(home);
    } finally {
      this.polling = false;
    }
  }

  async _pollBatteryNow(home) {
    const { homeId, id } = this.getData();

    let parsed = null;
    let failure = null;
    const now = Date.now();
    const dayStart = startOfLocalDay(now, this.homey.clock.getTimezone());
    try {
      const data = await home.client.query(BATTERY_QUERY, batteryVariables({
        homeId, batteryId: id, now, dayStart,
      }));
      if (isRecording(Homey.env)) {
        // To check units and new activity codes against a real battery (tools/extract-recording.js).
        this.log('[REC-BATTERY]', JSON.stringify({ t: now, tz: this.homey.clock.getTimezone(), data }));
      }
      parsed = parseBattery(data, { now });
      if (!parsed) failure = new Error('No battery data in the response');
    } catch (err) {
      failure = err;
    }
    if (failure) {
      await this._batteryFailed(failure);
      return;
    }
    // A kind in the timeline that the app does not read: a word that Tibber has changed (#6).
    for (const kind of parsed.unknownKinds || []) noteUnknown(this, 'timeline kind', kind);
    if (this.batteryFailures || this.batteryWarning) {
      this.log(`Battery details OK again after ${this.batteryFailures} failed poll(s)`);
      await this.unsetWarning().catch(this.error);
      this.modeWarning = false; // gone too; set again below if the mode still fails
    }
    this.batteryFailures = 0;
    this.batteryWarning = false;
    // A list that Tibber leaves out (null) says nothing: what was read before stays.
    if (parsed.hasTimeline) {
      this.plan = parsed.plan;
      this.planAt = Date.now();
    }
    await applyCurrency(this, SAVINGS_CAPABILITIES, parsed.unit);
    await setMoneyUnit(this, SAVINGS_PART_CAPABILITIES, parsed.unit);

    const activityText = parsed.activity ? this._activityText(parsed.activity.code) : '-';
    const activityParts = this._activityParts(parsed.activity ? parsed.activity.code : '');
    await setIfChanged(this, {
      ...(parsed.hasActivity ? {
        battery_activity_type: activityParts.type,
        battery_activity_reason: activityParts.reason,
        battery_activity: activityText,
      } : {}),
      ...(parsed.hasTimeline ? { battery_next_activity: this._nextText(parsed.nextPlanned) } : {}),
      battery_savings_today: parsed.savingsToday,
      battery_savings_week: parsed.savingsWeek,
      battery_savings_month: parsed.savingsMonth,
    });
    await this._setSavingsParts(parsed.savingsParts);
    await this._clearSavings(parsed.savingsEmpty);
    if (home.refreshBenefit) await home.refreshBenefit({ force: true }).catch(this.error); // "Benefit today" has them (#3)

    // A report only: its failure must not stop the rest of the poll.
    await this._checkEnergyUnit(parsed, { now, dayStart }).catch(this.error);
    await this._measureLoss(parsed, { now, dayStart }).catch(this.error);

    // Without the list, the quarters read before stay: a waiting session's net is estimated from them.
    if (parsed.hasTimeline) {
      // For each quarter, when its present values were first seen: one seen in one fetch only is not final (#12).
      this.lastActual = this._markSeen(parsed.actual, now);
      if (this._seenChanged) {
        this._seenChanged = false;
        await this.setStoreValue('quarterSeen', Object.fromEntries(this._quarterSeen)).catch(this.error);
      }
      this.lastActualAt = now; // when the request was sent
      this._noteChargeLevel(parsed.actualSoc);
    }
    await this._recordPower(parsed.actual, now).catch(this.error); // before the break-even, which uses it
    if (home.retryProfit) home.retryProfit();
    await this._showBreakEven(home, now).catch(this.error);
    // Without both lists the day's hours or energy would be written as 0.
    if (parsed.hasActivity && parsed.hasTimeline) await this._updateBatteryDay(home, parsed, { now, dayStart });
    await this._closePreviousDay(home, { now, dayStart }).catch((err) => this.error('the day before:', err));
    this._notifyBatteryWidgets();

    if (parsed.hasActivity) await this._updateActivity(parsed.activity ? parsed.activity.code : '', activityText);

    await this._pollOperationMode(home);
    await this._showUnknownCodes();
  }

  /** Tells the widgets only when what they show of the battery has changed, not on every poll. */
  _notifyBatteryWidgets() {
    const home = this._home();
    const shown = JSON.stringify([
      this.plan, this.breakEvenCurve, home && home.getPrices ? home.getPrices() : null, // the chart's price line
      ...['battery_activity', 'battery_savings_today']
        .map((cap) => (this.hasCapability(cap) ? this.getCapabilityValue(cap) : null)),
    ]);
    if (shown === this.widgetsShown) return;
    this.widgetsShown = shown;
    notifyWidgets(this.homey, 'battery');
  }

  /**
   * The quarters with `since` added: the time of the first fetch that gave the quarter's present
   * values (#12). A value that changes starts again. Quarters older than a day are forgotten.
   */
  _markSeen(actual, now) {
    const seen = this._quarterSeen || (this._quarterSeen = new Map());
    const list = (actual || []).map((q) => {
      const sig = `${q.charged}|${q.discharged}`;
      const before = seen.get(q.time);
      if (!before || before.sig !== sig) {
        seen.set(q.time, { sig, since: now });
        this._seenChanged = true;
      }
      return { ...q, since: seen.get(q.time).since };
    });
    for (const [time] of seen) {
      if (Date.parse(time) < now - 24 * 3600 * 1000) {
        seen.delete(time);
        this._seenChanged = true;
      }
    }
    return list;
  }

  /** The activity's flow cards. Compared by code, never by the translated text. */
  async _updateActivity(code, activity) {
    const last = this.lastActivityCode;
    if (code === last) return;
    // Kept first: a flow started below may use the condition.
    this.lastActivityCode = code;
    await this.setStoreValue('activityCode', code).catch(this.error); // the cards still run
    if (last === null) return; // the first one is not a change
    const parts = this._activityParts(code);
    const tokens = {
      activity, activity_code: code, activity_type: parts.type, activity_reason: parts.reason,
    };
    await this.homey.flow.getDeviceTriggerCard('battery_activity_changed')
      .trigger(this, tokens).catch(this.error);
    const forGridRewards = (c) => directionOf(c) === 'discharging' && reasonOf(c) === 'gridRewards';
    if (forGridRewards(code) && !forGridRewards(last)) {
      await this.homey.flow.getDeviceTriggerCard('battery_discharging_for_grid_rewards')
        .trigger(this, tokens).catch(this.error);
    }
  }

  /**
   * For the flow condition. An error rather than a guess before the activity has
   * been read (null); '' means that Tibber gives none.
   */
  isActivity(code) {
    return this._readActivity() === code;
  }

  /** The conditions for the activity's two parts (#31). No activity is "no" to both. */
  isActivityType(type) {
    return typeOf(this._readActivity()) === type;
  }

  isActivityReason(reason) {
    const code = this._readActivity();
    return code !== '' && reasonOf(code) === reason;
  }

  _readActivity() {
    if (this.lastActivityCode === null) throw new Error(this.homey.__('error.activity_unknown'));
    return this.lastActivityCode;
  }

  /** Translated type and reason of an activity code; "-" for what it does not tell. */
  _activityParts(code) {
    const type = typeOf(code);
    return {
      type: type ? this.homey.__(`battery_type.${type}`) : '-',
      reason: code ? this.homey.__(`battery_reason.${reasonOf(code)}`) : '-',
    };
  }

  /**
   * The parts follow their total. Without a total both keep what they had. With
   * one, a part Tibber did not send is emptied, so that an old part is never shown
   * beside a new total.
   */
  async _setSavingsParts(parts) {
    const writes = [];
    for (const period of SAVINGS_PERIODS) {
      const sent = parts[period];
      if (!sent) continue;
      for (const [cap, value] of [
        [`battery_savings_own_${period}`, sent.own],
        [`battery_savings_gridrewards_${period}`, sent.gridRewards],
      ]) {
        if (this.hasCapability(cap) && (this.getCapabilityValue(cap) ?? null) !== value) {
          writes.push(this.setCapabilityValue(cap, value).catch(this.error));
        }
      }
    }
    await Promise.all(writes);
  }

  /** Show "-" for a period Tibber sent without figures: setIfChanged skips null. */
  async _clearSavings(periods) {
    const caps = periods.flatMap((p) => [
      `battery_savings_${p}`, `battery_savings_own_${p}`, `battery_savings_gridrewards_${p}`,
    ]);
    await Promise.all(caps
      .filter((cap) => this.hasCapability(cap) && (this.getCapabilityValue(cap) ?? null) !== null)
      .map((cap) => this.setCapabilityValue(cap, null).catch(this.error)));
  }

  // --- Check of the energy's unit (idea #36). A report only. ---

  async _checkEnergyUnit(parsed, { now, dayStart }) {
    const sample = energyCheck.sampleOf({ flow: parsed.actual, soc: parsed.actualSoc, now });
    const date = localDayKey(new Date(dayStart + 12 * 3600 * 1000), this.homey.clock.getTimezone());
    const kept = this.getStoreValue('kwhSample') || null;
    const best = energyCheck.keepBest(kept, sample, date);
    if (best !== kept) await this.setStoreValue('kwhSample', best);
    await this._showKwhCheck();
  }

  // --- The battery's real loss (#16), measured from Tibber's quarters. A suggestion only. ---

  /** Today's aligned sample (lib/batteryLoss.js), kept per day for 30 days; saved only when it changes. */
  async _measureLoss(parsed, { now, dayStart }) {
    const tz = this.homey.clock.getTimezone();
    const date = localDayKey(new Date(dayStart + 12 * 3600 * 1000), tz);
    const sample = batteryLoss.sampleOf({
      flow: parsed.actual, soc: parsed.actualSoc, now, from: dayStart, to: startOfLocalDay(dayStart + 26 * 3600 * 1000, tz),
    });
    const kept = this.getStoreValue('lossSamples') || [];
    // No quarter at all (a list that Tibber left out) does not remove what today already had.
    const next = sample.quarters > 0 || !kept.some((s) => s.date === date) ? batteryLoss.keep(kept, date, sample) : kept;
    if (JSON.stringify(next) !== JSON.stringify(kept)) await this.setStoreValue('lossSamples', next);
    await this._showLossCheck();
  }

  /** The measured loss, or why there is none yet: { loss, percent, days, charged } or { unclear, ... }. */
  _lossResult(capacity = this._capacity()) {
    const v = energyCheck.verdict(this.getStoreValue('kwhSample'), capacity);
    // The samples count Tibber's figure as Wh per quarter: only a check that fits Wh lets a figure through.
    return batteryLoss.lossOf(this.getStoreValue('lossSamples'), capacity, v ? v.fits && v.unit === 'Wh' : null);
  }

  _lossCheckText(capacity = this._capacity(), setting = this.getSetting('battery_loss')) {
    const r = this._lossResult(capacity);
    if (r.unclear === 'capacity') return this.homey.__('loss_check.off');
    if (r.unclear === 'unit') return this.homey.__('loss_check.unit');
    if (r.unclear === 'range') return this.homey.__('loss_check.range', { percent: r.percent });
    if (r.unclear === 'days') {
      return this.homey.__('loss_check.waiting', {
        days: r.days, min_days: batteryLoss.MIN_DAYS, charged: r.charged, min_kwh: batteryLoss.MIN_CHARGED,
      });
    }
    return this.homey.__('loss_check.result', {
      percent: r.percent, days: r.days, charged: r.charged, setting: Number.isFinite(Number(setting)) ? Number(setting) : 0,
    });
  }

  /** The result in the battery's settings, written only when it changes (never from inside onSettings). */
  async _showLossCheck(capacity = this._capacity(), setting = this.getSetting('battery_loss')) {
    if (this.getData().kind !== 'battery') return;
    const text = this._lossCheckText(capacity, setting);
    if (text === this.lossCheckShown) return;
    try {
      await this.setSettings({ loss_check: text });
      this.lossCheckShown = text;
    } catch (err) {
      this.error('Loss check:', err.message);
    }
  }

  _capacity(value = this.getSetting('battery_capacity')) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  _kwhCheckText(capacity) {
    if (!capacity) return this.homey.__('kwh_check.off');
    const v = energyCheck.verdict(this.getStoreValue('kwhSample'), capacity);
    if (!v) return this.homey.__('kwh_check.waiting', { needed: energyCheck.MIN_SWING });
    return this.homey.__(v.fits ? 'kwh_check.match' : 'kwh_check.unclear', {
      unit: v.unit, percent: v.percent, swing: v.swing, date: v.date,
    });
  }

  /** The result in the battery's settings, written only when it changes. */
  async _showKwhCheck(capacity = this._capacity()) {
    const text = this._kwhCheckText(capacity);
    if (text === this.kwhCheckShown) return;
    try {
      await this.setSettings({ kwh_check: text });
      this.kwhCheckShown = text; // not before: a failed write is tried again
    } catch (err) {
      this.error('kWh check:', err.message);
    }
  }

  /** (Re)start the read of the battery, at the interval chosen in the settings (#10). */
  _startBatteryTimer(minutes) {
    if (this.batteryTimer) this.homey.clearInterval(this.batteryTimer);
    if (this.stopped) return;
    this.batteryTimer = this.homey.setInterval(() => this._pollBattery().catch(this.error), pollIntervalMs(minutes));
  }

  async onSettings({ newSettings, changedKeys }) {
    // The automatic pause turned on or off: its observation starts again, so the table on the Battery tab (#17)
    // shows only the days of this period, and an old "would be paused" does not carry over.
    if (changedKeys.includes('auto_pause') && this.getData().kind === 'battery') {
      this.autoPause = null;
      this.autoPauseSavedAt = 0;
      await this.setStoreValue('autoPause', null).catch(this.error);
    }
    if (changedKeys.includes('car_kw') && this.getData().kind === 'vehicle') {
      // Homey does not allow setSettings while the settings are being saved.
      if (this.carKwTimer) this.homey.clearTimeout(this.carKwTimer);
      this.carKwTimer = this.homey.setTimeout(() => {
        this.carKwTimer = null;
        this._showCarKwCheck(newSettings.car_kw).catch(this.error);
      }, 1000);
    }
    if (changedKeys.includes('poll_minutes') && this.getData().kind === 'battery') {
      this._startBatteryTimer(newSettings.poll_minutes);
    }
    if (!changedKeys.some((k) => k === 'battery_capacity' || k === 'battery_loss') || this.getData().kind !== 'battery') return;
    // Homey does not allow setSettings while the settings are being saved.
    if (this.kwhTimer) this.homey.clearTimeout(this.kwhTimer);
    this.kwhTimer = this.homey.setTimeout(() => {
      this.kwhTimer = null;
      this._showKwhCheck(this._capacity(newSettings.battery_capacity)).catch(this.error);
      this._showLossCheck(this._capacity(newSettings.battery_capacity), newSettings.battery_loss).catch(this.error);
    }, 1000);
  }

  // --- The battery's day (#29, #48) ---

  _batteryDaysKey() {
    const { homeId, id } = this.getData();
    return `batterydays:${homeId}:${id}`;
  }

  /** Finished days { date, hours, kwh, savings }, newest first, and today so far. */
  getBatteryDays() {
    const today = this.getStoreValue('batteryDay');
    let done = this.homey.settings.get(this._batteryDaysKey()) || [];
    // The day that ended and waits for its last quarters is shown meanwhile.
    const ended = this.getStoreValue('batteryPrevDay');
    if (ended && !done.some((d) => d.date === ended.date)) done = [ended, ...done];
    return { today: today || null, days: done };
  }

  async _updateBatteryDay(home, parsed, { now, dayStart }) {
    const tz = this.homey.clock.getTimezone();
    const dayKey = localDayKey(new Date(dayStart + 12 * 3600 * 1000), tz);
    const dayEnd = startOfLocalDay(dayStart + 26 * 3600 * 1000, tz);
    const stats = dayStats({
      intervals: parsed.intervals, flow: parsed.actual, dayStart, dayEnd, now,
    });
    const today = {
      date: dayKey, hours: stats.hours, kwh: stats.kwh, savings: parsed.savingsToday,
    };
    const prev = this.getStoreValue('batteryDay');

    // A new day: the previous one waits until its last quarters are final (_closePreviousDay).
    if (prev && prev.date && prev.date !== dayKey) {
      const waiting = this.getStoreValue('batteryPrevDay');
      // Still an older one waiting (no poll since it ended): this is its last chance.
      if (waiting && waiting.date !== prev.date) await this._closeDay(home, waiting, { now, giveUp: true });
      await this.setStoreValue('batteryPrevDay', prev);
      this.dayRetryAt = 0;
    }
    if (JSON.stringify(prev) !== JSON.stringify(today)) await this.setStoreValue('batteryDay', today);

    await setIfChanged(this, {
      battery_hours_grid_rewards: stats.hours.gridRewards,
      battery_hours_price: stats.hours.price,
      battery_hours_solar: stats.hours.solar,
      battery_charged_today: stats.kwh.charged,
      battery_discharged_today: stats.kwh.discharged,
    });
  }

  /** Finishes the day that ended, once its last quarters are final. */
  async _closePreviousDay(home, { now, dayStart }) {
    const waiting = this.getStoreValue('batteryPrevDay');
    if (!waiting || now - dayStart < DAY_FINAL_AFTER_MS || now < (this.dayRetryAt || 0)) return;
    const done = await this._closeDay(home, waiting, { now, giveUp: now - dayStart >= DAY_GIVE_UP_MS });
    if (!done) this.dayRetryAt = now + DAY_RETRY_MS;
  }

  /**
   * The day is read again from its own midnight: the last poll before midnight lacks the last quarters,
   * and after a restart it can be hours old. The same answer gives the whole day's loss sample. The
   * savings stay as last seen: Tibber's "today" is the new day by now. False: no answer yet, try again.
   */
  async _closeDay(home, waiting, { now, giveUp }) {
    const tz = this.homey.clock.getTimezone();
    let from = startOfLocalDay(Date.parse(`${waiting.date}T12:00:00Z`), tz);
    // At UTC+12 and east, noon UTC is already the next day.
    if (localDayKey(new Date(from + 12 * 3600 * 1000), tz) > waiting.date) from = startOfLocalDay(from - 3600 * 1000, tz);
    const to = startOfLocalDay(from + 26 * 3600 * 1000, tz);
    let day = waiting;
    if (now - from < DAY_REFETCH_MAX_MS) {
      const { homeId, id } = this.getData();
      let parsed = null;
      try {
        parsed = parseBattery(await home.client.query(BATTERY_QUERY, batteryVariables({
          homeId, batteryId: id, now, dayStart: from,
        })), { now });
      } catch (err) {
        this.log(`The day before could not be read again: ${err.message}`);
      }
      // An answer without a single quarter of that day says nothing about it.
      const answered = Boolean(parsed) && parsed.actual.some((q) => Date.parse(q.time) >= from && Date.parse(q.time) < to);
      if (!answered && !giveUp) return false;
      if (answered) {
        const stats = dayStats({
          intervals: parsed.intervals, flow: parsed.actual, dayStart: from, dayEnd: to, now,
        });
        day = { ...waiting, hours: largest(waiting.hours, stats.hours), kwh: largest(waiting.kwh, stats.kwh) };
        const sample = batteryLoss.sampleOf({
          flow: parsed.actual, soc: parsed.actualSoc, now, from, to,
        });
        const kept = this.getStoreValue('lossSamples') || [];
        const before = kept.find((x) => x.date === waiting.date);
        if (!before || sample.quarters >= before.quarters) {
          await this.setStoreValue('lossSamples', batteryLoss.keep(kept, waiting.date, sample)).catch(this.error);
          await this._showLossCheck().catch(this.error);
        }
      }
    }
    await this._finishBatteryDay(day);
    return true;
  }

  async _finishBatteryDay(day) {
    const key = this._batteryDaysKey();
    const rest = (this.homey.settings.get(key) || []).filter((d) => d.date !== day.date);
    this.homey.settings.set(key, [day, ...rest].slice(0, BATTERY_DAYS_MAX));
    // No longer waiting, before the card: a restart during a flow must not send it again.
    await this.unsetStoreValue('batteryPrevDay');
    await this.homey.flow.getDeviceTriggerCard('battery_daily_summary').trigger(this, {
      date: day.date,
      hours_grid_rewards: day.hours.gridRewards,
      hours_price: day.hours.price,
      hours_solar: day.hours.solar,
      charged_kwh: day.kwh.charged,
      discharged_kwh: day.kwh.discharged,
      savings: typeof day.savings === 'number' ? day.savings : 0,
      // A number token cannot be empty: this says whether 0 means "no savings" or "not known".
      savings_known: typeof day.savings === 'number',
    }).catch(this.error);
  }

  // --- Did the sessions pay off? (#87) ---

  /**
   * The charger's real power (#26) from a flow: the profit estimate of the car's sessions
   * uses it instead of the setting while it is less than a day old. Kept in memory at once
   * and saved at most every 10 minutes, so a flow that runs often does not write all the time.
   */
  async setChargerPower(watts) {
    const w = Number(watts);
    if (!Number.isFinite(w) || w <= 0 || w > 50000) throw new Error(this.homey.__('error.charger_power'));
    const now = Date.now();
    // The latest value counts at once; it is saved at most every 10 minutes, so a flow with a
    // power that changes all the time does not write all the time.
    this.chargerNow = { watts: w, at: now };
    const saved = this.getStoreValue('chargerPower');
    if (saved && now - this.chargerSavedAt < 10 * 60 * 1000) return;
    this.chargerSavedAt = now;
    await this.setStoreValue('chargerPower', { watts: w, at: now });
  }

  /**
   * The charger's total energy meter (kWh, counting up) from a flow. The readings are kept for 48 hours, and the energy
   * of a car's session is the meter at its end minus the meter at its start (lib/chargerMeter.js). Kept in memory
   * at once and saved at most every 5 minutes, and when the device stops.
   */
  async setChargerMeter(kwh) {
    // Only a number (or text of one): an empty token must not count as 0 and wipe the readings.
    const v = typeof kwh === 'string' && kwh.trim() !== '' ? Number(kwh) : kwh;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Error(this.homey.__('error.charger_meter'));
    const now = Date.now();
    this.chargerMeter = addMeterReading(this.chargerMeter || this.getStoreValue('chargerMeter') || [], now, v);
    await this._keepChargePeaks().catch(this.error);
    if (now - (this.chargerMeterSavedAt || 0) < 5 * 60 * 1000) return;
    this.chargerMeterSavedAt = now;
    await this.setStoreValue('chargerMeter', this.chargerMeter);
  }

  /**
   * The highest charging power per day that the meter shows (#13), kept for 14 days and saved only when it changes;
   * then the suggestion in the settings is updated. The setting car_kw is never changed by the app.
   */
  async _keepChargePeaks() {
    const tz = this.homey.clock.getTimezone();
    const kept = this.getStoreValue('chargePeaks') || {};
    const yesterday = localDayKey(new Date(startOfLocalDay(Date.now(), tz) - 1), tz);
    const next = keepPeaks(kept, dayPeaks(this.chargerMeter || [], (ms) => localDayKey(new Date(ms), tz)), yesterday);
    if (JSON.stringify(next) === JSON.stringify(kept)) return;
    await this.setStoreValue('chargePeaks', next);
    await this._showCarKwCheck();
  }

  _carKwCheckText(setting = this.getSetting('car_kw')) {
    const s = suggestedKw(this.getStoreValue('chargePeaks'));
    if (!s) return this.homey.__('car_kw_check.waiting');
    const v = Number(setting);
    return this.homey.__('car_kw_check.result', { kw: s.kw, days: s.days, setting: Number.isFinite(v) && v > 0 ? v : 11 });
  }

  /** The suggestion in the car's settings, written only when it changes (never from inside onSettings). */
  async _showCarKwCheck(setting = this.getSetting('car_kw')) {
    if (this.getData().kind !== 'vehicle') return;
    const text = this._carKwCheckText(setting);
    if (text === this.carKwCheckShown) return;
    try {
      await this.setSettings({ car_kw_check: text });
      this.carKwCheckShown = text;
    } catch (err) {
      this.error('Charging power check:', err.message);
    }
  }

  /** kWh that the charger gave between two times, or null without readings that cover them. */
  chargerEnergy(from, to) {
    return energyBetween(this.chargerMeter || this.getStoreValue('chargerMeter') || [], from, to);
  }

  /** The car's charging power in kW: the charger's, if a flow gave it today, else the setting. */
  chargerKw() {
    const p = this.chargerNow || this.getStoreValue('chargerPower');
    if (p && Number.isFinite(p.watts) && p.watts > 0 && Date.now() - p.at < 24 * 60 * 60 * 1000) return p.watts / 1000;
    const v = Number(this.getSetting('car_kw'));
    return Number.isFinite(v) && v >= 0 && v ? v : 11;
  }

  /** What the profit estimate needs from this device. */
  profitInput() {
    const n = (key, fallback) => numberOr(this.getSetting(key), fallback);
    return {
      kind: this.getData().kind,
      actual: this.lastActual || [],
      actualAt: this.lastActualAt || 0,
      wear: n('battery_wear', 0.5),
      demandCharge: n('demand_charge', 0),
      // Percent of the energy charged that is lost in the battery: a battery's setting only, a car has no loss.
      loss: this.getData().kind === 'battery' ? Math.min(n('battery_loss', 0), 90) / 100 : 0,
      carKw: this.chargerKw(),
      carEnergy: this.getData().kind === 'vehicle' ? (from, to) => this.chargerEnergy(from, to) : null,
    };
  }

  /**
   * Keeps the highest discharge power of the day (#15), for the hours that the capacity lasts in the break-even.
   * Written only when it rises or a day passes, not on every poll.
   */
  async _recordPower(actual, now) {
    const tz = this.homey.clock.getTimezone();
    const before = this.getStoreValue('dischargeDays') || {};
    const days = batteryPower.recordPeak(before, localDayKey(new Date(now), tz), batteryPower.dischargePeakKw(actual, ENERGY_PER_QUARTER));
    if (JSON.stringify(days) !== JSON.stringify(before)) await this.setStoreValue('dischargeDays', days);
  }

  /** The power used for the break-even: { kw, measured } (the highest of the last 14 days, else 5 kW). */
  _dischargePower() {
    return batteryPower.powerOf(this.getStoreValue('dischargeDays'));
  }

  /**
   * The lowest reward per kWh that pays off now (#11). Only with the personal token (prices) on the
   * home. The capacity gives how many hours the energy covers; without it, one hour. The energy per
   * quarter (see the kWh check) is not used here, only the capacity setting.
   */
  async _showBreakEven(home, now) {
    const cap = 'battery_break_even';
    const prices = home.getPrices ? home.getPrices() : [];
    if (!home.priceClient || !prices.length) {
      this._breakEvenPrev = null;
      this.breakEvenCurve = [];
      if (this.hasCapability(cap)) await this.removeCapability(cap).catch(this.error);
      if (this._moneyUnits) delete this._moneyUnits[cap]; // the unit is set again when it comes back
      await this._showStoredValue(home, null);
      return;
    }
    const tz = this.homey.clock.getTimezone();
    const dayEnd = startOfLocalDay(startOfLocalDay(now, tz) + 26 * 3600 * 1000, tz);
    const capacity = this._capacity();
    const { loss } = this.profitInput();
    // A number, or a function of the time when the home has a night fee (#2).
    const fee = Number(home.getSetting && home.getSetting('grid_fee'));
    const gridFee = home.gridFeeSchedule ? home.gridFeeSchedule() : (Number.isFinite(fee) && fee >= 0 ? fee : 0);
    // One set of inputs for the value and the curve; the hours come from the measured discharge power, else 5 kW (#15).
    const inputs = {
      prices,
      now,
      dayEnd,
      wear: numberOr(this.getSetting('battery_wear'), 0.5),
      hours: batteryPower.hoursFor(capacity, this._dischargePower().kw),
      loss,
      gridFee,
    };
    const value = breakEven(inputs);
    this.breakEvenCurve = breakEvenCurve(inputs);
    if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    await setMoneyUnit(this, [cap], `${home.getCurrencyUnit ? home.getCurrencyUnit() : 'kr'}/kWh`);
    // No value (prices do not cover now): an empty tile, not an old number.
    if (value === null) await this.setCapabilityValue(cap, null).catch(this.error);
    else await setIfChanged(this, { [cap]: value });
    await this._showStoredValue(home, value, capacity);
    await this._fireBreakEven(value);
    await this._autoPauseObserve(home, value, now).catch(this.error);
  }

  /** Keeps the newest real charge level of the battery's timeline (percent), with the time of its quarter (#18). */
  _noteChargeLevel(actualSoc) {
    let newest = null;
    for (const item of actualSoc || []) {
      const at = Date.parse(item && item.time);
      if (Number.isFinite(at) && typeof item.soc === 'number' && Number.isFinite(item.soc) && (!newest || at > newest.at)) {
        newest = { level: item.soc, at };
      }
    }
    if (newest && (!this.chargeLevel || newest.at >= this.chargeLevel.at)) this.chargeLevel = newest;
  }

  /**
   * The battery's charge level in percent: the newest real level of the timeline when it is under two hours old, else the
   * capability of a car (a battery device has none), else null. The battery has no live level of its own in Tibber's answer.
   */
  _chargeLevel() {
    const known = this.chargeLevel;
    if (known && Date.now() - known.at < 2 * 3600 * 1000) return known.level;
    const own = this.getCapabilityValue('flex_battery_level');
    return typeof own === 'number' ? own : null;
  }

  /**
   * What the energy in the battery is worth up to the break-even (#18): charge level × capacity × break-even.
   * A feeling, not an amount that can be taken out. Only with a break-even above 0, a capacity and a charge level;
   * otherwise the value is removed from the device, as the break-even is.
   */
  async _showStoredValue(home, breakEvenValue, capacity = this._capacity()) {
    const cap = 'battery_stored_value';
    const level = this._chargeLevel();
    const worth = storedValue(level, capacity, breakEvenValue);
    if (worth === null) {
      // The tile goes only with the break-even (no token, or no prices at all). Otherwise it stays and is empty: removing and
      // adding a capability on an ordinary poll costs a change of the device on Homey each time.
      if (!this.hasCapability('battery_break_even')) {
        if (this.hasCapability(cap)) await this.removeCapability(cap).catch(this.error);
        if (this._moneyUnits) delete this._moneyUnits[cap];
      } else if (this.hasCapability(cap)) {
        await this.setCapabilityValue(cap, null).catch(this.error);
      }
      return;
    }
    if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    await setMoneyUnit(this, [cap], home.getCurrencyUnit ? home.getCurrencyUnit() : 'kr');
    await setIfChanged(this, { [cap]: worth });
  }

  /**
   * Automatic pause (#14), the OBSERVING stage (lib/autoPause.js): says what the app would do with the break-even, and
   * counts the hours it would have paused. It NEVER calls setOperationMode and writes nothing to Tibber.
   * Only with the setting "Automatic pause" on "observe". The state is kept in the store: whether it would be paused,
   * since when, the times of the changes, and the minutes paused per day.
   */
  async _autoPauseObserve(home, value, now) {
    if (this.getSetting('auto_pause') !== 'observe' || this.getData().kind !== 'battery') return;
    const kept = this.autoPause || this.getStoreValue('autoPause');
    // A state of the wrong shape (an old or damaged store) is not used.
    const state = kept && Array.isArray(kept.changes) && kept.minutes && typeof kept.minutes === 'object' ? kept : {
      paused: false, since: 0, changes: [], minutes: {}, tickAt: 0, last: null,
    };
    const tz = this.homey.clock.getTimezone();
    const day = localDayKey(new Date(now), tz);
    // Time as if paused: from the last look, at most 15 minutes at a time (an app that was off counts for nothing).
    if (state.paused && state.tickAt) {
      const ms = Math.min(Math.max(0, now - state.tickAt), 15 * 60 * 1000);
      const before = Number(state.minutes[day]);
      state.minutes[day] = Math.round(((Number.isFinite(before) && before > 0 ? before : 0) + ms / 60000) * 10) / 10;
    }
    state.tickAt = now;
    const ref = autoPause.reference(autoPause.rewardPerKwh(home.getHistory ? home.getHistory() : [], this.getData().id));
    const decision = autoPause.decide({
      breakEven: value, reference: ref.value, paused: state.paused, since: state.since, changes: state.changes, now,
    });
    let changed = false;
    if (decision.action !== 'keep') {
      state.paused = decision.action === 'pause';
      state.since = now;
      state.changes = [...state.changes.filter((t) => now - t < 24 * 3600 * 1000), now];
      changed = true;
      this.log(`Automatic pause (observing only): the app would ${decision.action}: break-even ${value} against ${ref.value} (${ref.count} sessions). Nothing was changed.`);
    }
    state.last = {
      action: decision.action, reason: decision.reason, at: now, breakEven: value, reference: ref.value, sessions: ref.count,
    };
    // The day's highest break-even and its latest reference, for the chart on the Battery tab (#17).
    const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(state.levels)) state.levels = {};
    const lv = isObj(state.levels[day]) ? state.levels[day] : { high: null, ref: null };
    if (Number.isFinite(value)) lv.high = Number.isFinite(lv.high) ? Math.max(lv.high, value) : value;
    lv.ref = ref.value;
    state.levels[day] = lv;
    for (const k of Object.keys(state.minutes).sort().slice(0, -14)) delete state.minutes[k];
    for (const k of Object.keys(state.levels).sort().slice(0, -14)) delete state.levels[k];
    this.autoPause = state;
    // The card first: a failing save must not keep it back, since the change is already in memory.
    if (changed) {
      await this.homey.flow.getDeviceTriggerCard('battery_pause_advice').trigger(this, {
        advice: decision.action, break_even: Math.round(value * 100) / 100, reference: ref.value === null ? 0 : ref.value,
      }).catch(this.error);
    }
    // Saved when something changed, else at most every 10 minutes.
    if (changed || now - (this.autoPauseSavedAt || 0) >= 10 * 60 * 1000) {
      this.autoPauseSavedAt = now;
      await this.setStoreValue('autoPause', state).catch(this.error);
    }
  }

  /**
   * The observing stage per day for the Battery tab (#17), newest first: { date, hours, high, ref } for up to 14 days,
   * and whether it would be paused now. null when the setting is not on "observe" or nothing has been seen yet.
   * high: the day's highest break-even; ref: the reference at the day's last look (null: too few sessions).
   */
  getAutoPauseDays() {
    if (this.getSetting('auto_pause') !== 'observe' || this.getData().kind !== 'battery') return null;
    const state = this.autoPause || this.getStoreValue('autoPause');
    if (!state || !state.last || !state.minutes || typeof state.minutes !== 'object') return null;
    const levels = state.levels && typeof state.levels === 'object' ? state.levels : {};
    const num = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
    const days = [...new Set([...Object.keys(state.minutes), ...Object.keys(levels)])].sort().reverse().slice(0, 14);
    return {
      paused: Boolean(state.paused),
      reference: num(state.last.reference),
      sessions: Number.isFinite(state.last.sessions) ? state.last.sessions : 0,
      days: days.map((date) => ({
        date,
        hours: Math.round(((Number(state.minutes[date]) || 0) / 60) * 10) / 10,
        high: num(levels[date] && levels[date].high),
        ref: num(levels[date] && levels[date].ref),
      })),
    };
  }

  /** The line of the diagnostics for the observing stage of the automatic pause. */
  _autoPauseText(now = Date.now()) {
    if (this.getSetting('auto_pause') !== 'observe' || this.getData().kind !== 'battery') return 'off';
    const state = this.autoPause || this.getStoreValue('autoPause');
    if (!state || !state.last || !state.minutes || !Number.isFinite(state.last.at)) return 'observing, nothing seen yet';
    const days = Object.keys(state.minutes).sort();
    const today = localDayKey(new Date(now), this.homey.clock.getTimezone());
    const hours = (d) => Math.round(((state.minutes[d] || 0) / 60) * 10) / 10;
    const total = Math.round((days.reduce((t, d) => t + (state.minutes[d] || 0), 0) / 60) * 10) / 10;
    const l = state.last;
    return `observing only: would ${state.paused ? 'be paused' : 'run'} since ${state.since ? new Date(state.since).toISOString() : '-'}; last look ${new Date(l.at).toISOString()}: ${l.action} (${l.reason}), break-even ${Number.isFinite(l.breakEven) ? l.breakEven : 'unknown'}, reference ${l.reference === null ? 'none (' + l.sessions + ' sessions)' : l.reference + ' (' + l.sessions + ' sessions)'}; hours it would have paused: today ${hours(today)}, last 14 days ${total}`;
  }

  /**
   * The trigger "break-even passes a price" (#3). The card's own listener decides, for each flow,
   * whether the price lay between the last value and this one. The first value after a start
   * fires nothing: there is nothing to compare with.
   */
  async _fireBreakEven(value) {
    // A gap without a value (no price for the hour) keeps the last number, so a pass over it is not missed.
    if (!Number.isFinite(value)) return;
    const previous = this._breakEvenPrev;
    this._breakEvenPrev = value;
    if (!Number.isFinite(previous) || previous === value) return;
    await this.homey.flow.getDeviceTriggerCard('battery_break_even_crossed')
      .trigger(this, { break_even: Math.round(value * 100) / 100 }, { previous, value })
      .catch(this.error);
  }

  /** Net this month and the share of sessions that paid off, from the home device. */
  async onProfit(values) {
    if (!values) return;
    for (const cap of ['flex_net_month', 'flex_profitable_share']) {
      if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    }
    await setMoneyUnit(this, ['flex_net_month'], values.unit);
    await setIfChanged(this, { flex_net_month: values.net, flex_profitable_share: values.share });
  }

  /** No session of this month has a net yet: last month's figures do not stay. */
  async onNoProfit() {
    // Only a device that has had a net has the values.
    if (this.hasCapability('flex_net_month') && typeof this.getCapabilityValue('flex_net_month') === 'number') {
      await setIfChanged(this, { flex_net_month: 0 });
    }
    if (this.hasCapability('flex_profitable_share') && this.getCapabilityValue('flex_profitable_share') !== null) {
      await this.setCapabilityValue('flex_profitable_share', null).catch(this.error);
    }
  }

  /** The break-even for each hour left of the day (#7), [{ from, to, value }], for the plan's chart. */
  getBreakEvenCurve() {
    return this.breakEvenCurve || [];
  }

  /** The latest planned charge level (#15), for the settings page. */
  getPlan() {
    return { points: this.plan || [], updatedAt: this.planAt || null };
  }

  /**
   * A failed poll keeps the last values. A changed API is shown at once (it will not
   * fix itself); other errors only after BATTERY_WARN_AFTER failures in a row.
   */
  async _batteryFailed(err) {
    this.batteryFailures = (this.batteryFailures || 0) + 1;
    const home = this._home();
    if (home && home.noteQueryError) home.noteQueryError(this.batteryFailures > 1); // #22: per day on the home
    await this._rememberBatteryError(err);
    const apiChanged = err instanceof TibberApiChangedError;
    const warn = apiChanged || this.batteryFailures >= BATTERY_WARN_AFTER;
    this.log(`Battery details failed (${this.batteryFailures} in a row): ${err.message}`);
    if (apiChanged) await this._reportApiChange(err);
    if (!warn || this.batteryWarning) return;
    this.batteryWarning = true;
    this.error('Battery details:', err.message);
    await this.setWarning(this.homey.__(apiChanged ? 'error.api_changed' : 'error.battery_failed')).catch(this.error);
  }

  /** The latest failed poll, kept for the settings and the diagnostics. */
  async _rememberBatteryError(err) {
    const error = { text: scrub(err.message, [this.getData().id, this.getData().homeId]), at: Date.now() };
    await this.setStoreValue('lastError', error).catch(this.error);
    await this._showBatteryError();
  }

  async _showBatteryError() {
    const error = this.getStoreValue('lastError');
    if (!error) return;
    const time = dateFormat(localeFor(this.homey.i18n.getLanguage()), {
      timeZone: this.homey.clock.getTimezone(), dateStyle: 'short', timeStyle: 'short',
    }).format(new Date(error.at));
    await this.setSettings({ battery_last_error: this.homey.__('conn.error_at', { text: error.text, time }) })
      .catch(this.error);
  }

  /** For "Copy diagnostics" (lib/diagnostics.js): no names or ids. */
  getDiagnostics() {
    const error = this.getStoreValue('lastError');
    const common = {
      'grid rewards state': this.getCapabilityValue('grid_reward_state'),
      'available today': observedText(this.availability && this.availability.state, this._dayKey()),
      available: this.getAvailable(),
      'unknown codes': unknownText(this),
    };
    if (this.getData().kind !== 'battery') {
      return {
        ...common,
        'Tibber has contact with the car': this._tibberOnline(),
        'car state rejected': Boolean(this.vehicleRejected),
        'latest car state rejection': (() => {
          const e = this.getStoreValue('carStateError');
          return e ? `${iso(e.at)} ${e.text}` : null;
        })(),
        'charging status': this.chargingCode,
        'charger read failures': this.chargerFailures || 0,
        // The charger's meter from the flow (lib/chargerMeter.js): how many readings, and when the last value was given.
        'charger meter': (() => {
          const list = this.chargerMeter || this.getStoreValue('chargerMeter') || [];
          const last = list[list.length - 1];
          const quiet = this.meterSilence && this.meterSilence.silent ? `, SILENT for ${this.meterSilence.minutes} min while plugged in (profit uses minutes × charging power)` : '';
          return last ? `${list.length} readings, last ${last.kwh} kWh at ${new Date(last.to).toISOString()}${quiet}` : 'no readings';
        })(),
        // The highest power per day that the meter shows, and the suggestion (#13). The charger power card (#26) is apart:
        // it replaces car_kw for a day when a flow gives it; this is only shown, never applied.
        'charging power from meter (what the charger gave)': (() => {
          const s = suggestedKw(this.getStoreValue('chargePeaks'));
          return s ? `suggests ${s.kw} kW (median of ${s.days} days: ${JSON.stringify(this.getStoreValue('chargePeaks'))}); setting ${this.getSetting('car_kw')} kW` : 'no charge seen yet';
        })(),
        'charger power card': (() => {
          const p = this.chargerNow || this.getStoreValue('chargerPower');
          if (!p || !Number.isFinite(p.watts)) return 'not used';
          const fresh = Date.now() - p.at < 24 * 60 * 60 * 1000;
          return `${p.watts} W at ${new Date(p.at).toISOString()} (${fresh ? 'used instead of car_kw, for 24 h' : 'older than 24 h: not used'})`;
        })(),
      };
    }
    return {
      ...common,
      'failed polls in a row': this.batteryFailures || 0,
      'latest error': error ? `${iso(error.at)} ${error.text}` : null,
      'latest poll': iso(this.lastPollAt),
      'operation mode': this.getStoreValue('operationMode') || null,
      'operation mode error': this.modeError || null,
      "Tibber's smart mode field": this.tibberSmart ?? null,
      'capacity entered': this._capacity() > 0,
      // The power that the break-even's hours are counted with: kW, and whether it was measured or is the 5 kW default (#15).
      'break-even discharge power': (({ kw, measured }) => `${Math.round(kw * 10) / 10} kW (${measured ? 'measured' : 'default'})`)(this._dischargePower()),
      'automatic pause': this._autoPauseText(),
      'kWh check': energyCheck.verdict(this.getStoreValue('kwhSample'), this._capacity()),
      // The measured loss (#16): a suggestion; the setting battery_loss is never changed by the app.
      'measured loss': (({ samples, r }) => `${JSON.stringify(r)}; ${samples} days kept; setting ${this.getSetting('battery_loss') || 0} %`)({ samples: (this.getStoreValue('lossSamples') || []).length, r: this._lossResult() }),
    };
  }

  // --- The battery's operation mode. Only the flow card writes it to Tibber. ---

  /** A failure keeps the last known mode. Each new error is logged once. */
  async _pollOperationMode(home) {
    // Read on every third poll only (#31): a change of mode in Tibber then shows up a little later, and the app asks
    // Tibber a third fewer times. The first read, a mode not yet known and a read that failed are not thinned out.
    this.modePolls = (this.modePolls || 0) + 1;
    if (this.getStoreValue('operationMode') && !this.modeError && (this.modePolls - 1) % (this.modeReadEvery || MODE_READ_EVERY) !== 0) return;
    const { homeId, id } = this.getData();
    // An answer asked for before or during a change by the flow card may be old.
    const seq = this.modeWriteSeq || 0;
    const outdated = () => this.modeSwitching || seq !== (this.modeWriteSeq || 0);
    try {
      const data = await home.client.query(BATTERY_MODE_QUERY, { homeId, deviceId: id });
      if (this.stopped || outdated()) return;
      this.modeError = null;
      this.modeFailures = 0;
      if (this.modeWarning) {
        this.modeWarning = false;
        if (!this.batteryWarning) await this.unsetWarning().catch(this.error);
      }
      if (outdated()) return;
      await this._updateOperationMode(parseOperationMode(data));
    } catch (err) {
      const text = scrub(err.message, [id, homeId]);
      if (text !== this.modeError) this.log(`Battery operation mode failed: ${text}`);
      this.modeError = text;
      await this._warnModeFailed(err);
    }
  }

  /**
   * Smart control and its flow cards stand still while the mode cannot be read.
   * A battery that never had a mode does not depend on it: no warning.
   */
  async _warnModeFailed(err) {
    this.modeFailures = (this.modeFailures || 0) + 1;
    const apiChanged = err instanceof TibberApiChangedError;
    if (apiChanged) await this._reportApiChange(err);
    if (this.modeWarning || !this._smartFromMode()) return;
    if (!apiChanged && this.modeFailures < BATTERY_WARN_AFTER) return;
    this.modeWarning = true;
    await this.setWarning(this.homey.__(apiChanged ? 'error.api_changed' : 'error.battery_failed')).catch(this.error);
  }

  /**
   * The last known mode is kept in the store, so that a change made while the app
   * was stopped also runs the flow card. Without a mode, nothing changes.
   */
  async _updateOperationMode(code) {
    if (!code) return;
    const mode = this._modeText(code);
    const last = this.getStoreValue('operationMode');
    // Compared with what is shown: an unknown mode in between hides no change.
    const smart = smartControlOf(code);
    // Remembered too: if the value cannot be written, the cards must not run again.
    const shown = this.modeSmart ?? this.getCapabilityValue('flex_smart_enabled');
    if (smart !== null) this.modeSmart = smart;
    const wasFromMode = this._smartFromMode(); // the change of source is no change
    const smartChanged = wasFromMode && smart !== null && typeof shown === 'boolean' && smart !== shown;
    // Stored first: from now on the home's updates leave smart control alone.
    if (smart !== null && !this.getStoreValue('smartFromMode')) await this.setStoreValue('smartFromMode', true);
    if (code !== last) await this.setStoreValue('operationMode', code);
    await setIfChanged(this, { battery_operation_mode: mode, flex_smart_enabled: smart });
    if (smartChanged) await this._triggerSmartChanged(smart);
    if (code === last) return;
    this.log(`Battery operation mode: ${code}${last ? ` (was ${last})` : ''}`);
    if (!last) return; // the first one is not a change
    await this.homey.flow.getDeviceTriggerCard('battery_operation_mode_changed')
      .trigger(this, { mode, mode_code: code })
      .catch(this.error);
  }

  /** The home device, when the app can ask Tibber about this battery. */
  _modeHome() {
    const home = this.getData().kind === 'battery' ? this._home() : null;
    if (!home || !home.client || home.problem) throw new Error(this.homey.__('battery_mode.not_possible'));
    return home;
  }

  /** The flow card's list: the modes Tibber allows for this battery. */
  async modeChoices() {
    const { homeId, id } = this.getData();
    let codes = [];
    try {
      codes = parseSupportedModes(await this._modeHome().client.query(SUPPORTED_QUERY, { homeId, deviceId: id }));
    } catch (err) {
      this.log(`Battery modes: ${scrub(err.message, [id, homeId])}`);
    }
    return (codes.length ? codes : MODES_WITHOUT_TIBBER).map((code) => ({ id: code, name: this._modeText(code) }));
  }

  /**
   * From the flow card "Set the battery's operation mode to …". CHANGES THE TIBBER
   * ACCOUNT. Refuses when a Grid Rewards session cannot be ruled out, writes at
   * most every 5 minutes, succeeds only when the new mode can be read, and never
   * tries again on its own.
   */
  async setOperationMode(code) {
    if (!MODE_CODE.test(code || '')) throw new Error(this.homey.__('battery_mode.not_allowed', { mode: '-' }));
    const home = this._modeHome();
    if (this.modeSwitching) throw new Error(this.homey.__('battery_mode.busy'));
    this.modeSwitching = true; // before the first await
    const turn = {};
    this.modeTurn = turn;
    try {
      await this._switchMode(home, code);
    } finally {
      // Not when a later run, started by this one's flow cards, holds the lock now.
      if (this.modeTurn === turn) this.modeSwitching = false;
    }
  }

  async _switchMode(home, code) {
    const fail = (key, values) => new Error(this.homey.__(`battery_mode.${key}`, values));
    const delivering = () => this.getCapabilityValue('grid_reward_state') === 'delivering';
    const state = await this._readModeState(home).catch((err) => {
      this.log(`Battery mode not changed, could not read: ${this._scrubbed(err)}`);
      throw fail('read_failed');
    });
    if (!state.current) throw fail('unknown');
    if (state.current === code) {
      this.modeSwitching = false; // free before any flow cards run
      await this._updateOperationMode(code).catch(this.error);
      return; // nothing to write
    }
    if (!state.allowed.includes(code)) throw fail('not_allowed', { mode: this._modeText(code) });
    if (delivering()) throw fail('grid_rewards');
    // With smart control off there is no session, and the activity Tibber gives
    // then is not known: it must not stop turning smart control on again.
    if (smartControlOf(state.current) !== false) {
      const busy = gridRewardsBusy(state);
      if (busy) {
        this.log(`Battery mode not changed: activity ${busy.code || 'unknown'}`);
        throw fail(busy.why === 'gridRewards' ? 'grid_rewards' : 'activity_unknown');
      }
    }
    const since = Date.now() - (this.getStoreValue('modeWriteAt') || 0);
    if (since >= 0 && since < MODE_WRITE_GAP_MS) {
      throw fail('too_soon', { minutes: Math.ceil((MODE_WRITE_GAP_MS - since) / 60000) });
    }
    if (this.stopped) throw fail('not_possible');
    // Stored before the write: failed ones count, also after a restart.
    await this.setStoreValue('modeWriteAt', Date.now());

    this.modeWriteSeq = (this.modeWriteSeq || 0) + 1;
    const { homeId, id } = this.getData();
    this.log(`Setting the battery mode: ${state.current} → ${code}`);
    let writeError = null;
    try {
      await this._within(home.client.query(SET_BATTERY_MODE, { homeId, deviceId: id, operationMode: code }), MODE_WRITE_MS);
    } catch (err) {
      writeError = err; // it may still have been carried out: read it
      this.log(`Battery mode write failed: ${this._scrubbed(err)}`);
    }
    const confirmed = await this._confirmMode(home, code);
    this.modeWriteSeq += 1;
    this.pollSoon('operation mode set');
    if (!confirmed) {
      this.log(`Battery mode ${code} not confirmed. Not tried again.`);
      // "Not accepted" only when Tibber said no. Anything that may be a lost answer
      // is "not confirmed".
      const refused = writeError && /^(GraphQL:|API changed:)/.test(writeError.message)
        && !/time[d ]*out|abort|breaker|unavailable/i.test(writeError.message);
      throw fail(refused ? 'rejected' : 'not_confirmed');
    }
    this.log(`Battery mode ${code} confirmed`);
    // The value, smart control and their flow cards at once. The change is made, so
    // a failure here must not fail the card. Free first: those flows may use this card.
    this.modeSwitching = false;
    await this._updateOperationMode(code).catch(this.error);
  }

  _scrubbed(err) {
    const { homeId, id } = this.getData();
    return scrub(err.message, [id, homeId]);
  }

  /** The promise's result, or a TimeoutError after ms. The request itself goes on. */
  _within(promise, ms) {
    let timer = null;
    const late = new Promise((resolve, reject) => {
      timer = this.homey.setTimeout(() => reject(Object.assign(new Error('Timed out'), { name: 'TimeoutError' })), ms);
    });
    return Promise.race([promise, late]).finally(() => this.homey.clearTimeout(timer));
  }

  /** The mode, the allowed modes and the activity, all read now. */
  async _readModeState(home) {
    const { homeId, id } = this.getData();
    const ids = { homeId, deviceId: id };
    const now = Date.now();
    const [mode, supported, battery] = await this._within(Promise.all([
      home.client.query(BATTERY_MODE_QUERY, ids),
      home.client.query(SUPPORTED_QUERY, ids),
      home.client.query(BATTERY_QUERY, batteryVariables({ homeId, batteryId: id, now })),
    ]), MODE_READ_MS);
    return {
      current: parseOperationMode(mode),
      allowed: parseSupportedModes(supported),
      ...activityNow(parseBattery(battery, { now }), now),
    };
  }

  /** Reads the mode for a short while after a write. */
  async _confirmMode(home, code) {
    const { homeId, id } = this.getData();
    const until = Date.now() + MODE_CONFIRM_MS;
    for (let i = 0; i < MODE_CONFIRM_TRIES && Date.now() <= until && !this.stopped; i += 1) {
      await new Promise((resolve) => this.homey.setTimeout(resolve, MODE_CONFIRM_EVERY_MS));
      try {
        const data = await this._within(
          home.client.query(BATTERY_MODE_QUERY, { homeId, deviceId: id }),
          Math.max(1000, until - Date.now()),
        );
        if (parseOperationMode(data) === code) return true;
      } catch (err) {
        this.log(`Battery mode read after the write: ${this._scrubbed(err)}`);
      }
    }
    return false;
  }

  /** For the flow condition. An error rather than a guess before a mode has been read. */
  isOperationMode(code) {
    const current = this.getStoreValue('operationMode');
    if (!current) throw new Error(this.homey.__('error.mode_unknown'));
    return current === code;
  }

  /** Translated mode, or a readable version of an unknown code. */
  _modeText(code) {
    const key = `battery_operation_mode.${code}`;
    const t = /^\w+$/.test(code) ? this.homey.__(key) : null;
    if (t && t !== key) return t;
    this._noteUnknownCode('battery_operation_mode', code);
    return humanize(code.toLowerCase());
  }

  /** Translated activity, or a readable version of an unknown code. */
  _activityText(code) {
    if (!code) return '-';
    const key = `battery_activity.${code}`;
    const t = this.homey.__(key);
    if (t && t !== key) return t;
    this._noteUnknownCode('battery_activity', code);
    return humanize(code);
  }

  _nextText(next) {
    if (!next) return this.homey.__('battery.none');
    const tz = this.homey.clock.getTimezone();
    const when = new Date(next.time);
    const lang = localeFor(this.homey.i18n.getLanguage());
    const time = dateFormat(lang, { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(when);
    const tomorrow = localDayKey(when, tz) !== localDayKey(new Date(), tz);
    const power = (next.powerW / 1000).toLocaleString(lang, { maximumFractionDigits: 1 });
    return this.homey.__(tomorrow ? 'battery.next_tomorrow' : 'battery.next', {
      action: this.homey.__(`battery.${next.action}`), time, power,
    });
  }

  async onUninit() {
    this.stopped = true;
    // First what runs by itself: a failing save below must not leave a timer behind.
    if (this.stopMinuteTick) this.stopMinuteTick();
    if (this.carPlanTimer) this.homey.clearInterval(this.carPlanTimer);
    if (this.carPlanKick) this.homey.clearTimeout(this.carPlanKick);
    if (this.carPlanSoonTimer) this.homey.clearTimeout(this.carPlanSoonTimer);
    if (this.batteryTimer) this.homey.clearInterval(this.batteryTimer);
    if (this.batteryKick) this.homey.clearTimeout(this.batteryKick);
    if (this.pollSoonTimer) this.homey.clearTimeout(this.pollSoonTimer);
    if (this.kwhTimer) this.homey.clearTimeout(this.kwhTimer);
    if (this.carKwTimer) this.homey.clearTimeout(this.carKwTimer);
    this._clearLevelTimer();
    if (this.chargerMeter) await this.setStoreValue('chargerMeter', this.chargerMeter).catch(this.error);
    if (this.autoPause) await this.setStoreValue('autoPause', this.autoPause).catch(this.error);
    if (this.availability) await this.availability.save();
    if (this.plugMeter) await this.plugMeter.save();
  }

  async onDeleted() {
    const home = this.getData().kind === 'vehicle' ? this._home() : null;
    if (home && home.unwatchVehicle) home.unwatchVehicle(this.getData().id);
    await this.onUninit();
  }

}

module.exports = FlexDevice;
