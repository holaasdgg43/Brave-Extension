#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/*
 * Aegis build script.
 *
 * Reproduces the filter pipeline Brave uses at runtime: Brave's default list
 * catalog is downloaded, the standard Adblock Plus syntax is converted into
 * Chrome declarativeNetRequest rules, cosmetic rules become CSS selectors and
 * scriptlets are compiled into the static scriptlet database.
 *
 * Run: node tools/build.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '..', '.aegis-cache');
const OUT_RULES = path.join(ROOT, 'rules');
const OUT_DATA = path.join(ROOT, 'data');
const PAYWALL_SRC = path.join(ROOT, 'tools', 'source', 'userscript');
const PAYWALL_FILTER = path.join(ROOT, 'tools', 'source', 'bpc-paywall-filter.txt');
const CATALOG_URL = 'https://raw.githubusercontent.com/brave/adblock-resources/master/filter_lists/list_catalog.json';

const LIMITS = {
  ads: 14000,
  privacy: 5500,
  cookie: 1700,
  paywall: 800,
  allow: 3500,
  genericCosmetic: 8000,
};
// Static rulesets must stay below Chrome's 30,000 enabled-rule ceiling once
// cookie-header, URL-cleaning and HTTPS rules are added on top.
const STATIC_BUDGET = 27500;

fs.mkdirSync(CACHE, { recursive: true });
for (const dir of [OUT_RULES, OUT_DATA, path.join(ROOT, 'content'), path.join(ROOT, 'paywall'), path.join(ROOT, 'assets')]) {
  fs.mkdirSync(dir, { recursive: true });
}

function log(...args) { console.log('[build]', ...args); }

async function download(url, { optional = false } = {}) {
  const cacheKey = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16) + '.txt';
  const cached = path.join(CACHE, cacheKey);
  if (fs.existsSync(cached) && fs.statSync(cached).size > 16) {
    return fs.readFileSync(cached, 'utf8');
  }
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'Mozilla/5.0 AegisBuilder/1.0' },
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const text = await res.text();
      if (text.length < 16) throw new Error('respuesta vacía');
      fs.writeFileSync(cached, text);
      log('downloaded', url, `${(text.length / 1024).toFixed(0)} KiB`);
      return text;
    } catch (err) {
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
    }
  }
  if (optional) {
    log('skipped (optional)', url, lastError && lastError.message);
    return '';
  }
  throw lastError;
}

function sourceName(url) {
  try {
    const u = new URL(url);
    return u.pathname.split('/').pop() || u.hostname;
  } catch { return url; }
}

/* ------------------------------------------------------------------ */
/* List catalog                                                        */
/* ------------------------------------------------------------------ */

let catalog = [];
try {
  catalog = JSON.parse(fs.readFileSync(path.join(CACHE, 'catalog.json'), 'utf8'));
} catch {
  catalog = JSON.parse(await download(CATALOG_URL));
  fs.writeFileSync(path.join(CACHE, 'catalog.json'), JSON.stringify(catalog));
}

function catalogSources(uuids) {
  const urls = [];
  for (const list of catalog) {
    if (!uuids.includes(list.uuid)) continue;
    for (const s of list.sources) urls.push(s.url);
  }
  return urls;
}

const DEFAULT_UUIDS = [
  'default',                                          // uBO + EasyList + Brave lists
  '4D715457-307C-4383-8873-73A2FD263F71',             // EasyPrivacy + uBO privacy
  'AC023D22-AE88-4060-A978-4FEEEC4221693',            // cookie notice blocker
  '9683A6F7-009D-46D9-AD66-E9CBCBDF06FB',             // cookie exceptions
  'E99CBD02-FFD1-4651-9BDD-6A9ED7B87819',             // Brave first-party ads
  'E2FA7D98-0BD5-493E-8AF4-950604ADE9CB',             // tracking URL blocker
];

const SOURCES = [
  ...catalogSources(DEFAULT_UUIDS).map((url) => ({ url, category: 'ads' })),
  {
    url: 'https://raw.githubusercontent.com/brave/adblock-lists/master/brave-lists/brave-cookie-wrappers.txt',
    category: 'cookie',
    optional: true,
  },
];

// Classify lists more precisely than "everything is ads".
function categoryFor(url) {
  const u = url.toLowerCase();
  if (u.includes('easyprivacy') || u.includes('/privacy.txt') || u.includes('urlhaus') || u.includes('malware')) return 'privacy';
  if (u.includes('cookie') || u.includes('annoyances-cookies') || u.includes('cookiemonster')) return 'cookie';
  if (u.includes('trackparam') || u.includes('tracking-url') || u.includes('link-shorteners')) return 'privacy';
  if (u.includes('unbreak') || u.includes('allow')) return 'allow';
  return 'ads';
}
for (const s of SOURCES) s.category = categoryFor(s.url);

log('fetching', SOURCES.length, 'filter lists');
const docs = await Promise.all(SOURCES.map(async (s) => ({ ...s, text: await download(s.url, s) })));

if (fs.existsSync(PAYWALL_FILTER)) {
  docs.push({
    url: 'bpc-paywall-filter.txt',
    category: 'paywall',
    text: fs.readFileSync(PAYWALL_FILTER, 'utf8'),
  });
} else {
  log('warning: paywall filter not found at', PAYWALL_FILTER);
}

/* ------------------------------------------------------------------ */
/* Option / pattern helpers                                            */
/* ------------------------------------------------------------------ */

const RESOURCE_TYPES = {
  script: 'script',
  image: 'image',
  stylesheet: 'stylesheet',
  css: 'stylesheet',
  object: 'object',
  objectsubrequest: 'object',
  xmlhttprequest: 'xmlhttprequest',
  xhr: 'xmlhttprequest',
  subdocument: 'sub_frame',
  frame: 'sub_frame',
  document: 'main_frame',
  doc: 'main_frame',
  media: 'media',
  font: 'font',
  websocket: 'websocket',
  ping: 'ping',
  beacon: 'ping',
  other: 'other',
  main_frame: 'main_frame',
};

const UNSUPPORTED_OPTIONS = new Set([
  'csp', 'redirect', 'redirect-rule', 'replace', 'header', 'removeheader',
  'permissions', 'urltransform', 'webrtc', 'popup', 'generichide', 'elemhide',
  'specifichide', 'genericblock', 'inline-script', 'inline-font', 'empty',
  'mp4', 'noop', 'network', 'shide', 'ehide', 'ghide', 'method', 'to',
  'denyallow', 'from', 'all', 'match-case', 'rewrite', 'removeparam',
]);

const BAD_PATTERN = /[{}]|\s/;

function splitOptions(line) {
  // Regex filters may contain '$'; only treat a trailing $segment as options.
  const m = line.match(/^(.*)\$((?:[a-z0-9_~-]+(?:=[^,]*)?)(?:,(?:[a-z0-9_~-]+(?:=[^,]*)?))*)$/i);
  if (!m) return { pattern: line, options: [] };
  return { pattern: m[1], options: m[2].split(',') };
}

const VALID_DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function cleanDomain(value) {
  const host = normalizeHost(String(value).toLowerCase().trim());
  if (!host || !VALID_DOMAIN.test(host)) return '';
  return host;
}

function parseDomainOption(value) {
  const included = [];
  const excluded = [];
  for (const raw of value.split('|')) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;
    const host = cleanDomain(part.replace(/^~/, ''));
    if (!host) continue;
    if (part.startsWith('~')) excluded.push(host);
    else included.push(host);
  }
  return { included: [...new Set(included)].slice(0, 100), excluded: [...new Set(excluded)].slice(0, 100) };
}

function normalizeHost(host) {
  return host.replace(/^\*\./, '').replace(/^\.+/, '').replace(/\/.*$/, '').trim();
}

const parseStats = { unparsed: 0, skippedOption: 0, skippedPattern: 0, added: 0 };
const skippedSamples = [];
function noteSkip(line, reason) {
  if (skippedSamples.length < 25) skippedSamples.push(reason + ' :: ' + line.slice(0, 120));
}

function ruleFromLine(line, category, weight) {
  const original = line;
  line = line.trim();
  if (!line || line.startsWith('!') || line.startsWith('[') || line.startsWith('#')) return null;
  if (line.includes('#@#') || line.includes('##') || line.includes('#?#') || line.includes('#$#') || line.includes('#%#')) return null;

  let isException = false;
  if (line.startsWith('@@')) { isException = true; line = line.slice(2); }

  // uBO's badfilter marks another rule as disabled.
  if (/\$badfilter\b/.test(line)) return null;
  // Option values containing commas break ABP option splitting; skip instead
  // of mistaking the whole line for a regex filter.
  if (/(?:^|[,$])(?:replace|removeheader|header|csp|redirect|urltransform|permissions)=/i.test(line)) {
    parseStats.skippedOption++;
    return null;
  }

  const { pattern: rawPattern, options } = splitOptions(line);
  if (!rawPattern) return null;

  const rule = {
    types: new Set(),
    exTypes: new Set(),
    initiator: [],
    exInitiator: [],
    domainType: null,
    important: false,
    removeParams: [],
    cookieRule: false,
    popupOnly: false,
  };

  let skip = false;
  for (const option of options) {
    const negated = option.startsWith('~');
    const name = (negated ? option.slice(1) : option).toLowerCase();
    const [key, ...rest] = name.split('=');
    const value = rest.join('=');

    if (UNSUPPORTED_OPTIONS.has(key)) {
      if (key === 'removeparam') {
        const params = (negated ? option.slice(1) : option).split('=').slice(1).join('=');
        if (params) rule.removeParams.push(...params.split('|').filter(Boolean));
        else skip = true;
        continue;
      }
      skip = true;
      parseStats.skippedOption++;
      break;
    }
    if (key === 'important' && !negated) { rule.important = true; continue; }
    if (key === 'third-party' || key === '3p') { rule.domainType = negated ? 'firstParty' : 'thirdParty'; continue; }
    if (key === 'first-party' || key === '1p') { rule.domainType = negated ? 'thirdParty' : 'firstParty'; continue; }
    if (key === 'domain' || key === 'from') {
      const { included, excluded } = parseDomainOption(value);
      rule.initiator.push(...included.map(normalizeHost));
      rule.exInitiator.push(...excluded.map(normalizeHost));
      continue;
    }
    if (key === 'cookie' || key === '3p-cookie') { rule.cookieRule = true; continue; }
    if (key === 'popup') { rule.popupOnly = true; continue; }

    const mapped = RESOURCE_TYPES[key];
    if (mapped) {
      if (negated) rule.exTypes.add(mapped);
      else rule.types.add(mapped);
      continue;
    }
    // Unknown option: skipping is safer than over-blocking.
    skip = true;
    parseStats.skippedOption++;
    break;
  }
  if (skip) return null;
  if (rule.popupOnly) { parseStats.skippedOption++; return null; }
  if (skip) { parseStats.skippedOption++; return null; }

  let condition;
  let regex = false;
  if (rawPattern.length > 2 && rawPattern.startsWith('/') && rawPattern.endsWith('/')) {
    const end = rawPattern.length - 1;
    let body = rawPattern.slice(1, end);
    if (/\(\?[=!<]|\\[1-9]/.test(body)) { parseStats.skippedPattern++; noteSkip(original, 'regex-look'); return null; }
    if (body.length < 4 || body.length > 1000) { parseStats.skippedPattern++; noteSkip(original, 'regex-len'); return null; }
    // RE2 (Chrome's regex engine) caps repetition counts at 1000.
    let tooBig = false;
    body.replace(/\{(\d+)(?:,(\d*))?\}/g, (all, min, max) => {
      if (Number(min) > 1000 || (max !== undefined && max !== '' && Number(max) > 1000)) tooBig = true;
      return all;
    });
    if (tooBig) { parseStats.skippedPattern++; noteSkip(original, 'regex-repeat'); return null; }
    // RE2 does not accept the unnecessary escaped slash used by some lists.
    body = body.replace(/\\\//g, '/');
    condition = { regexFilter: body };
    regex = true;
  } else {
    if (BAD_PATTERN.test(rawPattern)) { parseStats.skippedPattern++; noteSkip(original, 'bad'); return null; }
    if (rawPattern.length < 4 || rawPattern.length > 1000) { parseStats.skippedPattern++; noteSkip(original, 'len'); return null; }
    // DNR only supports '|' anchors at the boundaries.
    let pattern = rawPattern;
    // "||*host" is valid ABP but DNR requires || to be followed by a host.
    pattern = pattern.replace(/^\|\|\*\.?/, '||').replace(/^\|\|\*/, '*');
    const inner = pattern.replace(/^\|+/, '').replace(/\|+$/, '');
    if (inner.includes('|')) { parseStats.skippedPattern++; noteSkip(original, 'pipe'); return null; }
    if (/^[*^]+$/.test(pattern)) { parseStats.skippedPattern++; noteSkip(original, 'wild'); return null; }
    condition = { urlFilter: pattern };
  }

  if (rule.types.size) {
    condition.resourceTypes = [...rule.types];
  } else if (rule.exTypes.size) {
    // Cannot express "everything except X" without enumerating the rest.
    const all = Object.values(RESOURCE_TYPES).filter((t) => t !== 'main_frame' && !rule.exTypes.has(t));
    condition.resourceTypes = [...new Set(all)];
  } else {
    // Default ABP element/network rules apply to subresources, never documents.
    condition.resourceTypes = ['sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'];
  }

  if (rule.domainType) condition.domainType = rule.domainType;
  if (rule.initiator.length) condition.initiatorDomains = rule.initiator;
  if (rule.exInitiator.length) condition.excludedInitiatorDomains = rule.exInitiator;

  return {
    condition,
    isException,
    regex,
    important: rule.important,
    removeParams: rule.removeParams,
    cookieRule: rule.cookieRule,
    category,
    weight,
    pattern: rawPattern,
    source: original,
  };
}

/* ------------------------------------------------------------------ */
/* Cosmetic parsing                                                    */
/* ------------------------------------------------------------------ */

const COSMETIC_CATEGORIES = ['ads', 'cookie', 'paywall'];
const cosmetics = { ads: new Map(), cookie: new Map(), paywall: new Map() }; // domain -> Set selector
const genericSelectors = { ads: new Set(), cookie: new Set(), paywall: new Set() };
const scriptlets = new Map(); // domain -> [ [name, args...] ]
const seenScriptlets = new Set();

const SCRIPTLET_ALIASES = {
  'set': 'set-constant',
  'set-constant': 'set-constant',
  'set-local-storage-item': 'set-local-storage-item',
  'set-session-storage-item': 'set-session-storage-item',
  'rc': 'remove-class',
  'remove-class': 'remove-class',
  'ra': 'remove-attr',
  'remove-attr': 'remove-attr',
  'cookie-remover': 'cookie-remover',
  'json-prune': 'json-prune',
  'acis': 'abort-on-property-read',
  'abort-current-inline-script': 'abort-on-property-read',
  'aopr': 'abort-on-property-read',
  'abort-on-property-read': 'abort-on-property-read',
  'aopw': 'abort-on-property-write',
  'abort-on-property-write': 'abort-on-property-write',
  'nowoif': 'no-setTimeout-if',
  'no-setTimeout-if': 'no-setTimeout-if',
  'nosiif': 'no-setInterval-if',
  'no-setInterval-if': 'no-setInterval-if',
  'aeld': 'addEventListener-defuser',
  'addEventListener-defuser': 'addEventListener-defuser',
  'no-fetch-if': 'no-fetch-if',
  'no-xhr-if': 'no-xhr-if',
};

const BAD_SELECTOR = /:has-text\(|:xpath\(|:style\(|:remove\(|:upward\(|:watch-attr\(|:matches-|:min-text-length\(|:others\(|:if\(|:if-not\(|:remove-attr\(|:remove-class\(|:nth-ancestor|:shadow|:-abp-|::|:has\(/;

function addCosmetic(domains, selector, exception, category) {
  selector = selector.trim();
  if (!selector || selector.length > 900) return;
  if (BAD_SELECTOR.test(selector)) return;
  if (/[{};]/.test(selector)) return;
  if (selector.startsWith('+js')) return;
  const domainMap = cosmetics[category] || cosmetics.ads;
  const genericSet = genericSelectors[category] || genericSelectors.ads;
  if (!domains.length) {
    if (!exception && /[.#[]/.test(selector)) genericSet.add(selector);
    return;
  }
  for (const domain of domains) {
    if (!domain || domain.startsWith('~')) continue;
    const key = normalizeHost(domain);
    if (!key || key === '*') continue;
    if (!domainMap.has(key)) domainMap.set(key, new Set());
    const set = domainMap.get(key);
    if (exception) set.delete(selector);
    else set.add(selector);
  }
}

function addScriptlet(domains, body) {
  const open = body.indexOf('(');
  if (open < 0) return;
  const close = body.lastIndexOf(')');
  if (close < open) return;
  const inner = body.slice(open + 1, close);
  const parts = [];
  let current = '';
  let quote = null;
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ',') {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  const name = parts.shift();
  const canonical = SCRIPTLET_ALIASES[name];
  if (!canonical) return;
  const args = parts.filter(Boolean).slice(0, 4);
  const key = canonical + '|' + args.join('|');
  if (seenScriptlets.has(key)) return;
  seenScriptlets.add(key);
  for (const domain of domains) {
    if (!domain || domain.startsWith('~')) continue;
    const host = normalizeHost(domain);
    if (!host || host === '*') continue;
    if (!scriptlets.has(host)) scriptlets.set(host, []);
    scriptlets.get(host).push([canonical, ...args]);
  }
}

function parseCosmeticLine(line, category = 'ads') {
  if (line.startsWith('!') || line.startsWith('[')) return;
  // Operator priority matters: #@# before ##, ##+js before ##.
  const operators = ['#@#', '#@?#', '#?#', '#$#', '#%#', '##+js', '##'];
  let op = null;
  let index = -1;
  for (const candidate of operators) {
    const at = line.indexOf(candidate);
    if (at >= 0 && (index < 0 || at < index || (at === index && candidate.length > op.length))) {
      index = at;
      op = candidate;
    }
  }
  if (!op) return;
  const domainPart = line.slice(0, index);
  const body = line.slice(index + op.length);
  const domains = domainPart ? domainPart.split(',').map((d) => d.trim()) : [];
  if (op === '##+js') { addScriptlet(domains, body); return; }
  const exception = op.startsWith('#@');
  if (op === '#%#' || op === '#$#') return;
  addCosmetic(domains, body, exception, category);
}

/* ------------------------------------------------------------------ */
/* Parse all documents                                                 */
/* ------------------------------------------------------------------ */

const buckets = { ads: [], privacy: [], cookie: [], paywall: [], allow: [] };
const trackerDomains = new Map();
const regexCounts = { ads: 0, privacy: 0, cookie: 0, paywall: 0, allow: 0 };
const knownRemoveParams = new Set([
  'fbclid', 'gclid', 'dclid', 'gclsrc', 'msclkid', 'mc_eid', 'mc_cid', 'igshid',
  'twclid', 'ttclid', 'yclid', 'wickedid', 'oly_enc_id', 'oly_anon_id', '_hsenc',
  '_hsmi', 'mkt_tok', 'vero_id', 'rb_clickid', 's_cid', 'elqTrackId',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'utm_name', 'utm_reader', 'utm_social', 'utm_brand', 'utm_source_platform',
]);

let totalLines = 0;
for (const doc of docs) {
  const lines = doc.text.split(/\r?\n/);
  totalLines += lines.length;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('!') || line.startsWith('[')) continue;
    if (/##|#@#|#\?#|#\$#|#%#/.test(line)) {
      const cosmeticCategory = doc.category === 'cookie' ? 'cookie' : doc.category === 'paywall' ? 'paywall' : 'ads';
      parseCosmeticLine(line, cosmeticCategory);
      continue;
    }

    const weight = doc.category === 'paywall' ? 60 : doc.category === 'allow' ? 90 : doc.category === 'cookie' ? 70 : 80;
    const rule = ruleFromLine(line, doc.category, weight);
    if (!rule) { parseStats.unparsed++; continue; }
    parseStats.added++;

    if (rule.removeParams.length) {
      for (const param of rule.removeParams) {
        const clean = param.replace(/^~/, '').replace(/[^a-zA-Z0-9_*.-]/g, '');
        if (clean && clean.length < 64) knownRemoveParams.add(clean);
      }
      continue;
    }

    const category = rule.isException ? 'allow' : rule.category;
    if (!buckets[category]) continue;

    // Collect known tracker hosts from domain-anchored privacy rules.
    if (category === 'privacy' && !rule.regex) {
      const m = rule.pattern.match(/^\|\|([a-z0-9][a-z0-9.-]*[a-z0-9])\^?(?:$|\/)/i);
      if (m) {
        const host = m[1].toLowerCase();
        if (host.includes('.') && host.length < 80 && !host.includes('*')) {
          const score = (trackerDomains.get(host) || 0) + (rule.domainType === 'thirdParty' ? 2 : 1);
          trackerDomains.set(host, score);
        }
        if (/\$cookie\b/i.test(rawLine)) trackerDomains.set(host, (trackerDomains.get(host) || 0) + 10);
      }
    }

    if (rule.regex) {
      // Regex rules are expensive and limited; only keep short, targeted ones.
      if (regexCounts[category] >= (category === 'allow' ? 150 : 250)) continue;
      regexCounts[category]++;
    }

    rule.weight += Math.min(rule.pattern.length, 60) / 10;
    if (rule.domainType) rule.weight += 2;
    if (rule.condition.initiatorDomains) rule.weight += 12;
    if (rule.condition.excludedInitiatorDomains) rule.weight += 1;
    if (rule.important) rule.weight += 20;

    buckets[category].push(rule);

    if (rule.cookieRule) {
      const m = rule.pattern.match(/^\|\|([a-z0-9][a-z0-9.-]*[a-z0-9])\^?/i);
      if (m) trackerDomains.set(m[1].toLowerCase(), (trackerDomains.get(m[1].toLowerCase()) || 0) + 25);
    }
  }
}

log('parsed', totalLines, 'filter lines', JSON.stringify(parseStats));
log('buckets', Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])));

/* ------------------------------------------------------------------ */
/* Select rules within the 30k static-rule budget                      */
/* ------------------------------------------------------------------ */

function dedupe(ruleList) {
  const byKey = new Map();
  for (const rule of ruleList) {
    const key = JSON.stringify(rule.condition) + (rule.isException ? '|allow' : '|block');
    const prev = byKey.get(key);
    if (!prev || rule.weight > prev.weight) byKey.set(key, rule);
  }
  return [...byKey.values()];
}

const regexBudget = { used: 0 };
function pickRules(list, limit) {
  list = dedupe(list);
  list.sort((a, b) => b.weight - a.weight);
  // Keep regex rules within Chrome's 1000-per-extension budget.
  const out = [];
  for (const rule of list) {
    if (out.length >= limit) break;
    if (rule.regex) {
      if (regexBudget.used >= 800) continue;
      regexBudget.used++;
    }
    out.push(rule);
  }
  return out;
}

const selected = {
  ads: pickRules(buckets.ads, LIMITS.ads),
  privacy: pickRules(buckets.privacy, LIMITS.privacy),
  cookie: pickRules(buckets.cookie, LIMITS.cookie),
  paywall: pickRules(buckets.paywall, LIMITS.paywall),
  allow: pickRules(buckets.allow, LIMITS.allow),
};

// If a category is under quota, give the remaining budget to ads.
let used = Object.values(selected).reduce((n, list) => n + list.length, 0);
if (used < STATIC_BUDGET) {
  const extra = STATIC_BUDGET - used;
  const already = new Set(selected.ads.map((r) => JSON.stringify(r.condition)));
  const rest = dedupe(buckets.ads)
    .filter((r) => !already.has(JSON.stringify(r.condition)))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, extra);
  selected.ads.push(...rest);
}

/* ------------------------------------------------------------------ */
/* Write DNR rulesets                                                  */
/* ------------------------------------------------------------------ */

const PRIORITY = { allow: 1000, important: 500, block: 100, cookie: 90 };

function toDnr(rule, id, category) {
  const action = rule.isException
    ? { type: 'allow' }
    : { type: 'block' };
  const priority = rule.isException ? PRIORITY.allow : rule.important ? PRIORITY.important : PRIORITY.block;
  return {
    id,
    priority,
    action,
    condition: rule.condition,
  };
}

const ruleCounts = {};
for (const category of ['ads', 'privacy', 'cookie', 'paywall', 'allow']) {
  const rules = selected[category].map((rule, i) => toDnr(rule, i + 1, category));
  const file = path.join(OUT_RULES, `rules_${category}.json`);
  fs.writeFileSync(file, JSON.stringify(rules));
  ruleCounts[category] = rules.length;
  log(`rules_${category}.json`, rules.length, 'rules', `${(fs.statSync(file).size / 1024).toFixed(0)} KiB`);
}

/* Cookie / tracker third-party header protection. */
const cookieHosts = [...trackerDomains.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([host]) => host)
  .filter((host) => host.includes('.') && host.length < 90 && !host.endsWith('.') && !/^\d+\.\d+\.\d+\.\d+$/.test(host))
  .slice(0, 1200);

const cookieRules = cookieHosts.map((host, i) => ({
  id: i + 1,
  priority: PRIORITY.cookie,
  action: {
    type: 'modifyHeaders',
    requestHeaders: [
      { header: 'cookie', operation: 'remove' },
      { header: 'referer', operation: 'remove' },
    ],
    responseHeaders: [
      { header: 'set-cookie', operation: 'remove' },
    ],
  },
  condition: {
    requestDomains: [host],
    domainType: 'thirdParty',
    resourceTypes: ['sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'],
  },
}));
fs.writeFileSync(path.join(OUT_RULES, 'rules_cookies3p.json'), JSON.stringify(cookieRules));
log('rules_cookies3p.json', cookieRules.length, 'rules');

/* URL tracking parameter cleaner. */
const safeParams = [...knownRemoveParams].filter((p) => /^[a-zA-Z0-9_*.-]+$/.test(p)).slice(0, 400);
const paramRules = [{
  id: 1,
  priority: 200,
  action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: safeParams } } } },
  condition: { urlFilter: '*', resourceTypes: ['main_frame', 'sub_frame'] },
}];
fs.writeFileSync(path.join(OUT_RULES, 'rules_params.json'), JSON.stringify(paramRules));
log('rules_params.json', `${safeParams.length} params`);

/* Spotify audio ads. Brave/uBO do not cancel the ad request: they redirect the
 * ad media to a silent one-second clip. The player receives a valid media
 * response, so it moves on to the next track instead of playing the ad. Music
 * streams are a different host/path and are left alone. This is the only way
 * an extension can skip Spotify audio ads, and it is also how Brave does it. */
const spotifyRules = [{
  id: 1,
  priority: PRIORITY.important,
  action: { type: 'redirect', redirect: { extensionPath: '/assets/noop-1s.mp4' } },
  condition: {
    urlFilter: '||scdn.co/mp3/',
    resourceTypes: ['media'],
    initiatorDomains: ['open.spotify.com'],
  },
}];
fs.writeFileSync(path.join(OUT_RULES, 'rules_spotify.json'), JSON.stringify(spotifyRules));
ruleCounts.spotify = spotifyRules.length;
log('rules_spotify.json', spotifyRules.length, 'rule');

/* HTTPS upgrade (Brave's HTTPS by Default, minus local dev hosts). */
const httpsRules = [{
  id: 1,
  priority: 1,
  action: { type: 'upgradeScheme' },
  condition: {
    urlFilter: 'http://*',
    resourceTypes: ['main_frame', 'sub_frame'],
    excludedRequestDomains: ['localhost', 'localhost.localdomain', '127.0.0.1', '0.0.0.0'],
  },
}];
fs.writeFileSync(path.join(OUT_RULES, 'rules_https.json'), JSON.stringify(httpsRules));

/* Per-site "shields down" rules are managed dynamically by the service worker. */
fs.writeFileSync(path.join(OUT_RULES, 'manifest-rules.json'), JSON.stringify({
  generated_at: new Date().toISOString(),
  totals: ruleCounts,
  static_rules: Object.values(ruleCounts).reduce((a, b) => a + b, 0),
  cookie_hosts: cookieHosts.length,
  remove_params: safeParams.length,
}));

/* ------------------------------------------------------------------ */
/* Cosmetic + scriptlet data                                           */
/* ------------------------------------------------------------------ */

// Generic selectors are emitted as a static CSS file, which Chrome injects
// before any page paint on every site.
const COSMETIC_LIMITS = { ads: 8000, cookie: 4000, paywall: 1200 };
const COSMETIC_FILES = {
  ads: { generic: 'cosmetic-generic.css', data: 'cosmetic-domains.json' },
  cookie: { generic: 'cosmetic-cookies.css', data: 'cosmetic-cookies.json' },
  paywall: { generic: 'cosmetic-paywall.css', data: 'cosmetic-paywall.json' },
};

for (const category of COSMETIC_CATEGORIES) {
  const generic = [...genericSelectors[category]]
    .filter((sel) => sel.length <= 400)
    .sort((a, b) => a.length - b.length)
    .slice(0, COSMETIC_LIMITS[category]);

  const genericCss = generic.map((sel) => `${sel}{display:none!important}`).join('\n');
  fs.writeFileSync(path.join(ROOT, 'content', COSMETIC_FILES[category].generic), genericCss);
  log(COSMETIC_FILES[category].generic, generic.length, 'selectors', `${(genericCss.length / 1024).toFixed(0)} KiB`);

  const domainData = {};
  for (const [domain, selectors] of cosmetics[category]) {
    const list = [...selectors].filter((s) => s.length <= 500).slice(0, 120);
    if (list.length) domainData[domain] = list;
  }
  const json = JSON.stringify(domainData);
  fs.writeFileSync(path.join(OUT_DATA, COSMETIC_FILES[category].data), json);
  log(COSMETIC_FILES[category].data, Object.keys(domainData).length, 'domains', `${(json.length / 1024 / 1024).toFixed(2)} MiB`);
}

const scriptletData = {};
for (const [domain, entries] of scriptlets) {
  if (!entries.length) continue;
  scriptletData[domain] = entries.slice(0, 40);
}
const scriptletJson = JSON.stringify(scriptletData);
fs.writeFileSync(path.join(OUT_DATA, 'scriptlets.json'), scriptletJson);
fs.writeFileSync(path.join(ROOT, 'content', 'scriptlets-data.js'),
  `/* generated by tools/build.mjs */\nself.__AEGIS_SCRIPTLETS__ = ${scriptletJson};\n`);
log('scriptlets.json', Object.keys(scriptletData).length, 'domains', `${(scriptletJson.length / 1024).toFixed(0)} KiB`);

/* ------------------------------------------------------------------ */
/* Paywall userscripts                                                 */
/* ------------------------------------------------------------------ */

const PAYWALL_DIR = path.join(ROOT, 'paywall');
const USERSCRIPT_DIR = path.join(PAYWALL_DIR, 'userscripts');
fs.mkdirSync(USERSCRIPT_DIR, { recursive: true });

if (fs.existsSync(PAYWALL_SRC)) {
  const files = fs.readdirSync(PAYWALL_SRC).filter((f) => f.endsWith('.user.js'));
  const manifest = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(PAYWALL_SRC, file), 'utf8');
    fs.copyFileSync(path.join(PAYWALL_SRC, file), path.join(USERSCRIPT_DIR, file));
    const matches = [];
    const excludes = [];
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\/\/\s*@match\s+(.+)$/);
      if (match) matches.push(match[1].trim());
      const exclude = line.match(/^\/\/\s*@exclude\s+(.+)$/);
      if (exclude) excludes.push(exclude[1].trim());
    }
    manifest.push({ file, matches: [...new Set(matches)], excludes: [...new Set(excludes)] });
  }
  const func = path.join(PAYWALL_SRC, 'bpc_func.js');
  if (fs.existsSync(func)) fs.copyFileSync(func, path.join(USERSCRIPT_DIR, 'bpc_func.js'));
  fs.writeFileSync(path.join(PAYWALL_DIR, 'matches.json'), JSON.stringify(manifest, null, 2));
  log('paywall userscripts', files.length, 'files');
} else {
  log('warning: paywall userscripts not found at', PAYWALL_SRC);
}

log('done. total static rules:', Object.values(ruleCounts).reduce((a, b) => a + b, 0));
