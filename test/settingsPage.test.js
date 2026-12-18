'use strict';

// Dark mode on the history page (settings/index.html). Homey does not document how
// a settings page learns the theme, so the page looks at several signals.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'settings', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const scripts = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const themeScript = scripts.find((s) => s.includes('window.Theme'));
const pageScript = scripts.find((s) => s.includes('function onHomeyReady'));
const css = /<style>([\s\S]*?)<\/style>/.exec(html)[1];

/** Run the theme script of the page's head with a fake page around it. */
function page({
  systemDark = false, homeyClass = null, vars = {}, stored = null, storageBroken = false, oldWebview = null,
} = {}) {
  const root = { attrs: {}, classes: new Set(homeyClass === 'html' ? ['homey-dark-mode'] : []) };
  const bodyClasses = new Set();
  const media = { matches: systemDark, listeners: [] };
  if (oldWebview) media.addListener = (fn) => media.listeners.push(fn); // iOS before 14
  else media.addEventListener = (type, fn) => media.listeners.push(fn);
  const ready = [];
  const observers = [];
  const values = stored ? { 'gr-history-theme': stored } : {};
  const context = {
    document: {
      documentElement: {
        setAttribute: (k, v) => { root.attrs[k] = v; },
        removeAttribute: (k) => { delete root.attrs[k]; },
        classList: { contains: (c) => root.classes.has(c) },
      },
      body: null, // as in a real page while its head is read
      addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') ready.push(fn); },
    },
    getComputedStyle: () => ({ getPropertyValue: (k) => vars[k] || '' }),
    matchMedia: oldWebview === 'none' ? undefined : () => media,
    MutationObserver: oldWebview ? undefined : class {
      constructor(fn) { this.fn = fn; this.targets = []; observers.push(this); }

      observe(el) { this.targets.push(el); }
    },
    localStorage: {
      getItem: (k) => { if (storageBroken) throw new Error('blocked'); return k in values ? values[k] : null; },
      setItem: (k, v) => { if (storageBroken) throw new Error('blocked'); values[k] = v; },
    },
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(themeScript, context);
  if (homeyClass === 'body') bodyClasses.add('homey-dark-mode');
  context.document.body = { classList: { contains: (c) => bodyClasses.has(c) } };
  ready.forEach((fn) => fn());
  const changeClass = (on) => {
    if (on) bodyClasses.add('homey-dark-mode'); else bodyClasses.delete('homey-dark-mode');
    observers.filter((o) => o.targets.includes(context.document.body)).forEach((o) => o.fn());
  };
  return {
    changeClass,
    theme: () => root.attrs['data-theme'] || null, set: (c) => context.Theme.set(c), choice: () => context.Theme.choice(), media, values,
  };
}

test('automatic: dark from the phone, from Homey\'s class or from Homey\'s colours', () => {
  assert.strictEqual(page().theme(), null, 'light: the page is as before');
  assert.strictEqual(page({ systemDark: true }).theme(), 'dark');
  assert.strictEqual(page({ homeyClass: 'html' }).theme(), 'dark');
  assert.strictEqual(page({ homeyClass: 'body' }).theme(), 'dark');
  const dark = { '--homey-background-color': ' #1c1c1e', '--homey-text-color': '#fff' };
  assert.strictEqual(page({ vars: dark }).theme(), 'dark');
  const light = { '--homey-background-color': 'rgb(255, 255, 255)', '--homey-text-color': 'rgb(0, 0, 0)' };
  assert.strictEqual(page({ vars: light, systemDark: true }).theme(), null, 'Homey is light although the phone is dark');
});

test('follows Homey\'s class when it is added or removed later', () => {
  const p = page();
  p.changeClass(true);
  assert.strictEqual(p.theme(), 'dark');
  p.changeClass(false);
  assert.strictEqual(p.theme(), null);
});

test('old web views: no MutationObserver, no matchMedia, or only addListener', () => {
  assert.strictEqual(page({ oldWebview: 'none' }).theme(), null);
  const p = page({ oldWebview: 'listener' });
  p.media.matches = true;
  p.media.listeners.forEach((fn) => fn());
  assert.strictEqual(p.theme(), 'dark');
  // One selector an old web view does not know drops the whole rule.
  assert.doesNotMatch(css, /:(is|where|has)\(/);
});

test('half a signal from Homey is not used: text and background always belong together', () => {
  assert.strictEqual(page({ vars: { '--homey-background-color': '#000' } }).theme(), null);
  assert.strictEqual(page({ vars: { '--homey-text-color': '#000' }, systemDark: true }).theme(), 'dark');
  const clear = { '--homey-background-color': 'rgba(0, 0, 0, 0)', '--homey-text-color': '#333' };
  assert.strictEqual(page({ vars: clear }).theme(), null, 'a transparent background is not black');
  assert.strictEqual(page({ vars: { ...clear, '--homey-background-color': 'rgb(0 0 0 / 0%)' } }).theme(), null);
  assert.strictEqual(page({ vars: { '--homey-background-color': 'rgba(28, 28, 30, 1)', '--homey-text-color': '#fff' } }).theme(), 'dark');
  assert.strictEqual(page({ vars: { '--homey-background-color': 'var(--x)', '--homey-text-color': 'nonsense' }, systemDark: true }).theme(), 'dark');
});

test('the user\'s choice wins, is remembered, and "automatic" goes back', () => {
  const p = page({ systemDark: true });
  p.set('light');
  assert.strictEqual(p.theme(), 'light');
  assert.strictEqual(p.values['gr-history-theme'], 'light');
  assert.strictEqual(page({ stored: 'dark' }).theme(), 'dark');
  assert.strictEqual(page({ stored: 'dark' }).choice(), 'dark');
  assert.strictEqual(page({ stored: 'nonsense', systemDark: true }).choice(), 'auto');
  p.set('auto');
  assert.strictEqual(p.theme(), 'dark');
});

test('works without storage, and follows the phone when it changes', () => {
  const p = page({ storageBroken: true });
  p.set('dark');
  assert.strictEqual(p.theme(), 'dark');
  p.set('auto');
  assert.strictEqual(p.theme(), null);
  p.media.matches = true;
  p.media.listeners.forEach((fn) => fn());
  assert.strictEqual(p.theme(), 'dark');
});

test('colours are only set as variables, so none is forgotten in dark mode', () => {
  const rest = css.replace(/:root(\[data-theme="\w+"\])? \{[^}]*\}/g, '');
  const colour = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|[:\s](white|black|gr[ae]y|silver|red|green|blue|orange)\b(?!-)/gi;
  assert.deepStrictEqual(rest.replace(/\/\*[\s\S]*?\*\//g, '').match(colour), null);
  assert.deepStrictEqual((pageScript.match(/style="[^"]*"/g) || []).filter((x) => /#|rgb|color/.test(x)), []);
  assert.match(css, /:root\[data-theme="dark"\] \{[^}]*color-scheme: dark/);
  assert.match(css, /:root\[data-theme="light"\] \{[^}]*color-scheme: light/);
  const names = (block) => [...new RegExp(`:root\\[data-theme="${block}"\\] \\{([^}]*)\\}`).exec(css)[1].matchAll(/--[\w-]+/g)].map((m) => m[0]).sort();
  assert.deepStrictEqual(names('dark'), names('light'));
});

test('text is readable on the page and on controls (contrast at least 4.5, also muted text)', () => {
  const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const muted = Number(/\.muted \{ opacity: ([\d.]+)/.exec(css)[1]);
  for (const theme of ['light', 'dark']) {
    const block = new RegExp(`:root\\[data-theme="${theme}"\\] \\{([^}]*)\\}`).exec(css)[1];
    const get = (k) => [0, 2, 4].map((i) => parseInt(new RegExp(`--${k}: #([0-9a-f]{6})`).exec(block)[1].slice(i, i + 2), 16));
    const [text, back] = [get('text'), get('page')];
    assert.ok(contrast(text, get('control')) >= 4.5, theme);
    assert.ok(contrast(text.map((v, i) => v * muted + back[i] * (1 - muted)), back) >= 4.5, `${theme} muted`);
  }
});

// --- Tabs ---

const en = require('../locales/en.json');

const pageFns = () => {
  const context = { console };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(pageScript, context);
  return context;
};
const plain = (x) => JSON.parse(JSON.stringify(x)); // from the page's own realm
const L = { ...en.history, battery: en.widget.battery };
const session = (over = {}) => ({
  when: 'Wed 02:15', date: '2026-11-25', reward: 3.1, minutes: 45, devices: ['Battery'], reasonText: 'Excess <b>', ...over,
});
const aHome = (over = {}) => ({
  id: 'h1',
  name: 'Villa',
  unit: 'kr',
  devices: ['Battery', 'Car'],
  days: [{
    date: '2026-11-25', reward: 5.2, sessions: 2, minutes: 90,
  }],
  sessions: [session(), session({ when: 'Wed 23:10', reward: 2.1, devices: ['Car'] })],
  records: [{ name: 'Villa', items: [{ label: 'Best day', value: 24.1, when: '12 Nov' }] }],
  reasons: [{
    label: 'November 2026',
    rows: [{
      text: 'Excess', sessions: 2, sessionShare: 100, reward: 5.2, rewardShare: 100, minutes: 90,
    }],
  }],
  ...over,
});
const battery = {
  name: 'Garage', svg: '<svg></svg>', days: [], unit: 'kr',
};
const ids = (f, data) => plain(f.visibleTabs(data, L)).map((t) => t.id);

test('tabs: one per section, with the labels that already exist in every language', () => {
  const f = pageFns();
  const data = { homes: [aHome()], batteries: [battery] };
  assert.deepStrictEqual(plain(f.visibleTabs(data, L)), [
    { id: 'sessions', label: 'Sessions' },
    { id: 'days', label: 'Per day' },
    { id: 'reasons', label: 'Per reason' },
    { id: 'records', label: 'Records' },
    { id: 'battery', label: 'Battery' },
    { id: 'check', label: 'Check' },
    { id: 'export', label: 'Export' },
    { id: 'faq', label: 'Questions' },
  ]);
  const { makeHomey } = require('./helpers/homey-stub');
  const { labels } = require('../lib/history').getHistory({ homey: makeHomey() });
  for (const t of plain(f.visibleTabs(data, labels))) assert.ok(t.label && !t.label.includes('.'), t.id);
});

test('tabs: empty sections have none', () => {
  const f = pageFns();
  const bare = aHome({ records: [], reasons: [] });
  assert.deepStrictEqual(ids(f, { homes: [bare], batteries: [] }), ['sessions', 'days', 'check', 'export', 'faq']);
  assert.deepStrictEqual(ids(f, { homes: [bare, aHome()] }), ['sessions', 'days', 'reasons', 'records', 'check', 'export', 'faq'], 'any home');
  assert.deepStrictEqual(ids(f, { homes: [], batteries: [] }), ['sessions', 'export', 'faq']);
  assert.match(f.renderTab('sessions', { homes: [], batteries: [] }, L, {}), new RegExp(L.no_home));
  assert.match(f.renderTab('sessions', { homes: [aHome({ sessions: [], days: [] })] }, L, {}), new RegExp(L.empty));
});

test('tabs: the saved one opens, or the first when it is not there', () => {
  const f = pageFns();
  const tabs = [{ id: 'sessions' }, { id: 'export' }];
  assert.strictEqual(f.tabToOpen(tabs, 'export'), 'export');
  assert.strictEqual(f.tabToOpen(tabs, 'battery'), 'sessions');
  assert.strictEqual(f.tabToOpen(tabs, null), 'sessions');
});

test('tabs: the arrow keys move and go round', () => {
  const f = pageFns();
  const tabs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.strictEqual(f.tabForKey(tabs, 'a', 'ArrowRight'), 'b');
  assert.strictEqual(f.tabForKey(tabs, 'c', 'ArrowRight'), 'a');
  assert.strictEqual(f.tabForKey(tabs, 'a', 'ArrowLeft'), 'c');
  assert.strictEqual(f.tabForKey(tabs, 'b', 'Home'), 'a');
  assert.strictEqual(f.tabForKey(tabs, 'b', 'End'), 'c');
  assert.strictEqual(f.tabForKey(tabs, 'b', 'x'), null);
});

test('each tab shows its own section only; nothing that was on the page is lost', () => {
  const f = pageFns();
  const data = { homes: [aHome()], batteries: [battery] };
  const html = Object.fromEntries(ids(f, data).map((id) => [id, f.renderTab(id, data, L, {})]));
  const only = (text, id) => {
    for (const [k, v] of Object.entries(html)) assert.strictEqual(v.includes(text), k === id, `${text} in ${k}`);
  };
  only('Wed 23:10', 'sessions');
  only('class="bar"', 'days');
  only('November 2026', 'reasons');
  only('Best day', 'records');
  only('<svg></svg>', 'battery');
  assert.strictEqual(html.export, '', 'the export is a fixed part of the page');
  assert.ok(html.sessions.includes('Excess &lt;b&gt;'), 'escaped');
});

test('the device filter is the same on the sessions and the per day tab', () => {
  const f = pageFns();
  const data = { homes: [aHome()], batteries: [] };
  const s = f.renderTab('sessions', data, L, { h1: 'Car' });
  assert.ok(s.includes('Wed 23:10') && !s.includes('Wed 02:15'));
  const d = f.renderTab('days', data, L, { h1: 'Car' });
  for (const html of [s, d]) {
    assert.match(html, /<option value="Car" selected>/);
    assert.match(html, /2[.,]10 kr · 1 sessions/);
  }
  assert.doesNotMatch(d, /5[.,]20 kr/);
});

test('the name of a home is shown only when there are several; each keeps its currency', () => {
  const f = pageFns();
  const two = { homes: [aHome({ devices: [] }), aHome({ id: 'h2', name: 'Cabin', unit: '€', devices: [] })], batteries: [] };
  for (const id of ['sessions', 'days', 'reasons', 'records']) {
    assert.doesNotMatch(f.renderTab(id, { homes: [aHome()] }, L, {}), /<h2>/, id);
    const html = f.renderTab(id, two, L, {});
    assert.ok(html.includes('<h2>Villa</h2>') && html.includes('<h2>Cabin</h2>'), id);
    const [villa, cabin] = html.split('<h2>Cabin</h2>');
    assert.ok(/\d kr/.test(villa) && !villa.includes('€'), `${id}: kr in Villa`);
    assert.ok(/€\d/.test(cabin) && !/\d kr/.test(cabin), `${id}: € in Cabin`);
  }
});

test('the net is explained wherever it is shown', () => {
  const f = pageFns();
  const data = { homes: [aHome({ sessions: [session({ net: 1.25, cost: 1.85 }), session()] })] };
  const html = f.renderTab('sessions', data, L, {});
  assert.match(html, /1[.,]25 kr/);
  assert.ok(html.includes(L.net_note.slice(0, 20)));
  assert.ok(f.renderTab('days', data, L, {}).includes(L.net_note.slice(0, 20)), 'the per day tab has the total net');
  for (const id of ['sessions', 'days']) assert.ok(!f.renderTab(id, { homes: [aHome()] }, L, {}).includes(L.net_note.slice(0, 20)));
});

test('the tab bar is made for a phone: it scrolls, not the page', () => {
  assert.match(css, /\.tabs \{[^}]*overflow-x: auto/);
  assert.match(css, /\.tab \{[^}]*white-space: nowrap/);
  assert.match(css, /#root \{[^}]*overflow-x: auto/, 'a wide table scrolls, not the page with its tabs');
  assert.match(html, /id="tabs"[^>]*role="tablist"[^>]*hidden/);
  assert.match(html, /id="export"[^>]*role="tabpanel"[^>]*hidden/);
  for (const id of ['export_kind', 'export_download', 'export_copy', 'export_status']) assert.ok(html.includes(`id="${id}"`), id);
});

// The tabs at work, with just enough of a page around them.
function openTabs({ data, saved = null, storageBroken = false }) {
  const f = pageFns();
  const el = (extra = {}) => ({
    attrs: {}, listeners: {}, hidden: false, innerHTML: '', setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, fn) { this.listeners[t] = fn; }, ...extra,
  });
  const focused = [];
  const bar = el({ hidden: true, scrollLeft: 0, clientWidth: 200, offsetLeft: 16 });
  let buttons = [];
  Object.defineProperty(bar, 'innerHTML', {
    set(text) {
      buttons = [...text.matchAll(/data-tab="(\w+)"/g)].map((m, i) => {
        const b = el({ dataset: { tab: m[1] }, offsetLeft: 16 + i * 100, offsetWidth: 100, focus() { focused.push(m[1]); } });
        b.closest = () => b;
        return b;
      });
    },
  });
  Object.defineProperty(bar, 'children', { get: () => buttons });
  const filter = { dataset: { home: 'h1' }, focus(o) { focused.push(o && o.preventScroll ? 'filter, no scroll' : 'filter'); } };
  const root = el({ querySelectorAll: (selector) => (selector === '.recalc' ? [] : [filter]) });
  const exportPanel = el({ hidden: true });
  const values = saved ? { 'gr-history-tab': saved } : {};
  f.document = { getElementById: (id) => ({ tabs: bar, root, export: exportPanel }[id]) };
  f.localStorage = {
    getItem: (k) => { if (storageBroken) throw new Error('blocked'); return values[k] || null; },
    setItem: (k, v) => { if (storageBroken) throw new Error('blocked'); values[k] = v; },
  };
  f.setupTabs(data, L);
  return {
    bar, root, exportPanel, values, focused,
    open: () => buttons.filter((b) => b.attrs['aria-selected'] === 'true').map((b) => b.dataset.tab).join(),
    stops: () => buttons.filter((b) => b.tabIndex === 0).map((b) => b.dataset.tab).join(),
    click: (id) => bar.listeners.click({ target: buttons.find((b) => b.dataset.tab === id) }),
    key: (key) => { const e = { key, prevented: false, preventDefault() { this.prevented = true; } }; bar.listeners.keydown(e); return e.prevented; },
    pick: (value) => root.listeners.change({ target: { value, dataset: { home: 'h1' }, classList: { contains: (c) => c === 'device-filter' } } }),
  };
}
const full = { homes: [aHome()], batteries: [battery] };

test('switching tabs: one open, one panel, remembered', () => {
  const p = openTabs({ data: full, saved: 'battery' });
  assert.strictEqual(p.open(), 'battery');
  assert.strictEqual(p.bar.hidden, false);
  assert.ok(p.root.innerHTML.includes('<svg>'));
  p.click('export');
  assert.deepStrictEqual([p.open(), p.stops(), p.exportPanel.hidden, p.root.hidden, p.values['gr-history-tab']], ['export', 'export', false, true, 'export']);
  p.click('sessions');
  assert.deepStrictEqual([p.exportPanel.hidden, p.root.hidden, p.root.attrs['aria-labelledby']], [true, false, 'tab-sessions']);
  assert.strictEqual(openTabs({ data: full, saved: 'nonsense' }).open(), 'sessions');
  const blocked = openTabs({ data: full, storageBroken: true });
  blocked.click('days');
  assert.strictEqual(blocked.open(), 'days', 'works without storage');
});

test('the arrow keys switch tab and move the focus; other keys are left alone', () => {
  const p = openTabs({ data: full });
  assert.strictEqual(p.key('ArrowRight'), true);
  assert.deepStrictEqual([p.open(), p.focused.pop()], ['days', 'days']);
  assert.strictEqual(p.key('Enter'), false);
  assert.strictEqual(p.open(), 'days');
});

test('the filter keeps the tab, is kept between tabs, and does not make the page jump', () => {
  const p = openTabs({ data: full });
  p.pick('Car');
  assert.ok(p.root.innerHTML.includes('Wed 23:10') && !p.root.innerHTML.includes('Wed 02:15'));
  assert.strictEqual(p.focused.pop(), 'filter, no scroll');
  p.click('days');
  assert.match(p.root.innerHTML, /<option value="Car" selected>/);
  // Older web views take its options for "true" and scroll the whole page.
  assert.ok(!pageScript.includes('scrollIntoView'));
});

test('the bar scrolls to the open tab, both ways', () => {
  const p = openTabs({ data: full, saved: 'export' }); // the seventh tab, 600–700, in a bar of 200
  assert.strictEqual(p.bar.scrollLeft, 500);
  p.click('check'); // 500–600: already in view
  assert.strictEqual(p.bar.scrollLeft, 500);
  p.click('days'); // 100–200
  assert.strictEqual(p.bar.scrollLeft, 100);
});

test('when the history cannot be read: the reason, no tabs, and backup and diagnostics still work', () => {
  const f = pageFns();
  const elements = {};
  const el = (id) => elements[id] || (elements[id] = {
    innerHTML: '', textContent: '', hidden: true, options: [{}, {}, {}], listeners: {}, setAttribute() {}, addEventListener(t, fn) { this.listeners[t] = fn; },
  });
  let ready = 0;
  f.Theme = { apply() {} };
  f.document = { getElementById: el };
  f.onHomeyReady({
    api: (m, u, b, cb) => (u === '/history' ? cb(new Error('no <contact>')) : cb(null, { count: 0 })),
    __: (key) => key,
    ready: () => { ready += 1; },
  });
  assert.deepStrictEqual([el('root').innerHTML, ready, el('export').hidden], ['<p>no &lt;contact&gt;</p>', 1, false]);
  assert.strictEqual(el('backup_restore').textContent, 'history.backup_restore');
  assert.ok(el('backup_restore').listeners.click && el('diag_copy').listeners.click);
  assert.strictEqual(elements.tabs, undefined);
});

test('when the history and the texts cannot be had, the reason is still shown and the page is ready', () => {
  const f = pageFns();
  const elements = {};
  const el = (id) => elements[id] || (elements[id] = {
    innerHTML: '', textContent: '', hidden: true, options: [{}, {}, {}], setAttribute() {}, addEventListener() {},
  });
  let ready = 0;
  f.Theme = { apply() {} };
  f.console = { error() {} };
  f.document = { getElementById: el };
  f.onHomeyReady({ api: (m, u, b, cb) => cb(new Error('broken')), ready: () => { ready += 1; } });
  assert.deepStrictEqual([el('root').innerHTML, ready, el('export').hidden], ['<p>broken</p>', 1, true]);
});
