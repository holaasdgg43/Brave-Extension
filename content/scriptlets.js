/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/* Aegis scriptlet engine (MAIN world).
 * Runs the uBO-compatible scriptlets referenced by the paywall and cookie
 * filter lists. Only the scriptlets present in the generated database run. */
(() => {
  const database = self.__AEGIS_SCRIPTLETS__;
  if (!database || typeof database !== 'object') return;

  const hostname = location.hostname.toLowerCase();
  const parts = hostname.split('.').filter(Boolean);
  const entries = [];
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts.slice(i).join('.');
    if (Array.isArray(database[key])) entries.push(...database[key]);
  }
  if (!entries.length) return;

  const seen = new Set();
  const unique = [];
  for (const entry of entries) {
    const key = JSON.stringify(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(entry);
  }

  const safe = (fn) => {
    try { fn(); } catch (err) { /* scriptlets must never break the page */ }
  };

  function parseValue(value) {
    if (value === undefined || value === null) return undefined;
    const v = String(value).trim();
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (v === 'null') return null;
    if (v === 'undefined') return undefined;
    if (v === 'noopFunc') return () => {};
    if (v === 'trueFunc') return () => true;
    if (v === 'falseFunc') return () => false;
    if (v === 'emptyArr') return [];
    if (v === 'emptyObj') return {};
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v;
  }

  function setPath(pathValue, value) {
    const path = String(pathValue).split('.');
    let owner = window;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i];
      if (!(key in owner)) owner[key] = {};
      owner = owner[key];
      if (!owner || typeof owner !== 'object') return;
    }
    const last = path[path.length - 1];
    try {
      Object.defineProperty(owner, last, {
        configurable: true,
        get: () => value,
        set: () => {},
      });
    } catch {
      try { owner[last] = value; } catch { /* frozen */ }
    }
  }

  function cookieRemover(patterns) {
    const compiled = patterns.map((p) => {
      const escaped = String(p).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      try { return new RegExp('^' + escaped + '$', 'i'); } catch { return null; }
    }).filter(Boolean);
    const clean = () => {
      for (const cookie of document.cookie.split(';')) {
        const name = cookie.split('=')[0].trim();
        if (!name) continue;
        if (compiled.some((re) => re.test(name)) || patterns.includes(name)) {
          for (const path of ['/', location.pathname]) {
            document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${path}`;
          }
        }
      }
    };
    clean();
    setInterval(clean, 4000);
  }

  function jsonPrune(paths) {
    const pruneKeys = new Set();
    for (const chunk of paths) {
      for (const part of String(chunk).split(/[\s|]+/)) {
        const key = part.split('.').pop().replace(/^-/, '');
        if (key) pruneKeys.add(key);
      }
    }
    if (!pruneKeys.size) return;
    const prune = (value, depth = 0) => {
      if (!value || typeof value !== 'object' || depth > 8) return;
      if (Array.isArray(value)) {
        for (const item of value) prune(item, depth + 1);
        return;
      }
      for (const key of Object.keys(value)) {
        if (pruneKeys.has(key)) {
          try { delete value[key]; } catch { /* noop */ }
        } else {
          prune(value[key], depth + 1);
        }
      }
    };
    const patch = (owner, method) => {
      const original = owner && owner[method];
      if (typeof original !== 'function') return;
      owner[method] = function () {
        const result = original.apply(this, arguments);
        try { prune(result); } catch { /* noop */ }
        return result;
      };
    };
    patch(JSON, 'parse');
    if (typeof Response !== 'undefined') patch(Response.prototype, 'json');
  }

  function removeClasses(args) {
    const classes = args.join(' ').split(/\s+/).map((name) => name.replace(/^\./, '')).filter(Boolean);
    if (!classes.length) return;
    let queued = false;
    const apply = () => {
      queued = false;
      for (const node of document.querySelectorAll('[class]')) {
        for (const className of classes) {
          if (node.classList.contains(className)) node.classList.remove(className);
        }
      }
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      setTimeout(apply, 150);
    };
    apply();
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  }

  function removeAttrs(args) {
    const attr = args[0];
    if (!attr) return;
    const selector = args[1] || `[${CSS.escape(attr)}]`;
    const apply = () => {
      try {
        for (const node of document.querySelectorAll(selector)) node.removeAttribute(attr);
      } catch { /* invalid selector */ }
    };
    apply();
    new MutationObserver(apply).observe(document.documentElement, { childList: true, subtree: true });
  }

  function abortOnProperty(read, pathValue) {
    setPath(pathValue, undefined);
    const path = String(pathValue).split('.');
    let owner = window;
    for (let i = 0; i < path.length - 1; i++) {
      owner = owner[path[i]];
      if (!owner || typeof owner !== 'object') return;
    }
    const last = path[path.length - 1];
    try {
      Object.defineProperty(owner, last, {
        configurable: true,
        get() { throw new ReferenceError('Aegis scriptlet'); },
        set() { throw new ReferenceError('Aegis scriptlet'); },
      });
    } catch { /* noop */ }
  }

  function noTimerFactory(name) {
    return (args) => {
      const needle = args[0] || '';
      if (!needle) return;
      const original = window[name];
      if (typeof original !== 'function') return;
      window[name] = function (handler, delay, ...rest) {
        const source = typeof handler === 'function' ? Function.prototype.toString.call(handler) : String(handler);
        if (!needle || source.includes(needle)) return 0;
        return original.call(window, handler, delay, ...rest);
      };
    };
  }

  const handlers = {
    'set-constant': (args) => {
      if (args.length < 2) return;
      setPath(args[0], parseValue(args[1]));
    },
    'set-local-storage-item': (args) => {
      const [key, value] = args;
      if (!key) return;
      try {
        if (String(value).includes('$remove$')) localStorage.removeItem(key);
        else localStorage.setItem(key, String(value));
      } catch { /* storage disabled */ }
    },
    'set-session-storage-item': (args) => {
      const [key, value] = args;
      if (!key) return;
      try {
        if (String(value).includes('$remove$')) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, String(value));
      } catch { /* storage disabled */ }
    },
    'cookie-remover': (args) => cookieRemover(args),
    'json-prune': (args) => jsonPrune(args),
    'remove-class': (args) => removeClasses(args),
    'remove-attr': (args) => removeAttrs(args),
    'abort-on-property-read': (args) => abortOnProperty(true, args[0]),
    'abort-on-property-write': (args) => abortOnProperty(false, args[0]),
    'no-setTimeout-if': noTimerFactory('setTimeout'),
    'no-setInterval-if': noTimerFactory('setInterval'),
    'addEventListener-defuser': (args) => {
      const type = args[0];
      const needle = args[1] || '';
      const original = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (eventType, listener, options) {
        if (eventType === type) {
          const source = typeof listener === 'function' ? Function.prototype.toString.call(listener) : String(listener);
          if (!needle || source.includes(needle)) return undefined;
        }
        return original.call(this, eventType, listener, options);
      };
    },
    'no-fetch-if': (args) => {
      const needle = args[0] || '';
      if (!needle) return;
      const original = window.fetch;
      if (typeof original !== 'function') return;
      window.fetch = function (input, init) {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (needle && url.includes(needle)) {
          return Promise.resolve(new Response('', { status: 200 }));
        }
        return original.apply(this, arguments);
      };
    },
    'no-xhr-if': (args) => {
      const needle = args[0] || '';
      if (!needle) return;
      const original = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        if (needle && String(url).includes(needle)) {
          this.__aegisBlocked = true;
          return undefined;
        }
        return original.call(this, method, url, ...rest);
      };
      const send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (...rest) {
        if (this.__aegisBlocked) {
          setTimeout(() => {
            try { this.dispatchEvent(new Event('load')); } catch { /* noop */ }
          }, 0);
          return undefined;
        }
        return send.apply(this, rest);
      };
    },
  };

  for (const entry of unique) {
    const [name, ...args] = entry;
    const handler = handlers[name];
    if (!handler) continue;
    safe(() => handler(args));
  }
})();
