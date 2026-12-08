/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
export const DEFAULT_GLOBAL = {
  ads: true,
  trackers: true,
  cookies: true,
  paywall: true,
  fingerprint: true,
  https: true,
  cleanurl: true,
};

export const DEFAULT_SETTINGS = {
  global: { ...DEFAULT_GLOBAL },
  sites: {},
  allowlist: [],
  customFilters: '',
};

export const SITE_FEATURES = ['ads', 'cookies', 'paywall', 'fingerprint'];
export const GLOBAL_FEATURES = ['ads', 'trackers', 'cookies', 'paywall', 'fingerprint', 'https', 'cleanurl'];

const MULTI_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'co.jp', 'ne.jp', 'or.jp', 'co.kr',
  'com.ar', 'com.br', 'com.mx', 'com.co', 'com.pe', 'com.ve', 'com.ec',
  'com.uy', 'com.py', 'com.bo', 'com.do', 'com.gt', 'com.sv', 'com.hn',
  'com.ni', 'com.pa', 'com.cr', 'com.au', 'net.au', 'org.au', 'co.nz',
  'co.za', 'com.tr', 'com.cn', 'com.hk', 'com.sg', 'com.my', 'co.in',
  'co.il', 'co.id', 'com.ph', 'com.vn', 'com.tw', 'com.ua', 'com.pl',
]);

/** Best-effort eTLD+1 used as the per-site key (Brave uses the same grouping). */
export function siteKey(hostname) {
  if (!hostname) return '';
  let host = String(hostname).toLowerCase().trim().replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  if (!host || host.includes(':') && !host.startsWith('[')) host = host.split(':')[0];
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith('[')) return host;
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_SUFFIXES.has(lastTwo)) return parts.slice(-3).join('.');
  return lastTwo;
}

export function siteKeyFromUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return '';
    return siteKey(u.hostname);
  } catch {
    return '';
  }
}

export function normalizeSettings(raw) {
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(raw || {}),
    global: { ...DEFAULT_GLOBAL, ...((raw && raw.global) || {}) },
    sites: { ...((raw && raw.sites) || {}) },
    allowlist: Array.isArray(raw && raw.allowlist) ? raw.allowlist.filter(Boolean) : [],
    customFilters: typeof (raw && raw.customFilters) === 'string' ? raw.customFilters : '',
  };
  return settings;
}

export function isAllowlisted(settings, key) {
  if (!key) return false;
  return settings.allowlist.some((entry) => {
    const clean = String(entry).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '');
    return key === clean || key.endsWith('.' + clean);
  });
}

/** Effective protection state for one site. */
export function siteState(settings, key) {
  const override = settings.sites[key] || {};
  const allowlisted = isAllowlisted(settings, key);
  const enabled = override.enabled !== false && !allowlisted;
  const state = {};
  for (const feature of SITE_FEATURES) {
    const globalValue = settings.global[feature] !== false;
    state[feature] = enabled && globalValue && override[feature] !== false;
  }
  state.enabled = enabled;
  state.allowlisted = allowlisted;
  return state;
}

export function globalState(settings) {
  return { ...DEFAULT_GLOBAL, ...settings.global };
}
