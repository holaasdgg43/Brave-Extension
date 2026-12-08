/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/* Aegis cosmetic filtering: hides ad containers, cookie banners and paywall
 * overlays using the selector database generated from Brave's filter lists. */
(() => {
  const STYLE_ID = 'aegis-cosmetic-style';

  async function getState() {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'getPopupState', url: location.href });
      if (res && res.ok) return res.state;
    } catch { /* extension reloaded */ }
    return null;
  }

  function ensureRoot(callback) {
    if (document.documentElement) { callback(document.documentElement); return; }
    const observer = new MutationObserver(() => {
      if (document.documentElement) {
        observer.disconnect();
        callback(document.documentElement);
      }
    });
    observer.observe(document, { childList: true, subtree: true });
    setTimeout(() => {
      observer.disconnect();
      if (document.documentElement) callback(document.documentElement);
    }, 1500);
  }

  function inject(css) {
    if (!css || !css.trim()) return;
    ensureRoot((root) => {
      let style = document.getElementById(STYLE_ID);
      if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = css;
        (document.head || root).appendChild(style);
      } else if (!style.isConnected) {
        (document.head || root).appendChild(style);
      }
    });
  }

  const CATEGORIES = [
    { key: 'ads', stateKey: 'ads', css: 'content/cosmetic-generic.css' },
    { key: 'cookie', stateKey: 'cookies', css: 'content/cosmetic-cookies.css' },
    { key: 'paywall', stateKey: 'paywall', css: 'content/cosmetic-paywall.css' },
  ];

  async function run() {
    const state = await getState();
    if (!state) return;

    const chunks = [];
    for (const category of CATEGORIES) {
      if (!state[category.stateKey]) continue;
      try {
        const generic = await fetch(chrome.runtime.getURL(category.css));
        if (generic.ok) chunks.push(await generic.text());
      } catch { /* category without generic list */ }

      try {
        const res = await chrome.runtime.sendMessage({
          type: 'getCosmetic',
          hostname: location.hostname,
          category: category.key,
        });
        const selectors = res && res.ok ? res.selectors || [] : [];
        if (selectors.length) chunks.push(`${selectors.join(',')}{display:none!important}`);
      } catch { /* category without domain list */ }
    }

    inject(chunks.join('\n'));
  }

  run();
})();
