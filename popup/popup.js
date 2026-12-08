/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
const FEATURES = [
  {
    key: 'ads',
    title: 'Anuncios y rastreadores',
    sub: 'EasyList, EasyPrivacy y listas de Brave',
    icon: '<path d="M4 4h16v16H4z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 9h16M9 20V9" fill="none" stroke="currentColor" stroke-width="1.7"/>',
  },
  {
    key: 'cookies',
    title: 'Banners de cookies',
    sub: 'Avisos y muros de consentimiento',
    icon: '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="9" cy="9.6" r="1.1" fill="currentColor"/><circle cx="14.6" cy="8.8" r="1" fill="currentColor"/><circle cx="15.2" cy="14.4" r="1.2" fill="currentColor"/><circle cx="9.6" cy="15.2" r="1" fill="currentColor"/>',
  },
  {
    key: 'paywall',
    title: 'Paywalls',
    sub: 'Acceso a medios compatibles',
    icon: '<path d="M7 10V7.5a5 5 0 0 1 10 0V10" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="5" y="10" width="14" height="10" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 14v2.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  },
  {
    key: 'fingerprint',
    title: 'Huella digital',
    sub: 'Canvas, audio y WebGL',
    icon: '<path d="M12 4a8 8 0 0 1 8 8v1M4 12a8 8 0 0 1 12.6-6.5M8 20a9 9 0 0 0 2-5.6V12a2 2 0 1 1 4 0v3.2M15.5 20a10 10 0 0 0 1.1-6.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  },
];

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function formatSeconds(seconds) {
  if (!seconds) return '0 s';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  return `${Math.round(seconds / 60)} min`;
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function buildRows() {
  const container = $('rows');
  container.innerHTML = FEATURES.map((feature) => `
    <div class="row" data-feature="${feature.key}">
      <span class="row-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">${feature.icon}</svg>
      </span>
      <span class="row-copy">
        <span class="row-title">${escapeHtml(feature.title)}</span>
        <span class="row-sub">${escapeHtml(feature.sub)}</span>
      </span>
      <label class="switch" title="${escapeHtml(feature.title)}">
        <input type="checkbox" data-feature="${feature.key}" aria-label="${escapeHtml(feature.title)}">
        <span class="track"></span>
      </label>
    </div>
  `).join('');

  for (const input of container.querySelectorAll('input[data-feature]')) {
    input.addEventListener('change', () => toggleFeature(input.dataset.feature, input.checked));
  }
}

let current = null;

function renderStats(stats) {
  $('blocked').textContent = stats.total ? String(stats.total) : '0';
  $('trackers').textContent = stats.trackers ? String(stats.trackers) : '0';
  $('time').textContent = formatSeconds(stats.timeSaved);
  $('data').textContent = formatBytes(stats.bandwidthSaved);
}

function render(state, key, url, stats) {
  current = { state, key, url };
  const supported = /^https?:/i.test(url || '');
  const host = (() => {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
  })();

  $('site').textContent = supported ? host : 'Página del navegador';
  $('site').title = host || '';

  const master = $('master');
  const status = $('status');
  const note = $('note');

  if (!supported) {
    master.classList.add('off');
    master.setAttribute('aria-pressed', 'false');
    master.disabled = true;
    status.textContent = 'No disponible en esta página';
    status.classList.add('off');
    note.hidden = false;
    note.textContent = 'Abre un sitio web normal para configurar sus protecciones.';
    for (const row of document.querySelectorAll('.row')) row.classList.add('disabled');
    for (const input of document.querySelectorAll('.row input')) input.disabled = true;
    renderStats({ total: 0, trackers: 0, timeSaved: 0, bandwidthSaved: 0 });
    return;
  }

  master.disabled = false;
  master.classList.toggle('off', !state.enabled);
  master.setAttribute('aria-pressed', state.enabled ? 'true' : 'false');
  status.textContent = state.enabled ? 'Protecciones activas' : 'Protecciones desactivadas';
  status.classList.toggle('off', !state.enabled);

  if (state.allowlisted) {
    note.hidden = false;
    note.textContent = 'Este sitio está en tu lista de excepciones. Actívalo para quitar la excepción.';
  } else {
    note.hidden = true;
    note.textContent = '';
  }

  for (const row of document.querySelectorAll('.row')) {
    const feature = row.dataset.feature;
    const enabled = !!state[feature];
    row.classList.toggle('disabled', !enabled);
    const input = row.querySelector('input');
    input.checked = enabled;
    input.disabled = !state.enabled;
  }

  renderStats(stats || { total: 0, trackers: 0, timeSaved: 0, bandwidthSaved: 0 });
}

async function load() {
  buildRows();
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    const res = await chrome.runtime.sendMessage({
      type: 'getPopupState',
      tabId: tab ? tab.id : -1,
      url: tab ? tab.url : '',
    });
    if (!res || !res.ok) throw new Error('sin respuesta');
    render(res.state, res.key, res.url, res.stats);
  } catch (err) {
    $('site').textContent = 'No se pudo cargar';
    $('status').textContent = String(err.message || err);
    $('status').classList.add('off');
  }
}

async function toggleFeature(feature, value) {
  if (!current) return;
  const res = await chrome.runtime.sendMessage({
    type: 'setSiteFeature',
    key: current.key,
    feature,
    value,
  });
  if (res && res.ok) {
    current.state = res.state;
    render(current.state, current.key, current.url, { total: 0, trackers: 0, timeSaved: 0, bandwidthSaved: 0 });
    await refreshStats();
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (tab && /^https?:/i.test(tab.url || '')) chrome.tabs.reload(tab.id);
  }
}

async function toggleMaster() {
  if (!current) return;
  const next = !current.state.enabled;
  const res = await chrome.runtime.sendMessage({
    type: 'setSiteEnabled',
    key: current.key,
    value: next,
  });
  if (res && res.ok) {
    current.state = res.state;
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    render(current.state, current.key, tab ? tab.url : '', { total: 0, trackers: 0, timeSaved: 0, bandwidthSaved: 0 });
    await refreshStats();
    if (tab && /^https?:/i.test(tab.url || '')) chrome.tabs.reload(tab.id);
  }
}

async function refreshStats() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (!tab) return;
    const res = await chrome.runtime.sendMessage({ type: 'getPopupState', tabId: tab.id, url: tab.url });
    if (res && res.ok) {
      current.state = res.state;
      renderStats(res.stats);
    }
  } catch { /* noop */ }
}

$('master').addEventListener('click', toggleMaster);
$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('advanced').addEventListener('click', () => chrome.runtime.openOptionsPage());

load();
setInterval(refreshStats, 2000);
