/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/settings.js';

const FEATURES = [
  { key: 'ads', title: 'Bloqueo de anuncios', sub: 'Reglas de red y filtros cosméticos' },
  { key: 'trackers', title: 'Rastreadores', sub: 'EasyPrivacy y cookies de terceros' },
  { key: 'cookies', title: 'Avisos de cookies', sub: 'Banners, muros de consentimiento y molestias' },
  { key: 'paywall', title: 'Paywalls', sub: 'Bypass en medios compatibles' },
  { key: 'fingerprint', title: 'Huella digital', sub: 'Ruido en canvas, audio y WebGL' },
  { key: 'https', title: 'HTTPS automático', sub: 'Actualiza las conexiones http:// a https://' },
  { key: 'cleanurl', title: 'Limpiar URLs', sub: 'Elimina parámetros de seguimiento al navegar' },
];

const $ = (id) => document.getElementById(id);
let settings = normalizeSettings(DEFAULT_SETTINGS);

function buildToggles() {
  $('global-toggles').innerHTML = FEATURES.map((feature) => `
    <div class="toggle-row">
      <span class="toggle-copy">
        <span class="toggle-title">${feature.title}</span>
        <span class="toggle-sub">${feature.sub}</span>
      </span>
      <label class="switch">
        <input type="checkbox" data-global="${feature.key}" aria-label="${feature.title}">
        <span class="track"></span>
      </label>
    </div>
  `).join('');
}

function fillForm() {
  for (const input of document.querySelectorAll('input[data-global]')) {
    input.checked = settings.global[input.dataset.global] !== false;
  }
  $('allowlist').value = settings.allowlist.join('\n');
  $('customFilters').value = settings.customFilters || '';
}

function showStatus(text, error = false) {
  const node = $('status');
  node.textContent = text;
  node.classList.toggle('error', error);
  node.classList.add('visible');
  clearTimeout(showStatus.timer);
  showStatus.timer = setTimeout(() => node.classList.remove('visible'), 2600);
}

async function load() {
  buildToggles();
  try {
    const res = await chrome.runtime.sendMessage({ type: 'getSettings' });
    if (res && res.ok) settings = normalizeSettings(res.settings);
  } catch { /* use defaults */ }
  fillForm();
  refreshInfo();
}

async function refreshInfo() {
  try {
    const res = await fetch(chrome.runtime.getURL('rules/manifest-rules.json'));
    const info = await res.json();
    const total = Number(info.static_rules || 0);
    $('rules-info').textContent = `${total.toLocaleString('es')} reglas de red · ${Number(info.cookie_hosts || 0).toLocaleString('es')} dominios de rastreo · ${Number(info.remove_params || 0)} parámetros de URL.`;
  } catch {
    $('rules-info').textContent = 'No se pudieron leer las estadísticas del motor.';
  }

  try {
    const res = await fetch(chrome.runtime.getURL('paywall/matches.json'));
    const files = await res.json();
    const domains = new Set();
    for (const entry of files) {
      for (const match of entry.matches || []) {
        const host = String(match).replace(/^\*:\/\//, '').replace(/^(\*\.)?/, '').replace(/\/.*$/, '');
        if (host && host !== '*') domains.add(host);
      }
    }
    $('paywall-info').textContent = `${files.length} scripts · ${domains.size.toLocaleString('es')} sitios de noticias compatibles.`;
  } catch {
    $('paywall-info').textContent = 'Sin userscripts de paywall instalados.';
  }

  try {
    const res = await chrome.runtime.sendMessage({ type: 'getRulesInfo' });
    if (!res || !res.ok || !res.enabled || !res.enabled.length) {
      $('engine').classList.add('warn');
      $('engine-text').textContent = 'Motor de filtros inactivo';
    }
  } catch { /* noop */ }
}

async function save() {
  const global = {};
  for (const feature of FEATURES) {
    const input = document.querySelector(`input[data-global="${feature.key}"]`);
    global[feature.key] = input ? input.checked : true;
  }
  const allowlist = $('allowlist').value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const customFilters = $('customFilters').value;
  const payload = normalizeSettings({ ...settings, global, allowlist, customFilters });
  try {
    const res = await chrome.runtime.sendMessage({ type: 'saveSettings', settings: payload });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Error al guardar');
    settings = normalizeSettings(res.settings);
    showStatus('Cambios guardados');
  } catch (err) {
    showStatus(String(err.message || err), true);
  }
}

async function reset() {
  if (!confirm('¿Restablecer todas las opciones de Aegis?')) return;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'resetSettings' });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Error al restablecer');
    settings = normalizeSettings(res.settings);
    fillForm();
    showStatus('Ajustes restablecidos');
  } catch (err) {
    showStatus(String(err.message || err), true);
  }
}

$('save').addEventListener('click', save);
$('reset').addEventListener('click', reset);

load();
