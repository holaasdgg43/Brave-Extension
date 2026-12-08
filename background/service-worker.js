/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  siteKey,
  siteKeyFromUrl,
  siteState,
} from '../shared/settings.js';

const RULESET_IDS = ['ads', 'spotify', 'privacy', 'allow', 'cookie', 'cookies3p', 'paywall', 'params', 'https'];
const PAYWALL_PREFIX = 'aegis-paywall-';
const ANTI_FP_ID = 'aegis-anti-fp';
const ALLOW_RULE_LIMIT = 400;
const CUSTOM_RULE_BASE = 10000;
const CUSTOM_RULE_LIMIT = 2000;

let paywallManifest = null;
const cosmeticMaps = {};
const COSMETIC_DATA = {
  ads: 'data/cosmetic-domains.json',
  cookie: 'data/cosmetic-cookies.json',
  paywall: 'data/cosmetic-paywall.json',
};
let syncChain = Promise.resolve();

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return normalizeSettings(settings);
}

async function saveSettings(settings) {
  const normalized = normalizeSettings(settings);
  await chrome.storage.local.set({ settings: normalized });
  return normalized;
}

async function ensureDefaults() {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
    return normalizeSettings(DEFAULT_SETTINGS);
  }
  return normalizeSettings(settings);
}

function siteExcludeMatches(keys) {
  const patterns = [];
  for (const key of keys) {
    if (!key) continue;
    patterns.push(`*://${key}/*`);
    patterns.push(`*://*.${key}/*`);
  }
  return patterns;
}

function queueSync() {
  syncChain = syncChain.then(() => syncEverything()).catch((err) => console.warn('Aegis sync:', err));
  return syncChain;
}

async function syncEverything() {
  const settings = await getSettings();
  await Promise.all([
    syncRulesets(settings),
    syncDynamicRules(settings),
    syncPaywallScripts(settings),
    syncAntiFingerprinting(settings),
  ]);
}

/* ------------------------------------------------------------------ */
/* Static rulesets                                                     */
/* ------------------------------------------------------------------ */

async function syncRulesets(settings) {
  const g = settings.global;
  const enabled = new Set(['ads', 'spotify', 'allow']);
  if (g.trackers !== false) enabled.add('privacy');
  if (g.cookies !== false) {
    enabled.add('cookie');
    enabled.add('cookies3p');
  }
  if (g.paywall !== false) enabled.add('paywall');
  if (g.cleanurl !== false) enabled.add('params');
  if (g.https !== false) enabled.add('https');
  if (g.ads === false) {
    enabled.delete('ads');
    enabled.delete('spotify');
  }

  const enableRulesetIds = [...enabled].filter((id) => RULESET_IDS.includes(id));
  const disableRulesetIds = RULESET_IDS.filter((id) => !enabled.has(id));
  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });
  } catch (err) {
    console.warn('Aegis: updateEnabledRulesets failed', err);
  }
}

/* ------------------------------------------------------------------ */
/* Per-site allow rules + custom filters                               */
/* ------------------------------------------------------------------ */

function parseCustomFilters(text) {
  const rules = [];
  const lines = String(text || '').split(/\r?\n/);
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line || line.startsWith('!') || line.startsWith('#') || line.includes('##')) continue;
    let isException = false;
    if (line.startsWith('@@')) { isException = true; line = line.slice(2); }
    let options = [];
    const dollar = line.lastIndexOf('$');
    if (dollar > 0) {
      options = line.slice(dollar + 1).split(',').map((s) => s.trim().toLowerCase());
      line = line.slice(0, dollar);
    }
    if (line.length < 4 || line.length > 900) continue;
    if (/[{}]|\s/.test(line)) continue;
    if (options.some((o) => o.startsWith('removeparam') || o.startsWith('redirect') || o.startsWith('csp') || o === 'document')) continue;

    const condition = {
      urlFilter: line,
      resourceTypes: ['sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'],
    };
    if (options.includes('third-party') || options.includes('3p')) condition.domainType = 'thirdParty';
    if (options.includes('first-party') || options.includes('1p')) condition.domainType = 'firstParty';
    const domainOption = options.find((o) => o.startsWith('domain=') || o.startsWith('from='));
    if (domainOption) {
      const value = domainOption.split('=').slice(1).join('=');
      const included = [];
      const excluded = [];
      for (const part of value.split('|')) {
        const clean = part.trim().replace(/^\*\./, '');
        if (!clean) continue;
        if (clean.startsWith('~')) excluded.push(clean.slice(1));
        else included.push(clean);
      }
      if (included.length) condition.initiatorDomains = included;
      if (excluded.length) condition.excludedInitiatorDomains = excluded;
    }

    rules.push({
      id: CUSTOM_RULE_BASE + rules.length + 1,
      priority: isException ? 1100 : 120,
      action: { type: isException ? 'allow' : 'block' },
      condition,
    });
    if (rules.length >= CUSTOM_RULE_LIMIT) break;
  }
  return rules;
}

async function syncDynamicRules(settings) {
  const disabledKeys = new Set();
  for (const [key, value] of Object.entries(settings.sites)) {
    if (value && value.enabled === false) disabledKeys.add(key);
    if (value && value.ads === false) disabledKeys.add(key);
  }
  for (const entry of settings.allowlist) {
    const clean = String(entry).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '');
    if (clean) disabledKeys.add(siteKey(clean));
  }

  const allowRules = [...disabledKeys].slice(0, ALLOW_RULE_LIMIT).map((key, i) => ({
    id: i + 1,
    priority: 10000,
    action: { type: 'allowAllRequests' },
    condition: { requestDomains: [key], resourceTypes: ['main_frame', 'sub_frame'] },
  }));

  const customRules = parseCustomFilters(settings.customFilters);

  try {
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing
      .filter((rule) => rule.id < 5000 || (rule.id >= CUSTOM_RULE_BASE && rule.id < CUSTOM_RULE_BASE + CUSTOM_RULE_LIMIT + 10))
      .map((rule) => rule.id);
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [...allowRules, ...customRules] });
  } catch (err) {
    console.warn('Aegis: updateDynamicRules failed', err);
  }
}

/* ------------------------------------------------------------------ */
/* Paywall userscripts                                                 */
/* ------------------------------------------------------------------ */

const CHROME_MATCH = /^(\*|https?|file|ftp):\/\/(\*|\*\.[^/*]+|[^/*]+)\/.*$/;

async function loadPaywallManifest() {
  if (paywallManifest) return paywallManifest;
  try {
    const res = await fetch(chrome.runtime.getURL('paywall/matches.json'));
    paywallManifest = await res.json();
  } catch (err) {
    console.warn('Aegis: paywall manifest unavailable', err);
    paywallManifest = [];
  }
  return paywallManifest;
}

async function syncPaywallScripts(settings) {
  const files = await loadPaywallManifest();
  if (!Array.isArray(files) || !files.length) return;

  const disabledKeys = new Set();
  for (const [key, value] of Object.entries(settings.sites)) {
    if (value && value.enabled === false) disabledKeys.add(key);
    if (value && value.paywall === false) disabledKeys.add(key);
  }
  for (const entry of settings.allowlist) {
    const clean = String(entry).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '');
    if (clean) disabledKeys.add(siteKey(clean));
  }

  const excludeMatches = [...new Set(siteExcludeMatches(disabledKeys))].filter((p) => CHROME_MATCH.test(p));

  try {
    const existing = await chrome.scripting.getRegisteredContentScripts();
    const ids = existing.map((s) => s.id).filter((id) => id.startsWith(PAYWALL_PREFIX));
    if (ids.length) await chrome.scripting.unregisterContentScripts({ ids });

    if (settings.global.paywall === false) return;

    const scripts = [];
    for (let i = 0; i < files.length; i++) {
      const entry = files[i];
      const matches = (entry.matches || []).filter((m) => CHROME_MATCH.test(m));
      if (!matches.length) continue;
      const js = ['paywall/gm-shim.js', 'paywall/userscripts/bpc_func.js', `paywall/userscripts/${entry.file}`];
      scripts.push({
        id: PAYWALL_PREFIX + i,
        matches,
        excludeMatches,
        js,
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false,
        persistAcrossSessions: true,
      });
    }
    if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
  } catch (err) {
    console.warn('Aegis: paywall registration failed', err);
  }
}

/* ------------------------------------------------------------------ */
/* Anti-fingerprinting registration                                    */
/* ------------------------------------------------------------------ */

async function syncAntiFingerprinting(settings) {
  const disabledKeys = new Set();
  if (settings.global.fingerprint === false) {
    // Global off: keep the script unregistered entirely.
    try {
      const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [ANTI_FP_ID] });
      if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [ANTI_FP_ID] });
    } catch { /* noop */ }
    return;
  }
  for (const [key, value] of Object.entries(settings.sites)) {
    if (value && (value.enabled === false || value.fingerprint === false)) disabledKeys.add(key);
  }
  for (const entry of settings.allowlist) {
    const clean = String(entry).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '');
    if (clean) disabledKeys.add(siteKey(clean));
  }
  const excludeMatches = [...new Set(siteExcludeMatches(disabledKeys))].filter((p) => CHROME_MATCH.test(p));

  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [ANTI_FP_ID] });
    if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [ANTI_FP_ID] });
    await chrome.scripting.registerContentScripts([{
      id: ANTI_FP_ID,
      matches: ['<all_urls>'],
      excludeMatches,
      js: ['content/anti-fp.js'],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: true,
      persistAcrossSessions: true,
    }]);
  } catch (err) {
    console.warn('Aegis: anti-fingerprinting registration failed', err);
  }
}

/* ------------------------------------------------------------------ */
/* Stats                                                               */
/* ------------------------------------------------------------------ */

const TRACKER_RULESETS = new Set(['privacy', 'cookies3p', 'cookie']);

async function getTabStats(tabId) {
  const empty = { supported: false, total: 0, ads: 0, trackers: 0, timeSaved: 0, bandwidthSaved: 0 };
  if (typeof tabId !== 'number' || tabId < 0) return empty;
  try {
    const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId });
    let ads = 0;
    let trackers = 0;
    for (const info of rulesMatchedInfo) {
      if (TRACKER_RULESETS.has(info.rulesetId)) trackers++;
      else ads++;
    }
    const total = ads + trackers;
    return {
      supported: true,
      total,
      ads,
      trackers,
      timeSaved: Math.round(total * 0.04 * 10) / 10,
      bandwidthSaved: total * 45 * 1024,
    };
  } catch {
    return empty;
  }
}

async function updateBadge(tabId) {
  const stats = await getTabStats(tabId);
  if (!stats.supported) return;
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#0e7490' });
    await chrome.action.setBadgeText({ tabId, text: stats.total ? String(stats.total > 99 ? '99+' : stats.total) : '' });
    await chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' });
  } catch { /* tab may be gone */ }
}

/* ------------------------------------------------------------------ */
/* Cosmetic filters                                                    */
/* ------------------------------------------------------------------ */

async function getCosmeticSelectors(hostname, category = 'ads') {
  if (!hostname) return [];
  const key = COSMETIC_DATA[category] ? category : 'ads';
  if (!cosmeticMaps[key]) {
    try {
      const res = await fetch(chrome.runtime.getURL(COSMETIC_DATA[key]));
      cosmeticMaps[key] = await res.json();
    } catch {
      cosmeticMaps[key] = {};
    }
  }
  const map = cosmeticMaps[key];
  const parts = String(hostname).toLowerCase().split('.').filter(Boolean);
  const found = new Set();
  for (let i = 0; i < parts.length - 1; i++) {
    const host = parts.slice(i).join('.');
    const list = map[host];
    if (list) for (const sel of list) found.add(sel);
  }
  return [...found].slice(0, 500);
}

/* ------------------------------------------------------------------ */
/* GM.xmlHttpRequest bridge                                            */
/* ------------------------------------------------------------------ */

async function gmXhr(details) {
  const headers = {};
  for (const [key, value] of Object.entries(details.headers || {})) {
    const lower = key.toLowerCase();
    if (['host', 'content-length', 'connection', 'origin', 'referer'].includes(lower)) continue;
    headers[key] = String(value);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(details.url, {
      method: details.method || 'GET',
      headers,
      body: details.data && !['GET', 'HEAD'].includes((details.method || 'GET').toUpperCase()) ? details.data : undefined,
      credentials: 'include',
      redirect: 'follow',
      signal: controller.signal,
    });
    const text = await res.text();
    const responseHeaders = [...res.headers.entries()].map(([name, value]) => `${name}: ${value}`).join('\r\n');
    return { ok: true, status: res.status, statusText: res.statusText, responseText: text, responseHeaders, finalUrl: res.url };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Messaging                                                           */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message && message.type) {
      case 'getPopupState': {
        const settings = await getSettings();
        const tab = message.tabId ? await chrome.tabs.get(message.tabId).catch(() => null) : null;
        const url = message.url || (tab && tab.url) || '';
        const key = siteKeyFromUrl(url);
        const stats = await getTabStats(message.tabId);
        sendResponse({ ok: true, settings, key, url, stats, state: siteState(settings, key) });
        break;
      }
      case 'setSiteFeature': {
        const settings = await getSettings();
        const key = siteKey(message.key || '');
        if (!key) { sendResponse({ ok: false }); break; }
        const site = { ...(settings.sites[key] || {}) };
        site[message.feature] = !!message.value;
        settings.sites[key] = site;
        await saveSettings(settings);
        await queueSync();
        sendResponse({ ok: true, state: siteState(settings, key) });
        break;
      }
      case 'setSiteEnabled': {
        const settings = await getSettings();
        const key = siteKey(message.key || '');
        if (!key) { sendResponse({ ok: false }); break; }
        const site = { ...(settings.sites[key] || {}) };
        site.enabled = !!message.value;
        if (message.value) {
          settings.allowlist = settings.allowlist.filter((entry) => {
            const clean = String(entry).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '');
            return !(key === clean || key.endsWith('.' + clean));
          });
        }
        settings.sites[key] = site;
        await saveSettings(settings);
        await queueSync();
        sendResponse({ ok: true, state: siteState(settings, key) });
        break;
      }
      case 'getSettings': {
        sendResponse({ ok: true, settings: await getSettings() });
        break;
      }
      case 'saveSettings': {
        const settings = await saveSettings(message.settings);
        await queueSync();
        sendResponse({ ok: true, settings });
        break;
      }
      case 'resetSettings': {
        const settings = await saveSettings(DEFAULT_SETTINGS);
        await queueSync();
        sendResponse({ ok: true, settings });
        break;
      }
      case 'getCosmetic': {
        sendResponse({ ok: true, selectors: await getCosmeticSelectors(message.hostname, message.category) });
        break;
      }
      case 'getRulesInfo': {
        try {
          const enabled = await chrome.declarativeNetRequest.getEnabledRulesets();
          sendResponse({ ok: true, enabled });
        } catch (err) {
          sendResponse({ ok: false, error: String(err) });
        }
        break;
      }
      case 'gmXhr': {
        sendResponse(await gmXhr(message.details || {}));
        break;
      }
      case 'reloadTab': {
        if (sender.tab && sender.tab.id) await chrome.tabs.reload(sender.tab.id);
        sendResponse({ ok: true });
        break;
      }
      default:
        sendResponse({ ok: false, error: 'unknown message' });
    }
  })().catch((err) => {
    console.warn('Aegis message error', err);
    try { sendResponse({ ok: false, error: String(err && err.message || err) }); } catch { /* noop */ }
  });
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  ensureDefaults().then(queueSync);
});

chrome.runtime.onStartup.addListener(() => {
  ensureDefaults().then(queueSync);
});

ensureDefaults().then(queueSync);

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url || !/^https?:/.test(tab.url)) return;
  setTimeout(() => updateBadge(tabId), 900);
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  updateBadge(tabId);
});
