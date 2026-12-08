/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/* Aegis anti-fingerprinting (MAIN world).
 * Adds per-session farbling to canvas/audio readback and normalizes common
 * hardware fingerprints, mirroring Brave's shielding strategy. */
(() => {
  try {
    if (window.__aegisFpInstalled) return;
    Object.defineProperty(window, '__aegisFpInstalled', { value: true, enumerable: false });

    let seed = 0;
    try {
      seed = Number(sessionStorage.getItem('__aegis_fp_seed')) || 0;
      if (!seed) {
        seed = (Math.random() * 0xffffffff) >>> 0;
        sessionStorage.setItem('__aegis_fp_seed', String(seed));
      }
    } catch {
      seed = (Math.random() * 0xffffffff) >>> 0;
    }

    let state = seed || 1;
    const random = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 0xffffffff;
    };

    const noisy = (value) => {
      if (random() < 0.12) {
        const delta = random() < 0.5 ? -1 : 1;
        return Math.max(0, Math.min(255, value + delta));
      }
      return value;
    };

    const patchImageData = () => {
      const proto = typeof ImageData !== 'undefined' ? ImageData.prototype : null;
      if (!proto || !proto.data) return;
    };

    try {
      const original = CanvasRenderingContext2D.prototype.getImageData;
      CanvasRenderingContext2D.prototype.getImageData = function () {
        const image = original.apply(this, arguments);
        try {
          const data = image.data;
          for (let i = 0; i < data.length; i += 4) {
            if ((i & 4092) === 0 && random() < 0.02) {
              data[i] = noisy(data[i]);
              data[i + 1] = noisy(data[i + 1]);
              data[i + 2] = noisy(data[i + 2]);
            }
          }
        } catch { /* noop */ }
        return image;
      };
    } catch { /* noop */ }

    try {
      if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') {
        const original = OffscreenCanvasRenderingContext2D.prototype.getImageData;
        OffscreenCanvasRenderingContext2D.prototype.getImageData = function () {
          const image = original.apply(this, arguments);
          try {
            const data = image.data;
            for (let i = 0; i < data.length; i += 4) {
              if ((i & 4092) === 0 && random() < 0.02) {
                data[i] = noisy(data[i]);
                data[i + 1] = noisy(data[i + 1]);
                data[i + 2] = noisy(data[i + 2]);
              }
            }
          } catch { /* noop */ }
          return image;
        };
      }
    } catch { /* noop */ }

    const patchAudio = (proto) => {
      if (!proto) return;
      for (const method of ['getFloatFrequencyData', 'getByteFrequencyData', 'getFloatTimeDomainData', 'getByteTimeDomainData']) {
        const original = proto[method];
        if (typeof original !== 'function') continue;
        proto[method] = function (array) {
          original.call(this, array);
          try {
            for (let i = 0; i < array.length; i += 37) {
              if (typeof array[i] === 'number') {
                array[i] += (random() - 0.5) * (method.startsWith('getFloat') ? 1e-7 : 1);
              }
            }
          } catch { /* noop */ }
          return undefined;
        };
      }
    };
    try { patchAudio(AnalyserNode.prototype); } catch { /* noop */ }

    try {
      if (typeof AudioBuffer !== 'undefined') {
        const original = AudioBuffer.prototype.getChannelData;
        AudioBuffer.prototype.getChannelData = function () {
          const data = original.apply(this, arguments);
          try {
            for (let i = 0; i < Math.min(data.length, 4096); i += 131) {
              data[i] += (random() - 0.5) * 1e-7;
            }
          } catch { /* noop */ }
          return data;
        };
      }
    } catch { /* noop */ }

    const patchWebGL = (proto) => {
      if (!proto) return;
      const original = proto.getParameter;
      if (typeof original !== 'function') return;
      proto.getParameter = function (parameter) {
        // UNMASKED_VENDOR_WEBGL / UNMASKED_RENDERER_WEBGL
        if (parameter === 37445) return 'Google Inc.';
        if (parameter === 37446) return 'ANGLE (Intel, Intel(R) UHD Graphics, Direct3D11 vs_5_0 ps_5_0)';
        return original.call(this, parameter);
      };
    };
    try { patchWebGL(WebGLRenderingContext.prototype); } catch { /* noop */ }
    try { patchWebGL(WebGL2RenderingContext.prototype); } catch { /* noop */ }

    const defineGetter = (target, name, value) => {
      try {
        Object.defineProperty(target, name, { get: () => value, configurable: true });
      } catch { /* noop */ }
    };
    defineGetter(Navigator.prototype, 'hardwareConcurrency', 4);
    defineGetter(Navigator.prototype, 'deviceMemory', 4);
    defineGetter(Navigator.prototype, 'webdriver', false);

    patchImageData();
  } catch {
    /* never break the page */
  }
})();
