/* Rypl | Website analytics dashboard
   Renders the JSON served by the Apps Script data layer. */
(function () {
  'use strict';

  var CFG = window.RYPL_DASHBOARD || {};
  var TZ = CFG.timeZone || 'America/Edmonton';
  var params = new URLSearchParams(location.search);
  var GAS = !!(window.google && google.script && google.script.run);
  var API = params.get('api');
  var KEY = GAS ? CFG.key : params.get('k');
  var LOCAL = params.get('data') || CFG.previewData; // sample data file, used for previews and QA only
  var app = document.getElementById('app');
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  var state = { data: null, range: null, metric: 'users', allButtons: false, allPages: false };
  try { state.range = localStorage.getItem('ryplDash:range'); } catch (e) { /* storage unavailable */ }

  /* ---------------- formatting ---------------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function fmtInt(v) { return isNum(v) ? Math.round(v).toLocaleString('en-CA') : '0'; }
  function fmtCompact(v) {
    if (!isNum(v)) return '0';
    if (Math.abs(v) >= 10000) return (v / 1000).toFixed(v >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'k';
    return fmtInt(v);
  }
  function fmtPct(v, digits) {
    if (!isNum(v)) return '0%';
    var p = v * 100;
    var d = digits != null ? digits : (p !== 0 && Math.abs(p) < 10 ? 1 : 0);
    return p.toFixed(d) + '%';
  }
  function fmtDur(sec) {
    if (!isNum(sec)) return '0:00';
    var m = Math.floor(sec / 60), s = Math.round(sec % 60);
    if (s === 60) { m += 1; s = 0; }
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function ymdParts(ymd) { var p = String(ymd).slice(0, 10).split('-'); return { y: p[0], m: Number(p[1]), d: Number(p[2]) }; }
  function fmtShort(ymd) { var p = ymdParts(ymd); return MONTHS[p.m - 1] + ' ' + p.d; }
  function fmtLong(ymd) { var p = ymdParts(ymd); return MONTHS[p.m - 1] + ' ' + p.d + ', ' + p.y; }
  function fmtDateTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    var date = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(d);
    var time = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(d);
    return date + ', ' + time + ' ' + (CFG.timeZoneLabel || '');
  }
  function fmtDate(iso) {
    if (!iso) return '';
    return new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
  }
  function plural(n, one, many) { return n === 1 ? one : (many || one + 's'); }
  function sum(list, key) { return (list || []).reduce(function (a, r) { return a + (r[key] || 0); }, 0); }
  function todayYmd() { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()); }
  function addDays(ymd, n) { var d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  /* ---------------- small components ---------------- */
  var ICON_UP = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 10V2.5M2.6 5.8L6 2.4l3.4 3.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  var ICON_DOWN = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v7.5M2.6 6.2L6 9.6l3.4-3.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  var ICON_BUILD = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1 13h12M3 13V6h8v7M5 6V3h4v3" fill="none" stroke="#131313" stroke-width="1.4"/></svg>';

  function info(text) {
    return '<span class="info-wrap"><button class="info" type="button" aria-label="About this metric">i</button>' +
      '<span class="info-tip" role="tooltip">' + esc(text) + '</span></span>';
  }
  /* Change against the previous period, shown only when it is an improvement. opts.points: percentage points for rates. */
  function delta(cur, prev, opts) {
    opts = opts || {};
    if (!isNum(cur) || !isNum(prev)) return '';
    var diff, label;
    if (opts.points) {
      diff = (cur - prev) * 100;
      if (diff < 0.05) return '';
      label = (diff > 0 ? '+' : '') + diff.toFixed(1) + ' pts';
    } else {
      if (prev === 0) return cur > 0 ? '<span class="delta delta-up">New this period</span>' : '';
      diff = (cur - prev) / prev;
      if (diff < 0.005) return '';
      label = (diff > 0 ? '+' : '') + (Math.abs(diff) < 0.1 ? (diff * 100).toFixed(1) : Math.round(diff * 100)) + '%';
    }
    var up = diff > 0;
    return '<span class="delta ' + (up ? 'delta-up' : 'delta-down') + '" title="Compared with the previous period">' + (up ? ICON_UP : ICON_DOWN) + esc(label) + '</span>';
  }
  function pendingNote(title, text) {
    return '<div class="pending-note"><div class="pending-card" role="note"><span class="p-icon">' + ICON_BUILD + '</span>' +
      '<strong>' + esc(title) + '</strong>' + (text ? '<p>' + esc(text) + '</p>' : '') + '</div></div>';
  }
  function pendingWrap(inner, title, text) {
    return '<div class="is-pending"><div class="pending-content" aria-hidden="true">' + inner + '</div>' + pendingNote(title, text) + '</div>';
  }
  function skeletonCards(n) {
    var one = '<div class="card"><span class="skel" style="width:40%"></span><div style="height:18px"></div><span class="skel skel-lg"></span>' +
      '<div style="height:24px"></div><span class="skel" style="width:90%"></span><div style="height:12px"></div><span class="skel" style="width:70%"></span></div>';
    var out = '';
    for (var i = 0; i < n; i++) out += one;
    return '<div class="grid grid-' + (n > 1 ? '2' : '2w') + '">' + out + '</div>';
  }
  function sectionHead(id, num, title, desc, source, sourceNote) {
    return '<header class="section-head"><span class="section-num">' + num + '</span>' +
      '<div><h2 class="section-title">' + esc(title) + '</h2><p class="section-desc">' + esc(desc) + '</p></div>' +
      '<p class="section-source">Source<strong>' + esc(source) + '</strong>' + esc(sourceNote || '') + '</p></header>';
  }
  function card(title, sub, body, opts) {
    opts = opts || {};
    return '<div class="card' + (opts.dark ? ' card-dark' : '') + '"' + (opts.style ? ' style="' + opts.style + '"' : '') + '>' +
      '<div class="card-head"><div><div class="card-title">' + esc(title) + (opts.tip ? info(opts.tip) : '') + '</div>' +
      (sub ? '<p class="card-sub">' + esc(sub) + '</p>' : '') + '</div>' + (opts.right || '') + '</div>' +
      '<div class="card-body">' + body + '</div></div>';
  }
  function stat(label, value, note) {
    return '<div class="stat"><div class="stat-label">' + esc(label) + '</div><div class="stat-value">' + value + '</div>' +
      (note ? '<div class="stat-note">' + note + '</div>' : '') + '</div>';
  }
  function barList(items, opts) {
    opts = opts || {};
    if (!items || !items.length) return '<p class="empty">' + esc(opts.empty || 'No data for this period.') + '</p>';
    var max = Math.max.apply(null, items.map(function (i) { return i.value; }).concat([0.0001]));
    return '<ul class="bars">' + items.map(function (i) {
      var w = Math.max(0, Math.min(100, i.value / max * 100));
      return '<li class="bar-row" title="' + esc(i.label + ': ' + i.primary) + '"><span class="bar-label">' + esc(i.label) + (i.small ? '<small>' + esc(i.small) + '</small>' : '') + '</span>' +
        '<span class="bar-value">' + esc(i.primary) + (i.secondary ? '<span>' + esc(i.secondary) + '</span>' : '') + '</span>' +
        '<span class="bar-track"><span class="bar-fill" style="width:' + w.toFixed(2) + '%"></span></span></li>';
    }).join('') + '</ul>';
  }
  function shareItems(rows, labelKey, valueKey, unit) {
    var total = sum(rows, valueKey) || 1;
    return (rows || []).map(function (r) {
      return { label: r[labelKey], value: r[valueKey], primary: fmtPct(r[valueKey] / total), secondary: fmtInt(r[valueKey]) + ' ' + plural(r[valueKey], unit) };
    });
  }
  function inlineBar(value, max, text) {
    var w = max ? Math.max(2, Math.round(value / max * 64)) : 2;
    return '<span class="inline-bar">' + esc(text) + '<i style="width:' + w + 'px" aria-hidden="true"></i></span>';
  }

  /* ---------------- KPI tile ---------------- */
  function kpi(o) {
    return '<article class="card kpi' + (o.accent ? ' is-accent' : '') + '">' +
      '<div class="kpi-head"><span class="kpi-label">' + esc(o.label) + '</span>' + (o.tip ? info(o.tip) : '') + '</div>' +
      '<div class="kpi-value">' + o.value + '</div>' +
      '<div class="kpi-foot">' + (o.delta || '') + (o.note ? '<span>' + esc(o.note) + '</span>' : '') + '</div></article>';
  }

  /* ---------------- series helpers ---------------- */
  /* Daily series filled with zeros. Long periods are shown as a daily average per week. */
  function fillSeries(list, key, startYmd, days) {
    var map = {};
    (list || []).forEach(function (r) { map[r.date] = r[key] || 0; });
    var out = [];
    for (var i = 0; i < days; i++) { var k = addDays(startYmd, i); out.push({ date: k, v: map[k] || 0 }); }
    return out;
  }
  function weekly(series, avg) {
    var out = [];
    for (var i = 0; i < series.length; i += 7) {
      var chunk = series.slice(i, i + 7);
      var total = chunk.reduce(function (a, c) { return a + c.v; }, 0);
      out.push({ date: chunk[0].date, end: chunk[chunk.length - 1].date, v: avg ? total / chunk.length : total });
    }
    return out;
  }

  /* ---------------- line chart: current vs previous period ---------------- */
  function drawLine(el) {
    var cfg = JSON.parse(el.getAttribute('data-chart') || '{}');
    var cur = cfg.cur || [], prev = cfg.prev || [];
    if (!cur.length) { el.innerHTML = '<p class="empty">No visits recorded in this period.</p>'; return; }
    var W = Math.max(280, el.clientWidth), H = 260, top = 16, bottom = 28, left = 40;
    var plotW = W - left, plotH = H - top - bottom, n = cur.length;
    var max = Math.max.apply(null, cur.concat(prev).map(function (d) { return d.v; }).concat([1]));
    var step = niceStep(max / 3);
    max = Math.ceil(max / step) * step;
    var x = function (i) { return left + (n === 1 ? plotW / 2 : i / (n - 1) * plotW); };
    var y = function (v) { return top + plotH - v / max * plotH; };
    var path = function (s) { return s.map(function (d, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(d.v).toFixed(1); }).join(''); };

    var p = ['<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" role="img" aria-label="' + esc(cfg.label) + ' for the period, with the previous period dashed">'];
    for (var g = 0; g <= max; g += step) {
      p.push('<line class="grid-line" x1="' + left + '" x2="' + W + '" y1="' + y(g) + '" y2="' + y(g) + '"/>');
      p.push('<text x="' + (left - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + fmtCompact(g) + '</text>');
    }
    p.push('<path class="area-cur" d="' + path(cur) + 'L' + x(n - 1) + ' ' + y(0) + 'L' + x(0) + ' ' + y(0) + 'Z"/>');
    if (prev.length) p.push('<path class="line-prev" d="' + path(prev.slice(0, n)) + '"/>');
    p.push('<path class="line-cur" d="' + path(cur) + '"/>');
    var labels = [0, Math.floor((n - 1) / 2), n - 1].filter(function (v, i, a) { return a.indexOf(v) === i; });
    labels.forEach(function (i) {
      var anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
      p.push('<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="' + anchor + '">' + fmtShort(cur[i].date) + '</text>');
    });
    p.push('<line class="cross" x1="0" x2="0" y1="' + top + '" y2="' + (top + plotH) + '"/><circle class="dot" r="4.5" cx="0" cy="0"/>');
    p.push('<rect class="hit" x="' + left + '" y="0" width="' + plotW + '" height="' + H + '"/></svg><div class="tip-float" aria-hidden="true"></div>');
    el.innerHTML = p.join('');

    var svg = el.querySelector('svg'), tip = el.querySelector('.tip-float'), cross = el.querySelector('.cross'), dot = el.querySelector('.dot');
    function show(i) {
      var px = x(i), py = y(cur[i].v), scale = svg.clientWidth / W;
      cross.setAttribute('x1', px); cross.setAttribute('x2', px);
      dot.setAttribute('cx', px); dot.setAttribute('cy', py);
      var when = cfg.weekly ? 'Week of ' + fmtShort(cur[i].date) : fmtLong(cur[i].date);
      var html = '<div class="t-date">' + esc(when) + '</div><div class="t-row"><span class="t-key"></span><b>' + fmtInt(cur[i].v) + '</b> ' + esc(cfg.unit) + '</div>';
      if (prev[i]) html += '<div class="t-row"><span class="t-key is-prev"></span>' + fmtInt(prev[i].v) + ' previous period</div>';
      tip.innerHTML = html;
      tip.style.left = Math.min(Math.max(px * scale, 90), el.clientWidth - 90) + 'px';
      tip.style.top = (py * scale) + 'px';
      tip.classList.add('is-on'); el.classList.add('is-hover');
    }
    function hide() { tip.classList.remove('is-on'); el.classList.remove('is-hover'); }
    function locate(ev) {
      var r = svg.getBoundingClientRect();
      var vx = (ev.clientX - r.left) / r.width * W;
      return Math.max(0, Math.min(n - 1, Math.round((vx - left) / plotW * (n - 1))));
    }
    svg.addEventListener('pointermove', function (ev) { show(locate(ev)); });
    svg.addEventListener('pointerleave', hide);
  }
  function niceStep(v) {
    if (v <= 0) return 1;
    var mag = Math.pow(10, Math.floor(Math.log10(v))), n = v / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
  }

  /* ---------------- column chart ---------------- */
  function drawCols(el) {
    var cfg = JSON.parse(el.getAttribute('data-chart') || '{}');
    var data = cfg.series || [];
    if (!data.length || !data.some(function (d) { return d.v > 0; })) { el.innerHTML = '<p class="empty">' + esc(cfg.empty || 'Nothing recorded in this period.') + '</p>'; return; }
    var W = Math.max(240, el.clientWidth), H = 180, top = 20, bottom = 26;
    var plotH = H - top - bottom, n = data.length, gap = n > 60 ? 1 : 2;
    var bw = Math.max(1, (W - gap * (n - 1)) / n);
    var max = Math.max.apply(null, data.map(function (d) { return d.v; }).concat([1]));
    var p = ['<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" role="img" aria-label="' + esc(cfg.unit) + ' per ' + (cfg.weekly ? 'week' : 'day') + ', peak ' + fmtInt(max) + '">'];
    p.push('<line class="grid-line" x1="0" x2="' + W + '" y1="' + top + '" y2="' + top + '"/>');
    p.push('<text x="' + W + '" y="' + (top - 7) + '" text-anchor="end">Peak ' + fmtInt(max) + ' ' + esc(max === 1 ? cfg.one || cfg.unit : cfg.unit) + '</text>');
    p.push('<line class="axis" x1="0" x2="' + W + '" y1="' + (top + plotH) + '" y2="' + (top + plotH) + '"/>');
    data.forEach(function (d, i) {
      var h = d.v ? Math.max(2, d.v / max * plotH) : 0, xx = i * (bw + gap);
      p.push('<rect class="col" x="' + xx.toFixed(2) + '" y="' + (top + plotH - h).toFixed(2) + '" width="' + bw.toFixed(2) + '" height="' + h.toFixed(2) + '" rx="' + Math.min(3, bw / 2) + '"/>');
      p.push('<rect class="hit" data-i="' + i + '" x="' + (xx - gap / 2).toFixed(2) + '" y="0" width="' + (bw + gap).toFixed(2) + '" height="' + H + '"/>');
    });
    [0, n - 1].forEach(function (i, k) {
      p.push('<text x="' + (k ? W : 0) + '" y="' + (H - 6) + '" text-anchor="' + (k ? 'end' : 'start') + '">' + fmtShort(data[i].date) + '</text>');
    });
    p.push('</svg><div class="tip-float" aria-hidden="true"></div>');
    el.innerHTML = p.join('');
    var tip = el.querySelector('.tip-float'), cols = el.querySelectorAll('.col'), svg = el.querySelector('svg');
    el.querySelectorAll('.hit').forEach(function (hit) {
      hit.addEventListener('pointerenter', function () {
        var i = Number(hit.getAttribute('data-i')), c = cols[i], scale = svg.clientWidth / W;
        cols.forEach(function (x) { x.classList.remove('is-active'); });
        c.classList.add('is-active');
        var when = cfg.weekly ? 'Week of ' + fmtShort(data[i].date) : fmtLong(data[i].date);
        tip.innerHTML = '<div class="t-date">' + esc(when) + '</div><b>' + fmtInt(data[i].v) + '</b> ' + esc(data[i].v === 1 ? cfg.one || cfg.unit : cfg.unit);
        var cx = (Number(c.getAttribute('x')) + bw / 2) * scale;
        tip.style.left = Math.min(Math.max(cx, 80), el.clientWidth - 80) + 'px';
        tip.style.top = (Math.min(Number(c.getAttribute('y')), top + plotH - 2) * scale) + 'px';
        tip.classList.add('is-on');
      });
      hit.addEventListener('pointerleave', function () { tip.classList.remove('is-on'); cols.forEach(function (x) { x.classList.remove('is-active'); }); });
    });
  }
  function colsChart(series, unit, weeklyMode, empty) {
    var one = { leads: 'lead', impressions: 'impression', 'new followers': 'new follower' }[unit];
    return '<div class="chart js-cols" data-chart="' + esc(JSON.stringify({ series: series, unit: unit, one: one, weekly: weeklyMode, empty: empty })) + '"></div>';
  }

  /* ---------------- sections ---------------- */
  function R() { return state.data.ga.ranges[state.range]; }
  function rangeInfo() {
    return (state.data.ranges || []).filter(function (r) { return r.key === state.range; })[0] || { key: state.range, label: state.range, days: 28 };
  }
  /* Tracking counts as ready once it has recorded something, or 3 days after it went live. */
  function trackingReady(tr) {
    if (!tr || tr.status !== 'ok') return false;
    if ((tr.totals.clicks || 0) > 0 || (tr.totals.leads || 0) > 0) return true;
    var start = state.data.trackingStart;
    return !start || start <= addDays(todayYmd(), -3);
  }
  function trackingPendingText() { return ''; }

  function renderMeta(d) {
    var meta = document.getElementById('meta');
    meta.innerHTML =
      '<div><dt>Website</dt><dd>' + esc(d.site || 'ryplworks.com') + '</dd></div>' +
      '<div><dt>Last refreshed</dt><dd>' + esc(fmtDateTime(d.generatedAt)) + '</dd></div>' +
      '<div><dt>Refresh rate</dt><dd>Every hour</dd></div>' +
      '<div><dt>Status</dt><dd><span id="sync" class="sync sync-updating">Updating</span></dd></div>';
  }

  function renderLive(l) {
    var live = document.getElementById('live');
    if (l && l.status === 'ok' && isNum(l.activeUsers)) {
      var n = l.activeUsers;
      live.innerHTML = '<span class="live-dot" aria-hidden="true"></span><span><b>' + fmtInt(n) + '</b> ' + plural(n, 'person', 'people') + ' on the site now</span>';
      live.title = 'Active in the last 30 minutes, from Google Analytics realtime' +
        ((l.pages || []).length ? '. Top page: ' + l.pages[0].title : '');
      live.hidden = false;
    }
  }

  function renderRangeSeg() {
    var seg = document.getElementById('rangeSeg');
    seg.innerHTML = (state.data.ranges || []).map(function (r) {
      return '<button type="button" data-range="' + esc(r.key) + '" aria-pressed="' + (r.key === state.range) + '">' + esc(r.label.replace(/^Last /, '')) + '</button>';
    }).join('');
    var ri = rangeInfo();
    document.getElementById('compareNote').textContent = 'Compared with the ' + ri.days + ' days before';
    document.getElementById('filters').hidden = false;
  }

  function renderOverview() {
    var r = R(), c = r.totals.cur, p = r.totals.prev, ri = rangeInfo();
    var tr = r.tracking || {};
    var tok = trackingReady(tr);
    var tiles = [
      kpi({ label: 'Visitors', value: fmtInt(c.users), delta: delta(c.users, p.users), tip: 'People who visited the site at least once in the period (Google Analytics active users).' }),
      kpi({ label: 'New visitors', value: fmtInt(c.newUsers), delta: delta(c.newUsers, p.newUsers), tip: 'People visiting the site for the first time.' }),
      kpi({ label: 'Sessions', value: fmtInt(c.sessions), delta: delta(c.sessions, p.sessions), tip: 'Visits to the site. One person can have several sessions.' }),
      kpi({ label: 'Page views', value: fmtInt(c.views), delta: delta(c.views, p.views), note: c.viewsPerSession + ' per session', tip: 'Pages viewed, including repeated views of the same page.' }),
      kpi({ label: 'Engagement rate', value: fmtPct(c.engagementRate), delta: delta(c.engagementRate, p.engagementRate, { points: true }), tip: 'Share of sessions that lasted over 10 seconds, viewed two or more pages, or included a lead.' }),
      kpi({ label: 'Time per visitor', value: fmtDur(c.engagementPerUser), delta: delta(c.engagementPerUser, p.engagementPerUser), note: 'minutes', tip: 'Average time each visitor actively spent on the site, with the page in focus.' }),
      kpi({ label: 'Leads', accent: true, value: tok ? fmtInt(tr.totals.leads) : '<small>Collecting</small>', delta: tok ? delta(tr.totals.leads, tr.totals.prevLeads) : '',
        note: tok ? 'Forms and demo bookings' : 'Tracking just installed', tip: 'Successful form submissions (info package, broker kit, workplace nomination) plus booked demos.' }),
      kpi({ label: 'Button clicks', value: tok ? fmtInt(tr.totals.clicks) : '<small>Collecting</small>', delta: tok ? delta(tr.totals.clicks, tr.totals.prevClicks) : '',
        note: tok ? fmtInt(tr.totals.clickUsers) + ' visitors clicked' : 'Tracking just installed', tip: 'Clicks on every button and link across the site, including the navbar and footer.' })
    ];

    var startCur = addDays(todayYmd(), -(ri.days - 1)), startPrev = addDays(startCur, -ri.days);
    var weeklyMode = ri.days > 120;
    var key = state.metric;
    var cur = fillSeries(r.trend.cur, key, startCur, ri.days), prev = fillSeries(r.trend.prev, key, startPrev, ri.days);
    if (weeklyMode) { cur = weekly(cur, true); prev = weekly(prev, true); }
    var showPrev = sum(cur, 'v') > sum(prev, 'v');
    if (!showPrev) prev = [];
    var unitMap = { users: 'visitors', sessions: 'sessions', views: 'page views' };
    var toggle = '<div class="toggle" role="group" aria-label="Metric">' + [['users', 'Visitors'], ['sessions', 'Sessions'], ['views', 'Page views']].map(function (m) {
      return '<button type="button" data-metric="' + m[0] + '" aria-pressed="' + (m[0] === key) + '">' + m[1] + '</button>';
    }).join('') + '</div>';
    var chart = '<div class="chart js-line" data-chart="' + esc(JSON.stringify({ cur: cur, prev: prev, unit: unitMap[key], label: unitMap[key], weekly: weeklyMode })) + '"></div>' +
      '<div class="key"><span><i class="is-line" style="background:var(--c1)"></i>' + esc(ri.label) + '</span>' + (showPrev ? '<span><i class="is-dash"></i>Previous ' + ri.days + ' days</span>' : '') + '</div>';

    return '<section class="section wrap" id="overview">' +
      sectionHead('overview', '01', 'Overview', 'The headline numbers for the selected period, compared with the period before.', 'Google Analytics', ri.label) +
      '<div class="grid grid-kpi-4">' + tiles.join('') + '</div>' +
      '<div class="mt">' + card('Visits over time', weeklyMode ? 'Daily average, by week' : 'Per day', chart, { right: toggle }) + '</div></section>';
  }

  function renderLeads() {
    var r = R(), tr = r.tracking || {}, ri = rangeInfo();
    var head = sectionHead('leads', '02', 'Leads and forms', 'Every form on the site and the demo calendar. A lead counts only when the form is sent successfully or the demo is booked.', 'Google Analytics', 'Site-wide form tracking');
    if (!trackingReady(tr)) {
      return '<section class="section wrap" id="leads">' + head + pendingWrap(skeletonCards(2), 'Collecting the first results', trackingPendingText()) + '</section>';
    }
    var FORMS = [
      { name: 'Info package', desc: 'Request an information package' },
      { name: 'Broker kit', desc: 'Request a broker kit' },
      { name: 'Workplace nomination', desc: 'Nominate a workplace' },
      { name: 'Demo booking', desc: 'Book a 15-min demo', demo: true }
    ];
    var byName = {};
    (tr.forms || []).forEach(function (f) { byName[f.name] = f; });
    var tiles = FORMS.map(function (F) {
      var f = byName[F.name] || { submits: 0, prevSubmits: 0, starts: 0 };
      var rows = F.demo
        ? '<div><dt>Booked by</dt><dd>' + fmtInt(f.users) + ' ' + plural(f.users || 0, 'visitor') + '</dd></div><div><dt>Previous period</dt><dd>' + fmtInt(f.prevSubmits) + '</dd></div>'
        : '<div><dt>Started</dt><dd>' + fmtInt(f.starts) + '</dd></div><div><dt>Completion</dt><dd>' + (f.starts ? fmtPct(Math.min(1, f.submits / f.starts)) : 'No starts') + '</dd></div>';
      return '<article class="card form-tile"><span class="tag' + (F.demo ? ' is-demo' : '') + '">' + esc(F.name) + '</span>' +
        '<div class="kpi-head"><span class="kpi-label">' + esc(F.desc) + '</span>' +
        info(F.demo ? 'Demos booked through the HubSpot calendar in the Book a Call window.' : 'Started: visitors who clicked into the form. Completion: successful submissions divided by starts.') + '</div>' +
        '<div class="kpi-value">' + fmtInt(f.submits) + '<small>' + plural(f.submits, F.demo ? 'booking' : 'submission') + '</small></div>' +
        '<div class="kpi-foot">' + delta(f.submits, f.prevSubmits) + '</div><dl>' + rows + '</dl></article>';
    });
    var others = (tr.forms || []).filter(function (f) { return !FORMS.some(function (F) { return F.name === f.name; }) && f.submits; });

    var startCur = addDays(todayYmd(), -(ri.days - 1));
    var weeklyMode = ri.days > 120;
    var series = fillSeries((tr.leadsTrend || []).map(function (x) { return { date: x.date, count: x.count }; }), 'count', startCur, ri.days);
    if (weeklyMode) series = weekly(series, false);
    (tr.leadsByPage || []).sort(function (a, b) { return b.count - a.count; });
    var maxLp = Math.max.apply(null, (tr.leadsByPage || []).map(function (x) { return x.count; }).concat([1]));
    var lpRows = (tr.leadsByPage || []).slice(0, 12).map(function (x) {
      return '<tr><td><div class="cell-main">' + esc(x.path) + '</div></td><td>' + esc(x.form || 'Other') + '</td><td class="num">' + inlineBar(x.count, maxLp, fmtInt(x.count)) + '</td></tr>';
    }).join('') || '<tr><td colspan="3" class="empty">No leads in this period.</td></tr>';

    return '<section class="section wrap" id="leads">' + head +
      '<div class="grid grid-kpi-4 grid-forms">' + tiles.join('') + '</div>' +
      (others.length ? '<p class="note">Other forms: ' + others.map(function (f) { return esc(f.name) + ' (' + fmtInt(f.submits) + ')'; }).join(', ') + '.</p>' : '') +
      '<div class="grid grid-2w mt">' +
        card('Leads over time', weeklyMode ? 'Per week, all forms and demo bookings' : 'Per day, all forms and demo bookings', colsChart(series, 'leads', weeklyMode, 'No leads in this period.')) +
        card('Leads by traffic source', 'Where the visitors who became leads came from', barList((tr.leadsByChannel || []).map(function (x) { return { label: x.label, value: x.count, primary: fmtInt(x.count) + ' ' + plural(x.count, 'lead') }; }), { empty: 'No leads in this period.' })) +
      '</div>' +
      '<div class="mt">' + card('Leads by page', 'The page the visitor was on when the form was sent or the demo was booked',
        '<div class="table-wrap"><table><thead><tr><th>Page</th><th>Form</th><th class="num">Leads</th></tr></thead><tbody>' + lpRows + '</tbody></table></div>') + '</div></section>';
  }

  var TYPE_LABELS = { cta: 'Call to action', modal_trigger: 'Opens a form', navigation: 'Navigation', footer: 'Footer link', form_submit: 'Form submit',
    email: 'Email link', phone: 'Phone link', outbound: 'External link', text_link: 'Text link' };
  function typeLabel(t) { return TYPE_LABELS[t] || t || 'Other'; }
  function destLabel(u) {
    if (!u) return '';
    var m = { 'modal:demo': 'Book a demo window', 'modal:info': 'Info package form', form: 'Sends the form' };
    if (m[u]) return m[u];
    if (/^modal:/.test(u)) return u.replace('modal:', '').replace(/-/g, ' ') + ' window';
    return u;
  }

  function renderButtons() {
    var r = R(), tr = r.tracking || {};
    var head = sectionHead('buttons', '03', 'Button clicks', 'Every button and link click on the site, with where it sits on the page and where it leads.', 'Google Analytics', 'Site-wide click tracking');
    if (!trackingReady(tr)) {
      return '<section class="section wrap" id="buttons">' + head + pendingWrap(skeletonCards(2), 'Collecting the first results', trackingPendingText()) + '</section>';
    }
    var byCount = function (a, b) { return b.count - a.count; };
    var clicks = (tr.clicks || []).slice().sort(byCount);
    var buttonsOnly = clicks.filter(function (c) { return c.type !== 'text_link'; });
    var bySection = {}, byType = {};
    clicks.forEach(function (c) {
      bySection[c.section] = (bySection[c.section] || 0) + c.count;
      byType[c.type] = (byType[c.type] || 0) + c.count;
    });
    var toItems = function (obj, labeler) {
      var total = Object.keys(obj).reduce(function (a, k) { return a + obj[k]; }, 0) || 1;
      return Object.keys(obj).map(function (k) { return { label: labeler ? labeler(k) : k, value: obj[k], primary: fmtPct(obj[k] / total), secondary: fmtInt(obj[k]) }; })
        .sort(function (a, b) { return b.value - a.value; }).slice(0, 8);
    };
    var modalOpens = byType.modal_trigger || 0;
    var sessions = r.totals.cur.sessions || 0;

    var list = state.allButtons ? buttonsOnly : buttonsOnly.slice(0, 15);
    var max = Math.max.apply(null, buttonsOnly.map(function (c) { return c.count; }).concat([1]));
    var rows = list.map(function (c) {
      return '<tr><td><div class="cell-main">' + esc(c.text) + '</div><div class="cell-sub">' + esc(destLabel(c.url)) + '</div></td>' +
        '<td>' + esc(c.section) + '</td><td><span class="pill t-' + esc(c.type) + '">' + esc(typeLabel(c.type)) + '</span></td>' +
        '<td class="num">' + inlineBar(c.count, max, fmtInt(c.count)) + '</td><td class="num">' + fmtInt(c.users) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="empty">No button clicks in this period.</td></tr>';
    var more = buttonsOnly.length > 15 ? '<button type="button" class="more" data-toggle="buttons">' + (state.allButtons ? 'Show top 15' : 'Show all ' + buttonsOnly.length + ' buttons') + '</button>' : '';

    (tr.clicksByPage || []).sort(byCount);
    var maxPage = Math.max.apply(null, (tr.clicksByPage || []).map(function (x) { return x.count; }).concat([1]));
    var pageRows = (tr.clicksByPage || []).slice(0, 10).map(function (x) {
      return '<tr><td class="cell-main">' + esc(x.path) + '</td><td class="num">' + inlineBar(x.count, maxPage, fmtInt(x.count)) + '</td><td class="num">' + fmtInt(x.users) + '</td></tr>';
    }).join('') || '<tr><td colspan="3" class="empty">No clicks in this period.</td></tr>';

    var textLinks = clicks.filter(function (c) { return c.type === 'text_link'; });

    return '<section class="section wrap" id="buttons">' + head +
      '<div class="card card-dark"><div class="stats">' +
        stat('Total clicks', '<span class="hero-num">' + fmtInt(tr.totals.clicks) + '</span>', delta(tr.totals.clicks, tr.totals.prevClicks)) +
        stat('Visitors who clicked', fmtInt(tr.totals.clickUsers), r.totals.cur.users ? fmtPct(tr.totals.clickUsers / r.totals.cur.users) + ' of all visitors' : '') +
        stat('Clicks per session', sessions ? (tr.totals.clicks / sessions).toFixed(2) : '0', 'Across ' + fmtInt(sessions) + ' sessions') +
        stat('Form windows opened', fmtInt(modalOpens), 'Book a Call, info package and other form buttons') +
      '</div></div>' +
      '<div class="mt">' + card('Every button', 'Ranked by clicks. Text links inside paragraphs are listed separately below.',
        '<div class="table-wrap"><table><thead><tr><th>Button</th><th>Section</th><th>Type</th><th class="num">Clicks</th><th class="num">Visitors</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + more,
        { tip: 'Button text as shown on the site, the section it sits in (navbar, footer, a form window or a page section) and what it does.' }) + '</div>' +
      '<div class="grid grid-3 mt">' +
        card('Clicks by section', 'Where on the page people click', barList(toItems(bySection))) +
        card('Clicks by type', 'What the clicked element does', barList(toItems(byType, typeLabel))) +
        card('Clicks by page', 'Pages where clicks happen', '<div class="table-wrap"><table><thead><tr><th>Page</th><th class="num">Clicks</th><th class="num">Visitors</th></tr></thead><tbody>' + pageRows + '</tbody></table></div>') +
      '</div>' +
      (textLinks.length ? '<p class="note">Text links: ' + textLinks.slice(0, 8).map(function (c) { return esc(c.text) + ' (' + fmtInt(c.count) + ')'; }).join(', ') + '.</p>' : '') +
      '</section>';
  }

  function renderSources() {
    var r = R(), ri = rangeInfo();
    var ch = r.channels || [];
    var total = sum(ch, 'sessions') || 1;
    var maxCh = Math.max.apply(null, ch.map(function (x) { return x.sessions; }).concat([1]));
    var chRows = ch.map(function (x) {
      return '<tr><td class="cell-main">' + esc(x.label) + '</td><td class="num">' + inlineBar(x.sessions, maxCh, fmtInt(x.sessions)) + '</td>' +
        '<td class="num">' + fmtPct(x.sessions / total) + '</td><td class="num">' + delta(x.sessions, x.prevSessions) + '</td>' +
        '<td class="num">' + fmtInt(x.users) + '</td><td class="num">' + fmtPct(x.engagementRate) + '</td><td class="num">' + fmtInt(x.keyEvents) + '</td></tr>';
    }).join('') || '<tr><td colspan="7" class="empty">No sessions in this period.</td></tr>';
    var srcRows = (r.sources || []).map(function (x) {
      return '<tr><td class="cell-main">' + esc(x.label) + '</td><td class="num">' + fmtInt(x.sessions) + '</td><td class="num">' + fmtPct(x.engagementRate) + '</td><td class="num">' + fmtInt(x.keyEvents) + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="empty">No sessions in this period.</td></tr>';
    var li = r.linkedinTraffic || {};
    var liCard = '<div class="card card-dark"><div class="card-head"><div><div class="card-title">Visits from LinkedIn' + info('Sessions whose source contains linkedin, including lnkd.in links and the LinkedIn app.') + '</div>' +
      '<p class="card-sub">People who reached the site from LinkedIn posts, profiles and messages</p></div></div><div class="card-body"><div class="stats">' +
      stat('Sessions', '<span class="hero-num">' + fmtInt(li.sessions) + '</span>', delta(li.sessions, li.prevSessions)) +
      stat('Visitors', fmtInt(li.users)) +
      stat('Engaged sessions', fmtInt(li.engagedSessions), li.sessions ? fmtPct(li.engagedSessions / li.sessions) + ' engagement rate' : '') +
      stat('Leads', fmtInt(li.keyEvents)) +
      '</div></div><div class="card-split">' + '<div class="card-title">Where they landed</div><div class="card-body" style="margin-top:16px">' +
      barList((li.landing || []).map(function (x) { return { label: x.path, value: x.sessions, primary: fmtInt(x.sessions) + ' ' + plural(x.sessions, 'session') }; }), { empty: 'No visits from LinkedIn in this period.' }) +
      '</div></div></div>';

    return '<section class="section wrap" id="sources">' +
      sectionHead('sources', '04', 'Traffic sources', 'How people find the site, which channels bring engaged visitors and which ones bring leads.', 'Google Analytics', ri.label) +
      card('Channels', 'Sessions by default channel group, with the change against the previous period',
        '<div class="table-wrap"><table><thead><tr><th>Channel</th><th class="num">Sessions</th><th class="num">Share</th><th class="num">Change</th><th class="num">Visitors</th><th class="num">Engagement</th><th class="num">Leads</th></tr></thead><tbody>' + chRows + '</tbody></table></div>',
        { tip: 'Leads here are Google Analytics key events: form submissions and demo bookings.' }) +
      '<div class="grid grid-2 mt">' +
        card('Top sources', 'Source and medium, top 15 by sessions', '<div class="table-wrap"><table><thead><tr><th>Source / medium</th><th class="num">Sessions</th><th class="num">Engagement</th><th class="num">Leads</th></tr></thead><tbody>' + srcRows + '</tbody></table></div>') +
        liCard +
      '</div></section>';
  }

  function renderPages() {
    var r = R(), ri = rangeInfo();
    var pages = (r.pages || []).slice().sort(function (a, b) { return b.views - a.views; });
    var list = state.allPages ? pages : pages.slice(0, 12);
    var maxV = Math.max.apply(null, pages.map(function (x) { return x.views; }).concat([1]));
    var pageRows = list.map(function (x) {
      return '<tr><td class="cell-main">' + esc(x.path) + '</td><td class="num">' + inlineBar(x.views, maxV, fmtInt(x.views)) + '</td><td class="num">' + fmtInt(x.users) + '</td><td class="num">' + fmtDur(x.engagementPerUser) + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="empty">No page views in this period.</td></tr>';
    var more = pages.length > 12 ? '<button type="button" class="more" data-toggle="pages">' + (state.allPages ? 'Show top 12' : 'Show all ' + pages.length + ' pages') + '</button>' : '';
    var landRows = (r.landing || []).map(function (x) {
      return '<tr><td class="cell-main">' + esc(x.path) + '</td><td class="num">' + fmtInt(x.sessions) + '</td><td class="num">' + fmtPct(x.engagementRate) + '</td><td class="num">' + fmtInt(x.keyEvents) + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="empty">No sessions in this period.</td></tr>';
    return '<section class="section wrap" id="pages">' +
      sectionHead('pages', '05', 'Pages', 'Which pages people read, how long they stay and which pages start the visits that turn into leads.', 'Google Analytics', ri.label) +
      '<div class="grid grid-2w">' +
        card('Most viewed pages', 'Views, visitors and time per visitor', '<div class="table-wrap"><table><thead><tr><th>Page</th><th class="num">Views</th><th class="num">Visitors</th><th class="num">Time</th></tr></thead><tbody>' + pageRows + '</tbody></table></div>' + more,
          { tip: 'Time: average engaged time per visitor on that page, in minutes and seconds.' }) +
        card('Landing pages', 'The first page of each visit', '<div class="table-wrap"><table><thead><tr><th>Page</th><th class="num">Sessions</th><th class="num">Engaged</th><th class="num">Leads</th></tr></thead><tbody>' + landRows + '</tbody></table></div>') +
      '</div></section>';
  }

  function heatColor(t) {
    // sequential: one hue, light to dark
    var a = [243, 238, 253], b = [75, 42, 168];
    return 'rgb(' + a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }).join(',') + ')';
  }

  function renderAudience() {
    var r = R(), ri = rangeInfo();
    var dev = r.devices || [];
    var order = ['desktop', 'mobile', 'tablet'];
    var colors = ['var(--c1)', 'var(--c2)', 'var(--c3)'];
    var devTotal = sum(dev, 'users') || 1;
    var devSorted = order.map(function (k) { return dev.filter(function (x) { return x.label === k; })[0] || { label: k, users: 0 }; });
    dev.forEach(function (x) { if (order.indexOf(x.label) === -1) devSorted.push(x); });
    var split = '<div class="split" role="img" aria-label="' + esc(devSorted.map(function (x) { return x.label + ' ' + fmtPct(x.users / devTotal); }).join(', ')) + '">' +
      devSorted.filter(function (x) { return x.users > 0; }).map(function (x) {
        var i = order.indexOf(x.label);
        return '<span style="width:' + (x.users / devTotal * 100).toFixed(2) + '%;background:' + (colors[i] || 'var(--c-prev)') + '" title="' + esc(x.label + ': ' + fmtInt(x.users) + ' visitors') + '"></span>';
      }).join('') + '</div>' +
      '<div class="key">' + devSorted.map(function (x) {
        var i = order.indexOf(x.label);
        return '<span><i style="background:' + (colors[i] || 'var(--c-prev)') + '"></i>' + esc(x.label.charAt(0).toUpperCase() + x.label.slice(1)) + ' <b>' + fmtPct(x.users / devTotal) + '</b></span>';
      }).join('') + '</div>';

    var ut = r.userType || [];
    var utItems = shareItems(ut.map(function (x) { return { label: x.label === 'new' ? 'New visitors' : 'Returning visitors', users: x.users }; }), 'label', 'users', 'visitor');

    var heat = r.heatmap || [];
    var hmax = Math.max.apply(null, heat.reduce(function (a, row) { return a.concat(row); }, []).concat([1]));
    var orderDays = [1, 2, 3, 4, 5, 6, 0];
    var grid = '<div class="heat" role="img" aria-label="Visitors by day of week and hour"><span></span>';
    for (var h = 0; h < 24; h++) grid += '<span class="h-hour">' + (h % 3 === 0 ? h : '') + '</span>';
    orderDays.forEach(function (dw) {
      grid += '<span class="h-label">' + DAYS[dw] + '</span>';
      for (var hh = 0; hh < 24; hh++) {
        var v = (heat[dw] || [])[hh] || 0;
        grid += '<span class="cell" style="background:' + heatColor(Math.sqrt(v / hmax)) + '" title="' + DAYS[dw] + ' ' + hh + ':00, ' + fmtInt(v) + ' ' + plural(v, 'visitor') + '"></span>';
      }
    });
    grid += '</div><div class="heat-scale">Fewer<span></span>More visitors. Hours in the property time zone.</div>';

    var regions = (r.regions || []).map(function (x) { return { label: x.label, small: x.country !== 'Canada' ? x.country : '', value: x.users, primary: fmtInt(x.users) }; });
    var countries = shareItems(r.countries || [], 'label', 'users', 'visitor');

    return '<section class="section wrap" id="audience">' +
      sectionHead('audience', '06', 'Audience', 'Who visits the site, on which devices, from where and when.', 'Google Analytics', ri.label) +
      '<div class="grid grid-2">' +
        card('Devices', 'Share of visitors', split) +
        card('New and returning', 'Share of visitors', barList(utItems)) +
      '</div>' +
      '<div class="grid grid-2 mt">' +
        card('Provinces and regions', 'Top 10 by visitors', barList(regions)) +
        card('Countries', 'Top 10 by visitors', barList(countries)) +
      '</div>' +
      '<div class="mt">' + card('When people visit', 'Visitors by day of the week and hour of the day', grid) + '</div></section>';
  }

  function renderLinkedIn() {
    var li = state.data.linkedin || {}, ri = rangeInfo();
    var head = sectionHead('linkedin', '07', 'LinkedIn company page', 'Followers, page views and post performance for the Rypl company page.', 'LinkedIn analytics', ri.label);
    if (li.status !== 'ok') {
      return '<section class="section wrap" id="linkedin">' + head +
        pendingWrap(skeletonCards(2), 'Connecting to LinkedIn', 'LinkedIn page analytics will appear here once the LinkedIn connection is active. Posts and follower history from the last 12 months load automatically.') + '</section>';
    }
    var start = addDays(todayYmd(), -(ri.days - 1)), prevStart = addDays(start, -ri.days);
    var curDays = (li.daily || []).filter(function (x) { return x.date >= start; });
    var prevDays = (li.daily || []).filter(function (x) { return x.date >= prevStart && x.date < start; });
    var t = function (list, k) { return sum(list, k); };
    var imp = t(curDays, 'impressions'), eng = t(curDays, 'engagements');
    var pImp = t(prevDays, 'impressions'), pEng = t(prevDays, 'engagements');
    var tiles = [
      kpi({ label: 'Followers', accent: true, value: fmtInt(li.org.followers), note: t(curDays, 'followerGain') > 0 ? '+' + fmtInt(t(curDays, 'followerGain')) + ' in this period' : '', tip: 'Total followers of the company page today, and new followers gained in the period.' }),
      kpi({ label: 'Page views', value: fmtInt(t(curDays, 'pageViews')), delta: delta(t(curDays, 'pageViews'), t(prevDays, 'pageViews')), tip: 'Views of the Rypl company page on LinkedIn.' }),
      kpi({ label: 'Post impressions', value: fmtInt(imp), delta: delta(imp, pImp), tip: 'Times company page posts were shown in the period.' }),
      kpi({ label: 'Post engagement rate', value: imp ? fmtPct(eng / imp) : '0%', delta: imp && pImp ? delta(eng / imp, pEng / pImp, { points: true }) : '', note: fmtInt(t(curDays, 'clicks')) + ' clicks', tip: 'Reactions, comments, reposts and clicks divided by impressions.' })
    ];
    var weeklyMode = ri.days > 120;
    var s1 = fillSeries(curDays, 'impressions', start, ri.days), s2 = fillSeries(curDays, 'followerGain', start, ri.days);
    if (weeklyMode) { s1 = weekly(s1, false); s2 = weekly(s2, false); }

    var posts = (li.posts || []).filter(function (p) { return p.publishedAt && p.publishedAt.slice(0, 10) >= start; });
    var postsNote = 'Posts published in this period';
    if (!posts.length) { posts = (li.posts || []).slice(0, 5); postsNote = 'No posts in this period. Showing the most recent posts.'; }
    var maxImp = Math.max.apply(null, posts.map(function (p) { return p.impressions; }).concat([1]));
    var postRows = posts.map(function (p) {
      return '<tr><td><a class="cell-main" href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.text || 'View post') + '</a></td>' +
        '<td class="nowrap">' + esc(fmtDate(p.publishedAt)) + '</td><td class="num">' + inlineBar(p.impressions, maxImp, fmtInt(p.impressions)) + '</td>' +
        '<td class="num">' + fmtPct(p.engagementRate) + '</td><td class="num">' + fmtInt(p.clicks) + '</td><td class="num">' + fmtInt(p.reactions) + '</td><td class="num">' + fmtInt(p.comments) + '</td></tr>';
    }).join('') || '<tr><td colspan="7" class="empty">No posts published in the last 12 months.</td></tr>';

    var demo = li.demographics || {};
    var demoList = function (list) {
      return barList(shareItems((list || []).map(function (x) {
        return { label: String(x.label).replace(/\d{4,}/g, function (n) { return Number(n).toLocaleString('en-CA'); }), count: x.count };
      }), 'label', 'count', 'follower'));
    };

    return '<section class="section wrap" id="linkedin">' + head +
      '<div class="grid grid-kpi-4">' + tiles.join('') + '</div>' +
      '<div class="grid grid-2 mt">' +
        card('Post impressions', weeklyMode ? 'Per week' : 'Per day', colsChart(s1, 'impressions', weeklyMode)) +
        card('New followers', weeklyMode ? 'Per week' : 'Per day', colsChart(s2, 'new followers', weeklyMode)) +
      '</div>' +
      '<div class="mt">' + card('Posts', postsNote + '. Figures are lifetime totals for each post.',
        '<div class="table-wrap"><table><thead><tr><th>Post</th><th>Published</th><th class="num">Impressions</th><th class="num">Engagement</th><th class="num">Clicks</th><th class="num">Reactions</th><th class="num">Comments</th></tr></thead><tbody>' + postRows + '</tbody></table></div>') + '</div>' +
      '<div class="grid grid-3 mt">' +
        card('Followers by job function', 'Top functions', demoList(demo.function)) +
        card('Followers by seniority', 'Top levels', demoList(demo.seniority)) +
        card('Followers by company size', 'Employees at the follower’s company', demoList(demo.companySize)) +
      '</div>' +
      (li.stale && li.asOf ? '<p class="note">LinkedIn figures as of ' + esc(fmtDateTime(li.asOf)) + '.</p>' : '') +
      '</section>';
  }

  function renderEvents() {
    var r = R();
    var rows = (r.events || []).map(function (e) {
      return '<tr><td class="cell-main">' + esc(e.name) + '</td><td class="num">' + fmtInt(e.count) + '</td><td class="num">' + fmtInt(e.users) + '</td></tr>';
    }).join('');
    return '<div class="wrap"><details class="method"><summary>Every event recorded in this period</summary><div style="padding:0 28px 24px"><div class="table-wrap"><table><thead><tr><th>Event</th><th class="num">Count</th><th class="num">Visitors</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="3" class="empty">No events.</td></tr>') + '</tbody></table></div></div></details></div>';
  }

  function renderMethod() {
    var items = [
      ['Visitors and sessions', 'Google Analytics active users and sessions for ryplworks.com. A visitor is counted once per period, a session once per visit.'],
      ['Comparisons', 'Every change compares the selected period with the same number of days right before it. Rates show the change in percentage points.'],
      ['Leads', 'A lead is a form sent successfully (Webflow shows its success message) or a demo booked in the HubSpot calendar. Failed or abandoned forms do not count.'],
      ['Form completion', 'Successful submissions divided by visitors who clicked into the form.'],
      ['Button clicks', 'Every click on a button or link, recorded with its text, the section it sits in and what it does. Clicks that close a window are not counted.'],
      ['Engagement', 'Google Analytics engaged sessions: over 10 seconds, two or more pages, or a lead.'],
      ['LinkedIn', 'Company page analytics from the LinkedIn API. Engagement rate is reactions, comments, reposts and clicks divided by impressions.'],
      ['How values are produced', 'Pulled from each platform’s API every hour and calculated by a fixed script. No AI is used to produce any number.']
    ];
    return '<div class="wrap"><details class="method"><summary>How each metric is calculated</summary><div class="method-body">' +
      items.map(function (i) { return '<p><b>' + esc(i[0]) + '</b>' + esc(i[1]) + '</p>'; }).join('') + '</div></details></div>';
  }

  /* ---------------- behaviour ---------------- */
  function drawCharts() {
    document.querySelectorAll('.js-line').forEach(drawLine);
    document.querySelectorAll('.js-cols').forEach(drawCols);
  }

  var lastHeight = 0;
  function postHeight() {
    if (window.top === window) return;
    var foot = document.querySelector('.foot');
    var h = Math.ceil(foot ? foot.getBoundingClientRect().bottom + (window.pageYOffset || 0) : document.body.getBoundingClientRect().height);
    if (Math.abs(h - lastHeight) < 2) return;
    lastHeight = h;
    try { window.top.postMessage({ type: 'rypl-dash-height', height: h }, '*'); } catch (e) { /* no parent */ }
  }

  function render() {
    var d = state.data;
    renderMeta(d);
    if (d.live) renderLive(d.live);
    var ranges = (d.ga && d.ga.ranges) || {};
    if (!state.range || !ranges[state.range]) state.range = ranges[CFG.defaultRange] ? CFG.defaultRange : Object.keys(ranges)[0];
    if (d.ga.status !== 'ok' || !state.range) {
      app.innerHTML = '<div class="wrap">' + sectionHead('', '01', 'Overview', 'Website results will appear as soon as the Google Analytics connection is active.', 'Google Analytics', '') +
        pendingWrap(skeletonCards(2), 'Connecting to Google Analytics', 'The data source is being set up. This page fills in automatically.') + '</div>';
      postHeight();
      return;
    }
    renderRangeSeg();
    var errors = (d.errors || []).length ? '<div class="wrap"><p class="alert">Some data could not be refreshed in the last run. The latest available values are shown.</p></div>' : '';
    app.innerHTML = errors + renderOverview() + renderLeads() + renderButtons() + renderSources() + renderPages() + renderAudience() + renderLinkedIn() + renderEvents() + renderMethod();
    drawCharts();
    postHeight();
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-range]');
    if (b) {
      state.range = b.getAttribute('data-range');
      try { localStorage.setItem('ryplDash:range', state.range); } catch (err) { /* storage unavailable */ }
      app.classList.add('is-refreshing');
      requestAnimationFrame(function () { render(); setSync(hasView ? lastSync : 'live'); app.classList.remove('is-refreshing'); });
      return;
    }
    var m = e.target.closest('[data-metric]');
    if (m) { state.metric = m.getAttribute('data-metric'); rerenderKeepScroll(); return; }
    var t = e.target.closest('[data-toggle]');
    if (t) {
      if (t.getAttribute('data-toggle') === 'buttons') state.allButtons = !state.allButtons;
      else state.allPages = !state.allPages;
      rerenderKeepScroll();
    }
  });
  function rerenderKeepScroll() {
    var y = window.pageYOffset;
    render(); setSync(lastSync);
    window.scrollTo(0, y);
  }

  function showState(title, text) {
    app.innerHTML = '<div class="wrap state"><div class="state-card"><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p></div></div>';
    postHeight();
  }

  /* ---------------- data loading ----------------
     1. Show the last good data saved in this browser instantly.
     2. Fetch fresh data with a timeout and automatic retries.
     3. Never replace a working view with an error. */
  var STORE_KEY = 'ryplDash:v1:' + (API || LOCAL || '').slice(-24);
  var hasView = false, retryTimer = null, attempt = 0, lastSync = 'updating';

  function dataUrl(extra) {
    if (GAS) return extra ? 'live' : 'payload';
    if (LOCAL) return LOCAL;
    if (!API || !KEY) return null;
    return API + (API.indexOf('?') === -1 ? '?' : '&') + 'k=' + encodeURIComponent(KEY) + (extra || '');
  }
  function readSaved() { try { var t = localStorage.getItem(STORE_KEY); return t ? JSON.parse(t) : null; } catch (e) { return null; } }
  function save(d) { try { var copy = JSON.parse(JSON.stringify(d)); delete copy.live; localStorage.setItem(STORE_KEY, JSON.stringify(copy)); } catch (e) { /* storage full or unavailable */ } }
  function setSync(s) {
    lastSync = s;
    var el = document.getElementById('sync');
    if (!el) return;
    el.className = 'sync sync-' + s;
    el.textContent = s === 'live' ? 'Up to date' : s === 'updating' ? 'Updating' : 'Showing saved data, reconnecting';
  }
  function gasCall(fn, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error('timeout')); }, ms);
      google.script.run
        .withSuccessHandler(function (s) { clearTimeout(timer); try { resolve(JSON.parse(s)); } catch (e) { reject(e); } })
        .withFailureHandler(function (e) { clearTimeout(timer); reject(e); })[fn](KEY);
    });
  }
  function getJson(url, ms) {
    if (GAS) return gasCall(url === 'live' ? 'getLive' : 'getPayload', ms);
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    return fetch(url, { cache: 'no-store', redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }
  function loadLive() {
    var url = dataUrl('&part=live');
    if (!url || LOCAL) return;
    getJson(url, 15000).then(function (j) { if (j && j.live) { renderLive(j.live); postHeight(); } }).catch(function () { /* optional */ });
  }
  function scheduleRetry() {
    clearTimeout(retryTimer);
    var waits = [2000, 5000, 10000, 20000, 40000, 60000];
    retryTimer = setTimeout(load, waits[Math.min(attempt, waits.length - 1)]);
    attempt++;
  }
  /* Password gate, used when the page is served by Apps Script without a key in the URL. */
  function showLogin(msg) {
    app.innerHTML = '<div class="wrap state"><form class="state-card login" id="login" autocomplete="off">' +
      '<h2>Private dashboard</h2><p>Enter the dashboard password to see the latest results.</p>' +
      '<label for="pw">Password</label><input id="pw" type="password" required autofocus>' +
      (msg ? '<p class="login-error" role="alert">' + esc(msg) + '</p>' : '') +
      '<button class="login-btn" type="submit">Open dashboard</button></form></div>';
    postHeight();
    document.getElementById('login').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = this.querySelector('button');
      btn.disabled = true; btn.textContent = 'Checking';
      google.script.run
        .withSuccessHandler(function (k) {
          if (!k) return showLogin('That password is not right. Please try again.');
          KEY = k;
          try { localStorage.setItem('ryplDash:key', k); } catch (err) { /* storage unavailable */ }
          showState('Loading', 'Loading the latest data.');
          load();
        })
        .withFailureHandler(function () { showLogin('Could not check the password. Please try again.'); })
        .unlock(document.getElementById('pw').value);
    });
  }

  function load() {
    if (GAS && !KEY) {
      try { KEY = localStorage.getItem('ryplDash:key') || ''; } catch (e) { KEY = ''; }
      if (!KEY) return showLogin();
    }
    var url = dataUrl('');
    if (!url) { showState('Private dashboard', 'This dashboard opens from the Rypl website. Please use the link and password shared with you.'); return; }
    if (hasView) setSync('updating');
    getJson(url, 60000)
      .then(function (d) {
        if (d.error === 'unauthorized') {
          if (GAS) { try { localStorage.removeItem('ryplDash:key'); } catch (e) { /* ignore */ } KEY = ''; return showLogin(); }
          return showState('Access denied', 'The access key is not valid. Please contact Woods.');
        }
        if (d.error) throw new Error(d.error);
        attempt = 0;
        state.data = d;
        save(d);
        render();
        hasView = true;
        setSync('live');
        loadLive();
      })
      .catch(function () {
        if (hasView) setSync('stale');
        else showState('Connecting to the data source', 'This can take a few seconds. The dashboard will appear automatically.');
        scheduleRetry();
      });
  }

  document.getElementById('printBtn').addEventListener('click', function () { window.print(); });
  var rt;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { drawCharts(); postHeight(); }, 150); });
  if ('ResizeObserver' in window) new ResizeObserver(postHeight).observe(document.body);

  var saved = readSaved();
  var hasKey = !GAS || !!KEY || (function () { try { return !!localStorage.getItem('ryplDash:key'); } catch (e) { return false; } })();
  if (saved && !LOCAL && hasKey) { state.data = saved; render(); hasView = true; setSync('updating'); }
  load();
  setInterval(load, 10 * 60 * 1000);
})();
