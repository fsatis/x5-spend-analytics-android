/* bridge.js — связка WebView-страниц с нативной оболочкой.
 *
 * 1. Шим window.fetch: запросы к https://x5club.ru/* уходят в нативный OkHttp
 *    через объект X5Fetch (см. JsFetchBridge.kt). Обычный fetch с origin
 *    appassets.androidplatform.net упёрся бы в CORS — мост решает это.
 *    Остальные запросы идут как обычно (в приложении их нет).
 * 2. В обычном браузере (макет, разработка без Android) шим прозрачен.
 */
(function () {
  'use strict';

  var hasFetchBridge = typeof window.X5Fetch !== 'undefined';

  function nativeFetch(input, init) {
    init = init || {};
    var url = typeof input === 'string' ? input : input.url;
    var headers = {};
    var src = init.headers || {};
    Object.keys(src).forEach(function (k) { headers[k] = src[k]; });
    // API X5 чувствителен к заголовкам браузера — передаём UA страницы
    var hasUA = Object.keys(headers).some(function (h) {
      return h.toLowerCase() === 'user-agent';
    });
    if (!hasUA) headers['User-Agent'] = navigator.userAgent;

    var payload = {
      url: url,
      method: init.method || 'GET',
      headers: headers,
      body: typeof init.body === 'string' ? init.body : null,
      // redirect-режим как у настоящего fetch: "manual" -> нативный OkHttp не
      // следует за 3xx и возвращает статус (refreshSession ждёт именно это)
      redirect: init.redirect || 'follow'
    };

    return Promise.resolve().then(function () {
      var raw = window.X5Fetch.request(JSON.stringify(payload));
      var env = JSON.parse(raw);
      if (env.status === 0) {
        // сетевая ошибка — ведём себя как настоящий fetch
        throw new TypeError('Network request failed: ' + (env.error || 'unknown'));
      }
      return new Response(env.body, {
        status: env.status,
        headers: { 'Content-Type': env.contentType || 'text/plain' }
      });
    });
  }

  var origFetch = window.fetch ? window.fetch.bind(window) : null;

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (hasFetchBridge && url.indexOf('https://x5club.ru/') === 0) {
      return nativeFetch(input, init);
    }
    if (origFetch) return origFetch(input, init);
    return Promise.reject(new TypeError('fetch is not available'));
  };

  /* Общие утилиты для страниц приложения */
  window.X5 = {
    native: hasFetchBridge,

    hasSession: function () {
      return typeof window.X5App !== 'undefined' && window.X5App.hasSession();
    },

    /** Статус синка: {status, lastRun, message, monthsDone, monthsTotal} или null в браузере */
    syncState: function () {
      if (typeof window.X5App === 'undefined') return null;
      try { return JSON.parse(window.X5App.getSyncState()); } catch (e) { return null; }
    }
  };
})();
