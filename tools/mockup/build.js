'use strict';

/**
 * Mock-up pictures of the settings page (settings/index.html), made from MADE-UP data.
 *
 *   node tools/mockup/build.js [lang] [width] [tabs] [light|dark]   e.g. en 390 (phone) or sv 900 (desktop); tabs: comma list, or empty for all
 *
 * It builds the answers of the app's own history code (lib/history.js) from a made-up home, puts them in a copy of
 * the page with a stand-in for Homey's script, and takes one picture per tab with Edge or Chrome without a window.
 * Nothing is read from or sent to Tibber or Homey. The pictures go to Docs/mockups/ (not part of the app).
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const lang = process.argv[2] || 'en';
const width = Number(process.argv[3]) || 390;
const theme = process.argv[5] === 'dark' ? 'dark' : 'light';
const OUT = path.join(ROOT, 'Docs', 'mockups');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-mockup-'));

const { makeHomey } = require(path.join(ROOT, 'test', 'helpers', 'homey-stub'));
const { getHistory, getRecalc, getPeriod } = require(path.join(ROOT, 'lib', 'history'));
const locale = require(path.join(ROOT, 'locales', `${lang}.json`));

// --- A made-up home -------------------------------------------------------------------------------------------
const H = 3600 * 1000;
const NOW = Date.now();
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const r2 = (v) => Math.round(v * 100) / 100;

const sessions = [];
for (let i = 0; i < 26; i += 1) {
  const day = new Date(NOW - (i * 0.9 + 0.3) * 24 * H);
  const car = i % 3 === 1;
  const both = i % 7 === 5;
  const start = new Date(day); start.setHours(car ? 1 : 17 + (i % 3), 5 * (i % 9), 0, 0);
  const minutes = car ? 150 + Math.round(rnd() * 120) : 40 + Math.round(rnd() * 90);
  const reward = r2((car ? 4 : 6) + rnd() * 8);
  const weak = i % 8 === 4;
  const batt = {
    id: 'b1', name: 'Home battery', kind: 'battery', reward: both ? r2(reward / 2) : reward, discharged: r2(3 + rnd() * 6), chargeKw: 0, wear: 0.5, demandCharge: 0, lossCost: 0,
  };
  batt.wearCost = r2(batt.discharged * 0.5);
  batt.priceCost = r2(weak ? batt.reward - batt.wearCost + 1.2 : batt.discharged * (0.35 + rnd() * 0.4));
  const measured = i < 12;
  const kwh = car ? r2(measured ? (i === 4 ? 0 : 5 + rnd() * 9) : 20 + rnd() * 6) : 0;
  const vehicle = {
    id: 'c1', name: 'Car', kind: 'vehicle', reward: both ? r2(reward / 2) : reward, discharged: 0, chargeKw: 11, wear: 0, demandCharge: 0, wearCost: 0, lossCost: 0,
    priceCost: r2(kwh * 0.55), charged: kwh, ...(measured && car ? { energyMeasured: true } : {}),
  };
  const parts = both ? [batt, vehicle] : [car ? vehicle : batt];
  const net = r2(parts.reduce((s, p) => s + p.reward - p.priceCost - p.wearCost, 0));
  const total = r2(parts.reduce((s, p) => s + p.reward, 0));
  sessions.push({
    startedAt: start.getTime(), endedAt: start.getTime() + minutes * 60000, minutes, reward: total, net,
    reason: car ? 'excess' : (i % 2 ? 'shortage' : 'excess'), flex: parts.map((p) => p.id),
    calc: {
      priceCost: r2(parts.reduce((s, p) => s + p.priceCost, 0)), wearCost: r2(parts.reduce((s, p) => s + p.wearCost, 0)), demandCost: 0, lossCost: 0,
      discharged: r2(parts.reduce((s, p) => s + p.discharged, 0)), chargeKw: 0, parts,
    },
  });
}

const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const days = [];
for (let i = 1; i <= 40; i += 1) {
  const ms = NOW - i * 24 * H;
  const own = sessions.filter((s) => dayKey(s.endedAt) === dayKey(ms));
  days.push({
    date: dayKey(ms), reward: r2(own.reduce((s, x) => s + x.reward, 0) || rnd() * 6), sessions: own.length || 1, minutes: own.reduce((s, x) => s + x.minutes, 0) || 45,
  });
}
const thisMonth = dayKey(NOW).slice(0, 7);
const prevMonth = dayKey(NOW - 31 * 24 * H).slice(0, 7);
const home = {
  getData: () => ({ id: 'home1' }),
  getName: () => 'Home',
  getCurrencyUnit: () => 'kr',
  getHistory: () => sessions,
  getDays: () => days,
  getMonthTable: () => [
    { month: thisMonth, tibber: { total: 122.1, battery: 80.2, vehicle: 41.9 }, app: { reward: 121.4, sessions: 22, minutes: 1840, partial: false } },
    { month: prevMonth, tibber: { total: 233.9, battery: 160.4, vehicle: 73.5 }, app: { reward: 233.9, sessions: 37, minutes: 3120, partial: false } },
  ],
  getReasonStats: () => ({
    [thisMonth]: { excess: { sessions: 14, reward: 90.3, minutes: 1250 }, shortage: { sessions: 8, reward: 31.1, minutes: 590 } },
    [prevMonth]: { excess: { sessions: 25, reward: 170.8, minutes: 2100 }, shortage: { sessions: 12, reward: 63.1, minutes: 1020 } },
  }),
  getRecords: () => ({
    home: { bestDay: { value: 31.4, at: dayKey(NOW - 9 * 24 * H) }, bestSession: { value: 14.2, at: dayKey(NOW - 12 * 24 * H) }, longestSession: { value: 262, at: dayKey(NOW - 5 * 24 * H) } },
    b1: { bestDay: { value: 22.1, at: dayKey(NOW - 9 * 24 * H) }, bestSession: { value: 11.8, at: dayKey(NOW - 3 * 24 * H) } },
    c1: { bestSession: { value: 9.6, at: dayKey(NOW - 6 * 24 * H) }, longestSession: { value: 262, at: dayKey(NOW - 5 * 24 * H) } },
  }),
  getConnectionDays: () => [
    { date: dayKey(NOW - 24 * H), reconnects: 3, abnormal: 0, longestMin: 2, downMin: 4 },
    { date: dayKey(NOW - 48 * H), reconnects: 9, abnormal: 2, longestMin: 14, downMin: 31 },
    { date: dayKey(NOW - 72 * H), reconnects: 1, abnormal: 0, longestMin: 1, downMin: 1 },
  ],
  flexName: (id) => (id === 'c1' ? 'Car' : 'Home battery'),
};

const homey = makeHomey();
homey.i18n.getLanguage = () => lang;
homey.__ = (key, tokens = {}) => {
  const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), locale);
  return typeof v === 'string' ? v.replace(/__(\w+)__/g, (m, n) => (n in tokens ? String(tokens[n]) : m)) : key;
};
homey.drivers.registry['grid-reward'] = { getDevices: () => [home] };
homey.drivers.registry['flex-device'] = {
  getDevices: () => [
    {
      getData: () => ({ id: 'b1', kind: 'battery', homeId: 'home1' }), getName: () => 'Home battery', getSetting: (k) => ({ battery_wear: 0.5 })[k],
      getId: () => 'b1', getStoreValue: () => 'kr', getBreakEvenCurve: () => [],
      getAutoPauseDays: () => ({
        paused: false, reference: 0.56, sessions: 10,
        days: [[0, 0.3, 0.56], [1.6, 1.42, 0.56], [0.8, 0.95, 0.55], [0, 0.41, 0.55], [2.3, 1.65, 0.52], [0, 0.38, null]].map(([hours, high, ref], i) => ({
          date: dayKey(NOW - i * 24 * H), hours, high, ref,
        })),
      }),
      getPlan: () => ({
        updatedAt: NOW - 3 * 60000,
        points: Array.from({ length: 96 }, (_, i) => {
          const at = NOW - (NOW % (15 * 60000)) + i * 15 * 60000;
          const hour = new Date(at).getHours();
          const evening = hour >= 17 && hour < 21;
          const night = hour >= 1 && hour < 5;
          return { time: new Date(at).toISOString(), soc: Math.round(55 + 30 * Math.sin(i / 14)), powerW: evening ? -3200 : night ? 2800 : 0 };
        }),
      }),
      getBatteryDays: () => ({
        today: { date: dayKey(NOW), hours: { gridRewards: 1.5, price: 0.5, solar: 3, idle: 8 }, kwh: { charged: 6.4, discharged: 3.1 }, savings: 4.2 },
        days: Array.from({ length: 12 }, (_, i) => ({
          date: dayKey(NOW - (i + 1) * 24 * H), hours: { gridRewards: 1 + (i % 4), price: i % 3, solar: 2 + (i % 5) }, kwh: { charged: 8 + (i % 6), discharged: 6 + (i % 5) }, savings: r2(2 + rnd() * 6),
        })),
      }),
    },
    { getData: () => ({ id: 'c1', kind: 'vehicle', homeId: 'home1' }), getName: () => 'Car', getSetting: () => undefined },
  ],
};

const history = getHistory({ homey });
const answers = (route) => {
  const [p, q] = route.split('?');
  const query = Object.fromEntries(new URLSearchParams(q || ''));
  if (p === '/history') return history;
  if (p === '/recalc') return getRecalc({ homey, query });
  if (p === '/period') return getPeriod({ homey, query });
  return {};
};

// --- The page, with a stand-in for Homey's script, one copy per tab ---------------------------------------------------
const page = fs.readFileSync(path.join(ROOT, 'settings', 'index.html'), 'utf8');
const tabs = ['sessions', 'days', 'hours', 'calendar', 'period', 'months', 'reasons', 'records', 'connection', 'battery', 'check', 'export', 'faq'];

function pageFor(tab) {
  const shim = `<script>
    try { localStorage.setItem('gr-history-tab', ${JSON.stringify(tab)}); localStorage.setItem('gr-history-theme', ${JSON.stringify(theme)}); } catch (e) {}
    window.addEventListener('load', function () {
      var data = ${JSON.stringify({ history, recalc: getRecalc({ homey, query: { homeId: 'home1' } }), period: getPeriod({ homey, query: { homeId: 'home1', from: dayKey(NOW - 30 * 24 * H), to: dayKey(NOW - 24 * H) } }) })};
      var Homey = {
        api: function (m, p, b, cb) { var r = p.split('?')[0]; setTimeout(function () { cb(null, r === '/history' ? data.history : r === '/recalc' ? data.recalc : r === '/period' ? data.period : {}); }, 0); },
        ready: function () {}, getLanguage: function () { return ${JSON.stringify(lang)}; }, setNavigationClose: function () {},
      };
      onHomeyReady(Homey);
      setTimeout(function () { var m = document.createElement('meta'); m.id = 'gr-height'; m.content = String(document.documentElement.scrollHeight); document.head.appendChild(m); }, 600);
    });
  </script><style>body, button, input, select { font-family: Roboto, 'Segoe UI', Helvetica, Arial, sans-serif; }</style>`;
  return page.replace(/<script[^>]*src="\/homey\.js"[^>]*><\/script>/, () => shim);
}

// --- Pictures: the browser is driven over the DevTools protocol (Node's own WebSocket) -----------------------------------
const browsers = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const browser = browsers.find((b) => fs.existsSync(b));
if (!browser) throw new Error('No Edge or Chrome found');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 9400 + Math.floor(Math.random() * 400);
const only = process.argv[4] ? process.argv[4].split(',') : tabs;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const child = spawn(browser, ['--headless=new', '--no-first-run', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(TMP, 'profile')}`, 'about:blank'], { stdio: 'ignore', detached: false });
  let targets = null;
  for (let i = 0; i < 60 && !targets; i += 1) {
    await sleep(500);
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch (err) { /* not up yet */ }
  }
  const page = (targets || []).find((t) => t.type === 'page');
  if (!page) throw new Error('The browser did not start');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); } else if (msg.method) events.push(msg.method);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    id += 1;
    waiting.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable');
  try { await send('Emulation.setLocaleOverride', { locale: lang === 'en' ? 'en-GB' : lang }); } catch (err) { /* the browser keeps its own language */ }
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
  const phone = width < 700;
  const metrics = (h) => send('Emulation.setDeviceMetricsOverride', { width, height: h, deviceScaleFactor: 2, mobile: phone });
  const shots = only.flatMap((tab) => (tab === 'sessions'
    ? [{ tab, name: tab, js: [] },
      { tab, name: 'sessions-list', js: ["document.querySelector('.subtab[data-view=list]').click()"] },
      { tab, name: 'sessions-car', js: ["document.querySelector('.subtab[data-view=list]').click()", "[1, 5].forEach((i) => document.querySelectorAll('.net-toggle')[i].click())"] }]
    : [{ tab, name: tab, js: [] }]));
  for (const { tab, name, js } of shots) {
    const file = path.join(TMP, `${tab}.html`);
    fs.writeFileSync(file, pageFor(tab));
    await metrics(900);
    events.length = 0;
    await send('Page.navigate', { url: `file:///${file.split(path.sep).join('/')}` });
    for (let i = 0; i < 40 && !events.includes('Page.loadEventFired'); i += 1) await sleep(250);
    await sleep(1200);
    for (const code of js) { await send('Runtime.evaluate', { expression: code }); await sleep(300); }
    const h = await send('Runtime.evaluate', { expression: 'document.documentElement.scrollHeight', returnByValue: true });
    const has = await send('Runtime.evaluate', { expression: `Boolean(document.getElementById('tab-${tab}'))`, returnByValue: true });
    if (!has.result.value) { console.log('no tab (no data for it):', tab); continue; }
    const body = await send('Runtime.evaluate', { expression: 'Math.ceil(document.body.getBoundingClientRect().bottom + window.scrollY)', returnByValue: true });
    const height = Math.min(name.startsWith('sessions-') ? 2400 : 8000, Math.max(300, Math.min(Number(h.result.value), Number(body.result.value)) + 24));
    await metrics(height);
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const png = path.join(OUT, `${lang}-${width}-${theme}-${name}.png`);
    fs.writeFileSync(png, Buffer.from(shot.data, 'base64'));
    console.log(path.relative(ROOT, png), height);
  }
  if (process.argv[6] === 'composite') {
    // One picture of all of them, for a post: the pictures side by side in columns, each with its name.
    const order = ['sessions', 'sessions-list', 'sessions-car', 'days', 'hours', 'calendar', 'period', 'months', 'reasons', 'records', 'connection', 'battery', 'check', 'export', 'faq'];
    const have = order.filter((n) => fs.existsSync(path.join(OUT, `${lang}-${width}-${theme}-${n}.png`)));
    const bg = theme === 'dark' ? '#101012' : '#e9eaec';
    const fg = theme === 'dark' ? '#b9bcc2' : '#4a4d52';
    const cols = 5;
    const html = `<!doctype html><meta charset="utf-8"><style>
      body { margin: 0; padding: 28px; background: ${bg}; font: 15px Roboto, 'Segoe UI', Arial, sans-serif; color: ${fg}; }
      .grid { column-count: ${cols}; column-gap: 24px; width: ${cols * width + (cols - 1) * 24}px; }
      figure { margin: 0 0 24px; break-inside: avoid; }
      img { width: ${width}px; display: block; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,.35); }
      figcaption { padding: 6px 4px 0; }
    </style><div class="grid">${have.map((n) => `<figure><img src="file:///${path.join(OUT, `${lang}-${width}-${theme}-${n}.png`).split(path.sep).join('/')}"><figcaption>${n}</figcaption></figure>`).join('')}</div>`;
    const file = path.join(TMP, 'composite.html');
    fs.writeFileSync(file, html);
    const total = cols * width + (cols - 1) * 24 + 56;
    await send('Emulation.setDeviceMetricsOverride', { width: total, height: 1000, deviceScaleFactor: 1, mobile: false });
    events.length = 0;
    await send('Page.navigate', { url: `file:///${file.split(path.sep).join('/')}` });
    for (let i = 0; i < 40 && !events.includes('Page.loadEventFired'); i += 1) await sleep(250);
    await sleep(1500);
    const hh = await send('Runtime.evaluate', { expression: 'Math.ceil(document.body.getBoundingClientRect().bottom)', returnByValue: true });
    await send('Emulation.setDeviceMetricsOverride', { width: total, height: Number(hh.result.value), deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const png = path.join(OUT, `${lang}-${theme}-all.png`);
    fs.writeFileSync(png, Buffer.from(shot.data, 'base64'));
    console.log(path.relative(ROOT, png), total, hh.result.value);
  }
  ws.close();
  child.kill();
}

main().catch((err) => { console.error(err); process.exitCode = 1; }).finally(() => {
  setTimeout(() => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (err) { /* the system cleans the temp folder */ } process.exit(); }, 1500);
});
