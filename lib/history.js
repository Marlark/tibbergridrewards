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
const { recalc } = require('./recalc');
const { checkupOf } = require('./checkup');

// The texts of the check tab (#4), in locales/*.json under history.
const CHECK_LABELS = ['chk_title', 'chk_note', 'chk_values', 'chk_timezone', 'chk_charts', 'chk_pairing', 'chk_value_empty', 'chk_value_token', 'chk_value_goal', 'chk_tz_same', 'chk_tz_differs', 'chk_tz_error', 'chk_tz_unknown', 'chk_tz_none', 'chk_tz_token', 'chk_chart_ok', 'chk_chart_none', 'chk_chart_values', 'chk_chart_api', 'chk_chart_error', 'chk_pair_none', 'chk_pair_noanswer', 'chk_pair_problems', 'chk_pair_partial', 'chk_pair_ok', 'chk_p_device', 'chk_p_smart', 'chk_p_active'];

const { breakdown } = require('./breakdown');
const { explainSession } = require('./explain');
const { adviceText, withoutRepeat } = require('./advice');
const { previousMonth } = require('./comparison');
const { suspectList } = require('./suspect');
const { validTimeline, QUARTER_MS } = require('./sessionTimeline');
const { worthOf } = require('./worth');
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
        pause: d.getAutoPauseDays ? d.getAutoPauseDays() : null, // the observing stage of the automatic pause (#17)
        unit: d.getStoreValue ? d.getStoreValue('currencyUnit') || 'kr' : 'kr',
      };
    });
}

/** The page only asks whether the plan has prices and break-even values: the points are not sent to it. */
function withoutPoints({ points, ...battery }) {
  return {
    ...battery,
    hasPrice: points.some((p) => typeof p.price === 'number'),
    hasBreakEven: points.some((p) => typeof p.breakEven === 'number'),
  };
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

/** [from, to] as clock times for the first saved timeline of a session (#4), or null when it has none. */
function lineTimesOf(session, clock) {
  const parts = session && session.calc && Array.isArray(session.calc.parts) ? session.calc.parts : [];
  const part = parts.find((p) => p && validTimeline(p.line));
  if (!part) return null;
  return [clock.format(new Date(part.line.t)), clock.format(new Date(part.line.t + part.line.p.length * QUARTER_MS))];
}

/** The range and the advice (#40, #41) of this month and the one before: what has sessions with a net. */
function adviceMonths(homey, device, timeZone, labels) {
  if (!device.getAdvice) return [];
  const month = localDayKey(new Date(), timeZone).slice(0, 7);
  const unit = device.getCurrencyUnit ? device.getCurrencyUnit() : 'kr';
  return [[month, labels.advice_this], [previousMonth(month), labels.advice_last]]
    .map(([key, label]) => ({
      label, rows: withoutRepeat(device.getAdvice(key)).map((a) => ({ name: a.name, code: a.code, text: adviceText(homey, a.name, a, unit) })),
    }))
    .filter((m) => m.rows.length);
}

function getHistory({ homey }) {
  const timeZone = homey.clock.getTimezone();
  const lang = localeFor(homey.i18n.getLanguage());
  const fmt = dateFormat(lang, {
    timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
  const clock = dateFormat(lang, { timeZone, hour: '2-digit', minute: '2-digit' });
  const labels = Object.fromEntries(['title', 'empty', 'per_day', 'sessions', 'when', 'reward', 'duration',
    'reason', 'total', 'min', 'sessions_count', 'no_home',
    'plan_title', 'plan_soc', 'plan_charge', 'plan_discharge', 'plan_empty', 'plan_note', 'plan_price', 'plan_break_even',
    'export_title', 'export_sessions', 'export_days', 'export_months', 'export_download', 'export_copy', 'export_empty',
    'export_rows', 'export_copied', 'export_copy_failed', 'device', 'all_devices', 'records',
    'battery_days', 'bd_gr', 'bd_price', 'bd_solar', 'bd_charged', 'bd_discharged', 'bd_savings', 'today',
    'settled', 'reasons_title', 'share', 'net', 'net_note',
    'months_title', 'month_col', 'app_total', 'tibber_total', 'tibber_battery', 'tibber_vehicle',
    'months_note', 'months_empty', 'reason_filter', 'reason_all', 'reason_excess', 'reason_shortage', 'month_match', 'month_check', 'month_running', 'month_partial', 'diag_title', 'diag_copy', 'diag_note',
    'faq_title', 'faq_q1', 'faq_q2', 'faq_q3', 'faq_q4', 'faq_q5', 'faq_q6', 'faq_q7', 'faq_q8', 'faq_a1',
    'faq_a2', 'faq_a3', 'faq_a4', 'faq_a5', 'faq_a6', 'faq_a7', 'faq_a8',
    ...Array.from({ length: 26 }, (_, i) => [`faq_q${i + 9}`, `faq_a${i + 9}`]).flat(),
    'backup_title', 'backup_note',
    'backup_download', 'backup_copy', 'backup_paste', 'backup_file', 'backup_restore', 'backup_confirm',
    'backup_done', 'backup_skipped', 'backup_bad_format', 'backup_bad_size', 'backup_empty', 'backup_unreadable', 'record_title',
    'record_note', 'record_start', 'record_stop', 'record_copy', 'record_clear', 'record_running',
    'record_idle', 'record_full', 'record_lines', 'record_dropped',
    ...CHECK_LABELS,
    'conn_title', 'conn_reconnects', 'conn_abnormal', 'conn_longest', 'conn_down', 'conn_errors', 'conn_lasting', 'conn_note',
    'hours_title', 'hours_note', 'hours_hour', 'hours_empty',
    'calendar_title', 'calendar_note', 'calendar_empty', 'calendar_best',
    'period_title', 'period_vs_previous', 'period_chart', 'period_csv', 'period_last30', 'period_this_month', 'period_last_month', 'period_this_year', 'period_note', 'period_from', 'period_to', 'period_days', 'period_average',
    'profit_title', 'profit_this_month', 'profit_all', 'p_reward', 'p_price', 'p_wear', 'p_demand', 'p_lost', 'p_net', 'p_wear_share',
    'approx', 'profit_certainty', 'profit_share', 'profit_best', 'profit_worst', 'profit_months', 'profit_unknown', 'profit_bar_note',
    'profit_need_range', 'profit_near', 'profit_below', 'profit_loss', 'sess_near', 'sess_got', 'sess_need', 'sess_energy', 'sess_energy_measured', 'sess_energy_est', 'sess_energy_zero', 'pause_title', 'pause_note', 'pause_hours', 'pause_high', 'pause_ref', 'pause_now_paused', 'pause_now_running', 'pause_ref_now', 'pause_no_ref', 'recalc_retry', 'profit_about', 'profit_filter_note', 'profit_archive_note', 'profit_all_since', 'sess_no_parts', 'sort_label', 'sort_new', 'sort_best', 'sort_worst', 'sort_near', 'view_overview', 'view_list', 'view_recalc', 'recalc_nowear', 'recalc_avg', 'recalc_breakeven', 'recalc_maxwear', 'recalc_maxwear_none', 'recalc_maxwear_hint', 'recalc_warn_zero', 'recalc_warn_high',
    'why_no_net', 'why_no_prices', 'why_no_energy', 'why_no_device', 'why_no_error',
    'suspect_label', 'suspect_no_energy', 'suspect_low', 'suspect_high',
    'tl_title', 'tl_price', 'tl_charged', 'tl_discharged',
    'note_label', 'note_add', 'note_edit', 'note_save', 'note_search',
    'why_label', 'why_price', 'why_wear', 'why_demand', 'why_loss', 'why_short', 'why_unknown',
    'worth_title', 'worth_note', 'worth_better', 'worth_worse', 'worth_even', 'worth_cost', 'worth_cover', 'worth_months_bad', 'worth_without',
    'calc_title', 'calc_note', 'calc_price', 'calc_kwh', 'calc_cycles', 'calc_result', 'calc_use',
    'period_archive', 'recalc_title', 'recalc_note', 'recalc_wear', 'recalc_demand', 'recalc_sessions', 'recalc_net', 'recalc_saved', 'recalc_none',
    'period_compare', 'period_last_year', 'period_no_compare', 'period_vs_other', 'period_err_compare_dates', 'period_err_compare_order',
    'period_partial', 'period_err_dates', 'period_err_order', 'period_err_long', 'period_err_home',
    'theme', 'theme_auto', 'theme_light', 'theme_dark',
    'advice_title', 'advice_note', 'advice_this', 'advice_last'].map((k) => [k, homey.__(`history.${k}`)]));
  labels.battery = homey.__('widget.battery'); // the battery tab

  const homes = homesOf(homey).map((device) => {
    const withWorth = (p) => ({ ...p, worth: worthOf(p) });
    const saved = device.getHistory();
    const suspects = suspectList(saved); // sessions whose figures look wrong (#6): marked, never left out
    const sessions = saved.map((s, i) => ({
      ...s,
      suspect: suspects[i],
      lineTimes: lineTimesOf(s, clock), // the span of the saved timeline (#4), as clock times
      when: fmt.format(new Date(s.startedAt || s.endedAt)),
      date: localDayKey(new Date(s.endedAt), timeZone),
      reasonText: reasonText(homey, s.reason ? String(s.reason).split(', ') : []),
      // The car/battery that delivered (#69); older sessions do not know.
      devices: (s.flex || []).map((id) => (device.flexName ? device.flexName(id) : id)),
      // Why a weak session was weak (#3); null for one that went well.
      why: explainSession(s),
    }));
    return {
      id: device.getData().id,
      name: device.getName(),
      unit: device.getCurrencyUnit ? device.getCurrencyUnit() : 'kr',
      devices: [...new Set(sessions.flatMap((s) => s.devices))].sort(),
      records: recordRows(homey, device, timeZone, lang),
      reasons: reasonMonths(homey, device, lang),
      advice: adviceMonths(homey, device, timeZone, labels),
      months: monthRowsOf(device, lang),
      connection: device.getConnectionDays ? device.getConnectionDays() : [],
      checkup: checkupOf(homey, device, lang),
      sessions,
      days: perDay(sessions, timeZone),
      hours: hoursOf(sessions, timeZone),
      calendar: calendarOf(device, lang),
      today: localDayKey(new Date(), timeZone), // for the ready-made periods (#27)
      total: round2(sessions.reduce((sum, s) => sum + s.reward, 0)),
      // The whole home, with the months folded away from the sessions that are no longer saved (#22) ...
      profit: withWorth(breakdown(sessions, localDayKey(new Date(), timeZone), device.getProfitArchive ? device.getProfitArchive() : {})),
      // ... and for each car or battery, of the saved sessions only: the archive is not split by device.
      profitBy: Object.fromEntries([...new Set(sessions.flatMap((s) => s.devices))]
        .map((name) => [name, withWorth(breakdown(sessions.filter((s) => s.devices.includes(name)), localDayKey(new Date(), timeZone)))])),
    };
  });
  return { labels, homes, batteries: batteryPlans(homey, timeZone, lang).map(withoutPoints) };
}

/**
 * The totals of a period the user chose (#1), from the saved daily totals of one home.
 * query: { homeId, from, to, compareFrom, compareTo } with dates as YYYY-MM-DD; the last two are a second period to compare with (#6). Today is not in it until the day is saved.
 */
function getPeriod({ homey, query = {} }) {
  // A home id that is not found is an error, not the first home: the totals would be another home's.
  const home = query.homeId ? homeById(homey, query.homeId) : homesOf(homey)[0];
  if (!home || !home.getDays) return { error: 'home' };
  return periods.rangeSummary(home.getDays(), query.from, query.to, query.compareFrom || null, query.compareTo || null, home.getDayArchive ? home.getDayArchive() : {});
}

/**
 * The net of a home's saved sessions with another wear and demand charge (#8, #22). query: { homeId,
 * wears, demands } where wears and demands are JSON objects by device id ({"b1":0.8}); `wear` and
 * `demandCharge` give one value for every battery or device. A value that is missing or not a number
 * from 0 to 1000 is the one the device's settings have now. Returns what was used for each device
 * and what it gives (lib/recalc.js).
 */
function getRecalc({ homey, query = {} }) {
  const home = query.homeId ? homeById(homey, query.homeId) : homesOf(homey)[0];
  if (!home || !home.getHistory) return { error: 'home' };
  const flex = flexDevicesOf(homey, home.getData().id);
  const valid = (raw) => {
    const v = raw === undefined || raw === null || raw === '' ? NaN : Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 1000 ? v : null;
  };
  const json = (raw) => {
    try {
      const o = typeof raw === 'string' && raw ? JSON.parse(raw) : raw;
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (err) {
      return {};
    }
  };
  const asked = { wears: json(query.wears), demands: json(query.demands) };
  const setting = (device, key, fallback) => {
    const raw = device.getSetting ? device.getSetting(key) : null;
    const v = raw === null || raw === '' ? NaN : Number(raw); // an emptied field is not 0
    return Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  const oneWear = valid(query.wear);
  const oneDemand = valid(query.demandCharge);
  const wears = {};
  const demands = {};
  const devices = flex.map((device) => {
    const { id, kind } = device.getData();
    const isBattery = kind === 'battery';
    // Only what was asked goes into the recount: a device that was not asked about keeps the wear and the
    // demand charge its sessions were saved with. The fields show the settings the device has now.
    const askedWear = isBattery ? (valid(asked.wears[id]) ?? oneWear) : null;
    const askedDemand = valid(asked.demands[id]) ?? oneDemand;
    if (askedWear !== null) wears[id] = askedWear;
    if (askedDemand !== null) demands[id] = askedDemand;
    const wear = isBattery ? (askedWear ?? setting(device, 'battery_wear', 0.5)) : 0;
    const demandCharge = askedDemand ?? setting(device, 'demand_charge', 0);
    return {
      id, kind, name: device.getName ? device.getName() : id, wear, demandCharge,
    };
  });
  // Sessions from before the parts were kept apart: one value for all, from the first battery.
  const first = devices.find((d) => d.kind === 'battery');
  const wear = first ? first.wear : (oneWear ?? 0.5);
  const demandCharge = first ? first.demandCharge : (oneDemand ?? 0);
  return {
    wear, demandCharge, devices, ...recalc(home.getHistory(), {
      wear, demandCharge, wears, demands,
    }),
  };
}

module.exports = {
  getHistory, getPeriod, getRecalc, perDay, batteryPlans, carPlans,
};
