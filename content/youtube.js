/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/* Aegis YouTube cleanup: removes ad slots and skips video ads as soon as the
 * player exposes the skip control. */
(() => {
  const AD_SELECTORS = [
    '#masthead-ad',
    'ytd-display-ad-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-video-renderer',
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-banner-promo-renderer',
    '.ytp-ad-overlay-container',
    '.ytp-ad-message-container',
    '.ytp-ad-text-overlay',
    '.ytp-ad-image-overlay',
    'ytd-merch-shelf-renderer',
  ];

  function cleanDom() {
    for (const selector of AD_SELECTORS) {
      for (const node of document.querySelectorAll(selector)) {
        node.remove();
      }
    }
    for (const button of document.querySelectorAll('.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern')) {
      try { button.click(); } catch { /* noop */ }
    }
  }

  function skipVideoAd() {
    const player = document.querySelector('.html5-video-player');
    if (!player || !player.classList.contains('ad-showing')) return;
    const video = player.querySelector('video');
    if (!video) return;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      try { video.currentTime = video.duration; } catch { /* noop */ }
    }
    const skip = player.querySelector('.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern');
    if (skip) {
      try { skip.click(); } catch { /* noop */ }
    }
  }

  function tick() {
    cleanDom();
    skipVideoAd();
  }

  tick();
  setInterval(tick, 500);

  document.addEventListener('DOMContentLoaded', tick, { once: true });
  window.addEventListener('yt-navigate-finish', tick);
  window.addEventListener('load', tick, { once: true });
})();
