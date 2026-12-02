'use strict';

/**
 * "Copy diagnostics" (idea #47): a text for a bug report. It holds no names, ids,
 * e-mail addresses or tokens: homes, cars and batteries are numbered, and every
 * text from elsewhere (error messages) is scrubbed.
 */

const { homesOf, flexDevicesOf } = require('./devices');

// Shorter strings could be ordinary words, e.g. a car named "bil".
const MIN_SECRET = 4;

const PATTERNS = [
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<e-mail>'],
  [/\beyJ[\w-]+(\.[\w-]+){0,2}/g, '<token>'],
  [/\bBearer\s+[\w.~+/=-]+/gi, 'Bearer <token>'],
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>'],
  [/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}\b/gi, '<id>'],
];

/** text without e-mail addresses, tokens, ids and the given secrets. */
function scrub(text, secrets = []) {
  let out = String(text == null ? '' : text);
  const known = secrets.filter((s) => typeof s === 'string' && s.length >= MIN_SECRET)
    .sort((a, b) => b.length - a.length);
  for (const secret of known) out = out.split(secret).join('<hidden>');
  for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
  return out.slice(0, 500);
}

/** Everything that must never be in the report. */
function secretsOf(homey) {
  const out = [];
  for (const home of homesOf(homey)) {
    const store = home.getStore ? home.getStore() : {};
    const token = home.getSetting ? home.getSetting('tibber_token') : null;
    out.push(home.getData().id, store.email, store.password, token, home.getName && home.getName());
    for (const f of (home.getFlexDevices ? home.getFlexDevices() : [])) out.push(f.id, f.name);
  }
  for (const d of flexDevicesOf(homey)) out.push(d.getData().id, d.getName && d.getName());
  return out.filter(Boolean);
}

const iso = (ms) => (ms ? new Date(ms).toISOString() : '-');

function lines(values, secrets) {
  return Object.entries(values).map(([key, v]) => {
    let text = v;
    if (v === null || v === undefined || v === '') text = '-';
    else if (typeof v === 'object') text = JSON.stringify(v);
    return `  ${key}: ${scrub(text, secrets)}`;
  });
}

/** A device that cannot tell its facts must not stop the whole report. */
function factsOf(device, secrets) {
  try {
    return lines(device.getDiagnostics ? device.getDiagnostics() : {}, secrets);
  } catch (err) {
    return lines({ 'could not be read': err.message }, secrets);
  }
}

/**
 * Each home and car/battery gives its own facts with getDiagnostics(). Names are
 * replaced by home-1, car-1 and battery-1.
 */
function buildDiagnostics(homey) {
  const secrets = secretsOf(homey);
  const homes = homesOf(homey);
  const count = { vehicle: 0, battery: 0 };
  const out = [
    'Tibber Grid Rewards diagnostics',
    `App version: ${(homey.manifest && homey.manifest.version) || '-'}`,
    `Homey version: ${homey.version || '-'}`,
    `Language: ${homey.i18n.getLanguage()}`,
    `Time zone: ${homey.clock.getTimezone()}`,
    `Created: ${iso(Date.now())} (all times in UTC)`,
    `Memory: ${(homey.app && homey.app.memory && homey.app.memory.describe()) || '-'}`,
  ];
  homes.forEach((home, i) => {
    out.push('', `home-${i + 1}`, ...factsOf(home, secrets));
  });
  for (const device of flexDevicesOf(homey)) {
    const kind = device.getData().kind === 'battery' ? 'battery' : 'vehicle';
    count[kind] += 1;
    const home = homes.findIndex((h) => h.getData().id === device.getData().homeId);
    out.push('', `${kind === 'battery' ? 'battery' : 'car'}-${count[kind]} (${home < 0 ? 'no home device' : `home-${home + 1}`})`,
      ...factsOf(device, secrets));
  }
  if (!homes.length) out.push('', 'No home device');
  return `${out.join('\n')}\n`;
}

module.exports = { scrub, secretsOf, buildDiagnostics, iso };
