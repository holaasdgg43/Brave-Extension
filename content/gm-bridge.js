/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/* Bridge between MAIN-world userscripts and the extension service worker. */
(() => {
  const announce = () => window.postMessage({ __aegisGmReady: true }, '*');
  announce();

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (data && data.__aegisGmPing) {
      announce();
      return;
    }
    if (!data || !data.__aegisGm) return;
    const request = data.__aegisGm;
    try {
      chrome.runtime.sendMessage({ type: 'gmXhr', details: request.details }, (response) => {
        window.postMessage({
          __aegisGmResult: { id: request.id, response: response || { ok: false, error: 'sin respuesta' } },
        }, '*');
      });
    } catch (err) {
      window.postMessage({
        __aegisGmResult: { id: request.id, response: { ok: false, error: String(err) } },
      }, '*');
    }
  });
})();
