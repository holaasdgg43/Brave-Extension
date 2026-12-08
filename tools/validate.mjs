#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/* Sanity checks for the generated extension. Chrome rejects a whole static
 * ruleset when a single rule is malformed, so validate before loading. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
let warnings = 0;

const fail = (msg) => { errors++; console.error('ERROR:', msg); };
const warn = (msg) => { warnings++; console.warn('WARN :', msg); };

const manifestPath = path.join(ROOT, 'manifest.json');
let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch (err) {
  fail(`manifest.json no es JSON válido: ${err.message}`);
  process.exit(1);
}

const referenced = new Set();
const addRef = (p) => { if (p) referenced.add(p); };
addRef(manifest.background && manifest.background.service_worker);
for (const icon of Object.values(manifest.icons || {})) addRef(icon);
for (const icon of Object.values((manifest.action && manifest.action.default_icon) || {})) addRef(icon);
addRef(manifest.action && manifest.action.default_popup);
addRef(manifest.options_ui && manifest.options_ui.page);
for (const cs of manifest.content_scripts || []) {
  for (const js of cs.js || []) addRef(js);
  for (const css of cs.css || []) addRef(css);
}
for (const res of manifest.web_accessible_resources || []) {
  for (const entry of res.resources || []) {
    if (!entry.includes('*')) addRef(entry);
  }
}

for (const ref of referenced) {
  if (!fs.existsSync(path.join(ROOT, ref))) fail(`archivo referenciado inexistente: ${ref}`);
}

// All static rulesets referenced by the manifest.
const RESOURCE_TYPES = new Set([
  'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object',
  'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport',
  'webbundle', 'other',
]);
const CONDITION_KEYS = new Set([
  'urlFilter', 'regexFilter', 'isUrlFilterCaseSensitive', 'initiatorDomains',
  'excludedInitiatorDomains', 'requestDomains', 'excludedRequestDomains',
  'resourceTypes', 'excludedResourceTypes', 'domainType', 'tabIds', 'excludedTabIds',
]);
const DOMAIN_RE = /^(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?)(?:\.(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?))*$/i;
const ACTION_TYPES = new Set(['block', 'redirect', 'allow', 'upgradeScheme', 'modifyHeaders', 'allowAllRequests']);

let totalRules = 0;
let totalRegex = 0;
const enabledRuleIds = new Set();

for (const resource of (manifest.declarative_net_request && manifest.declarative_net_request.rule_resources) || []) {
  const file = path.join(ROOT, resource.path);
  if (!fs.existsSync(file)) { fail(`ruleset inexistente: ${resource.path}`); continue; }
  let rules;
  try {
    rules = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    fail(`${resource.path}: JSON inválido: ${err.message}`);
    continue;
  }
  if (!Array.isArray(rules)) { fail(`${resource.path}: no es un array`); continue; }
  enabledRuleIds.add(resource.id);
  const ids = new Set();
  let regexes = 0;
  for (const rule of rules) {
    const where = `${resource.path}#${rule && rule.id}`;
    if (!rule || typeof rule !== 'object') { fail(`${where}: regla inválida`); continue; }
    if (!Number.isInteger(rule.id) || rule.id < 1) fail(`${where}: id inválido`);
    if (ids.has(rule.id)) fail(`${where}: id duplicado`);
    ids.add(rule.id);
    if (!Number.isInteger(rule.priority) || rule.priority < 1) fail(`${where}: prioridad inválida`);
    if (!rule.action || !ACTION_TYPES.has(rule.action.type)) fail(`${where}: acción inválida ${rule.action && rule.action.type}`);
    if (!rule.condition || typeof rule.condition !== 'object') { fail(`${where}: sin condición`); continue; }
    for (const key of Object.keys(rule.condition)) {
      if (!CONDITION_KEYS.has(key)) fail(`${where}: clave de condición desconocida ${key}`);
    }
    const { urlFilter, regexFilter } = rule.condition;
    if (urlFilter !== undefined) {
      if (typeof urlFilter !== 'string' || !urlFilter.length) fail(`${where}: urlFilter vacío`);
      else {
        if (urlFilter.length > 2000) fail(`${where}: urlFilter demasiado largo (${urlFilter.length})`);
        if (/[^\x20-\x7e]/.test(urlFilter)) fail(`${where}: urlFilter no ASCII`);
        if (/\s/.test(urlFilter)) fail(`${where}: urlFilter con espacios`);
        if (/^\|\|\*/.test(urlFilter)) fail(`${where}: urlFilter usa ||* (inválido en DNR)`);
      }
    }
    if (regexFilter !== undefined) {
      regexes++;
      totalRegex++;
      if (typeof regexFilter !== 'string' || !regexFilter.length) fail(`${where}: regexFilter vacío`);
      else {
        if (regexFilter.length > 1000) fail(`${where}: regexFilter demasiado largo`);
        if (/[^\x20-\x7e]/.test(regexFilter)) fail(`${where}: regexFilter no ASCII`);
        try { new RegExp(regexFilter); } catch (err) { fail(`${where}: regexFilter inválido: ${err.message}`); }
        if (/\(\?[=!<]|\\[1-9]/.test(regexFilter)) fail(`${where}: regexFilter usa construcciones no soportadas`);
        regexFilter.replace(/\{(\d+)(?:,(\d*))?\}/g, (all, min, max) => {
          if (Number(min) > 1000 || (max !== undefined && max !== '' && Number(max) > 1000)) {
            fail(`${where}: regexFilter supera el límite de repetición de RE2`);
          }
          return all;
        });
        if (/\\\//.test(regexFilter)) fail(`${where}: regexFilter contiene \\/ no soportado por RE2`);
      }
    }
    const hasDomainCondition = Boolean(
      (rule.condition.requestDomains && rule.condition.requestDomains.length) ||
      (rule.condition.excludedRequestDomains && rule.condition.excludedRequestDomains.length) ||
      (rule.condition.initiatorDomains && rule.condition.initiatorDomains.length) ||
      (rule.condition.excludedInitiatorDomains && rule.condition.excludedInitiatorDomains.length)
    );
    if (!urlFilter && !regexFilter && !hasDomainCondition) fail(`${where}: condición sin patrón ni dominios`);
    const types = rule.condition.resourceTypes;
    if (types !== undefined) {
      if (!Array.isArray(types) || !types.length) fail(`${where}: resourceTypes vacío`);
      else for (const t of types) if (!RESOURCE_TYPES.has(t)) fail(`${where}: resourceType inválido ${t}`);
    }
    const domains = [
      ...(rule.condition.initiatorDomains || []),
      ...(rule.condition.excludedInitiatorDomains || []),
      ...(rule.condition.requestDomains || []),
      ...(rule.condition.excludedRequestDomains || []),
    ];
    for (const domain of domains) {
      if (typeof domain !== 'string' || !DOMAIN_RE.test(domain)) fail(`${where}: dominio inválido "${domain}"`);
      if (domain.includes('*')) fail(`${where}: dominio con wildcard "${domain}"`);
    }
    if (rule.condition.domainType && !['firstParty', 'thirdParty'].includes(rule.condition.domainType)) {
      fail(`${where}: domainType inválido`);
    }
    if (rule.action.type === 'redirect') {
      const redirect = rule.action.redirect || {};
      const transform = redirect.transform;
      if (redirect.extensionPath) {
        const rel = redirect.extensionPath.replace(/^\//, '');
        if (!fs.existsSync(path.join(ROOT, rel))) fail(`${where}: extensionPath inexistente: ${rel}`);
        const declared = (manifest.web_accessible_resources || []).flatMap((res) => res.resources || []);
        if (!declared.includes(rel)) fail(`${where}: extensionPath no declarado en web_accessible_resources: ${rel}`);
      } else if (!transform) fail(`${where}: redirect sin transform ni extensionPath`);
      else {
        const params = transform.queryTransform && transform.queryTransform.removeParams;
        if (!Array.isArray(params) || !params.length) fail(`${where}: queryTransform sin removeParams`);
        else for (const p of params) if (typeof p !== 'string' || !p) fail(`${where}: removeParam inválido`);
      }
    }
    if (rule.action.type === 'modifyHeaders') {
      const headers = [...(rule.action.requestHeaders || []), ...(rule.action.responseHeaders || [])];
      if (!headers.length) fail(`${where}: modifyHeaders sin cabeceras`);
      for (const h of headers) {
        if (!h || typeof h.header !== 'string' || !h.header) fail(`${where}: cabecera inválida`);
        if (!['append', 'set', 'remove'].includes(h.operation)) fail(`${where}: operación de cabecera inválida`);
      }
    }
    totalRules++;
  }
  if (regexes > 1000) fail(`${resource.path}: ${regexes} reglas regex (máximo 1000 por extensión)`);
  console.log(`${resource.id.padEnd(11)} ${String(rules.length).padStart(6)} reglas  ${(fs.statSync(file).size / 1024).toFixed(0).padStart(5)} KiB`);
}

if (totalRules > 30000) fail(`demasiadas reglas estáticas: ${totalRules} (máximo 30.000)`);
if (totalRegex > 1000) fail(`demasiadas reglas regex: ${totalRegex} (máximo 1000)`);

// Content script + module syntax smoke checks.
const jsFiles = new Set();
for (const cs of manifest.content_scripts || []) for (const js of cs.js || []) jsFiles.add(js);
addRef(manifest.background && manifest.background.service_worker);
const walk = (dir) => {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name).replaceAll('\\', '/');
    if (entry.isDirectory()) walk(rel);
    else if (entry.name.endsWith('.js') && !rel.startsWith('paywall/userscripts/')) jsFiles.add(rel);
  }
};
walk('background'); walk('content'); walk('popup'); walk('options'); walk('shared');

for (const file of jsFiles) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  try {
    // Parse as a script or module without executing. vm.Script accepts import
    // only in modules, so prepend nothing and fall back to a loose check.
    new Function(src.replace(/^\s*import[\s\S]*?;\s*$/gm, '').replace(/^\s*export\s+/gm, ''));
  } catch (err) {
    fail(`${file}: ${err.message}`);
  }
}

console.log(`\nTotal: ${totalRules} reglas estáticas, ${totalRegex} regex, ${referenced.size} recursos referenciados.`);
console.log(`Regex por ruleset OK. Errores: ${errors}, avisos: ${warnings}.`);
if (errors) process.exit(1);
