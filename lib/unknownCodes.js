'use strict';

/**
 * Codes and types from Tibber that the app does not know (idea #46). They are
 * logged once, kept in the device store, and shown in the device settings and the
 * diagnostics: an early sign that Tibber's API has changed.
 */

const MAX = 20; // per device
const CODE_LENGTH = 60;

const listOf = (device) => {
  device.unknownCodes = device.unknownCodes || device.getStoreValue('unknownCodes') || [];
  return device.unknownCodes;
};

/** Keep a code. Returns true the first time, false when known or the list is full. */
function noteUnknown(device, group, code) {
  const short = String(code).slice(0, CODE_LENGTH);
  const entry = `${group}: ${short}`;
  const list = listOf(device);
  if (list.includes(entry) || list.length >= MAX) return false;
  device.unknownCodes = [...list, entry];
  device.log(`Unknown ${group} "${short}" – please report it, so that the app can learn it`);
  device.setStoreValue('unknownCodes', device.unknownCodes).catch(device.error);
  return true;
}

/**
 * Forget codes the app has learnt since they were kept. isKnown(group, code).
 */
async function forgetKnown(device, isKnown) {
  const list = listOf(device);
  const left = list.filter((entry) => {
    const i = entry.indexOf(': ');
    return !isKnown(entry.slice(0, i), entry.slice(i + 2));
  });
  if (left.length === list.length) return;
  device.unknownCodes = left;
  await device.setStoreValue('unknownCodes', left).catch(device.error);
}

/** "a: x; b: y", or "" without any. */
const unknownText = (device) => listOf(device).join('; ');

module.exports = {
  noteUnknown, forgetKnown, unknownText, MAX,
};
