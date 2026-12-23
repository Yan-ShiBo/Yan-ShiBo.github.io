(function () {
  var PUBLIC_REQUEST_TIMEOUT_MS = 5000;
  var TRACKING_START_DATE = '2026-07-22';

  var STORAGE_KEYS = {
    total: 'ysb-visit-total',
    first: 'ysb-visit-first',
    last: 'ysb-visit-last',
    days: 'ysb-visit-days'
  };

  var MIGRATABLE_LEGACY_STORAGE_KEYS = {
    total: 'ysb_visit_total',
    first: 'ysb_first_visit',
    days: 'ysb_visit_days'
  };

  function getStorage() {
    try {
      return window.localStorage;
    } catch (err) {
      return null;
    }
  }

  function validLegacyTotal(value) {
    if (!/^(?:0|[1-9][0-9]*)$/.test(value)) return false;
    var total = Number(value);
    return Number.isSafeInteger(total) && total < Number.MAX_SAFE_INTEGER;
  }

  function validLegacyTimestamp(value) {
    var date = new Date(value);
    return !isNaN(date.getTime()) && date.toISOString() === value;
  }

  function validLegacyDay(value) {
    if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) {
      return false;
    }
    var date = new Date(value + 'T00:00:00.000Z');
    return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function validLegacyDays(value) {
    try {
      var days = JSON.parse(value);
      if (!Array.isArray(days)) return false;
      var seen = Object.create(null);
      for (var i = 0; i < days.length; i += 1) {
        if (!validLegacyDay(days[i]) || seen[days[i]]) return false;
        seen[days[i]] = true;
      }
      return true;
    } catch (err) {
      return false;
    }
  }

  function migrateLegacyField(storage, canonicalKey, legacyKey, validate) {
    try {
      if (storage.getItem(canonicalKey) !== null) return;
      var value = storage.getItem(legacyKey);
      if (value === null || !validate(value)) return;
      storage.setItem(canonicalKey, value);
    } catch (err) {
      /* isolate unavailable or malformed legacy fields */
    }
  }

  function migrateLegacyStorage(storage) {
    migrateLegacyField(storage, STORAGE_KEYS.total, MIGRATABLE_LEGACY_STORAGE_KEYS.total, validLegacyTotal);
    migrateLegacyField(storage, STORAGE_KEYS.first, MIGRATABLE_LEGACY_STORAGE_KEYS.first, validLegacyTimestamp);
    migrateLegacyField(storage, STORAGE_KEYS.days, MIGRATABLE_LEGACY_STORAGE_KEYS.days, validLegacyDays);
  }

  function locale() {
    return document.documentElement.lang && document.documentElement.lang.toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en';
  }

  var i18n = {
    zh: {
      loading: '正在加载访问统计（统计始于 2026-07-22）…',
      ok: '统计已更新；统计始于 2026-07-22，本月独立设备为估算值。',
      unavailable: '访问统计暂不可用；统计始于 2026-07-22，当前浏览器记录仍可正常显示。',
      trendUnavailable: '趋势图暂不可用。',
      trendEmpty: '暂无近 30 天访问记录。'
    },
    en: {
      loading: 'Loading visit statistics (tracking since July 22, 2026)…',
      ok: 'Statistics updated. Tracking since July 22, 2026; monthly device counts are estimates.',
      unavailable: 'Visit statistics are unavailable. Tracking since July 22, 2026; local records remain available.',
      trendUnavailable: 'Trend chart is unavailable.',
      trendEmpty: 'No visits recorded in the last 30 days.'
    }
  };

  function text(key) {
    return i18n[locale()][key];
  }

  function setStatus(message, state) {
    var el = document.getElementById('stats-status');
    if (!el) return;
    el.textContent = message;
    el.setAttribute('data-state', state);
  }

  function validCounter(value) {
    return typeof value === 'string' && /^[0-9]+$/.test(value);
  }

  function writeCounter(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = validCounter(value) ? value : '--';
  }

  function writeText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value || '--';
  }

  function statsEndpoint() {
    var meta = document.querySelector('meta[name="stats-api-endpoint"]');
    return meta ? (meta.getAttribute('content') || '').trim() : '';
  }

  function isDashboardPage() {
    return Boolean(document.getElementById('stats-status'));
  }

  function validDailyTrend(trend) {
    if (!Array.isArray(trend) || trend.length === 0 || trend.length > 90) return false;
    for (var i = 0; i < trend.length; i += 1) {
      var item = trend[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
      if (!validLegacyDay(item.day) || !validCounter(item.views)) return false;
    }
    return true;
  }

  function validPublicPayload(payload) {
    if (
      !payload ||
      typeof payload !== 'object' ||
      !validCounter(payload.siteViews) ||
      !validCounter(payload.monthUniqueDevices) ||
      !validCounter(payload.pageViews) ||
      typeof payload.period !== 'string' ||
      !/^[0-9]{4}-(?:0[1-9]|1[0-2])$/.test(payload.period) ||
      payload.trackingSince !== TRACKING_START_DATE
    ) {
      return false;
    }
    if (payload.resumeClicks !== undefined && !validCounter(payload.resumeClicks)) {
      return false;
    }
    if (payload.dailyTrend !== undefined && !validDailyTrend(payload.dailyTrend)) {
      return false;
    }
    return true;
  }

  function renderTrendChart(trend) {
    var chartEl = document.getElementById('stats-trend-chart');
    var summaryEl = document.getElementById('stats-trend-summary');
    if (!chartEl && !summaryEl) return;

    if (!validDailyTrend(trend)) {
      if (summaryEl) summaryEl.textContent = '--';
      if (chartEl) {
        chartEl.textContent = text('trendUnavailable');
      }
      return;
    }

    var values = [];
    var total = 0;
    var maxVal = 0;
    var peakDay = trend[0].day;
    for (var i = 0; i < trend.length; i += 1) {
      var v = parseInt(trend[i].views, 10);
      if (!isFinite(v) || v < 0) v = 0;
      values.push(v);
      total += v;
      if (v >= maxVal) {
        maxVal = v;
        peakDay = trend[i].day;
      }
    }

    var peakShort = peakDay.slice(5);
    var summaryText;
    if (locale() === 'zh') {
      summaryText = '近 ' + trend.length + ' 天累计 ' + total + ' 次' +
        (maxVal > 0 ? ' · 单日峰值 ' + maxVal + ' 次（' + peakShort + '）' : '');
    } else {
      summaryText = total + ' views over the last ' + trend.length + ' days' +
        (maxVal > 0 ? ' · Peak: ' + maxVal + ' on ' + peakShort : '');
    }
    if (summaryEl) summaryEl.textContent = summaryText;
    if (!chartEl) return;

    if (total === 0) {
      chartEl.textContent = text('trendEmpty');
      return;
    }

    var width = 640;
    var height = 200;
    var padLeft = 36;
    var padRight = 18;
    var padTop = 16;
    var padBottom = 30;
    var plotW = width - padLeft - padRight;
    var plotH = height - padTop - padBottom;
    var yMax = Math.max(maxVal, 1);
    var stepX = values.length > 1 ? plotW / (values.length - 1) : 0;

    var points = [];
    for (var j = 0; j < values.length; j += 1) {
      var x = padLeft + (values.length > 1 ? j * stepX : plotW / 2);
      var y = padTop + plotH - (values[j] / yMax) * plotH;
      points.push(x.toFixed(1) + ',' + y.toFixed(1));
    }

    var firstX = (values.length > 1 ? padLeft : padLeft + plotW / 2).toFixed(1);
    var lastX = (values.length > 1 ? padLeft + (values.length - 1) * stepX : padLeft + plotW / 2).toFixed(1);
    var baseY = (padTop + plotH).toFixed(1);
    var areaPoints = firstX + ',' + baseY + ' ' + points.join(' ') + ' ' + lastX + ',' + baseY;
    var midIdx = Math.floor((trend.length - 1) * 0.5);
    var labelStart = trend[0].day.slice(5);
    var labelMid = trend[midIdx].day.slice(5);
    var labelEnd = trend[trend.length - 1].day.slice(5);
    var midX = (padLeft + (values.length > 1 ? midIdx * stepX : plotW * 0.5)).toFixed(1);
    var midYVal = Math.round(yMax * 0.5);
    var midGridY = (padTop + plotH * 0.5).toFixed(1);
    var midLabelY = (padTop + plotH * 0.5 + 4).toFixed(1);
    var labelMidY = yMax > 1 ? String(midYVal) : '';

    var dots = '';
    for (var k = 0; k < values.length; k += 1) {
      if (values[k] <= 0 && k !== values.length - 1) continue;
      var dx = (padLeft + (values.length > 1 ? k * stepX : plotW * 0.5)).toFixed(1);
      var dy = (padTop + plotH - (values[k] / yMax) * plotH).toFixed(1);
      dots += '<circle class="stats-trend-dot" cx="' + dx + '" cy="' + dy + '" r="3"><title>' +
        trend[k].day + ': ' + values[k] + '</title></circle>';
    }

    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + summaryText + '">' +
      '<line class="stats-trend-grid" x1="' + padLeft + '" y1="' + padTop + '" x2="' + (width - padRight) + '" y2="' + padTop + '"/>' +
      '<line class="stats-trend-grid" x1="' + padLeft + '" y1="' + midGridY + '" x2="' + (width - padRight) + '" y2="' + midGridY + '"/>' +
      '<line class="stats-trend-grid" x1="' + padLeft + '" y1="' + baseY + '" x2="' + (width - padRight) + '" y2="' + baseY + '"/>' +
      '<text class="stats-trend-axis" x="' + (padLeft - 6) + '" y="' + (padTop + 4) + '" text-anchor="end">' + yMax + '</text>' +
      (labelMidY ? '<text class="stats-trend-axis" x="' + (padLeft - 6) + '" y="' + midLabelY + '" text-anchor="end">' + labelMidY + '</text>' : '') +
      '<text class="stats-trend-axis" x="' + (padLeft - 6) + '" y="' + (padTop + plotH + 4) + '" text-anchor="end">0</text>' +
      '<polygon class="stats-trend-area" points="' + areaPoints + '"/>' +
      '<polyline class="stats-trend-line" points="' + points.join(' ') + '"/>' +
      dots +
      '<text class="stats-trend-axis" x="' + padLeft + '" y="' + (height - 8) + '" text-anchor="start">' + labelStart + '</text>' +
      '<text class="stats-trend-axis" x="' + midX + '" y="' + (height - 8) + '" text-anchor="middle">' + labelMid + '</text>' +
      '<text class="stats-trend-axis" x="' + (width - padRight) + '" y="' + (height - 8) + '" text-anchor="end">' + labelEnd + '</text>' +
      '</svg>';

    if (typeof chartEl.innerHTML === 'string') {
      chartEl.innerHTML = svg;
    } else {
      chartEl.textContent = summaryText;
    }
  }

  function renderUnavailable() {
    writeCounter('site-pv', '--');
    writeCounter('month-unique-devices', '--');
    writeCounter('page-pv', '--');
    writeCounter('resume-clicks', '--');
    renderTrendChart(null);
    setStatus(text('unavailable'), 'warn');
  }

  function loadPublicCounters() {
    var dashboard = isDashboardPage();
    var endpoint = statsEndpoint();
    if (!endpoint) {
      if (dashboard) renderUnavailable();
      return;
    }
    if (typeof fetch !== 'function' || typeof AbortController !== 'function') {
      if (dashboard) renderUnavailable();
      return;
    }

    var controller = new AbortController();
    var timer = window.setTimeout(function () {
      controller.abort();
    }, PUBLIC_REQUEST_TIMEOUT_MS);
    var requestOptions = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: window.location.pathname || '/' }),
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal
    };

    fetch(endpoint, requestOptions)
      .then(function (response) {
        if (!response.ok) throw new Error('stats request failed');
        return response.json();
      })
      .then(function (payload) {
        if (!dashboard) return;
        if (!validPublicPayload(payload)) throw new Error('invalid stats response');
        writeCounter('site-pv', payload.siteViews);
        writeCounter('month-unique-devices', payload.monthUniqueDevices);
        writeCounter('page-pv', payload.pageViews);
        writeCounter('resume-clicks', payload.resumeClicks !== undefined ? payload.resumeClicks : '--');
        renderTrendChart(payload.dailyTrend);
        setStatus(text('ok'), 'ok');
      })
      .catch(function () {
        if (dashboard) renderUnavailable();
      })
      .finally(function () {
        window.clearTimeout(timer);
      });
  }

  function sendResumeClickEvent() {
    var endpoint = statsEndpoint();
    if (!endpoint || typeof fetch !== 'function') return;
    var eventUrl = endpoint.replace(/\/v1\/visit$/, '/v1/event');
    if (eventUrl === endpoint) return;
    try {
      fetch(eventUrl, {
        body: JSON.stringify({ event: 'resume_pdf_click' }),
        cache: 'no-store',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        method: 'POST'
      }).catch(function () {
        /* swallow background event failure */
      });
    } catch (err) {
      /* ignore synchronous dispatch failures */
    }
  }

  function bindResumeClickTracking() {
    if (!document || typeof document.addEventListener !== 'function') return;
    var handlePointer = function (event) {
      if (event.type === 'auxclick' && event.button !== 1) return;
      var node = event.target;
      while (node && node !== document) {
        if (node.tagName && node.tagName.toUpperCase() === 'A') {
          var href = typeof node.getAttribute === 'function' ? node.getAttribute('href') : '';
          if (href && /Shibo-Yan-Resume(?:-EN)?\.pdf(?:$|[?#])/i.test(href)) {
            sendResumeClickEvent();
          }
          return;
        }
        node = node.parentNode;
      }
    };
    document.addEventListener('click', handlePointer);
    document.addEventListener('auxclick', handlePointer);
  }

  function loadJSON(key, defaultValue) {
    var storage = getStorage();
    if (!storage) return defaultValue;
    try {
      var raw = storage.getItem(key);
      if (!raw) return defaultValue;
      return JSON.parse(raw);
    } catch (err) {
      return defaultValue;
    }
  }

  function saveJSON(key, value) {
    var storage = getStorage();
    if (!storage) return;
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch (err) {
      /* ignore */
    }
  }

  function formatDate(value) {
    if (!value) return '--';
    var date = new Date(value);
    if (isNaN(date.getTime())) return '--';
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    var h = String(date.getHours()).padStart(2, '0');
    var mm = String(date.getMinutes()).padStart(2, '0');
    return y + '-' + m + '-' + d + ' ' + h + ':' + mm;
  }

  function todayKey(now) {
    now = now || new Date();
    var y = now.getFullYear();
    var m = String(now.getMonth() + 1).padStart(2, '0');
    var d = String(now.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function normalizeVisitDays(value, today) {
    var source = Array.isArray(value) ? value : [];
    var seen = Object.create(null);
    var normalized = [];

    for (var i = 0; i < source.length; i += 1) {
      var day = source[i];
      if (!validLegacyDay(day) || day === today || seen[day]) continue;
      seen[day] = true;
      normalized.push(day);
    }

    normalized.push(today);
    return normalized.slice(-365);
  }

  function incrementLocalCounter(value) {
    if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]*)$/.test(value)) return '1';

    var digits = value.split('');
    for (var i = digits.length - 1; i >= 0; i -= 1) {
      if (digits[i] !== '9') {
        digits[i] = String.fromCharCode(digits[i].charCodeAt(0) + 1);
        return digits.join('');
      }
      digits[i] = '0';
    }

    return '1' + digits.join('');
  }

  function updateLocalCounters() {
    var storage = getStorage();
    if (!storage) return;

    migrateLegacyStorage(storage);

    try {
      var total = incrementLocalCounter(storage.getItem(STORAGE_KEYS.total));
      storage.setItem(STORAGE_KEYS.total, String(total));

      var now = new Date();
      var nowIso = now.toISOString();
      var firstVisit = storage.getItem(STORAGE_KEYS.first);
      if (!validLegacyTimestamp(firstVisit)) {
        firstVisit = nowIso;
        storage.setItem(STORAGE_KEYS.first, firstVisit);
      }

      var lastVisit = nowIso;
      storage.setItem(STORAGE_KEYS.last, lastVisit);

      var today = todayKey(now);
      var visitDays = normalizeVisitDays(loadJSON(STORAGE_KEYS.days, []), today);
      saveJSON(STORAGE_KEYS.days, visitDays);

      var path = window.location.pathname || '/';
      var pageKey = 'ysb-page:' + path;
      var pageCount = incrementLocalCounter(storage.getItem(pageKey));
      storage.setItem(pageKey, String(pageCount));

      writeCounter('local-total', String(total));
      writeCounter('local-page', String(pageCount));
      writeCounter('local-days', String(visitDays.length));
      writeText('local-first', formatDate(firstVisit));
      writeText('local-last', formatDate(lastVisit));
    } catch (err) {
      /* local counters are optional; public statistics should still load */
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    updateLocalCounters();
    bindResumeClickTracking();
  });

  window.addEventListener('load', function () {
    if (isDashboardPage()) {
      setStatus(text('loading'), 'loading');
    }
    loadPublicCounters();
  });
})();
