'use strict';

/**
 * Session history for the settings page (served by api.js). Dates are formatted
 * here, in Homey's time zone and language.
 */

const { localDayKey } = require('./RewardTracker');
const { reasonText } = require('./reasons');
const { localeFor, dateFormat } = require('./i18n');
const { planSvg } = require('./planChart');
const { homesOf, flexDevicesOf, homeById } = require('./devices');
const { priceAt } = require('./prices');
const { TYPES } = require('./records');
const { monthRows } = require('./reasonStats');
const { comingPeriods, planPoints } = require('./carPlan');
const { startOfLocalDay } = require('./batteryDay');
const { money } = require('./notifyText');
const { unitFor } = require('./currency');
const periods = require('./periods');
const { checkupOf } = require('./checkup');

// The texts of the check tab (#4), in locales/*.json under history.
const CHECK_LABELS = ['chk_title', 'chk_note', 'chk_values', 'chk_timezone', 'chk_charts', 'chk_pairing', 'chk_value_empty', 'chk_value_token', 'chk_value_goal', 'chk_tz_same', 'chk_tz_differs', 'chk_tz_error', 'chk_tz_unknown', 'chk_tz_none', 'chk_tz_token', 'chk_chart_ok', 'chk_chart_none', 'chk_chart_values', 'chk_chart_api', 'chk_chart_error', 'chk_pair_none', 'chk_pair_noanswer', 'chk_pair_problems', 'chk_pair_partial', 'chk_pair_ok', 'chk_p_device', 'chk_p_smart', 'chk_p_active'];

const round2 = (n) => Math.round(n * 100) / 100;
// The car's plan is read every 10 minutes; after two missed reads it is old.
const STALE_MS = 25 * 60 * 1000;


/**
 * Each battery's planned charge level (#15). Points get a local time label, and
 * the curve comes ready as an SVG (lib/planChart.js). compact: for the widget.
 */
function batteryPlans(homey, timeZone, lang, { compact = false } = {}) {
  const hm = dateFormat(lang, { timeZone, hour: '2-digit', minute: '2-digit' });
  const day = dateFormat(lang, { timeZone, weekday: 'short' });
  return flexDevicesOf(homey)
    .filter((d) => d.getData().kind === 'battery' && typeof d.getPlan === 'function')
    .map((d) => {
      const { points, updatedAt } = d.getPlan();
      // The spot price behind the curve (#34), when the home has a personal token.
      const home = homeById(homey, d.getData().homeId);
      const prices = home && home.hasCapability && home.hasCapability('grid_reward_spot_price') && home.getPrices
        ? home.getPrices() : [];
      const curve = d.getBreakEvenCurve ? d.getBreakEvenCurve() : [];
      const local = points.map((p) => {
        const date = new Date(p.time);
        const at = Date.parse(p.time);
        const slot = curve.find((c) => at >= c.from && at < c.to);
        const spot = prices.length ? priceAt(prices, Date.parse(p.time)) : null;
        return {
          ...p,
          price: spot ? spot.energy : null,
          breakEven: slot ? slot.value : null, // the break-even of that hour (#7)
          label: hm.format(date),
          day: day.format(date),
          dayKey: localDayKey(date, timeZone),
        };
      });
      const first = local.find((p) => p.soc != null);
      // The battery's day (#29, #48): today so far and the last 14 finished days.
      const bd = d.getBatteryDays ? d.getBatteryDays() : { today: null, days: [] };
      const batteryDays = [...(bd.today ? [{ ...bd.today, today: true }] : []),
        ...bd.days.filter((x) => !bd.today || x.date !== bd.today.date)].slice(0, 15);
      return {
        id: d.getData().id,
        deviceId: d.getId ? d.getId() : null,
        name: d.getName(),
        updated: updatedAt ? hm.format(new Date(updatedAt)) : null,
        soc: first ? first.soc : null,
        points: local,
        svg: planSvg(local, { title: homey.__('history.plan_title'), compact }),
        days: batteryDays,
        unit: d.getStoreValue ? d.getStoreValue('currencyUnit') || 'kr' : 'kr',
      };
    });
}

/**
 * Each car's planned charging (IDEBANK #27), ready to show: the curve as an SVG
 * and a line for each coming period.
 */
function carPlans(homey, timeZone, lang, now = Date.now()) {
  const hm = dateFormat(lang, { timeZone, hour: '2-digit', minute: '2-digit' });
  const day = dateFormat(lang, { timeZone, weekday: 'short' });
  const today = localDayKey(new Date(now), timeZone);
  // A time not today gets its weekday, so "04:30" cannot be taken for today's.
  const when = (ms) => {
    const date = new Date(ms);
    return localDayKey(date, timeZone) === today ? hm.format(date) : `${day.format(date)} ${hm.format(date)}`;
  };
  const number = (v) => Math.round(v).toLocaleString(lang);

  return flexDevicesOf(homey)
    .filter((d) => d.getData().kind === 'vehicle' && typeof d.getCarPlan === 'function')
    .map((d) => {
      const car = d.getCarPlan();
      const plan = car.plan || { periods: [] };
      const coming = comingPeriods(plan.periods, now);
      // At most to the end of tomorrow: a longer chart is too small to read.
      const points = planPoints(coming, {
        now, departure: plan.departure, maxEnd: startOfLocalDay(now, timeZone) + 48 * 3600 * 1000,
      }).map((p) => {
        const date = new Date(p.time);
        return {
          ...p, label: hm.format(date), day: day.format(date), dayKey: localDayKey(date, timeZone),
        };
      });
      const unit = plan.currency ? unitFor(plan.currency) : 'kr';
      const periods = coming.map((p) => [
        `${when(p.start)}–${when(p.stop)}`,
        `${Math.round(p.from)} → ${Math.round(p.to)} %`,
        ...(p.energy > 0 ? [`${number(p.energy)} kWh`] : []),
        ...(p.cost !== null && p.cost !== undefined ? [money(homey, p.cost, unit)] : []),
      ].join(' · '));

      let message = null;
      if (!car.plan) message = homey.__('car_plan.waiting');
      else if (!periods.length) {
        if (car.smartEnabled === false) message = homey.__('car_plan.smart_off');
        else if (car.pluggedIn === false) message = homey.__('car_plan.unplugged');
        else message = homey.__('car_plan.empty');
      }
      return {
        deviceId: d.getId ? d.getId() : null,
        name: d.getName(),
        soc: points.length ? points[0].soc : null,
        target: coming.length && plan.target !== null ? homey.__('car_plan.target', { level: Math.round(plan.target) }) : null,
        departure: coming.length && plan.departure > now
          ? homey.__('car_plan.departure', { time: when(plan.departure) }) : null,
        periods,
        message,
        // Also without a failed read: with a login problem the car is not asked at all.
        stale: car.plan && car.readAt && (car.failed || now - car.readAt > STALE_MS)
          ? homey.__('car_plan.stale', { time: when(car.readAt) }) : null,
        svg: planSvg(points, { title: homey.__('car_plan.title'), compact: true }),
      };
    });
}

/** Sessions per hour of the day (#5), by the local hour a session ended in; [] without sessions. */
function hoursOf(sessions, timeZone) {
  if (!sessions.length) return [];
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' });
  return periods.byHour(sessions, (ms) => Number(fmt.format(new Date(ms))));
}

/** The calendar (#6) from the saved daily totals, with the short weekday names, Monday first. */
function calendarOf(device, lang) {
  if (!device.getDays) return { weeks: [], max: 0, weekdays: [] };
  const fmt = dateFormat(lang, { weekday: 'short', timeZone: 'UTC' });
  // 2024-01-01 was a Monday.
  const weekdays = [1, 2, 3, 4, 5, 6, 7].map((d) => fmt.format(new Date(Date.UTC(2024, 0, d, 12))));
  return { ...periods.calendar(device.getDays()), weekdays };
}

/** Sum sessions per local day (the day a session ended), newest first. */
function perDay(sessions, timeZone) {
  const days = new Map();
  for (const s of sessions) {
    const date = localDayKey(new Date(s.endedAt), timeZone);
    const d = days.get(date) || {
      date, reward: 0, sessions: 0, minutes: 0,
    };
    d.reward = round2(d.reward + s.reward);
    d.sessions += 1;
    d.minutes += s.minutes;
    days.set(date, d);
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Records for the page (#31, #73): one row per home/car/battery with its best day,
 * best session and longest session, dates formatted.
 */
function recordRows(homey, device, timeZone, lang) {
  if (!device.getRecords) return [];
  const all = device.getRecords();
  const date = dateFormat(lang, { timeZone, day: 'numeric', month: 'short', year: 'numeric' });
  const when = (at) => {
    if (!at) return '';
    const d = typeof at === 'number' ? new Date(at) : new Date(`${at}T12:00:00Z`);
    return date.format(d);
  };
  const row = (name, rec) => ({
    name,
    items: TYPES.filter((t) => rec && rec[t]).map((t) => ({
      type: t,
      label: homey.__(`records.${t}`),
      value: rec[t].value,
      minutes: t === 'longestSession',
      when: when(rec[t].at),
    })),
  });
  const rows = [row(device.getName(), all.home)];
  for (const id of Object.keys(all)) {
    if (id === 'home') continue;
    rows.push(row(device.flexName ? device.flexName(id) : id, all[id]));
  }
  return rows.filter((r) => r.items.length);
}

/** The app's totals per month beside Tibber's (lib/monthlyRewards.js). */
function monthRowsOf(device, lang) {
  if (!device.getMonthTable) return [];
  const fmt = dateFormat(lang, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return device.getMonthTable().map((r) => ({
    ...r, label: fmt.format(new Date(`${r.month}-15T12:00:00Z`)),
  }));
}

/** Sessions and reward per reason (#17): this month and the month before. */
function reasonMonths(homey, device, lang) {
  if (!device.getReasonStats) return [];
  const all = device.getReasonStats();
  const fmt = dateFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return Object.keys(all).sort().reverse().slice(0, 2).map((month) => ({
    month,
    label: fmt.format(new Date(`${month}-15T12:00:00Z`)),
    rows: monthRows(all[month]).map((r) => ({
      ...r,
      text: r.reason === 'unknown' ? '–' : reasonText(homey, [r.reason]),
    })),
  }));
}

function getHistory({ homey }) {
  const timeZone = homey.clock.getTimezone();
  const lang = localeFor(homey.i18n.getLanguage());
  const fmt = dateFormat(lang, {
    timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
  const labels = Object.fromEntries(['title', 'empty', 'per_day', 'sessions', 'when', 'reward', 'duration',
    'reason', 'total', 'min', 'sessions_count', 'no_home',
    'plan_title', 'plan_soc', 'plan_charge', 'plan_discharge', 'plan_empty', 'plan_note', 'plan_price', 'plan_break_even',
    'export_title', 'export_sessions', 'export_days', 'export_download', 'export_copy', 'export_empty',
    'export_rows', 'export_copied', 'export_copy_failed', 'device', 'all_devices', 'records',
    'battery_days', 'bd_gr', 'bd_price', 'bd_solar', 'bd_charged', 'bd_discharged', 'bd_savings', 'today',
    'settled', 'reasons_title', 'share', 'net', 'net_note',
    'months_title', 'month_col', 'app_total', 'tibber_total', 'tibber_battery', 'tibber_vehicle',
    'months_note', 'months_empty', 'diag_title', 'diag_copy', 'diag_note',
    'faq_title', 'faq_q1', 'faq_q2', 'faq_q3', 'faq_q4', 'faq_q5', 'faq_q6', 'faq_q7', 'faq_q8', 'faq_a1',
    'faq_a2', 'faq_a3', 'faq_a4', 'faq_a5', 'faq_a6', 'faq_a7', 'faq_a8', 'backup_title', 'backup_note',
    'backup_download', 'backup_copy', 'backup_paste', 'backup_file', 'backup_restore', 'backup_confirm',
    'backup_done', 'backup_skipped', 'backup_bad_format', 'backup_bad_size', 'backup_empty', 'record_title',
    'record_note', 'record_start', 'record_stop', 'record_copy', 'record_clear', 'record_running',
    'record_idle', 'record_full', 'record_lines', 'record_dropped',
    ...CHECK_LABELS,
    'conn_title', 'conn_reconnects', 'conn_abnormal', 'conn_longest', 'conn_down', 'conn_note',
    'hours_title', 'hours_note', 'hours_hour', 'hours_empty',
    'calendar_title', 'calendar_note', 'calendar_empty', 'calendar_best',
    'period_title', 'period_vs_previous', 'period_chart', 'period_csv', 'period_last30', 'period_this_month', 'period_last_month', 'period_this_year', 'period_note', 'period_from', 'period_to', 'period_days', 'period_average',
    'period_compare', 'period_last_year', 'period_no_compare', 'period_vs_other', 'period_err_compare_dates', 'period_err_compare_order',
    'period_partial', 'period_err_dates', 'period_err_order', 'period_err_long', 'period_err_home',
    'theme', 'theme_auto', 'theme_light', 'theme_dark'].map((k) => [k, homey.__(`history.${k}`)]));
  labels.battery = homey.__('widget.battery'); // the battery tab

  const homes = homesOf(homey).map((device) => {
    const sessions = device.getHistory().map((s) => ({
      ...s,
      when: fmt.format(new Date(s.startedAt || s.endedAt)),
      date: localDayKey(new Date(s.endedAt), timeZone),
      reasonText: reasonText(homey, s.reason ? String(s.reason).split(', ') : []),
      // The car/battery that delivered (#69); older sessions do not know.
      devices: (s.flex || []).map((id) => (device.flexName ? device.flexName(id) : id)),
    }));
    return {
      id: device.getData().id,
      name: device.getName(),
      unit: device.getCurrencyUnit ? device.getCurrencyUnit() : 'kr',
      devices: [...new Set(sessions.flatMap((s) => s.devices))].sort(),
      records: recordRows(homey, device, timeZone, lang),
      reasons: reasonMonths(homey, device, lang),
      months: monthRowsOf(device, lang),
      connection: device.getConnectionDays ? device.getConnectionDays() : [],
      checkup: checkupOf(homey, device, lang),
      sessions,
      days: perDay(sessions, timeZone),
      hours: hoursOf(sessions, timeZone),
      calendar: calendarOf(device, lang),
      today: localDayKey(new Date(), timeZone), // for the ready-made periods (#27)
      total: round2(sessions.reduce((sum, s) => sum + s.reward, 0)),
    };
  });
  return { labels, homes, batteries: batteryPlans(homey, timeZone, lang) };
}

/**
 * The totals of a period the user chose (#1), from the saved daily totals of one home.
 * query: { homeId, from, to, compareFrom, compareTo } with dates as YYYY-MM-DD; the last two are a second period to compare with (#6). Today is not in it until the day is saved.
 */
function getPeriod({ homey, query = {} }) {
  // A home id that is not found is an error, not the first home: the totals would be another home's.
  const home = query.homeId ? homeById(homey, query.homeId) : homesOf(homey)[0];
  if (!home || !home.getDays) return { error: 'home' };
  return periods.rangeSummary(home.getDays(), query.from, query.to, query.compareFrom || null, query.compareTo || null);
}

module.exports = {
  getHistory, getPeriod, perDay, batteryPlans, carPlans,
};
