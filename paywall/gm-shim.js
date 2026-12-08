/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/* Minimal GM.xmlHttpRequest shim for the paywall userscripts. */
(() => {
  if (window.GM && typeof window.GM.xmlHttpRequest === 'function') return;

  let sequence = 0;
  let bridgeReady = false;
  const pending = new Map();
  const queue = [];

  function post(request) {
    window.postMessage({ __aegisGm: request }, '*');
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (data && data.__aegisGmReady) {
      bridgeReady = true;
      while (queue.length) post(queue.shift());
      return;
    }
    if (!data || !data.__aegisGmResult) return;
    const { id, response } = data.__aegisGmResult;
    const details = pending.get(id);
    if (!details) return;
    pending.delete(id);
    if (response && response.ok) {
      try {
        if (typeof details.onload === 'function') details.onload(response);
      } catch (err) {
        if (typeof details.onerror === 'function') details.onerror({ error: String(err) });
      }
    } else {
      if (typeof details.onerror === 'function') details.onerror(response || { error: 'error' });
    }
  });

  // The isolated bridge may start before or after this MAIN-world script, so
  // ask it to announce itself until it answers.
  const ping = setInterval(() => {
    if (bridgeReady) { clearInterval(ping); return; }
    window.postMessage({ __aegisGmPing: true }, '*');
  }, 40);
  window.postMessage({ __aegisGmPing: true }, '*');

  function xmlHttpRequest(details) {
    const id = 'aegis-' + (++sequence);
    pending.set(id, details || {});
    const request = {
      id,
      details: {
        method: (details && details.method) || 'GET',
        url: details && details.url,
        headers: (details && details.headers) || {},
        data: details && details.data,
      },
    };
    if (bridgeReady) post(request);
    else queue.push(request);
    return {
      abort() { pending.delete(id); },
    };
  }

  window.GM = Object.assign(window.GM || {}, { xmlHttpRequest });
  window.GM_xmlhttpRequest = xmlHttpRequest;
})();
