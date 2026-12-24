'use strict';

const Homey = require('homey');
const { TibberAuthError, TibberApiChangedError } = require('../../lib/TibberAppClient');
const ConnectionPool = require('../../lib/ConnectionPool');
const HomeStore = require('../../lib/HomeStore');
const { flexDevicesOf } = require('../../lib/devices');
const { costShare } = require('../../lib/electricityCost');
const { chartImage, rewardsOn } = require('../../lib/chartImage');
const {
  homeOnVacation, parseUntil, vacationEnded, untilProblem, vacationValue,
} = require('../../lib/vacation');
const {
  parseStatus, parseFlex, applyUpdate, settle, rollDayEvents, statsOf, resetCounters, localDayKey, unknownStateType, SETTLE_MS,
} = require('../../lib/RewardTracker');
const { reasonText, unknownReasons } = require('../../lib/reasons');
const { weakCard } = require('../../lib/explain');
const {
  breakdown, yearOf, rangeOf, rangeGap,
} = require('../../lib/breakdown');
const { noteUnknown, forgetKnown, unknownText } = require('../../lib/unknownCodes');
const { reportApiChange } = require('../../lib/apiWatch');
const { wholeMonth, sameDaysLastMonth, previousMonth } = require('../../lib/comparison');
const { localeFor, dateFormat } = require('../../lib/i18n');
const {
  setIfChanged, applyCurrency, setMoneyUnit, UnavailableWatch, isRecording, notifyWidgets,
} = require('../../lib/deviceUtils');
const { AvailabilityWatch, observedText } = require('../../lib/availability');
const unavailable = require('../../lib/unavailable');
const { adviceFor, adviceText, withoutRepeat } = require('../../lib/advice');
const { checkDrop, RECENT_DAYS, BASE_DAYS } = require('../../lib/rewardDrop');
const { DayMeter } = require('../../lib/dayMeter');
const {
  missedReward, rewardPerPluggedHour, homeCarFlags, MIN_OBSERVED_MS,
} = require('../../lib/carDays');
const reasonStats = require('../../lib/reasonStats');
const {
  ChargerDirectory, CHARGER_POLL_MS, selectCar, isOnlySelected,
} = require('../../lib/chargers');
const {
  TibberPublicClient, TibberTokenError, mergePrices, validPrices, priceAt,
} = require('../../lib/prices');
const { estimateByDay } = require('../../lib/profit');
const { timelineOf } = require('../../lib/sessionTimeline');
const { tickFor } = require('../../lib/minuteTick');
const { isDemoStore, DemoSubscription } = require('../../lib/demo');
const { startOfLocalDay, ENERGY_PER_QUARTER } = require('../../lib/batteryDay');
const {
  forecastMonth, goalShare, isThisMonth, FIRST_DAY, daysIn,
} = require('../../lib/forecast');
const { forecastNet } = require('../../lib/netForecast');
const { gridFeeOf } = require('../../lib/gridFee');
const {
  sessionMessage, dayMessage, monthMessage, weekMessage, yearMessage,
} = require('../../lib/notifyText');
const periods = require('../../lib/periods');
const sessionRun = require('../../lib/sessionRun');
const { refreshMonths, monthTable, tableToday } = require('../../lib/monthlyRewards');
const { scrub, iso } = require('../../lib/diagnostics');
const quiet = require('../../lib/quiet');
const { sameClock } = require('../../lib/timeZone');
const connectionStats = require('../../lib/connectionStats');
const { recorderFor } = require('../../lib/recorder');
const { isAmongCheapest, rangeOfHours } = require('../../lib/spot');

// The action card "Refresh now" may be used this often.
const REFRESH_MIN_GAP_MS = 30 * 1000;
const TRACKER_LAZY_MS = 5 * 60 * 1000; // an update that touches no session may wait this long before it is saved (#30)

// Capabilities shown in money; their unit follows Tibber's rewardCurrency.
const MONEY_CAPABILITIES = [
  'grid_reward_session',
  'grid_reward_session_estimate',
  'grid_reward_yesterday',
  'grid_reward_benefit_today',
  'grid_reward_today',
  'grid_reward_month',
  'grid_reward_all_time',
  'grid_reward_last_session',
];

const PRICE_CAPABILITY = 'grid_reward_spot_price'; // only with a personal token (#87 step 1)
// Did the sessions pay off (#87): also only with a token, since it needs spot prices.
const PROFIT_CAPABILITIES = ['grid_reward_net_month', 'grid_reward_profitable_share', 'grid_reward_profitable', 'grid_reward_net_forecast'];
const PROFIT_WAIT_MS = 3 * 3600 * 1000; // for prices and quarters that never come
const PROFIT_WAIT_ENERGY_MS = 6 * 3600 * 1000; // a battery's energy is fetched six hours back; one that is only waiting to be seen again may wait that long
// The yearly summary waits for the sessions of the year to get their net, and no longer than a little more than the longest wait (#32).
const YEAR_WAIT_MS = PROFIT_WAIT_ENERGY_MS + 2 * 3600 * 1000;
const PRICE_FETCH_MS = 60 * 60 * 1000; // tomorrow's prices come in the afternoon
// The chargers: soon after a car is added or plugged in or out, and how long a
// flow condition waits for Tibber before it uses a reading that is recent enough.
const CHARGER_AFTER_START_MS = 15 * 1000;
const CHARGER_CONDITION_WAIT_MS = 10 * 1000;
const CHARGER_CONDITION_MAX_AGE_MS = 15 * 60 * 1000;
const CHARGER_CONDITION_REUSE_MS = 20 * 1000; // flows that run often do not ask each time
// "Select this car on the charger": how long each request may take, when the
// charger is read after the change, and how soon another car may be selected.
const CHARGER_REQUEST_WAIT_MS = 10 * 1000;
const CHARGER_CONFIRM_WAITS_MS = [2000, 2000, 2000, 3000, 3000, 3000]; // 15 s
const CHARGER_CONFIRM_MAX_MS = 20 * 1000;
const CHARGER_CONFIRM_READ_WAIT_MS = 5 * 1000;
// Selecting a car moves "plugged in" to it, so a flow started by that can go back
// and forth for ever. Another car cannot be selected anywhere in the home within
// CHARGER_SWITCH_GAP_MS, and a slower loop stops at the number per hour.
const CHARGER_SWITCH_GAP_MS = 60 * 1000;
const CHARGER_SWITCHES_PER_HOUR = 6;
const CONNECTION_SETTINGS_MS = 60 * 1000; // refresh "last update" in settings at most once a minute
const ERROR_SAVE_MS = 10 * 60 * 1000; // the same error is saved at most this often
const GOAL_CAPABILITY = 'grid_reward_goal_share'; // only with a monthly goal
const COST_CAPABILITY = 'grid_reward_cost_share'; // only with a personal token (#14)
const TIME_ZONE_CAPABILITY = 'grid_reward_time_zone'; // only with a personal token (#2): the check of #19 as a value
const FORECAST_CAPABILITY = 'grid_reward_forecast_month';
// About what was missed today because no car was plugged in (lib/carDays.js).
const MISSED_CAPABILITY = 'grid_reward_missed_today';
const HOUR_MS = 3600 * 1000;
// Tibber's totals per month: checked this often (lib/monthlyRewards.js asks only
// for what is old enough, this month about once a day).
const MONTHS_CHECK_MS = 6 * 60 * 60 * 1000;
const MONTHS_FIRST_MS = 2 * 60 * 1000;
const ESTIMATE_EVERY_MS = 5 * 60 * 1000; // between updates from Tibber (fewer Insights writes)
const BENEFIT_EVERY_MS = 15 * 60 * 1000; // "Benefit today" follows "today": fewer Insights writes

// Added to home devices paired with an older version.
const STATS_CAPABILITIES = [
  'grid_reward_last_session',
  'grid_reward_sessions_today',
  'grid_reward_minutes_today',
  'grid_reward_sessions_month',
  'grid_reward_availability',
  'grid_reward_yesterday',
  'grid_reward_benefit_today',
  'grid_reward_vacation',
  'grid_reward_session_estimate',
  FORECAST_CAPABILITY,
  MISSED_CAPABILITY,
];

// The month's advice (#40) waits this long for the nets of the month that ended, at most.
const ADVICE_WAIT_HOURS = 12;

// "Updated" as a value on the device is optional (setting show_updated): it is
// written on every update from Tibber, about 150 times a day. The widget and the
// connection status show the time anyway, without any writes.
const UPDATED_CAPABILITY = 'grid_reward_updated';

/**
 * A Tibber home. Receives Grid Rewards status over the account's shared
 * WebSocket, keeps today/session/month figures (lib/RewardTracker.js), fires the
 * flow cards and forwards car/battery status to their devices. What is kept in
 * the app settings (history, daily totals, records, …) is in lib/HomeStore.js.
 */
class GridRewardDevice extends Homey.Device {

  async onInit() {
    this.homeId = this.getData().id;
    this.store = new HomeStore({
      settings: this.homey.settings, homeId: this.homeId, monthOf: (ms) => this._monthOf(ms),
    });
    // Older versions kept the history in the device store.
    this.store.init({ oldHistory: this.getStoreValue('history') });
    if (Array.isArray(this.getStoreValue('history'))) await this.setStoreValue('history', null);

    this.tracker = this.getStoreValue('tracker') || {};
    this.lastGridState = this.getCapabilityValue('grid_reward_state') || 'unknown';
    // 'auth' | 'api' | null: why the device is unavailable, if it is.
    this.problem = null;
    this.lastReason = { text: '', code: '' };
    // Highest value so far today / this month, for the threshold cards. Comparing
    // with the highest value means a small dip and rise does not fire twice.
    // null = not known yet (never fire on the first value).
    this.high = {
      today: this.getCapabilityValue('grid_reward_today'),
      todayKey: this.tracker.dayKey,
      month: this.getCapabilityValue('grid_reward_month'),
      monthKey: this.tracker.monthKey,
      // The total over all time (#3): it never starts again, so it has no key.
      total: this.getCapabilityValue('grid_reward_all_time'),
    };
    // "Unavailable for X hours"; the start time survives restarts.
    this.unavailWatch = new UnavailableWatch(this, 'unavailable_for', () => homeOnVacation(this));
    // "No session for X days" (#15). A new install counts from the last session in the
    // history, or from now; it fires nothing before the home has been available.
    const savedQuiet = this.getStoreValue('quietWatch');
    this.quietWatch = quiet.restore(savedQuiet || (() => {
      const last = this.store.getHistory()[0];
      return last && last.endedAt ? { since: last.endedAt, seen: false } : null;
    })(), Date.now());
    // Last saved tracker, to skip store writes when nothing changed (about half of all updates).
    this._savedTracker = JSON.stringify(this.tracker);
    this._savedEssentials = this._trackerEssentials();
    this._trackerSavedAt = Date.now();
    // Connection status shown in the device settings.
    this.conn = {
      state: 'connecting', since: null, lastUpdate: null, reconnects: 0, shownAt: 0,
    };
    // The latest error and connection close, for the settings and the diagnostics.
    this.lastError = this.getStoreValue('lastError') || null;
    this.lastClose = this.getStoreValue('lastClose') || null;
    this.goal = this._goalOf(this.getSetting('month_goal'));
    this.goalBasis = this._basisOf(this.getSetting('month_goal_basis'));
    // All work that touches tracker/capabilities/flows runs one job at a time,
    // so quick successive updates can't interleave (e.g. double state_changed).
    this._queue = Promise.resolve();

    // An update may have taught the app a code it did not know before.
    await forgetKnown(this, (group, code) => (group === 'API field' ? true : group === 'reason' ? !unknownReasons(this.homey, [code]).length
      : !unknownStateType({ __typename: code })));

    for (const cap of STATS_CAPABILITIES) {
      if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    }
    await this._publishVacation().catch(this.error);

    await this._applyShowUpdated(this.getSetting('show_updated') === true);
    await this._applyGoal();
    this.prices = validPrices(this.getStoreValue('prices'));
    await this._startPrices(this.getSetting('tibber_token'));

    this.availability = new AvailabilityWatch(this);
    this.carMeter = new DayMeter(this, 'carDay');
    this.carFlex = null; // the cars as in the latest update, not from before a restart
    this.liveData = false; // an update has come since the start
    await this._initYesterday();

    this._startSubscription();

    // Roll the day over at midnight even if Tibber sends nothing.
    this.stopDayTick = tickFor(this.homey).add('home-day', () => this._enqueue(() => this._tickDay()), this.error);

    // Which car is selected on each charger. Not in the subscription, so it is polled.
    this.chargerTimer = this.homey.setInterval(() => this._pollChargers().catch(this.error), CHARGER_POLL_MS);

    // A session may have ended just before a restart and still await settlement.
    this._scheduleSettle();

    // Tibber's totals per month, for the history page. Outside the queue: several
    // requests must not hold up Grid Rewards updates.
    this.monthsKick = this.homey.setTimeout(() => this._refreshMonths().catch(this.error), MONTHS_FIRST_MS);
    this.monthsTimer = this.homey.setInterval(() => this._refreshMonths().catch(this.error), MONTHS_CHECK_MS);
  }

  _enqueue(job) {
    this._queue = this._queue.then(job).catch((err) => this.error(err));
    return this._queue;
  }

  // --- Connection ---

  /**
   * Join the Tibber account's shared login and WebSocket (one per account, see
   * ConnectionPool). Connection events are account-wide; data is only for our home.
   */
  _startSubscription() {
    const { email, password } = this.getStore();
    if (isDemoStore(this.getStore())) {
      // Demo mode (#14): made-up updates, no login, no connection to Tibber and so no client.
      const sub = new DemoSubscription({ homey: this.homey, homeId: this.homeId });
      this.account = { key: null, client: null, sub, demo: true };
    } else {
      this.account = ConnectionPool.for(this.homey).acquire({
        email, password, homeId: this.homeId, log: this.log.bind(this),
      });
    }
    this.client = this.account.client;
    const sub = this.account.sub;
    this._subHandlers = {
      data: (status, homeId) => {
        if ((homeId || (status && status.homeId)) !== this.homeId) return; // another home on the account
        this._enqueue(() => this._onStatus(status));
      },
      connected: () => {
        this.subErrored = false; // the next error is a new one, not a lasting one (#22)
        // A successful login fixes an auth problem. An API problem is only
        // fixed when real data arrives again (see _onStatus).
        if (this.problem === 'auth') this._clearProblem();
        this._setConnection('connected');
      },
      disconnected: (close) => {
        if (close) this._rememberClose(close);
        this.conn.reconnects += 1;
        // A failed try to connect again is no new break: only a connection that was up counts.
        if (this.conn.state === 'connected') this._noteBreak(close).catch((err) => this.error('connection stats:', err));
        this.liveData = false; // the next update makes it current again
        this._setConnection('reconnecting');
      },
      vehicle: (state, vehicleId) => {
        const car = this._carDevices().find((d) => d.getData().id === vehicleId);
        if (car && car.onVehicleState) this._enqueue(() => car.onVehicleState(state));
      },
      vehicleError: (err, vehicleId) => {
        const car = this._carDevices().find((d) => d.getData().id === vehicleId);
        if (car && car.onVehicleError) this._enqueue(() => car.onVehicleError(err));
      },
      error: (err) => {
        this.error('Subscription:', err.message);
        const newError = this._rememberError(err);
        this.noteQueryError(this.subErrored === true);
        this.subErrored = true;
        if (err instanceof TibberAuthError) {
          this._setProblem('auth');
          this._setConnection('auth');
        } else if (err instanceof TibberApiChangedError) {
          this._setProblem('api');
          this._setConnection('api');
          // Named in the list of unknown codes. No notification from here: _setProblem sends its own, once per episode (#6).
          reportApiChange({
            device: this, home: this, err, dayKey: '', notify: false,
          }).catch(this.error);
        } else {
          this._publishConnection({ force: newError });
        }
      },
    };
    for (const [event, fn] of Object.entries(this._subHandlers)) sub.on(event, fn);
    this.sub = sub;
    this.syncVehicles();
    // Joined a connection that another home already opened.
    if (sub.connected) this._setConnection('connected');
    if (this.account.demo) sub.start(); // after the handlers: the first update comes at once
  }

  _stopSubscription() {
    if (!this.sub) return;
    for (const car of this._carDevices()) this.sub.removeVehicle(car.getData().id, this.homeId);
    for (const [event, fn] of Object.entries(this._subHandlers || {})) this.sub.off(event, fn);
    if (this.account.demo) this.account.sub.stop();
    else ConnectionPool.for(this.homey).release(this.account.key, this.homeId);
    this.sub = null;
  }

  _setProblem(kind) {
    const first = this.problem !== kind;
    this.problem = kind;
    this.setUnavailable(this.homey.__(kind === 'auth' ? 'error.auth' : 'error.api_changed')).catch(this.error);
    // The cars and batteries are read through this home: they say that they are not read, instead of showing old values as new.
    this._tellFlexDevices('onHomeProblem', kind);
    // Tell the user once per episode, not on every hourly retry.
    // The homes of an account share the connection and get the same error: the first one tells.
    const told = this.account ? this.account.told || (this.account.told = new Set()) : new Set();
    if ((kind === 'api' || kind === 'auth') && first && !told.has(kind)) {
      told.add(kind);
      const key = kind === 'api' ? 'notification.api_changed' : 'notification.auth';
      this.homey.notifications.createNotification({ excerpt: this.homey.__(key) })
        .catch(this.error);
    }
  }

  _clearProblem() {
    if (this.account && this.account.told) this.account.told.clear();
    this.problem = null;
    this.setAvailable().catch(this.error);
    this._tellFlexDevices('onHomeProblemCleared');
  }

  _tellFlexDevices(method, ...args) {
    for (const device of this._flexDevicesOfHome()) {
      if (typeof device[method] === 'function') device[method](...args).catch(this.error);
    }
  }

  /** Called from the driver's repair flow with verified credentials. */
  async updateCredentials({ email, password }) {
    await this.setStoreValue('email', email);
    await this.setStoreValue('password', password);
    this._stopSubscription();
    // The new login may be another account: forget what the old one read.
    this.chargerDirectory = null;
    this.chargerReading = null;
    this.chargerChanges = (this.chargerChanges || 0) + 1;
    this.liveData = false; // nothing is current until the new login has sent an update
    this._startSubscription();
  }

  // --- Time ---

  _dayKey() {
    return localDayKey(new Date(), this.homey.clock.getTimezone());
  }

  /**
   * The net of the sessions that ended on the days from..to, and its parts (#8, #9), or null. Null also when the sum
   * would be too low (#34): a session of the range still waits for its net, or the saved sessions (at most 100) are full
   * and reach back into the range. A card then says nothing about the net, which is better than a number that is too low.
   */
  _profitBetween(from, to) {
    const tz = this.homey.clock.getTimezone();
    const dated = (s) => ({ ...s, date: localDayKey(new Date(s.endedAt), tz) });
    const history = this.getHistory().map(dated);
    const gap = rangeGap(history, this.store.getPendingProfit().map(dated), from, to, HomeStore.HISTORY_MAX);
    if (gap) {
      this.log(`Net for ${from}..${to} left out of the card: ${gap === 'pending' ? 'a session still waits for its net' : 'older sessions may have left the saved list'}`);
      return null;
    }
    return rangeOf(history, from, to);
  }

  _monthOf(ms) {
    return localDayKey(new Date(ms), this.homey.clock.getTimezone()).slice(0, 7);
  }

  // --- Updates ---

  async _tickDay() {
    await this._checkYearWaiting().catch((err) => this.error('yearly summary:', err));
    await this._endVacation().catch((err) => this.error('vacation end:', err));
    await this._checkContact().catch((err) => this.error('contact:', err));
    // Without contact the last known state may be old: these two wait (#38).
    if (this.isLive()) await this._checkUnavailable(this.lastGridState);
    else await this.unavailWatch.pause();
    await this._checkQuiet(this.lastGridState).catch((err) => this.error('quiet:', err));
    await this._checkSessionRunning().catch((err) => this.error('session running:', err));
    await this.availability.update(this.isLive() ? this.lastGridState : null, this._dayKey());
    await this._updateCarDay();
    await this._checkAdvice().catch((err) => this.error('advice:', err));
    await this._checkRewardDrop().catch((err) => this.error('reward drop:', err));
    if (Date.now() - (this.estimateAt || 0) >= ESTIMATE_EVERY_MS) await this._updateEstimate();
    await this._publishPrice();
    await this._publishOutlook();
    const key = this._dayKey();
    if (this.tracker.dayKey === key) return;
    const result = rollDayEvents(this.tracker, key);
    this.tracker = result.state;
    await this._saveTracker();
    await setIfChanged(this, { grid_reward_today: 0 });
    await this._afterChange(result.events);
  }

  async _onStatus(status) {
    if (isRecording(Homey.env)) {
      // One JSON line per update; extract with tools/extract-recording.js
      this.log('[REC]', JSON.stringify({ t: Date.now(), tz: this.homey.clock.getTimezone(), status }));
    }
    this._recordForSettingsPage(status);
    this.liveData = true;
    if (this.problem) this._clearProblem();

    const {
      gridState, reasonCodes, month, allTime, currency,
    } = parseStatus(status);
    // null when the update has no flexDevices at all: then leave cars/batteries alone.
    const flex = Array.isArray(status.flexDevices) ? status.flexDevices.map(parseFlex).filter((f) => f.id) : null;
    const codes = this._reasonCodes(gridState, reasonCodes, flex || []);
    this._noteUnknown(status, [...reasonCodes, ...(flex || []).flatMap((f) => f.reasonCodes)]);
    const reason = { text: reasonText(this.homey, codes), code: codes.join(', ') };

    this.lastReason = reason;
    // Cars/batteries delivering now: the session's reward is theirs (see lib/flexEarnings.js).
    const flexDelivering = (flex || []).filter((f) => f.gridState === 'delivering').map((f) => f.id);
    const result = applyUpdate(this.tracker, {
      month, allTime, gridState, dayKey: this._dayKey(), now: Date.now(), reason: reason.code, flexDelivering,
    });
    if (result.drop) {
      // Seldom: kept to see how Tibber resets and corrects (idea #4).
      const {
        from, to, allFrom, allTo, reset,
      } = result.drop;
      this.log(`Month figure ${to < from ? 'fell' : 'went'} from ${from} to ${to} (all-time ${allFrom} to ${allTo}): ${reset ? 'reset' : 'correction'}`);
    }
    this.tracker = result.state;
    await this._saveTracker({ lazy: true });

    // The tracker has moved on: an event not handled now never comes back. So
    // _afterChange runs also when something before it fails (#63).
    try {
      await this._showStatus(status, {
        result, flex, reason, gridState, month, allTime, currency,
      });
    } finally {
      this._scheduleSettle(); // also when the update stopped before it got there
      await this._afterChange(result.events, reason);
    }
  }

  /** "Record for 24 hours" on the settings page (#48): an anonymised copy of the update, if it is on. */
  _recordForSettingsPage(status) {
    try {
      const recorder = recorderFor(this.homey);
      if (!recorder.isActive()) return;
      const store = this.getStore();
      recorder.add(
        { t: Date.now(), tz: this.homey.clock.getTimezone(), status },
        [store.email, store.password, this.getSetting('tibber_token'), this.homeId],
      );
    } catch (err) {
      this.error('recording:', err.message);
    }
  }

  /** The update's values, threshold and state cards, and the cars and batteries. */
  async _showStatus(status, {
    result, flex, reason, gridState, month, allTime, currency,
  }) {
    await setIfChanged(this, {
      grid_reward_state: gridState,
      grid_reward_active: gridState === 'delivering',
      grid_reward_reason: reason.text || '-',
      grid_reward_session: result.sessionReward,
      grid_reward_month: month,
      grid_reward_today: result.today,
      grid_reward_all_time: allTime,
    });
    await this.refreshBenefit().catch(this.error);
    await applyCurrency(this, MONEY_CAPABILITIES, currency);
    await this.availability.update(gridState, this._dayKey());
    if (flex) this.carFlex = flex;
    await this._updateCarDay();
    await this._updateEstimate();
    await this._setUpdated();

    // Flow triggers
    await this._checkThresholds(result.today, month);
    await this._checkMilestone(allTime);
    const homeStateChanged = gridState !== this.lastGridState;
    if (homeStateChanged) {
      this.lastGridState = gridState;
      await this.homey.flow.getDeviceTriggerCard('state_changed')
        .trigger(this, { state: gridState, reason: reason.text, reason_code: reason.code })
        .catch(this.error);
    }
    await this._checkUnavailable(gridState);
    this.conn.lastUpdate = Date.now();
    this._publishConnection();

    await this._updateFlexDevices(flex, { homeStateChanged });
  }

  /** After the tracker changed: statistics, flow cards, cars/batteries and widgets. */
  async _afterChange(events, reason) {
    await this._publishStats().catch((err) => this.error(err));
    await this.refreshBenefit({ force: events.some((e) => e.type === 'day_ended') }).catch(this.error);
    await this._fireEvents(events, reason);
    await this._publishFlexEarnings();
    await this._publishProfit();
    await this._publishOutlook();
    notifyWidgets(this.homey, 'home');
  }

  /** The action card "Reset the app's counters" (#50). scope: 'today' | 'month'. */
  async resetCounters(scope) {
    if (scope !== 'today' && scope !== 'month') throw new Error(`Unknown scope: ${scope}`);
    await this._enqueue(async () => {
      this.tracker = resetCounters(this.tracker, scope);
      await this._saveTracker();
      this.store.resetFlexCounters(scope, this._dayKey());
      if (scope === 'today') {
        await setIfChanged(this, { grid_reward_today: 0 });
        // So that a flow for "today passed X" can run again when the new count passes X.
        this.high.today = 0;
      }
      await this._publishStats();
      await this.refreshBenefit({ force: true }).catch(this.error);
      await this._publishFlexEarnings();
      notifyWidgets(this.homey, 'home');
    });
  }

  /**
   * What must not be lost in a crash (#30): the running and the waiting session, the day and month, and the counts of
   * sessions. The other figures of the tracker (the latest month figure and so on) change with every update.
   */
  _trackerEssentials() {
    const t = this.tracker || {};
    return JSON.stringify([t.session || null, t.pending || null, t.dayKey, t.monthKey, t.dayStats || null, t.monthStats || null]);
  }

  /**
   * Saves the tracker when it has changed. lazy: an update that changed nothing but those other figures waits up to
   * TRACKER_LAZY_MS (a crash then loses at most that much of them, and the next update brings them back). The
   * tracker is written 72 times instead of 108 on a real recording (idea #30).
   */
  async _saveTracker({ lazy = false } = {}) {
    const json = JSON.stringify(this.tracker);
    if (json === this._savedTracker) return;
    const essentials = this._trackerEssentials();
    if (lazy && essentials === this._savedEssentials && Date.now() - (this._trackerSavedAt || 0) < TRACKER_LAZY_MS) return;
    try {
      await this.setStoreValue('tracker', this.tracker);
      this._savedTracker = json;
      this._savedEssentials = essentials;
      this._trackerSavedAt = Date.now();
    } catch (err) {
      this.error('Could not save the tracker:', err.message); // tried again next time
    }
  }

  /**
   * "Benefit today" (#3): the reward today plus what the home's batteries saved on their own
   * today. The reward already has the batteries' Grid Rewards (it is Tibber's total for the
   * home), so their own savings are the ones *without* Grid Rewards: nothing counts twice.
   */
  async refreshBenefit({ force = false } = {}) {
    if (!this.hasCapability('grid_reward_benefit_today')) return;
    const today = this.getCapabilityValue('grid_reward_today');
    if (typeof today !== 'number') return;
    // It follows "today", which changes at almost every update: written every 15 minutes, and at
    // once for a new day or when a battery gave new figures (fewer writes to Insights).
    const now = Date.now();
    if (!force && today !== 0 && now - (this.benefitAt || 0) < BENEFIT_EVERY_MS) return;
    this.benefitAt = now;
    let sum = today;
    for (const device of this._flexDevicesOfHome()) {
      if (device.getData().kind !== 'battery' || !device.hasCapability('battery_savings_own_today')) continue;
      const own = device.getCapabilityValue('battery_savings_own_today');
      if (typeof own === 'number') sum += own;
    }
    await setIfChanged(this, { grid_reward_benefit_today: Math.round(sum * 100) / 100 });
  }

  async _publishStats() {
    const st = statsOf(this.tracker, this._dayKey());
    await setIfChanged(this, {
      grid_reward_last_session: st.lastSessionReward,
      grid_reward_sessions_today: st.sessionsToday,
      grid_reward_minutes_today: st.minutesToday,
      grid_reward_sessions_month: st.sessionsMonth,
    });
  }

  /** One failing event must not stop the ones after it (#63). */
  async _fireEvents(events, reason) {
    for (const ev of events) {
      await this._fireEvent(ev, reason).catch((err) => this.error(`${ev.type}:`, err));
    }
  }

  async _fireEvent(ev, reason = { text: '', code: '' }) {
    const card = (id) => this.homey.flow.getDeviceTriggerCard(id);
    if (ev.type === 'session_started') {
      await card('session_started').trigger(this, { reason: reason.text, reason_code: reason.code }).catch(this.error);
    } else if (ev.type === 'session_ended') {
      this.store.addSession(ev);
      this._queueSessionProfit(ev);
      await this._creditFlexDevices(ev);
      await this._fireRecords(this.store.recordSession(ev));
      const message = sessionMessage(this.homey, {
        reward: ev.reward,
        minutes: ev.minutes,
        names: (ev.flex || []).map((id) => this.flexName(id)),
        reason: ev.reason,
        unit: this.getCurrencyUnit(),
      });
      await card('session_ended').trigger(this, { reward: ev.reward, minutes: ev.minutes, message }).catch(this.error);
      await this._timeline(message);
    } else if (ev.type === 'flex_credit') {
      this.store.creditFlexPart(ev);
    } else if (ev.type === 'day_incomplete') {
      this.store.markDayIncomplete(ev.date);
    } else if (ev.type === 'day_ended' && ev.noData) {
      // Not known (#64): nothing is saved and no summary is sent.
      if (this.hasCapability('grid_reward_yesterday')) {
        await this.setCapabilityValue('grid_reward_yesterday', null).catch(this.error);
      }
      // The week still ended on a Sunday: the summary handles days that are not known.
      if (periods.weekdayOf(ev.date) === 0) await this._fireWeek(ev.date).catch((err) => this.error('weekly summary:', err));
      await this._fireMissedPeriods(ev.date).catch((err) => this.error('missed summaries:', err));
    } else if (ev.type === 'day_ended') {
      const cars = await this._closeCarDay(ev.date, { incomplete: ev.incomplete });
      this.store.addDay({ ...ev, ...cars.day });
      await setIfChanged(this, { grid_reward_yesterday: ev.reward });
      await this._fireRecords(this.store.recordDay(ev));
      const profit = this._profitBetween(ev.date, ev.date);
      const message = dayMessage(this.homey, {
        date: ev.date,
        profit,
        reward: ev.reward,
        sessions: ev.sessions,
        minutes: ev.minutes,
        names: this.store.earnersOn(ev.date).map((id) => this.flexName(id)),
        plugged: cars.plugged,
        missed: cars.missed,
        unit: this.getCurrencyUnit(),
      });
      // Number tokens cannot be empty: 0 also when the figure is not known.
      // The last seven days as a picture (#5); this day is saved above, so it is in it.
      const chart = await chartImage(this.homey, rewardsOn(this.getDays(), periods.daysEnding(ev.date, 7)));
      await card('daily_summary').trigger(this, {
        ...(chart ? { chart } : {}),
        reward: ev.reward,
        sessions: ev.sessions,
        minutes: ev.minutes,
        date: ev.date,
        message,
        plugged_hours: Math.round(cars.plugged.reduce((sum, c) => sum + c.hours, 0) * 10) / 10,
        missed: cars.missed === null ? 0 : cars.missed,
        // 0 when no session of the day saved its figures (yet): a number token cannot be empty (#9).
        net: profit ? profit.net : 0,
        price_cost: profit ? profit.price : 0,
        wear_cost: profit ? profit.wear : 0,
        demand_cost: profit ? profit.demand : 0,
        loss_cost: profit ? profit.loss : 0,
      }).catch(this.error);
      await this._timeline(message);
      // Sunday ended: the week's summary (#12). The day is saved above, so it is in the sum.
      if (periods.weekdayOf(ev.date) === 0) await this._fireWeek(ev.date).catch((err) => this.error('weekly summary:', err));
      await this._fireMissedPeriods(ev.date).catch((err) => this.error('missed summaries:', err));
    } else if (ev.type === 'month_ended') {
      const message = monthMessage(this.homey, {
        month: ev.month,
        reward: ev.reward,
        sessions: ev.sessions,
        minutes: ev.minutes,
        // The month's last day is already saved: its day_ended came first.
        comparison: wholeMonth(this.getDays(), ev.month),
        // The share of the electricity cost (#32): only with a token, from the last hourly read.
        cost: this.costDays ? costShare(this.costDays, this.getDays(), ev.month, this._gridFee(), this._gridBenefit()) : null,
        unit: this.getCurrencyUnit(),
      });
      const chart = await chartImage(this.homey, rewardsOn(this.getDays(), periods.daysOfMonth(ev.month)));
      await card('monthly_summary').trigger(this, {
        ...(chart ? { chart } : {}),
        reward: ev.reward, sessions: ev.sessions, minutes: ev.minutes, month: ev.month, message,
      }).catch(this.error);
      // December ended: the year's summary (#14). The month's last day is already saved.
      if (ev.month.endsWith('-12')) await this._yearEnded(Number(ev.month.slice(0, 4))).catch((err) => this.error('yearly summary:', err));
    }
  }

  /**
   * The tracker ends only the last day it followed. If the app was off for some days, a Sunday or the
   * end of a year in that time would give no summary. This sends them after the day that ended: one
   * summary for the latest Sunday in the gap that has saved days (not one for each Sunday, #25), and
   * one for each year in the gap that has saved days, except a year whose December the tracker ended.
   */
  async _fireMissedPeriods(endedDate) {
    const today = this._dayKey();
    // The latest Sunday between the day that ended and today whose week has a saved day. A week with
    // a saved day ends at most 6 days after one, so only the Sundays from the first one after the
    // day that ended need to be looked at, however long the gap was.
    let sunday = periods.shiftDay(endedDate, 1);
    while (periods.weekdayOf(sunday) !== 0) sunday = periods.shiftDay(sunday, 1);
    let latest = null;
    for (let guard = 0; sunday < today && guard < 80; guard += 1) {
      if (periods.weekSummary(this.getDays(), sunday).known > 0) latest = sunday;
      sunday = periods.shiftDay(sunday, 7);
    }
    if (latest) await this._fireWeek(latest).catch((err) => this.error('weekly summary:', err));
    const thisYear = Number(today.slice(0, 4));
    for (let year = Number(endedDate.slice(0, 4)); year < thisYear; year += 1) {
      if (endedDate.startsWith(`${year}-12`)) continue;
      if (periods.yearSummary(this.getDays(), year, this.store.getDayArchive()).known === 0) continue;
      await this._yearEnded(year).catch((err) => this.error('yearly summary:', err));
    }
  }

  /** The week of seven days ending on the Sunday `endDate` (#12). */
  async _fireWeek(endDate) {
    const summary = periods.weekSummary(this.getDays(), endDate);
    const profit = this._profitBetween(summary.from, summary.to);
    const message = weekMessage(this.homey, { summary, unit: this.getCurrencyUnit(), profit });
    // The week's seven days as a picture (#30).
    const chart = await chartImage(this.homey, rewardsOn(this.getDays(), periods.daysEnding(endDate, 7)));
    await this.homey.flow.getDeviceTriggerCard('weekly_summary').trigger(this, {
      ...(chart ? { chart } : {}),
      reward: summary.reward,
      sessions: summary.sessions,
      minutes: summary.minutes,
      from: summary.from,
      to: summary.to,
      // A number token cannot be empty: 0 also when there is no comparison.
      change: summary.comparison ? summary.comparison.percent : 0,
      // 0 when no session of the week saved its figures (#8).
      net: profit ? profit.net : 0,
      price_cost: profit ? profit.price : 0,
      wear_cost: profit ? profit.wear : 0,
      demand_cost: profit ? profit.demand : 0,
      loss_cost: profit ? profit.loss : 0,
      message,
    }).catch(this.error);
  }

  /**
   * December ended. A session of the year can still wait for its net (it can take hours), and the summary
   * counts only the sessions that have it. So the card waits until none of the year's sessions waits (#32),
   * or for YEAR_WAIT_MS.
   */
  async _yearEnded(year) {
    if (!this._pendingInYear(year)) {
      await this._fireYear(year);
      return;
    }
    const other = this.store.getYearWaiting();
    if (other && other.year !== year) await this._fireYear(other.year); // one year waits at a time: the older one goes now
    this.store.setYearWaiting({ year, since: Date.now() });
    this.log(`The yearly summary for ${year} waits for the net of the last sessions of the year`);
    this.retryProfit();
  }

  _pendingInYear(year) {
    return this.store.getPendingProfit().some((ev) => this._monthOf(ev.endedAt).startsWith(`${year}-`));
  }

  /** Every minute: the card that waits goes when no session of its year waits, or when it has waited long enough. */
  async _checkYearWaiting() {
    const waiting = this.store && this.store.getYearWaiting();
    if (!waiting) return;
    if (this._pendingInYear(waiting.year) && Date.now() - waiting.since < YEAR_WAIT_MS) {
      this.retryProfit(); // a session that has waited long enough is let go there
      return;
    }
    this.store.setYearWaiting(null); // before the card: it must never go twice
    await this._fireYear(waiting.year);
  }

  /** The year that ended (#14), from the saved days. */
  async _fireYear(year) {
    const archive = this.store.getDayArchive();
    const summary = periods.yearSummary(this.getDays(), year, archive);
    // The net of the year and its parts (#13), from the sessions that saved their figures.
    const profit = yearOf(breakdown(this.getHistory().map((s) => ({ ...s, date: `${this._monthOf(s.endedAt)}-01` })), '', this.store.getProfitArchive()).months, year);
    const message = yearMessage(this.homey, { summary, unit: this.getCurrencyUnit(), profit });
    // One bar per month of the year as a picture (#30).
    const months = Array.from({ length: 12 }, (_, i) => {
      const month = `${year}-${String(i + 1).padStart(2, '0')}`;
      const folded = archive[month] ? archive[month].reward || 0 : 0; // days no longer saved one by one (#5)
      return Math.round((periods.totalsOf(this.getDays(), periods.daysOfMonth(month)).reward + folded) * 100) / 100;
    });
    const chart = await chartImage(this.homey, months);
    await this.homey.flow.getDeviceTriggerCard('yearly_summary').trigger(this, {
      ...(chart ? { chart } : {}),
      reward: summary.reward,
      sessions: summary.sessions,
      minutes: summary.minutes,
      days: summary.known,
      year,
      // 0 when no session of the year saved its figures: a number token cannot be empty.
      net: profit ? profit.net : 0,
      price_cost: profit ? profit.price : 0,
      wear_cost: profit ? profit.wear : 0,
      demand_cost: profit ? profit.demand : 0,
      loss_cost: profit ? profit.loss : 0,
      change: summary.comparison ? summary.comparison.percent : 0,
      message,
    }).catch(this.error);
  }

  /** State types and reason codes the app does not know, the home's and its cars'/batteries' (#46). */
  _noteUnknown(status, reasonCodes) {
    for (const code of unknownReasons(this.homey, reasonCodes)) noteUnknown(this, 'reason', code);
    const states = [status.state, ...(Array.isArray(status.flexDevices) ? status.flexDevices : [])
      .map((f) => f && f.state)];
    for (const type of states.map(unknownStateType)) {
      if (type) noteUnknown(this, 'grid_state', type);
    }
  }

  /**
   * Reason codes to show for the home. When the home is unavailable, add the
   * reasons of its unavailable car/battery (e.g. noVehiclesPluggedIn): that is
   * usually why, and the home itself does not say so.
   */
  _reasonCodes(gridState, homeCodes, flex) {
    if (gridState !== 'unavailable') return homeCodes;
    const extra = flex.filter((f) => f.gridState === 'unavailable').flatMap((f) => f.reasonCodes);
    return [...new Set([...homeCodes, ...extra])];
  }

  // --- Thresholds ---

  async _checkThresholds(today, month) {
    const h = this.high;
    const fire = async (card, from, to, tokens) => {
      if (typeof from !== 'number' || typeof to !== 'number' || to <= from) return;
      await this.homey.flow.getDeviceTriggerCard(card).trigger(this, tokens, { from, to }).catch(this.error);
    };
    if (today !== null) {
      // New day (also when the update itself rolled the day): start from 0.
      if (h.todayKey !== this.tracker.dayKey) {
        if (h.todayKey !== undefined && h.today !== null) h.today = 0;
        h.todayKey = this.tracker.dayKey;
      }
      await fire('reward_today_passed', h.today, today, { today });
      h.today = h.today === null ? today : Math.max(h.today, today);
    }
    if (month !== null) {
      // New month (Tibber's reset, as detected by RewardTracker): start again, no fire.
      if (h.monthKey !== this.tracker.monthKey) {
        if (h.monthKey !== undefined) h.month = month;
        h.monthKey = this.tracker.monthKey;
        if (this._growth) this._growth.clear(); // a new month starts the sums again
      }
      await fire('reward_month_passed', h.month, month, { month });
      await this._rewardGrowth(h.month, month).catch((err) => this.error('reward increased:', err.message));
      h.month = h.month === null ? month : Math.max(h.month, month);
    }
  }

  /**
   * The card "The month's reward grew by X or more" (#9). Tibber updates the month about every other
   * time in a session, so the card is not run for each step: for each amount that a flow uses, the
   * increases are added, and the card runs for that amount when the sum reaches it. The sum then
   * starts again. A fall (a correction) adds nothing. The sums are kept in memory only.
   */
  async _rewardGrowth(from, to) {
    if (!Number.isFinite(from) || !Number.isFinite(to) || !(to > from)) return;
    const card = this.homey.flow.getDeviceTriggerCard('reward_increased');
    let values = [];
    try {
      if (card.getArgumentValues) values = await card.getArgumentValues(this);
      else if (!this._noArgumentValues) {
        this._noArgumentValues = true;
        this.error('reward increased: this Homey cannot read the flow arguments');
      }
    } catch (err) {
      this.error('reward increased, arguments:', err.message);
      return; // the sums are kept: one failed read must not lose the progress
    }
    const amounts = [...new Set((values || []).map((v) => Number(v && v.amount)).filter((n) => Number.isFinite(n) && n > 0))];
    const sums = this._growth || (this._growth = new Map());
    for (const key of [...sums.keys()]) if (!amounts.includes(key)) sums.delete(key); // a flow that no longer uses it
    for (const amount of amounts) {
      const sum = (sums.get(amount) || 0) + (to - from);
      if (sum + 1e-9 >= amount) {
        sums.set(amount, 0);
        await card.trigger(this, { increase: Math.round(sum * 100) / 100, month: Math.round(to * 100) / 100 }, { amount })
          .catch(this.error);
      } else {
        sums.set(amount, sum);
      }
    }
  }

  /**
   * The card "Total reward passed an amount" (#3). Like the other threshold cards: the highest
   * value so far is kept, so a small dip and rise does not run a flow twice. The first value
   * after an install only starts the count.
   */
  async _checkMilestone(total) {
    if (typeof total !== 'number') return;
    const h = this.high;
    const from = h.total;
    if (typeof from === 'number' && total > from) {
      await this.homey.flow.getDeviceTriggerCard('reward_total_passed')
        .trigger(this, { total }, { from, to: total }).catch(this.error);
    }
    h.total = typeof from === 'number' ? Math.max(from, total) : total;
  }

  // --- Values: yesterday (#24), estimate (#44), last update (#57) ---

  /**
   * "Reward yesterday" stays the same all day, so Insights shows one step per day
   * with that day's total. At start-up, take it from the saved daily totals.
   */
  async _initYesterday() {
    if (!this.hasCapability('grid_reward_yesterday')) return;
    // The instant before today began: 24 h back is the wrong date around the change to summer time.
    const tz = this.homey.clock.getTimezone();
    const yesterday = localDayKey(new Date(startOfLocalDay(Date.now(), tz) - 1), tz);
    const day = this.getDays().find((d) => d.date === yesterday);
    await setIfChanged(this, { grid_reward_yesterday: day ? day.reward : null });
  }

  /** While a session runs: Tibber's figure so far, or minutes × the usual rate if more. */
  async _updateEstimate() {
    this.estimateAt = Date.now();
    const t = this.tracker;
    let value = null;
    if (t.session) {
      const minutes = (Date.now() - t.session.startedAt) / 60000;
      const reported = Math.max(0, (t.lastMonth ?? 0) - t.session.startMonth);
      const rate = reasonStats.ratePerMinute(this.getHistory(), t.session.reason);
      value = reasonStats.estimate({ sessionReward: reported, minutes, rate });
    }
    // No session: clear it (setIfChanged skips null).
    if (value === null && this.hasCapability('grid_reward_session_estimate')
      && this.getCapabilityValue('grid_reward_session_estimate') !== null) {
      await this.setCapabilityValue('grid_reward_session_estimate', null).catch(this.error);
    }
    await setIfChanged(this, { grid_reward_session_estimate: value });
  }

  /** Time of the latest update from Tibber, e.g. "10:07", or null before the first one. */
  getUpdatedTime() {
    if (!this.conn || !this.conn.lastUpdate) return null;
    return dateFormat(localeFor(this.homey.i18n.getLanguage()), {
      timeZone: this.homey.clock.getTimezone(), hour: '2-digit', minute: '2-digit',
    }).format(new Date(this.conn.lastUpdate));
  }

  /** The "Updated" value, only when the user turned it on. */
  async _setUpdated() {
    if (!this.hasCapability(UPDATED_CAPABILITY)) return;
    this.conn.lastUpdate = Date.now();
    await setIfChanged(this, { [UPDATED_CAPABILITY]: this.getUpdatedTime() });
  }

  async _applyShowUpdated(show) {
    if (show && !this.hasCapability(UPDATED_CAPABILITY)) {
      await this.addCapability(UPDATED_CAPABILITY).catch(this.error);
    } else if (!show && this.hasCapability(UPDATED_CAPABILITY)) {
      await this.removeCapability(UPDATED_CAPABILITY).catch(this.error);
    }
  }

  /** Turns the vacation mode off when its last day (#29) has passed. Checked once a minute. */
  async _endVacation() {
    if (this.getSetting('vacation') !== true) {
      // A last day left in the settings while the mode is off is dropped (#38).
      if (this.getSetting('vacation_until')) await this.setSettings({ vacation_until: '' });
    } else if (vacationEnded(this.getSetting('vacation_until'), this._dayKey())) {
      await this.setSettings({ vacation: false, vacation_until: '' });
      this.log('Vacation mode off: the last day has passed');
    }
    await this._publishVacation();
  }

  /** The value *Vacation mode* (#39): off, on, or the last day. */
  async _publishVacation() {
    if (!this.hasCapability('grid_reward_vacation')) return;
    await setIfChanged(this, {
      grid_reward_vacation: vacationValue(this.homey, this.getSetting('vacation') === true, this.getSetting('vacation_until')),
    });
  }

  /** Vacation mode on or off (#6), the same as the setting on the device. */
  async setVacation(on, until) {
    // The last day (#29), "YYYY-MM-DD", or empty for no end. Only kept while the mode is on.
    const problem = on === true ? untilProblem(until, this._dayKey()) : null;
    if (problem) throw new Error(this.homey.__(`error.${problem}`));
    const parsed = on === true ? parseUntil(until) : { date: null };
    await this.setSettings({ vacation: on === true, vacation_until: on === true && parsed.date ? parsed.date : '' });
    this.log(`Vacation mode ${on ? 'on' : 'off'}${on && parsed.date ? ` until ${parsed.date}` : ''}`);
    await this._publishVacation().catch(this.error);
  }

  async onSettings({ newSettings, changedKeys }) {
    // A demo home sends nothing to Tibber, so it takes no token.
    if (isDemoStore(this.getStore()) && newSettings.tibber_token) throw new Error(this.homey.__('error.demo_no_token'));
    // Vacation mode set on the settings page (#29): the last day must be a date, and is dropped when the mode is off.
    if (changedKeys.includes('vacation') || changedKeys.includes('vacation_until')) {
      // Only a mode that is on has a last day: it must be a date, and not a day that has passed.
      // A last day left with the mode off is dropped by the minute check (_endVacation).
      const problem = newSettings.vacation === true ? untilProblem(newSettings.vacation_until, this._dayKey()) : null;
      if (problem) throw new Error(this.homey.__(`error.${problem}`));
      // The value on the home follows at once (the settings are saved after this returns).
      if (this.hasCapability('grid_reward_vacation')) {
        await setIfChanged(this, {
          grid_reward_vacation: vacationValue(this.homey, newSettings.vacation === true, newSettings.vacation_until),
        }).catch(this.error);
      }
    }
    if (changedKeys.includes('show_updated')) await this._applyShowUpdated(newSettings.show_updated === true);
    if (changedKeys.includes('tibber_token')) {
      const token = String(newSettings.tibber_token || '').trim();
      // Check a new token before it is saved: a wrong one gives a message here.
      if (token) await this._fetchPrices(new TibberPublicClient({ token }), { strict: true });
      await this._startPrices(token);
      if (!token) this.costDays = null; // no token: no electricity cost in the month text (#32)
    }
    // A new grid fee changes the share of the cost at once, from the days already read. The setting is saved
    // after this returns, so the new value is kept here for a few seconds.
    if (changedKeys.includes('grid_fee') || changedKeys.includes('grid_benefit')) {
      const clean = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
      this._pendingGrid = { grid_fee: clean(newSettings.grid_fee), grid_benefit: clean(newSettings.grid_benefit) };
      await this._showCostShare().catch(this.error);
      if (this.gridFeeTimer) this.homey.clearTimeout(this.gridFeeTimer);
      this.gridFeeTimer = this.homey.setTimeout(() => { this._pendingGrid = null; }, 5000);
    }
    // After the token check: if that throws, no setting is saved.
    if (changedKeys.includes('month_goal') || changedKeys.includes('month_goal_basis')) {
      await this._changeGoal(this._goalOf(newSettings.month_goal), this._basisOf(newSettings.month_goal_basis));
    }
  }

  // --- What plugging the car in is worth (IDEBANK #1 and #22, numbers of 2026-11-29) ---

  /** Count today's time without any car plugged in, and show about what it cost. */
  async _updateCarDay() {
    if (!this.carMeter) return;
    // Without the connection the cars' last known state may be old.
    const dayKey = this._dayKey();
    const today = await this.carMeter.update(this.isLive() ? homeCarFlags(this.carFlex) : null, dayKey);
    if (!this.hasCapability(MISSED_CAPABILITY)) return;
    const missed = today.observedMs
      ? missedReward(this.getDays(), dayKey, today.ms.noCarPlugged || 0)
      : null;
    await setMoneyUnit(this, [MISSED_CAPABILITY], this.getCurrencyUnit());
    // One decimal: it grows every minute, and every write is kept in Insights.
    await this._setOrClear(MISSED_CAPABILITY, missed === null ? null : Math.round(missed * 10) / 10);
  }

  /**
   * An ended day: what the home keeps about its cars, each car's plugged-in
   * time, and about what was missed. Works also days later, after a restart.
   * The day card gets figures only for a day observed nearly in full: those of
   * half a day would read as the whole day's.
   */
  async _closeCarDay(date, { incomplete = false } = {}) {
    const totals = this.carMeter && this.carMeter.totals(date);
    const devices = this._carDevices();
    const ids = new Set([
      ...this.getFlexDevices().filter((f) => f.kind === 'vehicle').map((f) => f.id),
      ...devices.map((d) => d.getData().id),
    ]);
    const reward = [...ids].reduce((sum, id) => sum + this.store.flexRewardOn(id, date), 0);
    const counted = Boolean(totals && totals.observedMs);
    const day = counted ? {
      carObservedMs: totals.observedMs,
      carAvailableMs: totals.ms.carAvailable || 0,
      noCarPluggedMs: totals.ms.noCarPlugged || 0,
      carReward: Math.round(reward * 100) / 100,
    } : {};
    // From the days before it: the day itself is not part of its own rate.
    const missed = counted && totals.observedMs >= MIN_OBSERVED_MS
      ? missedReward(this.getDays(), date, day.noCarPluggedMs) : null;

    const plugged = [];
    for (const car of devices) {
      const { id } = car.getData();
      const t = car.plugTotals ? car.plugTotals(date) : null;
      if (!t || !t.observedMs) continue;
      const pluggedMs = t.ms.plugged || 0;
      this.store.addPlugDay(id, {
        date,
        pluggedMs,
        observedMs: t.observedMs,
        reward: this.store.flexRewardOn(id, date),
        ...(incomplete ? { incomplete } : {}),
      });
      if (t.observedMs >= MIN_OBSERVED_MS) {
        plugged.push({ name: this.flexName(id), hours: Math.round((pluggedMs / HOUR_MS) * 10) / 10 });
      }
      await car.onPlugWorth(this.getPlugWorth(id), this.getCurrencyUnit()).catch(this.error);
    }
    return { day, plugged, missed };
  }

  /** The car's reward per plugged-in hour in the days before today, or null. */
  getPlugWorth(flexId) {
    return rewardPerPluggedHour(this.store.getPlugDays(flexId), this._dayKey());
  }

  // --- Forecast and monthly goal (ideas #1 and #4) ---

  _goalOf(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /** The goal's value on the device only when there is a goal. */
  async _applyGoal() {
    if (this.goal && !this.hasCapability(GOAL_CAPABILITY)) {
      await this.addCapability(GOAL_CAPABILITY).catch(this.error);
    } else if (!this.goal && this.hasCapability(GOAL_CAPABILITY)) {
      await this.removeCapability(GOAL_CAPABILITY).catch(this.error);
    }
  }

  /** What the goal counts (#10): 'net' (the month's net) or 'reward' (Tibber's reward, the default). */
  _basisOf(value) {
    return value === 'net' ? 'net' : 'reward';
  }

  /**
   * The figure the goal is measured against, with its month. 'reward': Tibber's total, but not on the first days (see
   * below). 'net': the net of this month's sessions that saved their figures (null before any); it is the app's own
   * sum, so Tibber's reset does not touch it and there is no first-days rule.
   */
  _goalValue(basis = this.goalBasis) {
    const { dayKey, key, value } = this._monthNow();
    if (basis === 'net') {
      const home = this.store.profitOf(key, 'home');
      return { key, value: home ? home.net : null, shown: home ? home.net : null };
    }
    return { key, value, shown: Number(dayKey.slice(8, 10)) >= FIRST_DAY ? value : null };
  }

  /**
   * A goal that is already passed when it is set does not run the flow card. A change of what the goal counts is
   * a new goal in this respect.
   */
  async _changeGoal(goal, basis = this.goalBasis) {
    const month = this._goalValue(basis);
    const reached = goal && month.value !== null && month.value >= goal;
    await this.setStoreValue('goalFiredMonth', reached ? month.key : null);
    this.goal = goal;
    this.goalBasis = basis;
    await this._applyGoal();
    this._enqueue(async () => {
      await this._publishOutlook();
      notifyWidgets(this.homey, 'home');
    });
  }

  /**
   * This calendar month and Tibber's figure for it. The figure is null from the
   * change of month until Tibber has reset it: until then it is last month's.
   */
  _monthNow() {
    const dayKey = this._dayKey();
    const key = dayKey.slice(0, 7);
    const value = isThisMonth(this.tracker, key) && typeof this.tracker.lastMonth === 'number'
      ? this.tracker.lastMonth : null;
    return { dayKey, key, value };
  }

  async _publishOutlook() {
    const { dayKey, key, value } = this._monthNow();
    await setMoneyUnit(this, [FORECAST_CAPABILITY], this.getCurrencyUnit());
    await this._setOrClear(FORECAST_CAPABILITY, forecastMonth(value, dayKey));
    // Like the forecast, not on the first days: a small correction of last month's
    // total, before Tibber's reset, looks like the reset. A false card then would
    // also use up this month's one card. (The net has no such rule: see _goalValue.)
    const settled = this._goalValue().shown;
    // A net below 0 is 0 % of the goal, not a negative share.
    const share = goalShare(settled, this.goal);
    await this._setOrClear(GOAL_CAPABILITY, share !== null && share < 0 ? 0 : share);
    if (!this.goal || settled === null || settled < this.goal) return;
    if (this.getStoreValue('goalFiredMonth') === key) return;
    await this.setStoreValue('goalFiredMonth', key); // once a month, also after a restart
    await this.homey.flow.getDeviceTriggerCard('month_goal_reached')
      .trigger(this, { month: settled, goal: this.goal, basis: this.goalBasis })
      .catch(this.error);
  }

  /** Like setIfChanged, but null empties the value instead of keeping an old one. */
  async _setOrClear(cap, value) {
    if (!this.hasCapability(cap) || (this.getCapabilityValue(cap) ?? null) === value) return;
    await this.setCapabilityValue(cap, value).catch(this.error);
  }

  // --- Tibber's totals per month (idea #7) ---

  async _refreshMonths() {
    if (!this.client || this.problem || this.monthsRunning || this.chargersStopped) return;
    this.monthsRunning = true;
    try {
      const before = this.store.getTibberMonths();
      const { cache, error } = await refreshMonths({
        query: (q, v) => this.client.query(q, v),
        homeId: this.homeId,
        cache: before,
        currentMonth: this._monthOf(Date.now()),
        now: Date.now(),
        stopped: () => this.chargersStopped,
      });
      if (this.chargersStopped) return;
      if (JSON.stringify(cache) !== JSON.stringify(before)) this.store.setTibberMonths(cache);
      this.monthsError = error ? { text: scrub(error.message, [this.homeId]), at: Date.now() } : null;
      if (error) this.log(`Monthly totals from Tibber: ${error.message}`);
    } finally {
      this.monthsRunning = false;
    }
  }

  /** Rows per month for the history page: the app's totals beside Tibber's. */
  getMonthTable() {
    // #35: just after midnight the tracker is still on yesterday; that day is then "today" for the table.
    const todayKey = tableToday(this.tracker.dayKey, this._dayKey());
    const reward = this.getCapabilityValue('grid_reward_today');
    const stats = statsOf(this.tracker, todayKey);
    const today = this.tracker.dayKey === todayKey && typeof reward === 'number' ? {
      date: todayKey, reward, sessions: stats.sessionsToday, minutes: stats.minutesToday,
    } : null;
    return monthTable({
      days: this.getDays(), today, cache: this.store.getTibberMonths(), todayKey,
    });
  }

  // --- Spot price (#87 step 1, needs a personal token) ---

  /** Prices of yesterday, today and tomorrow, sorted ({ startsAt, energy, total }). */
  getPrices() {
    return this.prices || [];
  }

  async _startPrices(token) {
    if (this.priceTimer) this.homey.clearInterval(this.priceTimer);
    this.priceTimer = null;
    const t = String(token || '').trim();
    if (!t) {
      this.priceClient = null;
      for (const cap of [PRICE_CAPABILITY, COST_CAPABILITY, TIME_ZONE_CAPABILITY, ...PROFIT_CAPABILITIES]) {
        if (this.hasCapability(cap)) await this.removeCapability(cap).catch(this.error);
      }
      return;
    }
    for (const cap of [PRICE_CAPABILITY, COST_CAPABILITY, TIME_ZONE_CAPABILITY, ...PROFIT_CAPABILITIES]) {
      if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    }
    this.priceClient = new TibberPublicClient({ token: t });
    this.priceTimer = this.homey.setInterval(
      () => this._enqueue(() => this._fetchPrices(this.priceClient)), PRICE_FETCH_MS,
    );
    this._enqueue(() => this._fetchPrices(this.priceClient));
  }

  /** strict: throw a readable error (for the settings); otherwise only log. */
  async _fetchPrices(client, { strict = false } = {}) {
    if (!client) return;
    try {
      const result = await client.getPrices(this.homeId);
      if (!result) throw new Error(this.homey.__('error.token_home'));
      if (result.prices.length) {
        // Tibber only gives today and tomorrow: keep yesterday's for sessions across midnight (#88).
        const tz = this.homey.clock.getTimezone();
        const yesterday = startOfLocalDay(startOfLocalDay(Date.now(), tz) - 12 * 3600 * 1000, tz);
        this.prices = mergePrices(this.prices, result.prices, yesterday);
        if (JSON.stringify(this.getStoreValue('prices')) !== JSON.stringify(this.prices)) {
          await this.setStoreValue('prices', this.prices);
        }
        this.retryProfit();
      }
      if (result.currency) await this._priceUnit(result.currency);
      await this._publishPrice();
      await this._checkTomorrowPrices().catch((err) => this.error('tomorrow:', err));
      await this._fetchCostShare(client).catch((err) => this.log('Electricity cost:', err.message));
      await this._checkTimeZone(client).catch((err) => this.log('Time zone check:', err.message));
    } catch (err) {
      const text = err instanceof TibberTokenError ? this.homey.__('error.token') : err.message;
      this.log('Spot prices:', err.message);
      if (strict) throw new Error(text);
    }
  }

  /**
   * Is Homey's time zone the home's (#19)? Read once a day from Tibber's official API (with the
   * personal token). A different clock gives a log line, a line in the diagnostics and one
   * notification a week at most. An answer that is missing or not understood says nothing.
   */
  async _checkTimeZone(client) {
    const now = Date.now();
    if (this.timeZoneCheckedAt && now - this.timeZoneCheckedAt < 20 * 3600 * 1000) return;
    this.timeZoneCheckedAt = now; // before the call: a failing one is not tried every hour
    let home;
    try {
      home = await client.getTimeZone(this.homeId);
    } catch (err) {
      this.timeZoneResult = { at: now, status: 'error' }; // for the check tab (#4)
      await this._showTimeZone();
      throw err;
    }
    const homey = this.homey.clock.getTimezone();
    const same = sameClock(homey, home, now);
    this.timeZoneResult = {
      at: now, status: same === true ? 'same' : same === false ? 'differs' : 'unknown', homey, home: String(home || ''),
    };
    this.timeZoneProblem = same === false ? `Homey ${homey}, home in Tibber ${home}` : null;
    await this._showTimeZone();
    if (same !== false) return;
    this.log(`Time zone differs: ${this.timeZoneProblem}`);
    const last = this.getStoreValue('timeZoneWarnedAt');
    if (typeof last === 'number' && now - last < 7 * 24 * 3600 * 1000) return;
    await this.setStoreValue('timeZoneWarnedAt', now);
    await this.homey.notifications.createNotification({
      excerpt: this.homey.__('notification.time_zone', { homey, home }),
    }).catch(this.error);
  }

  /** The result of the time zone check as a value on the home (#2), so it shows that the check has run. */
  async _showTimeZone() {
    if (!this.hasCapability(TIME_ZONE_CAPABILITY) || !this.timeZoneResult) return;
    const text = this.homey.__(`time_zone_status.${this.timeZoneResult.status}`);
    await setIfChanged(this, { [TIME_ZONE_CAPABILITY]: text });
  }

  /**
   * How much of this month's electricity cost Grid Rewards covered (#14), for the days Tibber
   * has a cost for. Left empty when there is no cost. The value is not cleared by a failed
   * read: an old share is better than none for an hour.
   */
  async _fetchCostShare(client) {
    if (!this.hasCapability(COST_CAPABILITY)) return;
    const result = await client.getCostDays(this.homeId);
    if (!result) return;
    const monthKey = localDayKey(new Date(), this.homey.clock.getTimezone()).slice(0, 7);
    this.costDays = result.days; // kept for the month's notification text (#32)
    await this._showCostShare();
  }

  /** What the home pays the owner of the grid for each kWh bought (the setting), 0 when it is not set. */
  _gridFee() {
    return this._gridSetting('grid_fee');
  }

  /**
   * The grid fee for the cost of a session and the break-even (#2): a number, or a function of the time when the night
   * fee is on (lib/gridFee.js). The share of the electricity cost (_showCostShare) still uses the one day fee, since
   * Tibber's cost comes per day, not per hour.
   */
  gridFeeSchedule() {
    return gridFeeOf({
      day: this._gridFee(),
      night: this.getSetting('grid_fee_night'),
      from: this.getSetting('grid_fee_night_from'),
      to: this.getSetting('grid_fee_night_to'),
      on: this.getSetting('grid_fee_night_on') === true,
    }, this.homey.clock.getTimezone());
  }

  /** What the owner of the grid pays back for each kWh sold (nätnytta, the setting), 0 when it is not set. */
  _gridBenefit() {
    return this._gridSetting('grid_benefit');
  }

  /** A grid setting: the value that is being saved (kept for a few seconds), else the saved one; never below 0. */
  _gridSetting(key) {
    const v = this._pendingGrid ? this._pendingGrid[key] : Number(this.getSetting(key));
    return Number.isFinite(v) && v >= 0 ? v : 0;
  }

  /** The share of the cost that was covered, from the days already read, with the grid fee on the kWh bought. */
  async _showCostShare() {
    if (!this.hasCapability(COST_CAPABILITY) || !this.costDays) return;
    const monthKey = localDayKey(new Date(), this.homey.clock.getTimezone()).slice(0, 7);
    const found = costShare(this.costDays, this.getDays(), monthKey, this._gridFee(), this._gridBenefit());
    await this._setOrClear(COST_CAPABILITY, found ? found.share : null);
  }

  async _priceUnit(currency) {
    const unit = currency === 'EUR' ? '€/kWh' : 'kr/kWh';
    if (!this.hasCapability(PRICE_CAPABILITY) || this.priceUnitShown === unit) return;
    this.priceUnitShown = unit;
    const units = Object.fromEntries(['en', 'sv', 'no', 'da', 'de', 'nl'].map((l) => [l, unit]));
    await this.setCapabilityOptions(PRICE_CAPABILITY, { units }).catch(this.error);
  }

  /**
   * A session ended: estimate its net now, or when the battery's energy is known
   * (#88). Needs a token; a session no car/battery delivered in is left out.
   */
  _queueSessionProfit(ev) {
    if (!this.priceClient || !ev.flex || !ev.flex.length) return;
    const {
      startedAt, endedAt, reward, reason, flex,
    } = ev;
    this.store.setPendingProfit([...this.store.getPendingProfit(), {
      startedAt, endedAt, reward, reason, flex,
    }]);
    this.retryProfit(); // after the job that is running: the cards of the net come after "session ended"
  }

  /** New battery energy or prices: some sessions may have been waiting for them. */
  retryProfit() {
    if (!this.store || !this.store.getPendingProfit().length) return;
    this._enqueue(async () => {
      if (!this._settleProfit()) return;
      await this._publishProfit();
      if (this.goalBasis === 'net') await this._publishOutlook(); // a net that just arrived can reach the goal (#10)
      notifyWidgets(this.homey, 'home');
    });
  }

  /** Estimate the waiting sessions. Returns true if any got its net. */
  _settleProfit() {
    // Out of the queue first: a failure after that loses one net, but never counts it twice.
    const remove = (ev) => this.store.setPendingProfit(this.store.getPendingProfit()
      .filter((x) => x.startedAt !== ev.startedAt || x.endedAt !== ev.endedAt));
    let done = false;
    for (const ev of this.store.getPendingProfit()) {
      try {
        const r = this._sessionProfit(ev);
        if (!r.missing) {
          remove(ev);
          this.store.addProfit(this._monthOf(ev.endedAt), r.nets, r.calc && r.calc.parts);
          this.store.setSessionNet(ev, r);
          this.log(`Session net: ${ev.reward} − ${r.cost} = ${r.net}`);
          done = true; // before the cards: a card must never stop the publishing that follows
          this._fireSessionNet(ev, r);
          this._fireSessionWeak(ev, r);
        } else if (Date.now() - ev.endedAt > (/seen only once|not fetched since/.test(r.missing) ? PROFIT_WAIT_ENERGY_MS : PROFIT_WAIT_MS)) {
          remove(ev);
          this.store.setSessionNetMissing(ev, r.code || 'error'); // the history page says why there is no net
          const span = [ev.startedAt, ev.endedAt].map((t) => new Date(t).toISOString()).join(' to ');
          this.log(`Session net not estimated for ${span}: ${r.missing}`);
        }
      } catch (err) {
        this.error('Session net:', err.message); // must never lose the session itself
        // A session that keeps failing is not tried for ever: after the longest wait it is let go, once.
        if (Date.now() - ev.endedAt > PROFIT_WAIT_ENERGY_MS) {
          remove(ev);
          this.store.setSessionNetMissing(ev, 'error');
          this.log(`Session net not estimated for ${new Date(ev.startedAt).toISOString()}: it kept failing (${err.message})`);
        }
      }
    }
    return done;
  }

  /**
   * The cards "the net of a session is known" (#11): one on the home with the whole session, one on
   * each car or battery with its own part. Not awaited: the settling must not wait for a flow, and a
   * card that fails is logged and does not stop the next.
   */
  _fireSessionNet(ev, r) {
    const minutes = Math.round((ev.endedAt - ev.startedAt) / 60000);
    this.homey.flow.getDeviceTriggerCard('session_net_ready')
      .trigger(this, {
        net: r.net, cost: r.cost, reward: ev.reward, minutes,
      }).catch(this.error);
    for (const id of ev.flex || []) {
      const device = this._flexDevicesOfHome().find((d) => d.getData().id === id);
      if (!device || !device.onSessionNet || typeof r.nets[id] !== 'number') continue;
      device.onSessionNet({ net: r.nets[id], reward: ev.reward / ev.flex.length, minutes })
        .catch(this.error);
    }
  }

  /**
   * The card "a session turned out weak or negative" (#8), with the main reason in the user's language. Not awaited, as above.
   */
  _fireSessionWeak(ev, r) {
    const minutes = Math.round((ev.endedAt - ev.startedAt) / 60000);
    const weak = weakCard({
      reward: ev.reward, net: r.net, minutes, calc: r.calc,
    });
    if (!weak) return;
    this.homey.flow.getDeviceTriggerCard('session_weak')
      .trigger(this, {
        net: r.net, reward: ev.reward, minutes, reason: this.homey.__(`weak_reason.${weak.code}`), percent: weak.pct,
      }, { negative: weak.negative }).catch(this.error);
  }

  /**
   * Per car/battery what the session cost and what was left (lib/profit.js):
   * { net, cost, nets }, or { missing } (why) while prices or energy are missing.
   */
  _sessionProfit(ev) {
    const tz = this.homey.clock.getTimezone();
    const dayOf = (ms) => startOfLocalDay(ms, tz);
    const known = this.getFlexDevices();
    const nets = {};
    let net = 0;
    let cost = 0;
    const calc = {
      priceCost: 0, wearCost: 0, demandCost: 0, lossCost: 0, discharged: 0, chargeKw: 0,
    };
    const parts = []; // one per car or battery: what each cost with its own wear and demand charge (#22)
    for (const id of ev.flex) {
      const device = this._flexDevicesOfHome().find((d) => d.getData().id === id);
      const input = device && device.profitInput ? device.profitInput()
        : { kind: (known.find((f) => f.id === id) || {}).kind };
      // A car or a battery? Not known any more.
      if (!input.kind) return { missing: 'a car or battery of the session is no longer known', code: 'device' };
      // A session across midnight is split per day, each part against its own day's prices (#13).
      const r = estimateByDay({
        ...input,
        reason: ev.reason,
        reward: ev.reward / ev.flex.length,
        startedAt: ev.startedAt,
        endedAt: ev.endedAt,
        prices: this.getPrices(),
        energyPerQuarter: ENERGY_PER_QUARTER,
        gridFee: this.gridFeeSchedule(),
      }, dayOf);
      if (r.missing) {
        return { missing: `${input.kind}: ${r.missing}; ${this.getPrices().length} prices stored`, code: r.code || 'error' };
      }
      nets[id] = r.net;
      net += r.net;
      cost += r.cost;
      calc.priceCost += r.priceCost || 0;
      calc.wearCost += r.wearCost || 0;
      calc.demandCost += r.demandCost || 0;
      calc.lossCost += r.lossCost || 0;
      calc.discharged += r.discharged || 0;
      calc.chargeKw += r.chargeKw || 0; // kept for sessions read by older code
      const r4 = (v) => Math.round((v || 0) * 10000) / 10000;
      // The price and the energy of each quarter (#4), so that the page can draw why a discharge was dear. A battery only.
      const line = input.kind === 'battery' ? timelineOf({
        actual: input.actual, prices: this.getPrices(), startedAt: ev.startedAt, endedAt: ev.endedAt, energyPerQuarter: ENERGY_PER_QUARTER,
      }) : null;
      parts.push({
        id,
        name: this.flexName(id),
        kind: input.kind,
        reward: Math.round((ev.reward / ev.flex.length) * 10000) / 10000,
        priceCost: r4(r.priceCost),
        wearCost: r4(r.wearCost),
        demandCost: r4(r.demandCost),
        lossCost: r4(r.lossCost),
        ...(input.kind === 'battery' ? { lossBase: r4(r.lossBase) } : {}),
        discharged: Math.round((r.discharged || 0) * 100) / 100,
        chargeKw: Math.round((r.chargeKw || 0) * 1000) / 1000,
        wear: Number.isFinite(input.wear) ? input.wear : 0,
        demandCharge: Number.isFinite(input.demandCharge) ? input.demandCharge : 0,
        ...(line ? { line } : {}),
        // A car's energy and where it came from (#12): the charger's meter, or minutes × charging power. A battery keeps `discharged`.
        ...(input.kind === 'vehicle' && (r.charged > 0 || r.energyMeasured) ? { charged: Math.round(r.charged * 100) / 100 } : {}),
        ...(input.kind === 'vehicle' && r.energyMeasured ? { energyMeasured: true } : {}),
      });
    }
    nets.home = Math.round(net * 100) / 100;
    return {
      net: nets.home,
      cost: Math.round(cost * 100) / 100,
      nets,
      calc: {
        priceCost: Math.round(calc.priceCost * 10000) / 10000,
        wearCost: Math.round(calc.wearCost * 10000) / 10000,
        demandCost: Math.round(calc.demandCost * 10000) / 10000,
        lossCost: Math.round(calc.lossCost * 10000) / 10000,
        discharged: Math.round(calc.discharged * 100) / 100,
        chargeKw: Math.round(calc.chargeKw * 1000) / 1000,
        parts,
      },
    };
  }

  /** Net this month, share of sessions that paid off and "profitable", on the home and each car/battery. */
  async _publishProfit() {
    if (!this.hasCapability('grid_reward_net_month')) return;
    const month = this._monthOf(Date.now());
    const home = this.store.profitOf(month, 'home');
    await setMoneyUnit(this, ['grid_reward_net_month'], this.getCurrencyUnit());
    await setIfChanged(this, { grid_reward_net_month: home ? home.net : 0 });
    // Emptied in a month without any net yet, so that last month's answer is not left.
    await this._setOrClear('grid_reward_profitable_share', home ? home.share : null);
    await this._setOrClear('grid_reward_profitable', home ? home.profitable : null);
    if (home) await this._checkNetNegative(home.net).catch((err) => this.error('net:', err));
    await this._publishNetForecast(month, home).catch((err) => this.error('net forecast:', err));
    const unit = this.getCurrencyUnit();
    for (const device of this._flexDevicesOfHome()) {
      const v = this.store.profitOf(month, device.getData().id);
      if (v && device.onProfit) await device.onProfit({ ...v, unit }).catch(this.error);
      else if (!v && device.onNoProfit) await device.onNoProfit().catch(this.error);
    }
  }

  /**
   * The month's net as a range, with how far it is to plus (#3): a sentence, empty before 10 sessions of the month have
   * a net (lib/netForecast.js). The range is about one standard deviation each way, from the sessions of the month.
   */
  async _publishNetForecast(month, home) {
    const cap = 'grid_reward_net_forecast';
    if (!this.hasCapability(cap)) return;
    const tz = this.homey.clock.getTimezone();
    const dayKey = this._dayKey();
    const hourNow = Number(new Date().toLocaleString('en-GB', { timeZone: tz, hour: 'numeric', hour12: false })) % 24;
    const elapsedDays = Number(dayKey.slice(8, 10)) - 1 + hourNow / 24 + 0.5 / 24;
    const nets = this.getHistory()
      .filter((s) => this._monthOf(s.endedAt) === month && typeof s.net === 'number')
      .map((s) => s.net);
    // The sessions of the month with a net, from the month's total (the list above holds only the newest 100).
    const kept = this.store.getProfit()[month];
    const sessions = kept && kept.home && typeof kept.home.sessions === 'number' ? kept.home.sessions : undefined;
    const f = home ? forecastNet({
      nets, net: home.net, elapsedDays, daysInMonth: daysIn(month), sessions,
    }) : null;
    let text = null;
    if (f) {
      const unit = this.getCurrencyUnit();
      text = this.homey.__('net_forecast.range', { low: f.low, high: f.high, unit });
      if (f.toPlus > 0) text += ` ${this.homey.__('net_forecast.to_plus', { gap: f.toPlus, unit })}`;
    }
    await this._setOrClear(cap, text);
  }

  // --- The advice (#40, #41) and the fall in reward (#42) ---

  /** The advice of one month: the home first, then each car and battery with sessions that have a net. */
  getAdvice(month) {
    const totals = this.store.getProfit()[month] || {};
    return Object.keys(totals)
      .sort((a, b) => (a === 'home' ? -1 : b === 'home' ? 1 : 0))
      .map((key) => ({ key, name: key === 'home' ? this.getName() : this.flexName(key), ...adviceFor(totals[key]) }))
      .filter((a) => a.code);
  }

  /**
   * The advice card for the month that ended, once. It waits for the nets of that month, which may come hours
   * after midnight. The first run after an update only notes where it starts: no card for an older month.
   */
  async _checkAdvice() {
    const month = this._monthOf(Date.now());
    const ended = previousMonth(month);
    const sent = this.getStoreValue('adviceMonth');
    if (sent && sent >= ended) return;
    if (sent) {
      // Also a session that has ended and is not settled yet: it is in no list of nets until then.
      const unsettled = this.tracker.pending ? [this.tracker.pending] : [];
      const waiting = [...unsettled, ...this.store.getPendingProfit()].some((ev) => this._monthOf(ev.endedAt) === ended);
      const early = this._monthOf(Date.now() - ADVICE_WAIT_HOURS * HOUR_MS) !== month;
      if (waiting && early) return;
    }
    await this.setStoreValue('adviceMonth', ended);
    if (!sent) return;
    const all = this.getAdvice(ended);
    const list = withoutRepeat(all);
    if (!list.length) return;
    const unit = this.getCurrencyUnit();
    const home = all.find((a) => a.key === 'home') || list[0];
    const message = `Grid Rewards ${ended}: ${list.map((a) => adviceText(this.homey, a.name, a, unit)).join(' ')}`;
    await this.homey.flow.getDeviceTriggerCard('monthly_advice').trigger(this, {
      month: ended, message, net: home.net, low: home.low === null ? home.net : home.low, high: home.high === null ? home.net : home.high,
    }).catch(this.error);
    await this._timeline(message);
  }

  /** Once a day, after yesterday is saved: has the reward fallen? Days of a vacation are not counted, before or after. */
  async _checkRewardDrop() {
    const today = this._dayKey();
    // The vacation's days are kept, so that they are neither taken for a fall nor hide one later.
    const away = this.getStoreValue('vacationDays') || [];
    if (homeOnVacation(this)) {
      const oldest = periods.shiftDay(today, -RECENT_DAYS - BASE_DAYS);
      if (!away.includes(today)) await this.setStoreValue('vacationDays', [...away.filter((d) => d >= oldest), today]);
      return;
    }
    if (this.tracker.dayKey !== today || this.getStoreValue('dropCheckedDay') === today) return;
    await this.setStoreValue('dropCheckedDay', today);
    const days = this.getDays().filter((d) => !away.includes(d.date));
    const cars = this._carDevices().map((d) => this.store.getPlugDays(d.getData().id));
    const r = checkDrop(days, today, { cars, alarm: this.getStoreValue('dropAlarm') === true });
    if (r.alarm !== (this.getStoreValue('dropAlarm') === true)) await this.setStoreValue('dropAlarm', r.alarm);
    if (!r.fire) return;
    const cause = this.homey.__(`drop.${r.fire.cause}`);
    const message = this.homey.__('drop.message', { percent: r.fire.percent, cause });
    await this.homey.flow.getDeviceTriggerCard('reward_dropped')
      .trigger(this, { percent: r.fire.percent, cause, message })
      .catch(this.error);
    await this._timeline(message);
  }

  async _publishPrice() {
    if (!this.hasCapability(PRICE_CAPABILITY)) return;
    const p = priceAt(this.prices, Date.now());
    await setIfChanged(this, { [PRICE_CAPABILITY]: p ? Math.round(p.energy * 1000) / 1000 : null });
  }

  /** Display unit for money, e.g. for the widget and the history page. */
  getCurrencyUnit() {
    return this.getStoreValue('currencyUnit') || 'kr';
  }

  /**
   * "No contact with Tibber for X hours": a failed login, a changed API or a connection that stays down. Counted like
   * "unavailable for X hours" (lib/unavailable.js), and kept over a restart. Not muted by vacation mode: it is about
   * the app, and nothing is saved while it lasts.
   */
  async _checkContact() {
    const now = Date.now();
    if (!this.contactWatch) this.contactWatch = unavailable.restore(this.getStoreValue('noContactSince'), now);
    const r = unavailable.step(this.contactWatch, this.isLive() ? 'available' : 'unavailable', now);
    const changed = r.watch.since !== this.contactWatch.since;
    this.contactWatch = r.watch;
    if (changed) await this.setStoreValue('noContactSince', r.watch.since);
    if (!r.fire) return;
    // An app card: a home that cannot log in is unavailable, and Homey runs no cards on an unavailable device.
    await this.homey.flow.getTriggerCard('no_contact_for')
      .trigger({ hours: Math.round((r.fire.toMin / 60) * 10) / 10, home: this.getName() }, r.fire)
      .catch(this.error);
  }

  async _checkUnavailable(gridState) {
    await this.unavailWatch.check(gridState, this.lastReason);
  }

  /** "No session for X days" (#15): checked once a minute. */
  async _checkQuiet(gridState) {
    const r = quiet.step(this.quietWatch, {
      gridState,
      connected: this.conn.state === 'connected',
      now: Date.now(),
      lastSessionAt: (this.store.getHistory()[0] || {}).endedAt,
    });
    const before = this.quietWatch;
    this.quietWatch = r.watch;
    // While a session runs `since` moves every minute: it is saved when the session is over.
    if (gridState !== 'delivering' && (r.watch.since !== before.since || r.watch.seen !== before.seen)) {
      await this.setStoreValue('quietWatch', quiet.persisted(r.watch));
    }
    if (!r.fire || homeOnVacation(this)) return; // vacation mode (#6)
    await this.homey.flow.getDeviceTriggerCard('quiet_for')
      .trigger(this, { days: Math.round((r.fire.toMin / 1440) * 10) / 10 }, r.fire)
      .catch(this.error);
  }

  /** "The session has lasted X minutes" (#19): checked once a minute. */
  async _checkSessionRunning() {
    const r = sessionRun.step(this.sessionWatch, this.tracker.session, Date.now());
    // Without contact the card waits: the watch only takes note of a new session, so that no time is used up.
    if (!this.isLive()) {
      if (!this.sessionWatch && r.watch) this.sessionWatch = r.watch;
      return;
    }
    this.sessionWatch = r.watch;
    if (!r.fire) return;
    await this.homey.flow.getDeviceTriggerCard('session_running')
      .trigger(this, { minutes: r.fire.toMin }, r.fire)
      .catch(this.error);
  }

  /**
   * The action card "Refresh now" (#10): the batteries' details and the cars' plans are read at once,
   * and the connection is made again if it is down. Grid Rewards figures are pushed, so there is
   * nothing to read for them. Once every 30 seconds.
   */
  async refreshNow() {
    if (this.problem === 'auth') throw new Error(this.homey.__('error.auth'));
    const now = Date.now();
    if (now - (this.refreshedAt || 0) < REFRESH_MIN_GAP_MS) throw new Error(this.homey.__('error.refresh_too_soon'));
    this.refreshedAt = now;
    if (this.sub && typeof this.sub.reconnectNow === 'function') this.sub.reconnectNow();
    let fresh = 0;
    for (const device of this._flexDevicesOfHome()) {
      if (typeof device.refreshNow !== 'function') continue;
      // false: nothing was read for that device: it was read a moment ago, or a read could not start (#26, #33).
      if (await device.refreshNow().catch(this.error) === false) fresh += 1;
    }
    if (fresh > 0) this.log(`Refresh now: nothing was read for ${fresh} device(s) (read a moment ago, or the read could not start)`);
  }

  // --- Flow cards for the spot price (#20) and the profitability (#21) ---

  /** Today's local day [from, to), in Homey's time zone. */
  _dayRange(now = Date.now()) {
    const tz = this.homey.clock.getTimezone();
    const from = startOfLocalDay(now, tz);
    return [from, startOfLocalDay(from + 26 * HOUR_MS, tz)];
  }

  /** The spot price now ({ startsAt, energy, total }); throws a readable error without one. */
  spotPriceNow() {
    const p = this.hasCapability(PRICE_CAPABILITY) ? priceAt(this.prices, Date.now()) : null;
    if (!p) throw new Error(this.homey.__('error.no_spot_price'));
    return p;
  }

  /** Is this hour among the `hours` cheapest of the local day? */
  isCheapHour(hours) {
    this.spotPriceNow();
    const [from, to] = this._dayRange();
    const r = isAmongCheapest(this.prices, Date.now(), hours, from, to);
    if (r === null) throw new Error(this.homey.__('error.no_spot_price'));
    return r;
  }

  /**
   * For the condition card "the latest session was weak" (#11): whether the newest session with a known net was
   * weak or negative (which = 'negative': only negative). Throws while no session has a net, so a flow does not
   * read "no" as "it went well". Counted from the saved history, so it also works after a restart.
   */
  lastSessionWeak(which) {
    const last = this.store.getHistory().find((s) => typeof s.net === 'number' && Number.isFinite(s.net));
    if (!last) throw new Error(this.homey.__('error.no_session_net'));
    const weak = weakCard(last);
    if (!weak) return false;
    return which !== 'negative' || weak.negative === true;
  }

  /** This month's net (the capability's value), or throws while it is not known. */
  netThisMonth() {
    const v = this.hasCapability('grid_reward_net_month') ? this.getCapabilityValue('grid_reward_profitable') : null;
    if (typeof v !== 'boolean') throw new Error(this.homey.__('error.no_profit'));
    return this.getCapabilityValue('grid_reward_net_month') || 0;
  }

  /** "Tomorrow's prices have arrived": once per day, also after a restart. */
  async _checkTomorrowPrices() {
    const [, todayTo] = this._dayRange();
    const [, tomorrowTo] = this._dayRange(todayTo + HOUR_MS);
    const range = rangeOfHours(this.prices, todayTo, tomorrowTo);
    if (!range) return;
    const key = localDayKey(new Date(todayTo + HOUR_MS), this.homey.clock.getTimezone());
    // Set at once: two checks at the same time (the queue and the settings) must not both run.
    if (this.tomorrowFiring === key || this.getStoreValue('tomorrowPricesFired') === key) return;
    this.tomorrowFiring = key;
    await this.setStoreValue('tomorrowPricesFired', key);
    const round3 = (v) => Math.round(v * 1000) / 1000;
    await this.homey.flow.getDeviceTriggerCard('tomorrow_prices_arrived')
      .trigger(this, { lowest: round3(range.min), highest: round3(range.max), average: round3(range.avg) })
      .catch(this.error);
  }

  /** "This month's net turned negative": when it goes from 0 or more to below 0; again after a rise. */
  async _checkNetNegative(net) {
    const month = this._monthOf(Date.now());
    const fired = this.getStoreValue('netNegativeMonth');
    if (net < 0 && fired !== month) {
      await this.setStoreValue('netNegativeMonth', month);
      await this.homey.flow.getDeviceTriggerCard('month_net_negative')
        .trigger(this, { net }).catch(this.error);
    } else if (net >= 0 && fired === month) {
      await this.setStoreValue('netNegativeMonth', null);
    }
  }

  // --- Saved per home (lib/HomeStore.js), used by the settings page, widgets and export ---

  /** Finished sessions, newest first. */
  getHistory() {
    return this.store.getHistory();
  }

  /** A note on a saved session (#7): the text as saved ('' = taken away), or null when the session is not saved. */
  setSessionNote(startedAt, endedAt, text) {
    return this.store.setSessionNote(startedAt, endedAt, text);
  }

  /** The months folded away from the daily totals (#5, #21). */
  getDayArchive() {
    return this.store.getDayArchive();
  }

  /** The split of the reward for the months of sessions that left the history (#22). */
  getProfitArchive() {
    return this.store.getProfitArchive();
  }

  /** Daily totals { date, reward, sessions, minutes }, newest first. */

  getDays() {
    return this.store.getDays();
  }

  /** This month so far against the same days last month (lib/comparison.js), or null. */
  getMonthComparison() {
    return sameDaysLastMonth(this.getDays(), this._dayKey());
  }

  /** { home: rec, [flexId]: rec } */
  getRecords() {
    return this.store.getRecords();
  }

  /** { 'YYYY-MM': { reason: { sessions, reward, minutes } } } */
  getReasonStats() {
    return this.store.getReasonStats();
  }

  async _fireRecords(found) {
    for (const b of found) {
      const tokens = { record: this.homey.__(`records.${b.type}`), value: b.value, previous: b.previous };
      this.log(`New record${b.id ? ` for ${b.id}` : ''}: ${b.type} ${b.previous} -> ${b.value}`);
      const device = b.id ? this._flexDevicesOfHome().find((d) => d.getData().id === b.id) : this;
      if (!device) continue; // a car/battery without a device in Homey
      await this.homey.flow.getDeviceTriggerCard(b.id ? 'flex_record_broken' : 'record_broken')
        .trigger(device, tokens).catch(this.error);
    }
  }

  // --- Connection status in the device settings ---

  _setConnection(state) {
    // The time without a connection (#49): from the break until it is back.
    if (this.conn.state === 'connected' && state !== 'connected') this.outageSince = Date.now();
    else if (state === 'connected' && this.outageSince) {
      this._noteOutage(this.outageSince, Date.now());
      this.outageSince = null;
    }
    if (state === 'connected' && this.conn.state !== 'connected') this.conn.since = Date.now();
    if (state !== 'connected') this.conn.since = null;
    this.conn.state = state;
    this._publishConnection({ force: true });
  }

  _formatTime(ms) {
    if (!ms) return '–';
    const lang = localeFor(this.homey.i18n.getLanguage());
    return dateFormat(lang, {
      timeZone: this.homey.clock.getTimezone(), dateStyle: 'short', timeStyle: 'medium',
    }).format(new Date(ms));
  }

  _publishConnection({ force = false } = {}) {
    const now = Date.now();
    if (!force && now - this.conn.shownAt < CONNECTION_SETTINGS_MS) return;
    this.conn.shownAt = now;
    this.setSettings({
      conn_status: this.homey.__(`conn.${this.conn.state}`),
      conn_last_update: this._formatTime(this.conn.lastUpdate),
      conn_connected_since: this._formatTime(this.conn.since),
      conn_reconnects: String(this.conn.reconnects),
      conn_last_error: this._errorText(),
      conn_last_close: this._closeText(),
      unknown_codes: unknownText(this) || '–',
    }).catch(this.error);
  }

  // --- Latest error and connection close (idea #48) ---

  /**
   * Kept in memory at once; saved when the text is new, else at most every ERROR_SAVE_MS. During an
   * outage the same error comes every few minutes. Returns true for a new text.
   */
  _rememberError(err) {
    const text = scrub(err.message, [this.homeId, this.getStore().email]);
    const now = Date.now();
    const changed = !this.lastError || this.lastError.text !== text;
    this.lastError = { text, at: now };
    if (changed || now - (this.errorSavedAt || 0) >= ERROR_SAVE_MS) {
      this.errorSavedAt = now;
      this.setStoreValue('lastError', this.lastError).catch(this.error);
    }
    return changed;
  }

  /** The connection broke (#49, #43): counted per day, and the cards for an unstable connection. */
  async _noteBreak(close) {
    const now = Date.now();
    const code = close && typeof close.code === 'number' ? close.code : null;
    this.store.setConnectionDays(connectionStats.addBreak(this.store.getConnectionDays(), this._dayKey(), code, close && close.reason));
    const recent = connectionStats.recentBreaks(this.breakTimes, now);
    this.breakTimes = recent.times;
    const card = (id) => this.homey.flow.getDeviceTriggerCard(id);
    await card('connection_unstable')
      .trigger(this, { count: recent.count, code: code === null ? 0 : code }, { count: recent.count })
      .catch(this.error);
    if (connectionStats.isUnusual(code, close && close.reason)) {
      await card('connection_closed_oddly').trigger(this, { code, meaning: this._closeMeaning(code) }).catch(this.error);
    }
  }

  /**
   * An error answer from Tibber, counted on today (#22). `lasting`: the answer before it was an error too. Called by the
   * home's own subscription and by its batteries and cars. It never throws: a count must not break what called it.
   */
  noteQueryError(lasting) {
    try {
      this.store.setConnectionDays(connectionStats.addError(this.store.getConnectionDays(), this._dayKey(), Boolean(lasting)));
    } catch (err) {
      this.error('error count:', err.message);
    }
  }

  /** The time without a connection, split over the days (#49). */
  _noteOutage(from, to) {
    const tz = this.homey.clock.getTimezone();
    const list = connectionStats.addOutage(this.store.getConnectionDays(), from, to, {
      dayKeyOf: (ms) => localDayKey(new Date(ms), tz),
      nextDayStart: (ms) => startOfLocalDay(startOfLocalDay(ms, tz) + 26 * HOUR_MS, tz),
    });
    this.store.setConnectionDays(list);
  }

  /** The connection per day, newest first (for the settings page). */
  getConnectionDays() {
    return this.store.getConnectionDays();
  }

  /** What a close code means, in Homey's language. */
  _closeMeaning(code) {
    const key = `conn.codes.c${code}`;
    const known = this.homey.__(key);
    return known && known !== key ? known : this.homey.__('conn.codes.unknown');
  }

  /** "Write sessions in the timeline" (#11): a notification in Homey's timeline, if the setting is on. */
  async _timeline(message) {
    if (this.getSetting('timeline') !== true || !message) return;
    await this.homey.notifications.createNotification({ excerpt: message }).catch(this.error);
  }

  _rememberClose(close) {
    this.lastClose = { ...close, reason: scrub(close.reason, [this.homeId, this.getStore().email]) };
    this.setStoreValue('lastClose', this.lastClose).catch(this.error);
  }

  _errorText() {
    const e = this.lastError;
    return e ? this.homey.__('conn.error_at', { text: e.text, time: this._formatTime(e.at) }) : '–';
  }

  /** E.g. "1001 server going away, after 11 min (2026-11-29 10:42:00)". */
  _closeText() {
    const c = this.lastClose;
    if (!c) return '–';
    const meaning = this._closeMeaning(c.code);
    return this.homey.__(c.minutes === null ? 'conn.close_not_ready' : 'conn.close', {
      code: c.code,
      text: c.reason ? `${meaning}, "${c.reason}"` : meaning,
      minutes: c.minutes,
      time: this._formatTime(c.at),
    });
  }

  /** For "Copy diagnostics" (lib/diagnostics.js): no names or ids. */
  getDiagnostics() {
    const e = this.lastError;
    const c = this.lastClose;
    return {
      available: this.getAvailable(),
      problem: this.problem,
      connection: this.conn.state,
      'last update': iso(this.conn.lastUpdate),
      'connected since': iso(this.conn.since),
      'reconnects since app start': this.conn.reconnects,
      'connection per day': this.getConnectionDays().slice(0, 7).map((d) => `${d.date}: ${d.reconnects} breaks (${d.abnormal} unusual), longest ${d.longestMin} min, ${d.downMin} min down`).join('; '),
      'grid rewards state': this.lastGridState,
      'available today': observedText(this.availability && this.availability.state, this._dayKey()),
      'reason code': this.lastReason.code,
      'latest error': e ? `${iso(e.at)} ${e.text}` : null,
      'latest close': c ? `${iso(c.at)} code ${c.code} "${c.reason}", ${c.minutes === null ? 'before it was ready' : `after ${c.minutes} min`}` : null,
      'monthly totals error': this.monthsError ? `${iso(this.monthsError.at)} ${this.monthsError.text}` : null,
      'spot price token entered': Boolean(this.priceClient),
      'time zone differs': this.timeZoneProblem || null,
      'cars and batteries from Tibber': this.getFlexDevices().map((f) => f.kind).join(', '),
      'unknown codes': unknownText(this),
    };
  }

  // --- Cars and batteries (flex devices) ---

  /**
   * Whether what Tibber last said still holds (#38): an update has come since the start, and the connection is not down.
   * Everything that counts time asks this, so that it all pauses at the same moments.
   */
  isLive() {
    return Boolean(this.liveData) && !this.problem && this.conn.state !== 'reconnecting';
  }

  /** Latest parsed flex devices of this home, used when pairing car/battery devices. */
  getFlexDevices() {
    return this.getStoreValue('flexDevices') || [];
  }

  _flexDevicesOfHome() {
    return flexDevicesOf(this.homey, this.homeId);
  }

  _carDevices() {
    return this._flexDevicesOfHome().filter((d) => d.getData().kind === 'vehicle');
  }

  /**
   * Follow the car's own state (charge level, whether Tibber reaches the car) for
   * every car of this home added in Homey. Called at start and when a car is added.
   */
  syncVehicles() {
    if (!this.sub) return;
    for (const car of this._carDevices()) this.sub.addVehicle(car.getData().id, this.homeId);
    if (this._carDevices().length) this.chargersSoon(CHARGER_AFTER_START_MS);
  }

  // --- Chargers: which car is selected (read only) ---

  /** Read the chargers after a delay. A reading already waiting is not moved. */
  chargersSoon(delay) {
    if (this.chargerSoonTimer || this.chargersStopped) return;
    this.chargerSoonTimer = this.homey.setTimeout(() => {
      this.chargerSoonTimer = null;
      this._pollChargers().catch(this.error);
    }, delay);
  }

  /**
   * A car was plugged in or out: read again after `delay`, counted from now. A
   * reading taken before this no longer counts as current.
   */
  chargersChanged(delay) {
    this.chargerChanges = (this.chargerChanges || 0) + 1;
    if (this.chargerSoonTimer) this.homey.clearTimeout(this.chargerSoonTimer);
    this.chargerSoonTimer = null;
    this.chargersSoon(delay);
  }

  async _pollChargers() {
    // No cars to show it on, or no login: the home already says why.
    if (!this._carDevices().length || !this.client || this.problem) return;
    await this._readChargers().catch(() => {}); // the cars have been told
  }

  /**
   * Read the chargers and tell this home's cars. One reading at a time. A failure
   * only reaches the cars: it never changes the home or Grid Rewards.
   */
  _readChargers() {
    const changes = this.chargerChanges || 0;
    if (this.chargerRead) {
      if (this.chargerReadChanges === changes) return this.chargerRead;
      // It started before a car was plugged in or out: read once more after it.
      return this.chargerRead.catch(() => {}).then(() => this._readChargers());
    }
    this.chargerReadChanges = changes;
    this.chargerRead = this._readChargersNow(changes).finally(() => { this.chargerRead = null; });
    return this.chargerRead;
  }

  async _readChargersNow(changes) {
    // A change while reading (a plug, or a car selected) makes the result old: it
    // is then returned to who asked, but not shown on the cars.
    const outdated = () => this.chargerWriting || changes !== (this.chargerChanges || 0);
    let reading;
    try {
      reading = await this._chargers().read();
    } catch (err) {
      this.log(`Chargers could not be read: ${err.message}`);
      for (const car of this._carDevices()) {
        if (car.onChargersFailed) await car.onChargersFailed(err).catch(this.error);
      }
      throw err;
    }
    if (reading.partial) this.log('Chargers: one of them could not be read');
    if (!outdated()) await this._showChargers(reading, changes);
    return reading;
  }

  _chargers() {
    if (!this.chargerDirectory) {
      this.chargerDirectory = new ChargerDirectory({
        homeId: this.homeId, query: (q, v) => this.client.query(q, v),
      });
    }
    return this.chargerDirectory;
  }

  async _showChargers(reading, changes = this.chargerChanges || 0) {
    this.chargerReading = { ...reading, at: Date.now(), changes };
    for (const car of this._carDevices()) {
      if (car.onChargers) await car.onChargers(reading).catch(this.error);
    }
  }

  /** The promise, or an error when it takes longer than ms. */
  async _within(promise, ms) {
    let timer = null;
    try {
      return await Promise.race([
        promise,
        new Promise((resolve, reject) => {
          timer = this.homey.setTimeout(() => reject(new Error('timeout')), ms);
        }),
      ]);
    } finally {
      if (timer) this.homey.clearTimeout(timer);
    }
  }

  _wait(ms) {
    return new Promise((resolve) => { this.homey.setTimeout(resolve, ms); });
  }

  /**
   * Flow card "Select this car on the charger". chargerId: null picks the car's
   * only charger. One change at a time per home; nothing is sent later than the
   * flow that asked, and nothing is tried again. Runs outside the home's queue, so
   * Grid Rewards updates are not held up.
   */
  async selectCarOnCharger(vehicleId, chargerId = null) {
    const wanted = `${vehicleId} ${chargerId || ''}`;
    if (this.chargerSwitch) {
      if (this.chargerSwitch.wanted === wanted) return this.chargerSwitch.done;
      throw new Error(this.homey.__('car.charger_busy'));
    }
    const done = this._selectCarNow(vehicleId, chargerId).finally(() => { this.chargerSwitch = null; });
    this.chargerSwitch = { wanted, done };
    return done;
  }

  async _selectCarNow(vehicleId, chargerId) {
    const fail = (key) => new Error(this.homey.__(key));
    if (!this.client || this.problem) throw fail('error.no_home_device');

    // Read now, never from what was read before: Tibber may have changed it.
    this.chargerChanges = (this.chargerChanges || 0) + 1;
    let reading;
    try {
      reading = await this._within(this._readChargers(), CHARGER_REQUEST_WAIT_MS);
    } catch (err) {
      this.log(`Select car on charger: ${err.message}`);
      throw fail('car.charger_unavailable');
    }
    const offers = reading.chargers.filter((c) => c.vehicles.some((v) => v.id === vehicleId));
    let charger;
    if (chargerId) {
      charger = offers.find((c) => c.id === chargerId);
    } else {
      // A charger that could not be read may offer the car too.
      if (reading.partial) throw fail('car.charger_unavailable');
      if (offers.length > 1) throw fail('car.charger_choose');
      [charger] = offers;
    }
    if (!charger) throw fail(reading.partial ? 'car.charger_unavailable' : 'car.charger_not_listed');
    if (isOnlySelected(charger, vehicleId)) return; // nothing to change

    if (this.lastGridState === 'delivering') throw fail('car.charger_delivering');
    const recent = (this.chargerSwitches || []).filter((x) => Date.now() - x.at < 60 * 60 * 1000);
    const last = recent[recent.length - 1];
    if (last && last.vehicleId !== vehicleId
      && Date.now() - last.at < CHARGER_SWITCH_GAP_MS) throw fail('car.charger_too_soon');
    if (recent.length >= CHARGER_SWITCHES_PER_HOUR) throw fail('car.charger_too_often');
    if (this.chargersStopped || !this.client || this.problem) throw fail('error.no_home_device');

    const sentAt = Date.now();
    this.chargerSwitches = [...recent, { vehicleId, at: sentAt }];
    this.chargerWriting = true;
    this.chargerChanges += 1; // readings under way are now out of date
    this.chargerReading = null; // and so is what was read before
    try {
      let refused = false;
      try {
        // Waited for to its end (the client gives up after 15 s), so that it cannot
        // arrive after the flow has been told that it failed.
        await selectCar((q, v) => this.client.query(q, v), { homeId: this.homeId, charger, vehicleId });
      } catch (err) {
        // Tibber's own "no". After anything else the change may have arrived.
        refused = err instanceof TibberApiChangedError || /^GraphQL:/.test(err.message);
        this.log(`Select car on charger: ${err.message}`);
      }
      await this._confirmSelected(charger.id, vehicleId, Date.now(), refused);
    } finally {
      this.chargerWriting = false;
    }
  }

  /** Read until the car is selected. Right after a change no car is, for a moment. */
  async _confirmSelected(chargerId, vehicleId, sentAt, refused) {
    let reading = null;
    let confirmed = false;
    // After a refusal one look is enough.
    const waits = refused ? CHARGER_CONFIRM_WAITS_MS.slice(0, 1) : CHARGER_CONFIRM_WAITS_MS;
    for (const ms of waits) {
      await this._wait(ms);
      if (this.chargersStopped || !this.client) break;
      try {
        // Not shown on the cars yet: the states in between would only flicker.
        reading = await this._within(this._chargers().read(), CHARGER_CONFIRM_READ_WAIT_MS);
        const charger = reading.chargers.find((c) => c.id === chargerId);
        confirmed = Boolean(charger) && isOnlySelected(charger, vehicleId);
      } catch (err) {
        reading = null; // an earlier one is not what the charger shows now
        this.log(`Select car on charger, reading back: ${err.message}`);
      }
      if (confirmed || Date.now() - sentAt >= CHARGER_CONFIRM_MAX_MS) break;
    }
    this.chargerChanges += 1;
    if (reading && !this.chargersStopped) await this._showChargers(reading);
    else this.chargersSoon(CHARGER_AFTER_START_MS);
    if (!confirmed) {
      throw new Error(this.homey.__(refused ? 'car.charger_select_failed' : 'car.charger_not_confirmed'));
    }
    this.log('The car on the charger was changed from a flow');
  }

  /**
   * For a flow condition: a new reading, or the last one if Tibber does not answer
   * in time and it is recent. Otherwise an error, so the flow does not get a guess.
   */
  async getChargersNow() {
    const recent = this.chargerReading;
    if (recent && recent.changes === (this.chargerChanges || 0)
      && Date.now() - recent.at < CHARGER_CONDITION_REUSE_MS) return recent;
    if (this.client && !this.problem) {
      let timer = null;
      try {
        return await Promise.race([
          this._readChargers(),
          new Promise((resolve, reject) => {
            timer = this.homey.setTimeout(() => reject(new Error('timeout')), CHARGER_CONDITION_WAIT_MS);
          }),
        ]);
      } catch (err) {
        this.log(`Chargers for a flow: ${err.message}`);
      } finally {
        if (timer) this.homey.clearTimeout(timer);
      }
    }
    const last = this.chargerReading;
    if (last && Date.now() - last.at <= CHARGER_CONDITION_MAX_AGE_MS) return last;
    throw new Error(this.homey.__('car.charger_unavailable'));
  }

  /** A car device was removed. */
  unwatchVehicle(vehicleId) {
    if (this.sub) this.sub.removeVehicle(vehicleId, this.homeId);
  }

  /** Name of a car/battery: as the user named its device, or as Tibber names it. */
  flexName(flexId) {
    const paired = this._flexDevicesOfHome().find((d) => d.getData().id === flexId);
    if (paired && paired.getName) return paired.getName();
    const f = this.getFlexDevices().find((x) => x.id === flexId);
    if (f) return f.name || f.make || f.kind;
    // Removed from Homey and no longer in Tibber: the name its sessions were saved with, never the bare id.
    const saved = (this.store ? this.store.getHistory() : [])
      .flatMap((s) => (s.calc && Array.isArray(s.calc.parts) ? s.calc.parts : []))
      .find((p) => p && p.id === flexId && p.name && p.name !== flexId);
    return saved ? saved.name : this.homey.__('advice.removed');
  }

  /** What a car/battery of this home earned (lib/flexEarnings.js earningsOf), including the running session. */
  getFlexEarnings(flexId) {
    return this.store.flexEarnings(flexId, this._dayKey(), this.tracker);
  }

  async _updateFlexDevices(flex, { homeStateChanged = false } = {}) {
    if (!flex) return;
    if (JSON.stringify(flex) !== JSON.stringify(this.getFlexDevices())) {
      await this.setStoreValue('flexDevices', flex);
    }
    for (const device of this._flexDevicesOfHome()) {
      const f = flex.find((x) => x.id === device.getData().id) || null;
      await device.onFlexStatus(f).catch(this.error);
      // A session started or ended: show the battery's new activity without waiting 5 min.
      if (homeStateChanged && device.pollSoon) device.pollSoon('home status changed');
    }
  }

  /** A session ended: give its reward to the cars/batteries that delivered during it. */
  async _creditFlexDevices(ev) {
    if (!ev.flex || !ev.flex.length) return;
    // The same day as the home's "today": a settlement after midnight counts in the new day.
    this.store.creditFlex(ev, this._dayKey());
    const share = Math.round((ev.reward / ev.flex.length) * 100) / 100;
    for (const device of this._flexDevicesOfHome()) {
      if (!ev.flex.includes(device.getData().id) || !device.onSessionEnded) continue;
      await device.onSessionEnded({
        reward: share,
        minutes: ev.minutes,
        earnedToday: this.getFlexEarnings(device.getData().id).today,
        reason: ev.reason,
        unit: this.getCurrencyUnit(),
        shared: ev.flex.length > 1,
      }).catch(this.error);
    }
  }

  async _publishFlexEarnings() {
    const unit = this.getCurrencyUnit();
    for (const device of this._flexDevicesOfHome()) {
      if (!device.onEarnings) continue;
      await device.onEarnings(this.getFlexEarnings(device.getData().id), unit).catch(this.error);
    }
  }

  // --- Settlement after a session ---

  // An ended session waits for Tibber's settlement. If no update arrives,
  // close it after SETTLE_MS so the session_ended card still fires.
  _scheduleSettle() {
    const p = this.tracker.pending;
    if (!p || this.settleTimer) return;
    const delay = Math.max(0, p.endedAt + SETTLE_MS - Date.now()) + 1000;
    this.settleTimer = this.homey.setTimeout(() => {
      this.settleTimer = null;
      this._enqueue(() => this._settle());
    }, delay);
  }

  async _settle() {
    // Just after midnight this timer can run before the day timer. The day must
    // roll first, so that the session and its cars' money land in the right days.
    if (this.tracker.dayKey && this.tracker.dayKey !== this._dayKey()) await this._tickDay();
    const result = settle(this.tracker, Date.now());
    if (!result.events.length) {
      this._scheduleSettle();
      return;
    }
    this.tracker = result.state;
    await this._saveTracker();
    await this._afterChange(result.events);
  }

  async onUninit() {
    this.chargersStopped = true;
    if (this.chargerTimer) this.homey.clearInterval(this.chargerTimer);
    if (this.chargerSoonTimer) this.homey.clearTimeout(this.chargerSoonTimer);
    // First what runs by itself: a failing save below must not leave a timer or the connection behind.
    this._stopSubscription();
    if (this.stopDayTick) this.stopDayTick();
    if (this.settleTimer) this.homey.clearTimeout(this.settleTimer);
    if (this.gridFeeTimer) this.homey.clearTimeout(this.gridFeeTimer);
    if (this.priceTimer) this.homey.clearInterval(this.priceTimer);
    if (this.monthsKick) this.homey.clearTimeout(this.monthsKick);
    if (this.monthsTimer) this.homey.clearInterval(this.monthsTimer);
    await this._saveTracker(); // what the lazy saves held back (#30)
    if (this.availability) await this.availability.save();
    if (this.carMeter) await this.carMeter.save();
  }

  async onDeleted() {
    this._tellFlexDevices('onHomeGone');
    await this.onUninit();
  }

}

module.exports = GridRewardDevice;
