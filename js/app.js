/*
 * BolRegister — app shell, screens and the voice flow.
 * Speak → see what was understood → confirm (read back aloud) → save → dashboard + reminder.
 */
(function () {
  'use strict';
  var P = window.BolParser, R = window.BolRules, S = window.Store;
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var hasTTS = 'speechSynthesis' in window;
  var LAT = window.BolLatency || { now: function () { return Date.now(); }, record: function () { }, summary: function () { return {}; }, clear: function () { } };
  var app = document.getElementById('app');

  var state = {
    user: null, draft: null, listening: false, rec: null, usedVoice: false, autoStart: false,
    loginUser: null, pin: '', attempts: 0, lockUntil: 0,
    q: '', filter: 'all', lastSaved: null, timerId: null, lastActive: Date.now()
  };

  /* ---------------- helpers ---------------- */
  function settings() { return S.getSettings(); }
  function lang() { return settings().lang; }
  function L(en, hi) { return lang() === 'hi' ? hi : en; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function today() { return P.util.iso(new Date()); }
  function locale() { return lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  function fmtDate(s, opts) { if (!s) return '—'; return P.util.parseISO(s).toLocaleDateString(locale(), opts || { day: 'numeric', month: 'short' }); }
  function relDay(s) {
    var n = P.util.daysBetween(today(), s);
    if (n === 0) return L('Today', 'आज');
    if (n === 1) return L('Tomorrow', 'कल');
    if (n < 0) return L(-n + (n === -1 ? ' day' : ' days') + ' overdue', -n + ' दिन से बाकी');
    return L('in ' + n + ' days', n + ' दिन में');
  }
  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  function firstGlyph(w) {
    if (!w) return '';
    if (window.Intl && Intl.Segmenter) { var it = new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(w)[Symbol.iterator]().next(); if (!it.done) return it.value.segment; }
    var m = w.match(/^[\u0900-\u097F][\u093E-\u094F\u0900-\u0903]*/); return m ? m[0] : w.charAt(0);
  }
  function initials(n) {
    var p = String(n || '?').trim().split(/\s+/);
    if (/[\u0900-\u097F]/.test(p[0])) return firstGlyph(p[0]);
    return (p[0].charAt(0) + (p[1] ? p[1].charAt(0) : '')).toUpperCase();
  }
  function monthsLabel(m) { return Math.max(1, Math.round(m)); }
  function pname(p) { return (lang() === 'hi' && p.nameHi) ? p.nameHi : p.name; }
  function village(p) { return (lang() === 'hi' && p.villageHi) ? p.villageHi : (p.village || ''); }
  function uname(u) { return lang() === 'hi' ? u.nameHi : u.name; }
  function isSup() { return state.user && state.user.role === 'supervisor'; }
  function label(group, key) { var l = R.LABELS[group][key]; return l ? l[lang() === 'hi' ? 1 : 0] : key; }

  var toastTimer;
  function toast(msg, kind) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = 'toast show ' + (kind || '');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = 'toast'; }, 3200);
  }

  /* ---------------- icons ---------------- */
  var PATHS = {
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1"/><path d="M12 18v4"/><path d="M8 22h8"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4a4 4 0 0 1 0 8"/><path d="M22 21a7 7 0 0 0-4-6.3"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    chart: '<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="5" width="3" height="13"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    speaker: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    baby: '<circle cx="12" cy="9" r="5"/><path d="M10 9h.01M14 9h.01"/><path d="M10.5 11.2a2 2 0 0 0 3 0"/><path d="M7 21a5 5 0 0 1 10 0"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 12 5 5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'
  };
  function ic(n, size) { size = size || 22; return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (PATHS[n] || '') + '</svg>'; }

  /* ---------------- patient helpers ---------------- */
  function myPatients() { return S.patientsFor(state.user); }
  function canSee(p) { return isSup() || p.ashaId === state.user.id; }
  function curMonths(p) {
    if (p.type !== 'pregnancy' || p.monthsPregnant == null) return null;
    var v = p.monthsPregnant + P.util.daysBetween(p.monthsAsOf || today(), today()) / 30.4;
    return Math.min(10, Math.round(v * 10) / 10);
  }
  /* Expected delivery date (approx.): 40 weeks ≈ 9.2 months of 30.4 days from the last recorded month.
     Shown as "≈" because it comes from the spoken month, not an LMP or scan date. */
  function edd(p) {
    if (p.type !== 'pregnancy' || p.status !== 'active' || p.monthsPregnant == null) return null;
    return P.util.addDays(p.monthsAsOf || today(), Math.round((9.2 - p.monthsPregnant) * 30.4));
  }
  function eddIn(p) { var e = edd(p); return e ? P.util.daysBetween(today(), e) : null; }
  function eddText(p) {
    var n = eddIn(p); if (n == null) return '';
    var d = fmtDate(edd(p), { day: 'numeric', month: 'short', year: 'numeric' });
    if (n < 0) return L('≈ ' + d + ' (' + (-n) + ' days past — confirm delivery status)', '≈ ' + d + ' (' + (-n) + ' दिन बीत गए — प्रसव की स्थिति पूछें)');
    return L('≈ ' + d + ' · in ' + n + ' days', '≈ ' + d + ' · ' + n + ' दिन में');
  }
  function hbnc(p) { return p.type === 'newborn' && p.status === 'active' ? R.hbncSchedule(p.birthDate, (p.visits || []).map(function (v) { return v.date; }), today(), p.homeDelivery) : []; }
  function nextVax(p) { return p.type === 'newborn' && p.status === 'active' && p.birthDate ? R.nextVaccine(p.birthDate, today()) : null; }
  function vaxText(v) { return (lang() === 'hi' ? v.hi : v.en) + ' · ' + v.doses.join(', ') + ' · ' + fmtDate(v.date) + (v.inDays === 0 ? L(' (today)', ' (आज)') : L(' (in ' + v.inDays + ' days)', ' (' + v.inDays + ' दिन में)')); }
  function vaccinesSoon(days) {
    return myPatients().filter(function (p) { var v = nextVax(p); return v && v.inDays <= (days || 7); })
      .sort(function (a, b) { return nextVax(a).inDays - nextVax(b).inDays; });
  }
  function newbornCard(p) {
    var hs = hbnc(p); if (!hs.length) return '';
    var lbl = { done: L('done', 'हो गई'), due: L('due now', 'अभी करें'), missed: L('missed', 'छूट गई'), upcoming: '' };
    var h = '<div class="card nbcare"><div class="prog-t"><span>' + L('HBNC home visits (MoHFW schedule)', 'HBNC गृह-भेंट (सरकारी शेड्यूल)') + '</span><b>' + hs.filter(function (x) { return x.status === 'done'; }).length + ' / ' + hs.length + '</b></div><div class="hb-row">' +
      hs.map(function (x) { return '<span class="hb ' + x.status + '"><b>' + L('Day ', 'दिन ') + x.day + '</b><small>' + (lbl[x.status] || fmtDate(x.date)) + '</small></span>'; }).join('') + '</div>';
    var vs = R.vaccineSchedule(p.birthDate, today());
    h += '<div class="prog-t vx-t"><span>' + ic('shield', 15) + ' ' + L('Vaccines due (UIP) — confirm on the MCP card', 'टीके (UIP) — MCP कार्ड से मिलाएं') + '</span></div><div class="vx">' +
      vs.map(function (v) {
        var st = v.inDays > 7 ? 'later' : v.inDays >= 0 ? 'soon' : 'past';
        return '<div class="vx-i ' + st + '"><b>' + esc(lang() === 'hi' ? v.hi : v.en) + '</b><span>' + esc(v.doses.join(', ')) + '</span><em>' + esc(fmtDate(v.date)) + (st === 'past' ? L(' · check given', ' · दिया या नहीं जांचें') : st === 'soon' ? L(' · due soon', ' · जल्द') : '') + '</em>' + (v.note && st === 'past' ? '<small>' + esc(L(v.note[0], v.note[1])) + '</small>' : '') + '</div>';
      }).join('') + '</div></div>';
    return h;
  }
  function deliveriesSoon(days) {
    return myPatients().filter(function (p) { var n = eddIn(p); return n != null && n <= (days || 30); })
      .sort(function (a, b) { return eddIn(a) - eddIn(b); });
  }
  function nbDays(p) { return p.birthDate ? P.util.daysBetween(p.birthDate, today()) : null; }
  function lastVisit(p) { return p.visits && p.visits.length ? p.visits[p.visits.length - 1] : null; }
  function attention(p) {
    if (p.status !== 'active') return null;
    var v = lastVisit(p); if (!v || !v.flags || !v.flags.length) return null;
    if (p.reviewedAt && p.reviewedAt >= v.date) return null;
    return R.level(v.flags);
  }
  function dueState(p) {
    if (!p.nextVisit || p.status !== 'active') return null;
    var n = P.util.daysBetween(today(), p.nextVisit);
    return n < 0 ? 'overdue' : n === 0 ? 'today' : n <= 7 ? 'soon' : 'later';
  }
  function subline(p) {
    var parts = [];
    if (p.status === 'delivered') parts.push(L('Delivered', 'प्रसव हो गया'));
    else if (p.type === 'pregnancy') { var m = curMonths(p); if (m != null) parts.push(L(monthsLabel(m) + ' months pregnant', monthsLabel(m) + ' महीने की गर्भवती')); }
    else { var d = nbDays(p); parts.push(L('Newborn · ' + d + ' days', 'नवजात · ' + d + ' दिन')); }
    if (village(p)) parts.push(village(p));
    return parts.join(' · ');
  }
  function avatar(p, cls) {
    return '<div class="avatar ' + (p.type === 'newborn' ? 'nb ' : '') + (cls || '') + '">' + (p.type === 'newborn' ? ic('baby', 20) : esc(initials(pname(p)))) + '</div>';
  }
  function dueChip(p) {
    var d = dueState(p); if (!d) return '';
    return '<span class="chip due-' + d + '">' + esc(d === 'later' ? fmtDate(p.nextVisit) : relDay(p.nextVisit)) + '</span>';
  }
  function pRow(p, extra) {
    var a = attention(p);
    return '<a class="prow" href="#/patient/' + p.id + '">' + avatar(p) +
      '<div class="pinfo"><div class="pname">' + esc(pname(p)) + (a ? ' <span class="dot ' + a + '" title="needs attention"></span>' : '') + '</div>' +
      '<div class="psub">' + esc(extra || subline(p)) + '</div></div>' + dueChip(p) + '</a>';
  }
  function maskPhone(ph) { return ph ? '•••••• ' + String(ph).slice(-4) : '—'; }
  function reminderBuckets() {
    var b = { overdue: [], today: [], soon: [], attention: [] };
    myPatients().forEach(function (p) {
      var d = dueState(p);
      if (d === 'overdue') b.overdue.push(p); else if (d === 'today') b.today.push(p); else if (d === 'soon') b.soon.push(p);
      if (attention(p)) b.attention.push(p);
    });
    b.overdue.sort(function (x, y) { return x.nextVisit < y.nextVisit ? -1 : 1; });
    b.soon.sort(function (x, y) { return x.nextVisit < y.nextVisit ? -1 : 1; });
    b.attention.sort(function (x, y) { return attention(x) === 'urgent' ? -1 : attention(y) === 'urgent' ? 1 : 0; });
    return b;
  }
  function visitReason(p) {
    if (p.type === 'newborn') return L('Newborn home visit (HBNC)', 'नवजात गृह-भेंट (HBNC)');
    var m = curMonths(p);
    return m >= 8 ? L('ANC check · near delivery', 'ANC जांच · प्रसव नज़दीक') : L('ANC check-up', 'ANC जांच');
  }

  /* ---------------- shell ---------------- */
  function shell(o, body) {
    var b = reminderBuckets(); var badge = b.overdue.length + b.today.length;
    var head = '<header class="topbar">' +
      (o.back ? '<button class="icon-btn" data-act="back" aria-label="' + L('Back', 'वापस') + '">' + ic('back') + '</button>'
              : (o.title ? '' : '<div class="brand-mini"><span class="bm-logo">' + ic('mic', 16) + '</span>BolRegister</div>')) +
      '<h1 class="top-title">' + esc(o.title || '') + '</h1>' +
      '<div class="top-actions"><button class="lang-btn" data-act="toggleLang" aria-label="Language">' + (lang() === 'hi' ? 'EN' : 'हि') + '</button>' +
      '<a class="icon-btn" href="#/settings" aria-label="' + L('Settings', 'सेटिंग्स') + '">' + ic('gear') + '</a></div></header>';
    var demo = '<div class="demo-strip">' + ic('shield', 13) + ' ' + L('Prototype · demo data · saved only on this device', 'प्रोटोटाइप · डेमो डेटा · सिर्फ़ इसी डिवाइस पर सेव') + '</div>';
    var nav = o.nav === false ? '' :
      '<nav class="bottomnav">' +
      navItem('home', '#/home', ic('home'), L('Home', 'होम'), o.active) +
      navItem('patients', '#/patients', ic('users'), L('Patients', 'मरीज़'), o.active) +
      '<a class="nav-mic" href="#/record" data-act="micNav" aria-label="' + L('Record a visit', 'विज़िट रिकॉर्ड करें') + '">' + ic('mic', 28) + '</a>' +
      navItem('reminders', '#/reminders', ic('bell') + (badge ? '<i class="nbadge">' + badge + '</i>' : ''), L('Reminders', 'रिमाइंडर'), o.active) +
      navItem('dashboard', '#/dashboard', ic('chart'), L('Dashboard', 'डैशबोर्ड'), o.active) + '</nav>';
    return head + demo + '<main class="view ' + (o.cls || '') + (o.nav === false ? ' no-nav' : '') + '">' + body + '</main>' + nav;
  }
  function navItem(k, href, icon, text, active) {
    return '<a class="nav-item ' + (active === k ? 'on' : '') + '" href="' + href + '"><span class="ni">' + icon + '</span><span>' + esc(text) + '</span></a>';
  }

  /* ================= SCREENS ================= */
  var V = {};

  /* ---------- login ---------- */
  function lockRemaining() { var r = Math.ceil((state.lockUntil - Date.now()) / 1000); return r > 0 ? r : 0; }
  V.login = {
    full: true,
    render: function () {
      var h = '<div class="login"><div class="login-top"><button class="lang-btn wide" data-act="toggleLang">' + (lang() === 'hi' ? 'English' : 'हिंदी') + '</button></div>' +
        '<div class="brand-big"><div class="logo">' + ic('mic', 42) + '</div><h1>BolRegister</h1><p>' + L('Speak the visit. The register fills itself.', 'बोलिए — रजिस्टर अपने आप भरेगा।') + '</p></div>';
      if (!state.loginUser) {
        h += '<div class="quick"><p><b>' + L('Judging? Try it in one tap', 'जल्दी आज़माएं — एक टैप में') + '</b></p><div class="btn-row">' +
          '<button class="btn primary" data-act="quickLogin" data-id="asha1">' + ic('mic', 18) + ' ' + L('Try as ASHA', 'आशा के रूप में') + '</button>' +
          '<button class="btn ghost" data-act="quickLogin" data-id="anm1">' + ic('chart', 18) + ' ' + L('Try as ANM', 'ANM के रूप में') + '</button></div></div>';
        h += '<h2 class="lbl">' + L('Choose your profile', 'अपनी प्रोफ़ाइल चुनें') + '</h2><div class="user-list">' +
          S.users().map(function (u) {
            return '<button class="user-card" data-act="pickUser" data-id="' + u.id + '"><span class="avatar ' + (u.role === 'supervisor' ? 'sup' : '') + '">' + esc(initials(u.name)) + '</span>' +
              '<span class="uc-t"><b>' + esc(uname(u)) + '</b><small>' + esc(lang() === 'hi' ? u.areaHi : u.area) + '</small></span>' + ic('back', 18).replace('class="ic"', 'class="ic flip"') + '</button>';
          }).join('') + '</div>';
      } else {
        var u = S.user(state.loginUser), lock = lockRemaining();
        h += '<div class="pin-box"><p class="pin-for">' + L('Enter 4-digit PIN for', '4 अंकों का PIN डालें —') + ' <b>' + esc(uname(u)) + '</b></p>' +
          '<div class="pin-dots" id="pinDots">' + [0, 1, 2, 3].map(function (i) { return '<span class="' + (i < state.pin.length ? 'on' : '') + '"></span>'; }).join('') + '</div>' +
          '<p class="pin-err" id="pinErr">' + (lock ? L('Too many wrong tries. Wait ' + lock + 's.', 'बहुत गलत प्रयास। ' + lock + ' सेकंड रुकें।') : '') + '</p>' +
          '<div class="keypad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'del'].map(function (k) {
            if (k === 'back') return '<button class="key ghost" data-act="pickUser" data-id="" aria-label="change profile">' + ic('users', 20) + '</button>';
            return '<button class="key" data-act="pinKey" data-k="' + k + '">' + (k === 'del' ? '⌫' : k) + '</button>';
          }).join('') + '</div></div>';
      }
      h += '<p class="demo-note">' + ic('lock', 13) + ' ' + L('Demo PINs', 'डेमो PIN') + ': Kamla <b>1234</b> · Radha <b>2345</b> · ANM Meena <b>9999</b></p></div>';
      return h;
    }
  };

  /* ---------- home ---------- */
  V.home = {
    render: function () {
      var b = reminderBuckets(), u = state.user;
      var hr = new Date().getHours();
      var greet = hr < 12 ? L('Good morning', 'सुप्रभात') : hr < 17 ? L('Good afternoon', 'नमस्ते') : L('Good evening', 'शुभ संध्या');
      var h = '<section class="hello"><p>' + greet + ',</p><h2>' + esc(uname(u)) + '</h2><small>' + esc(lang() === 'hi' ? u.areaHi : u.area) + '</small></section>' +
        '<section class="mic-hero-wrap"><button class="mic-hero" data-act="startRecord" aria-label="' + L('Tap and speak', 'टैप करके बोलें') + '"><span class="pulse"></span>' + ic('mic', 54) + '</button>' +
        '<p class="mic-caption">' + L('Tap & speak the visit update', 'टैप करें और विज़िट की जानकारी बोलें') + '</p>' +
        '<a class="link small" href="#/record" data-act="typeMode">' + ic('keyboard', 16) + ' ' + L('or type instead', 'या टाइप करें') + '</a>' +
        '<a class="ask-pill" href="#/ask">' + ic('speaker', 18) + '<span><b>' + L('Ask by voice', 'बोलकर पूछें') + ' <span class="ai-badge mini">' + ic('spark', 11) + ' AI</span></b><small>' + L('“Whose house today?” · “Plan my week”', '“आज किसके घर जाना है?” · “इस हफ़्ते का प्लान”') + '</small></span></a></section>' +
        tourCard() +
        '<section class="stat-row">' +
        statCard('#/reminders', b.today.length, L('Due today', 'आज की विज़िट'), 'blue', 'calendar') +
        statCard('#/reminders', b.overdue.length, L('Overdue', 'बाकी विज़िट'), 'amber', 'clock') +
        statCard('#/patients?f=attention', b.attention.length, L('Need attention', 'ध्यान दें'), 'red', 'alert') + '</section>';
      var list = b.overdue.concat(b.today).slice(0, 5);
      h += '<section class="card"><div class="card-h"><h3>' + L('Visits to do', 'करने वाली विज़िट') + '</h3><a href="#/reminders" class="link small">' + L('All', 'सभी') + '</a></div>' +
        (list.length ? list.map(function (p) { return pRow(p, visitReason(p) + ' · ' + village(p)); }).join('') : '<p class="empty">' + L('All caught up for today 🎉', 'आज की सारी विज़िट पूरी 🎉') + '</p>') + '</section>' +
        '<section class="tip"><b>' + L('Try saying', 'ऐसे बोलें') + ':</b> ' + esc(L('“Sunita, 7 months pregnant, BP 130/90, gave iron tablets, next visit in two weeks.”', '“सुनीता, सात महीने की गर्भवती, बीपी 130 बटा 90, आयरन की गोलियां दीं, अगली विज़िट दो हफ्ते बाद।”')) + '</section>';
      return shell({ active: 'home' }, h);
    }
  };
  function tourCard() {
    try { if (localStorage.getItem('bolregister.tourDone')) return ''; } catch (e) { }
    return '<section class="card tour"><div class="card-h"><h3>' + ic('mic', 18) + ' ' + L('60-second tour', '60 सेकंड का टूर') + '</h3><button class="link small" data-act="tourDone">' + L('Got it', 'ठीक है') + '</button></div><ol>' +
      '<li>' + L('Tap the big mic and speak a visit update (Hindi or English). No mic? Use “type instead” → Demo sentences.', 'बड़ा माइक दबाकर विज़िट की जानकारी बोलें (हिंदी या English)। माइक नहीं? “टाइप करें” → डेमो वाक्य।') + '</li>' +
      '<li>' + L('Listen to the read-back, confirm any yellow field, then save.', 'पढ़कर सुनाई गई जानकारी सुनें, पीले बॉक्स की पुष्टि करें, सेव करें।') + '</li>' +
      '<li>' + L('See the reminder, send it on WhatsApp, and open the Dashboard.', 'रिमाइंडर देखें, WhatsApp पर भेजें, और डैशबोर्ड खोलें।') + '</li></ol></section>';
  }
  function waLink(p, dateIso) {
    var asha = S.user(p.ashaId) || state.user;
    var nm = p.type === 'newborn' ? (p.motherNameHi || p.motherName || p.nameHi || p.name) : (p.nameHi || p.name);
    var d = P.util.parseISO(dateIso).toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long' });
    var msg = 'नमस्ते ' + nm + ' जी, ' + (p.type === 'newborn' ? 'आपके शिशु की अगली जांच ' : 'आपकी अगली जांच ') + d + ' को है। कृपया घर पर रहें। — ' + (asha ? asha.nameHi : '') + ' (आशा)';
    var ph = String(p.phone || '').replace(/\D/g, '');
    return 'https://wa.me/' + (ph.length === 10 ? '91' + ph : '') + '?text=' + encodeURIComponent(msg);
  }
  function waBtn(p, dateIso, cls) {
    if (!dateIso) return '';
    var wa = waLink(p, dateIso), body = decodeURIComponent((wa.split('?text=')[1] || ''));
    var ph = String(p.phone || '').replace(/\D/g, '');
    var sms = 'sms:' + (ph.length === 10 ? '+91' + ph : ph) + '?&body=' + encodeURIComponent(body);
    return '<div class="rem-row ' + (cls || '') + '"><a class="btn wa" target="_blank" rel="noopener" href="' + esc(wa) + '">' + ic('phone', 18) + ' ' + L('WhatsApp reminder', 'WhatsApp रिमाइंडर') + '</a>' +
      '<a class="btn ghost sms" href="' + esc(sms) + '">' + ic('chat', 18) + ' ' + L('SMS (no smartphone)', 'SMS (साधारण फ़ोन)') + '</a></div>';
  }
  function statCard(href, n, text, color, icon) {
    return '<a class="stat ' + color + '" href="' + href + '"><span class="st-ic">' + ic(icon, 18) + '</span><b>' + n + '</b><span>' + esc(text) + '</span></a>';
  }

  /* ---------- record ---------- */
  var SAMPLES = [
    'Sunita, 7 months pregnant, BP 130/90, gave iron tablets, next visit in two weeks.',
    'सुनीता, सात महीने की गर्भवती, बीपी 130 बटा 90, आयरन की गोलियां दीं, अगली विज़िट दो हफ्ते बाद।',
    'Rekha 8 mahine pregnant hai, BP 150 by 100, sar dard aur sujan hai, PHC refer kiya, agli visit 3 din baad',
    'Meera ka baby 12 din ka hai, weight 2.4 kg, doodh pee raha hai, BCG tika laga, next visit in 1 week',
    'Priya Sahu, new registration, 22 saal, 3 mahine pregnant, Hb 9.5, iron aur calcium di, agli visit 1 mahine baad'
  ];
  V.record = {
    render: function (args) {
      var pre = args[0] ? S.patient(args[0]) : null;
      var vl = settings().voiceLang;
      var h = '<div class="record">' +
        (pre ? '<div class="for-patient">' + avatar(pre, 'sm') + '<span>' + L('Recording visit for', 'विज़िट रिकॉर्ड —') + ' <b>' + esc(pname(pre)) + '</b></span></div>' : '') +
        '<div class="seg small" role="group" aria-label="voice language"><button class="' + (vl === 'hi' ? 'on' : '') + '" data-act="voiceLang" data-v="hi">हिंदी</button><button class="' + (vl === 'en' ? 'on' : '') + '" data-act="voiceLang" data-v="en">English</button></div>' +
        (!SR ? '<div class="banner warn">' + ic('alert', 16) + ' ' + L('Live speech recognition is not available in this browser. Demo mode: type or pick a sample sentence below. (Use Chrome for voice.)', 'इस ब्राउज़र में आवाज़ पहचान उपलब्ध नहीं। डेमो मोड: नीचे टाइप करें या उदाहरण चुनें। (आवाज़ के लिए Chrome इस्तेमाल करें)') + '</div>' : '') +
        '<div class="mic-wrap" id="micWrap"><span class="ring r1"></span><span class="ring r2"></span><span class="ring r3"></span>' +
        '<button class="mic-big" data-act="toggleListen" id="micBtn" aria-label="' + L('Start or stop recording', 'रिकॉर्डिंग शुरू / बंद') + '">' + ic('mic', 52) + '</button></div>' +
        '<div class="rec-status" id="recStatus">' + (SR ? L('Tap the mic and speak', 'माइक दबाएं और बोलें') : L('Type the visit update below', 'नीचे विज़िट की जानकारी लिखें')) + '</div>' +
        '<div class="wave" id="wave"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
        '<div class="rec-timer" id="recTimer">00:00</div>' +
        '<label class="ta-label" for="transcript">' + L('What we heard (you can edit)', 'जो सुना गया (बदल सकते हैं)') + '</label>' +
        '<textarea id="transcript" rows="4" placeholder="' + esc(L('e.g. Sunita, 7 months pregnant, BP 130/90, gave iron tablets, next visit in two weeks', 'जैसे: सुनीता, सात महीने की गर्भवती, बीपी 130 बटा 90, आयरन दी, अगली विज़िट दो हफ्ते बाद')) + '"></textarea>' +
        '<button class="btn primary block" data-act="process" data-pid="' + (pre ? pre.id : '') + '">' + L('Extract details', 'जानकारी निकालें') + ' →</button>' +
        '<details class="samples"><summary>' + ic('keyboard', 16) + ' ' + L('Demo sentences (text fallback)', 'डेमो वाक्य (टेक्स्ट विकल्प)') + '</summary>' +
        SAMPLES.map(function (s, i) { return '<button class="sample" data-act="sample" data-i="' + i + '">' + esc(s) + '</button>'; }).join('') + '</details>' +
        '<div class="processing" id="processing" hidden><div class="proc-card"><div class="spinner"></div><h3>' + L('Understanding the update…', 'जानकारी समझ रहे हैं…') + '</h3><ul id="procSteps">' +
        [L('Transcript received', 'बोली गई बात मिली'), L('Finding the patient', 'मरीज़ ढूंढ रहे हैं'), L('Reading BP, Hb, weight, dates', 'बीपी, Hb, वजन, तारीख पढ़ रहे हैं'), L('AI cross-check', 'AI से दोबारा जांच'), L('Checking risk rules', 'जोखिम नियम जांच रहे हैं')]
          .map(function (s) { return '<li>' + ic('check', 14) + ' ' + esc(s) + '</li>'; }).join('') + '</ul></div></div>' +
        '</div>';
      return shell({ title: L('Record visit', 'विज़िट रिकॉर्ड करें'), back: true, nav: false, cls: 'rec-view' }, h);
    },
    mount: function () {
      state.usedVoice = false;
      if (state.autoStart && SR) { state.autoStart = false; setTimeout(startListening, 250); }
      else if (state.typeMode || !SR) { state.typeMode = false; var ta = document.getElementById('transcript'); if (ta && !SR) ta.focus(); }
      state.autoStart = false;
    },
    unmount: function () { stopListening(true); }
  };

  function setRecUI(mode, msg) {
    var w = document.getElementById('micWrap'), st = document.getElementById('recStatus'), wave = document.getElementById('wave');
    if (!w) return;
    w.className = 'mic-wrap ' + mode; if (wave) wave.className = 'wave ' + mode;
    var btn = document.getElementById('micBtn'); if (btn) btn.innerHTML = ic(mode === 'listening' ? 'stop' : 'mic', 52);
    if (st) st.textContent = msg || '';
  }
  function startTimer() {
    var t0 = Date.now(), el = document.getElementById('recTimer');
    clearInterval(state.timerId);
    state.timerId = setInterval(function () {
      var s = Math.floor((Date.now() - t0) / 1000);
      if (el) el.textContent = ('0' + Math.floor(s / 60)).slice(-2) + ':' + ('0' + s % 60).slice(-2);
      if (s >= 90) stopListening();
    }, 250);
  }
  function startListening() {
    if (!SR) { toast(L('Voice not supported here — please type.', 'यहां आवाज़ उपलब्ध नहीं — कृपया टाइप करें।'), 'warn'); return; }
    if (hasTTS) speechSynthesis.cancel();
    var ta = document.getElementById('transcript'); if (!ta) return;
    var r = new SR();
    r.lang = settings().voiceLang === 'hi' ? 'hi-IN' : 'en-IN';
    r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    var base = ta.value.trim() ? ta.value.trim() + ' ' : '', finalText = '', gotAny = false;
    r.onstart = function () { setRecUI('listening', L('Listening… speak naturally', 'सुन रहे हैं… आराम से बोलें')); startTimer(); };
    r.onspeechstart = function () { state.speechEndAt = null; setRecUI('listening speaking', L('Listening…', 'सुन रहे हैं…')); };
    r.onspeechend = function () { state.speechEndAt = LAT.now(); };
    r.onresult = function (e) {
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += t + ' '; else interim += t;
      }
      gotAny = true; state.usedVoice = true;
      ta.value = (base + finalText + interim).replace(/\s+/g, ' ').trim();
    };
    r.onerror = function (e) {
      var msg = {
        'not-allowed': L('Microphone permission denied. Allow mic access or type below.', 'माइक की अनुमति नहीं मिली। अनुमति दें या नीचे टाइप करें।'),
        'service-not-allowed': L('Microphone permission denied. Allow mic access or type below.', 'माइक की अनुमति नहीं मिली। अनुमति दें या नीचे टाइप करें।'),
        'no-speech': L('Didn\'t hear anything. Tap the mic and try again.', 'कुछ सुनाई नहीं दिया। दोबारा माइक दबाकर बोलें।'),
        'network': L('Speech service needs internet. Use the text box below (demo mode).', 'आवाज़ सेवा के लिए इंटरनेट चाहिए। नीचे टाइप करें (डेमो मोड)।'),
        'audio-capture': L('No microphone found. Please type below.', 'माइक नहीं मिला। नीचे टाइप करें।')
      }[e.error];
      if (msg) toast(msg, 'warn');
    };
    r.onend = function () {
      var wasListening = state.listening;
      if (state.speechEndAt && gotAny) { LAT.record('stt_final', LAT.now() - state.speechEndAt, r.lang); state.turnStart = state.speechEndAt; }
      state.speechEndAt = null;
      state.listening = false; state.rec = null; clearInterval(state.timerId);
      setRecUI('idle', ta.value.trim() ? L('Got it! Review below or tap the mic to add more', 'मिल गया! नीचे देखें या और जोड़ने के लिए माइक दबाएं') : L('Tap the mic and speak', 'माइक दबाएं और बोलें'));
      if (wasListening && gotAny && ta.value.trim()) processTranscript(document.querySelector('[data-act="process"]').getAttribute('data-pid'));
    };
    state.rec = r; state.listening = true;
    try { r.start(); } catch (e) { state.listening = false; toast(L('Could not start the microphone.', 'माइक शुरू नहीं हुआ।'), 'warn'); }
  }
  function stopListening(silent) {
    clearInterval(state.timerId);
    if (state.rec) {
      if (silent) { state.listening = false; try { state.rec.abort(); } catch (e) { } }
      else { if (!state.speechEndAt) state.speechEndAt = LAT.now(); try { state.rec.stop(); } catch (e) { } setRecUI('processing', L('Processing…', 'प्रोसेस हो रहा है…')); }
    }
  }

  function processTranscript(pid) {
    var ta = document.getElementById('transcript');
    var text = (ta && ta.value || '').trim();
    if (!text) { toast(L('Please speak or type the visit update first.', 'पहले विज़िट की जानकारी बोलें या लिखें।'), 'warn'); return; }
    var tParse = LAT.now();
    var r = P.parse(text, { patients: myPatients(), today: today(), patientId: pid || null });
    LAT.record('extract', LAT.now() - tParse);
    if (!state.usedVoice) state.turnStart = null;  // typed notes are not a voice turn
    state.draft = draftFromParse(r);
    state.draft.source = state.usedVoice ? 'voice' : 'text';
    var ov = document.getElementById('processing');
    var draft = state.draft, t0 = Date.now();
    var lis = ov ? ov.querySelectorAll('li') : [];
    function tick(i, cls) { if (lis[i]) lis[i].classList.add(cls || 'done'); }
    if (ov) { ov.hidden = false; [0, 1, 2].forEach(function (i) { setTimeout(function () { tick(i); }, 60 + i * 110); }); }
    var names = [];
    var pp = draft.patientId ? S.patient(draft.patientId) : null;
    if (pp) [pp.name, pp.nameHi, pp.motherName, pp.motherNameHi].forEach(function (n) { if (n) n.split(/\s+/).forEach(function (w) { names.push(w, w.toLowerCase()); }); });
    else if (draft.name) draft.name.split(/\s+/).forEach(function (w) { names.push(w, w.toLowerCase()); });
    var tAi = LAT.now();
    var ai = window.BolAI ? window.BolAI.extract(text, names) : Promise.resolve({ engine: null });
    ai.then(function (res) {
      if (res && res.engine) LAT.record('ai_check', LAT.now() - tAi, res.engine);
      if (state.draft !== draft) return;
      if (res && res.engine && res.data) crossCheck(draft, res);
      else draft.aiStatus = res && res.engine ? 'failed' : 'off';
    }).catch(function () { draft.aiStatus = 'failed'; }).then(function () {
      if (state.draft !== draft) return;
      tick(3, draft.ai ? 'done' : 'skip'); tick(4);
      // Keep the step animation readable but short: it used to hold for 1.15 s, which the latency log showed
      // was most of the pause before the app spoke back.
      setTimeout(function () { go('#/review'); }, Math.max(80, 450 - (Date.now() - t0)));
    });
  }

  /* Compare on-device extraction with the AI's independent extraction. Never auto-confirms:
     agreement only adds a ✓; anything AI-only or conflicting becomes a yellow field. */
  function crossCheck(d, res) {
    var a = res.data, today0 = today();
    d.ai = { engine: res.engine, agreed: [], added: [], differ: [] };
    d.aiNote = {};
    function flagField(k, kind, note) { d.ai[kind === 'ai_added' ? 'added' : 'differ'].push(k); d.uncertain[k] = kind; if (note != null) d.aiNote[k] = note; delete d.confirmed[k]; }
    function cmp(k, rv, av, tol) {
      if (av == null) return;
      if (rv == null) { d[k] = av; flagField(k, 'ai_added'); }
      else if (Math.abs(rv - av) <= tol) d.ai.agreed.push(k);
      else flagField(k, 'ai_differ', av);
    }
    if (d.type === 'pregnancy') {
      cmp('months', d.months, a.months_pregnant, 0.6);
      cmp('hb', d.hb, a.hb, 0.15);
      cmp('weight', d.weight, a.weight_kg, 0.6);
      if (a.bp_systolic && a.bp_diastolic) {
        if (!d.sys || !d.dia) { d.sys = a.bp_systolic; d.dia = a.bp_diastolic; flagField('bp', 'ai_added'); }
        else if (d.sys === a.bp_systolic && d.dia === a.bp_diastolic) d.ai.agreed.push('bp');
        else flagField('bp', 'ai_differ', a.bp_systolic + '/' + a.bp_diastolic);
      }
    } else {
      cmp('nbDays', d.nbDays, a.baby_age_days, 0.5);
      cmp('weight', d.weight, a.weight_kg, 0.06);
      cmp('temp', d.temp, a.temperature_c, 0.25);
    }
    if (a.next_visit_in_days) {
      var aiDate = P.util.addDays(today0, Math.round(a.next_visit_in_days));
      if (d.uncertain.nextVisit === 'suggested') { d.nextVisit = aiDate; flagField('nextVisit', 'ai_added'); }
      else if (d.nextVisit === aiDate) d.ai.agreed.push('nextVisit');
      else flagField('nextVisit', 'ai_differ', aiDate);
    }
    ['actions', 'symptoms'].forEach(function (g) {
      var extra = (a[g] || []).filter(function (k) { return d[g].indexOf(k) < 0 && (g !== 'actions' || actionKeys(d.type).indexOf(k) >= 0) && (g !== 'symptoms' || symptomKeys(d.type).indexOf(k) >= 0); });
      var same = d[g].length && d[g].every(function (k) { return (a[g] || []).indexOf(k) >= 0; });
      if (extra.length) { extra.forEach(function (k) { d[g].push(k); }); flagField(g, 'ai_added', extra); }
      else if (same) d.ai.agreed.push(g);
    });
    if (d.patientId || d.name) { /* name is never sent to AI */ }
    d.aiStatus = 'ok';
  }

  /* ---------- draft / review ---------- */
  function suggestGap(d) {
    if (d.type === 'newborn') {
      var days = d.nbDays || 0, sched = [3, 7, 14, 21, 28, 42];
      for (var i = 0; i < sched.length; i++) if (sched[i] > days) return sched[i] - days;
      return 30;
    }
    var m = d.months || 0; return m >= 8 ? 7 : m >= 7 ? 14 : 30;
  }
  function draftFromParse(r) {
    var d = {
      patientId: r.patientId, isNew: r.isNewPatient, name: r.name, motherName: r.motherName || '', village: '', type: r.type,
      months: r.monthsPregnant, sys: r.bp ? r.bp.sys : null, dia: r.bp ? r.bp.dia : null, hb: r.hb, weight: r.weight, temp: r.temp,
      age: r.age, nbDays: r.newbornAgeDays, actions: r.actions.slice(), symptoms: r.symptoms.slice(), nextVisit: r.nextVisitDate,
      transcript: r.transcript, uncertain: {}, confirmed: {}, notes: {}
    };
    for (var k in r.uncertain) d.uncertain[k] = r.uncertain[k];
    if (!r.patientId && r.missing.indexOf('name') >= 0) { d.isNew = true; d.uncertain.name = 'name_missing'; }
    var p = d.patientId ? S.patient(d.patientId) : null;
    if (p && d.type === 'pregnancy' && d.months == null) { var cm = curMonths(p); if (cm) { d.months = monthsLabel(cm); d.notes.months = 'record'; } }
    if (p && d.type === 'newborn' && d.nbDays == null) { d.nbDays = nbDays(p); d.notes.nbDays = 'record'; }
    if (!d.nextVisit) { d.nextVisit = P.util.addDays(today(), suggestGap(d)); d.uncertain.nextVisit = 'suggested'; }
    return d;
  }
  function pendingCount(d) { var n = 0; for (var k in d.uncertain) if (!d.confirmed[k]) n++; return n; }
  function toRec(d) {
    var p = d.patientId ? S.patient(d.patientId) : null;
    return { type: d.type, bp: d.sys && d.dia ? { sys: d.sys, dia: d.dia } : null, hb: d.hb, weight: d.weight, temp: d.temp, age: d.age || (p && p.age) || null, symptoms: d.symptoms };
  }
  function evalDraft(d) { return R.evaluate(toRec(d), { thresholds: settings().thresholds }); }
  function reason(k) {
    var m = {
      name_new: L('New name — not in your register. Check the spelling.', 'नया नाम — रजिस्टर में नहीं है। स्पेलिंग जांचें।'),
      name_missing: L('No name heard. Type the name or pick a patient.', 'नाम सुनाई नहीं दिया। नाम लिखें या मरीज़ चुनें।'),
      name_fuzzy: L('Closest match to the name heard. Is this the right person?', 'सुने गए नाम से मिलता-जुलता। क्या यही मरीज़ है?'),
      name_ambiguous: L('More than one patient has this name. Pick the right one.', 'इस नाम के एक से ज़्यादा मरीज़। सही चुनें।'),
      months_no_kw: L('Heard a month count — confirm it is months of pregnancy.', 'महीने सुने — पुष्टि करें कि यह गर्भ के महीने हैं।'),
      months_range: L('Unusual value — please check.', 'असामान्य संख्या — जांचें।'),
      bp_no_kw: L('Numbers looked like BP but “BP” was not said.', 'संख्या बीपी जैसी लगी, पर “बीपी” नहीं बोला गया।'),
      bp_range: L('Unusual BP reading — please re-check.', 'असामान्य बीपी — दोबारा जांचें।'),
      hb_range: L('Unusual Hb value — please check.', 'असामान्य Hb — जांचें।'),
      weight_unit: L('Weight unit unclear — converted to kg, please check.', 'वजन की इकाई साफ़ नहीं — किलो में बदला, जांचें।'),
      weight_range: L('Unusual weight — please check.', 'असामान्य वजन — जांचें।'),
      temp_f: L('Converted from °F to °C — please check.', '°F से °C में बदला — जांचें।'),
      suggested: L('Not spoken — suggested from the visit schedule.', 'बोला नहीं गया — विज़िट शेड्यूल से सुझाया गया।'),
      ai_added: L('Added by AI cross-check (on-device engine missed it). Please confirm.', 'AI जांच ने जोड़ा (ऑन-डिवाइस इंजन से छूटा था)। पुष्टि करें।'),
      ai_differ: L('AI cross-check heard something different. Which is right?', 'AI जांच ने कुछ और सुना। कौन सही है?')
    };
    return m[k] || L('Please confirm', 'पुष्टि करें');
  }
  function aiValueText(key) {
    var d = state.draft, v = d.aiNote && d.aiNote[key];
    if (v == null) return '';
    if (key === 'nextVisit') return fmtDate(v, { day: 'numeric', month: 'long' });
    if (key === 'actions' || key === 'symptoms') return v.map(function (k) { return label(key, k); }).join(', ');
    return String(v);
  }
  function numInput(name, val, min, max, step) {
    return '<input type="number" inputmode="decimal" name="' + name + '" value="' + (val == null ? '' : esc(val)) + '" min="' + min + '" max="' + max + '" step="' + step + '" placeholder="—">';
  }
  function uncBlock(d, key) {
    if (!d.uncertain[key] || d.confirmed[key]) return '';
    var kind = d.uncertain[key], av = aiValueText(key);
    var txt = reason(kind) + (av ? (kind === 'ai_differ' ? L(' AI heard: ', ' AI ने सुना: ') : ' ') + av : '');
    return '<div class="unc"><span>' + ic('alert', 14) + ' ' + esc(txt) + '</span><div class="unc-btns"><button type="button" class="ok-btn" data-act="confirmField" data-f="' + key + '">' + ic('check', 14) + ' ' +
      (kind === 'ai_differ' ? L('Keep mine', 'मेरा सही है') : L('Correct', 'सही है')) + '</button>' +
      (kind === 'ai_differ' ? '<button type="button" class="ok-btn" data-act="useAi" data-f="' + key + '">' + ic('refresh', 14) + ' ' + L('Use AI value', 'AI वाला लें') + '</button>' : '') + '</div></div>';
  }
  function aiTag(key) { var d = state.draft; return d.ai && d.ai.agreed.indexOf(key) >= 0 ? ' <span class="ai-ok" title="AI cross-check agreed">' + ic('check', 11) + ' AI</span>' : ''; }
  function field(key, lbl, input, note) {
    var d = state.draft, u = d.uncertain[key] && !d.confirmed[key];
    return '<div class="field ' + (u ? 'uncertain' : '') + '" data-field="' + key + '"><label>' + esc(lbl) + aiTag(key) + '</label>' + input +
      (note ? '<small class="note">' + esc(note) + '</small>' : '') + uncBlock(d, key) + '</div>';
  }
  function chipGroup(group, title, keys, selected) {
    var d = state.draft, u = d.uncertain[group] && !d.confirmed[group];
    return '<div class="chip-group field' + (u ? ' uncertain' : '') + '" data-field="' + group + '"><h4>' + esc(title) + aiTag(group) + '</h4><div class="chips">' + keys.map(function (k) {
      return '<button type="button" class="tchip ' + (selected.indexOf(k) >= 0 ? 'on ' : '') + (group === 'symptoms' ? 'sym' : '') + '" data-act="toggleChip" data-g="' + group + '" data-k="' + k + '">' + esc(label(group, k)) + '</button>';
    }).join('') + '</div>' + uncBlock(d, group) + '</div>';
  }
  function actionKeys(t) { return t === 'newborn' ? ['breastfeeding', 'vaccine', 'counselling', 'ors', 'referral'] : ['ifa', 'calcium', 'td', 'counselling', 'referral']; }
  function symptomKeys(t) { return t === 'newborn' ? ['not_feeding', 'fever', 'jaundice', 'cold_baby', 'breathless', 'convulsions', 'vomiting'] : ['bleeding', 'headache', 'swelling', 'blurred_vision', 'reduced_movement', 'fever', 'convulsions', 'breathless', 'abdominal_pain', 'vomiting']; }
  function flagsHtml(flags, preview) {
    if (!flags || !flags.length) return preview ? '<div class="flag ok">' + ic('check', 16) + ' ' + L('No risk rule triggered', 'कोई जोखिम नियम लागू नहीं हुआ') + '</div>' : '';
    return '<div class="flags"><div class="flags-h">' + ic('alert', 16) + ' ' + L('Flagged for follow-up', 'फॉलो-अप के लिए चिह्नित') + '</div>' +
      flags.map(function (f) { return '<div class="flag ' + f.level + '"><b>' + (f.level === 'urgent' ? L('URGENT', 'तुरंत') : L('ATTENTION', 'ध्यान दें')) + '</b><span>' + esc(lang() === 'hi' ? f.hi : f.en) + '</span></div>'; }).join('') +
      '<p class="disclaimer">' + esc(lang() === 'hi' ? R.DISCLAIMER.hi : R.DISCLAIMER.en) + '</p></div>';
  }
  function saveLabel(n) { return n ? ic('lock', 18) + '<span>' + L('Confirm ' + n + ' yellow field' + (n > 1 ? 's' : ''), n + ' पीले बॉक्स की पुष्टि करें') + '</span>' : ic('check', 18) + '<span>' + L('Confirm & Save', 'पुष्टि करें और सेव करें') + '</span>'; }

  function patientBox(d) {
    var p = d.patientId ? S.patient(d.patientId) : null;
    var opts = myPatients().filter(function (x) { return x.status === 'active'; }).map(function (x) {
      return '<option value="' + x.id + '"' + (p && x.id === p.id ? ' selected' : '') + '>' + esc(pname(x)) + ' — ' + esc(subline(x)) + '</option>';
    }).join('');
    var inner;
    if (p) {
      inner = '<div class="pb-main">' + avatar(p) + '<div class="pb-t"><b>' + esc(pname(p)) + '</b><small>' + esc(subline(p)) + '</small></div><span class="tag ok">' + L('In register', 'रजिस्टर में') + '</span></div>' +
        '<select name="patientId" class="pb-select" aria-label="change patient">' + opts + '<option value="__new">+ ' + L('Register as new patient', 'नए मरीज़ के रूप में दर्ज करें') + '</option></select>';
    } else {
      inner = '<div class="pb-main"><div class="avatar new">' + ic('plus', 20) + '</div><div class="pb-t"><b>' + L('New patient', 'नया मरीज़') + '</b><small>' + L('Will be added to your register', 'आपके रजिस्टर में जोड़ा जाएगा') + '</small></div><span class="tag new">' + L('New', 'नया') + '</span></div>' +
        '<input name="name" value="' + esc(d.name) + '" placeholder="' + esc(L('Patient name', 'मरीज़ का नाम')) + '" autocomplete="off">' +
        '<input name="village" value="' + esc(d.village) + '" placeholder="' + esc(L('Village (optional)', 'गांव (वैकल्पिक)')) + '" autocomplete="off">' +
        '<select name="patientId" class="pb-select"><option value="">' + L('…or link to an existing patient', '…या मौजूदा मरीज़ चुनें') + '</option>' + opts + '</select>';
    }
    var u = d.uncertain.name && !d.confirmed.name;
    return '<div class="field pbox ' + (u ? 'uncertain' : '') + '" data-field="name"><label>' + L('Patient', 'मरीज़') + '</label>' + inner + uncBlock(d, 'name') + '</div>';
  }

  function aiBadge(d) {
    if (d.ai) {
      var eng = d.ai.engine === 'builtin' ? L('on-device Chrome AI', 'ऑन-डिवाइस Chrome AI') : d.ai.engine === 'proxy' ? L('Gemini via BolRegister AI server', 'Gemini (BolRegister AI सर्वर)') : 'Gemini';
      var n = d.ai.added.length + d.ai.differ.length;
      return '<div class="ai-badge ok">' + ic('shield', 16) + '<span><b>' + L('AI cross-check', 'AI दोबारा जांच') + '</b> · ' + esc(eng) + '<br>' +
        L(d.ai.agreed.length + ' fields agreed ✓' + (n ? ' · ' + n + ' need your check' : ''), d.ai.agreed.length + ' जानकारी मेल खाई ✓' + (n ? ' · ' + n + ' आपकी जांच के लिए' : '')) + '</span></div>';
    }
    if (d.aiStatus === 'failed') return '<div class="ai-badge">' + ic('alert', 16) + '<span>' + L('AI cross-check unavailable right now — on-device extraction used.', 'AI जांच अभी उपलब्ध नहीं — ऑन-डिवाइस निकासी इस्तेमाल हुई।') + '</span></div>';
    return '<div class="ai-badge">' + ic('shield', 16) + '<span>' + L('On-device extraction. Turn on AI cross-check in Settings for a second opinion.', 'ऑन-डिवाइस निकासी। दूसरी राय के लिए Settings में AI जांच चालू करें।') + '</span></div>';
  }
  V.review = {
    render: function () {
      var d = state.draft;
      if (!d) { setTimeout(function () { go('#/record'); }); return shell({ back: true, nav: false }, ''); }
      var n = pendingCount(d);
      var h = '<div class="review-head"><h2>' + L('Check & confirm', 'जांचें और पुष्टि करें') + '</h2><p>' + L('Listen to the read-back and fix anything wrong. Yellow fields need your OK before saving.', 'सुनकर जांचें, गलत हो तो बदलें। पीले बॉक्स की पुष्टि के बिना सेव नहीं होगा।') + '</p></div>' +
        '<blockquote class="heard">' + ic(d.source === 'voice' ? 'mic' : 'keyboard', 16) + '<span>“' + esc(d.transcript) + '”</span></blockquote>' +
        aiBadge(d) +
        patientBox(d) +
        '<div class="seg"><button class="' + (d.type === 'pregnancy' ? 'on' : '') + '" data-act="setType" data-v="pregnancy">' + ic('heart', 16) + ' ' + L('Pregnancy', 'गर्भावस्था') + '</button><button class="' + (d.type === 'newborn' ? 'on' : '') + '" data-act="setType" data-v="newborn">' + ic('baby', 16) + ' ' + L('Newborn', 'नवजात') + '</button></div>' +
        '<div class="fields">';
      if (d.type === 'pregnancy') {
        h += field('months', L('Months pregnant', 'गर्भ के महीने'), numInput('months', d.months, 1, 10, 0.5), d.notes.months ? L('Not spoken — from previous record', 'बोला नहीं — पिछले रिकॉर्ड से') : '') +
          field('bp', L('Blood pressure (mmHg)', 'बीपी (mmHg)'), '<div class="bp-in">' + numInput('sys', d.sys, 60, 260, 1) + '<span>/</span>' + numInput('dia', d.dia, 30, 180, 1) + '</div>') +
          field('hb', L('Haemoglobin (g/dL)', 'हीमोग्लोबिन (g/dL)'), numInput('hb', d.hb, 3, 20, 0.1)) +
          field('weight', L('Weight (kg)', 'वजन (किलो)'), numInput('weight', d.weight, 20, 150, 0.1)) +
          (d.isNew || d.age ? field('age', L('Age (years)', 'उम्र (साल)'), numInput('age', d.age, 12, 55, 1)) : '');
      } else {
        h += field('nbDays', L('Baby age (days)', 'शिशु की उम्र (दिन)'), numInput('nbDays', d.nbDays, 0, 365, 1), d.notes.nbDays ? L('Calculated from birth date', 'जन्म तिथि से गणना') : '') +
          field('weight', L('Weight (kg)', 'वजन (किलो)'), numInput('weight', d.weight, 0.5, 8, 0.01)) +
          field('temp', L('Temperature (°C)', 'तापमान (°C)'), numInput('temp', d.temp, 30, 43, 0.1));
      }
      h += field('nextVisit', L('Next visit / follow-up', 'अगली विज़िट / फॉलो-अप'), '<input type="date" name="nextVisit" value="' + esc(d.nextVisit || '') + '" min="' + today() + '">',
        d.nextVisit ? fmtDate(d.nextVisit, { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + relDay(d.nextVisit) : '') + '</div>' +
        chipGroup('actions', L('Action taken', 'क्या दिया / किया'), actionKeys(d.type), d.actions) +
        chipGroup('symptoms', L('Danger signs / symptoms', 'खतरे के संकेत / लक्षण'), symptomKeys(d.type), d.symptoms) +
        '<div id="flagBox">' + flagsHtml(evalDraft(d), true) + '</div>' +
        '<button class="voice-confirm" data-act="voiceConfirm">' + ic('mic', 16) + ' ' + L('Confirm by voice: say “Yes, save”', 'आवाज़ से पुष्टि: “हाँ, सेव करो” बोलें') + '</button>' +
        '<div class="review-bar"><button class="btn ghost sq" data-act="readBack" aria-label="read aloud">' + ic('speaker') + '<span>' + L('Listen', 'सुनें') + '</span></button>' +
        '<button class="btn ghost sq" data-act="reRecord" aria-label="re-record">' + ic('mic') + '<span>' + L('Re-speak', 'फिर बोलें') + '</span></button>' +
        '<button class="btn primary grow" id="saveBtn" data-act="save"' + (n ? ' disabled' : '') + '>' + saveLabel(n) + '</button></div>';
      return shell({ title: L('Review', 'समीक्षा'), back: true, nav: false, cls: 'review' }, h);
    },
    mount: function () {
      var root = app.querySelector('main');
      root.addEventListener('input', onReviewInput);
      root.addEventListener('change', onReviewChange);
      if (settings().autoRead && !state.draft.readOnce) { state.draft.readOnce = true; setTimeout(readBack, 150); }
    },
    unmount: function () { if (hasTTS) speechSynthesis.cancel(); }
  };

  function markConfirmed(key) {
    var d = state.draft; d.confirmed[key] = true;
    var w = app.querySelector('.field[data-field="' + key + '"]');
    if (w) { w.classList.remove('uncertain'); var u = w.querySelector('.unc'); if (u) u.remove(); }
    refreshReview();
  }
  function refreshReview() {
    var d = state.draft, fb = document.getElementById('flagBox'), b = document.getElementById('saveBtn');
    if (fb) fb.innerHTML = flagsHtml(evalDraft(d), true);
    if (b) { var n = pendingCount(d); b.disabled = !!n; b.innerHTML = saveLabel(n); }
  }
  function onReviewInput(e) {
    var t = e.target, d = state.draft; if (!t.name || !d) return;
    var nums = { months: 1, sys: 1, dia: 1, hb: 1, weight: 1, temp: 1, age: 1, nbDays: 1 };
    if (nums[t.name]) d[t.name] = t.value === '' ? null : parseFloat(t.value);
    else if (t.name === 'nextVisit') d.nextVisit = t.value;
    else if (t.name === 'name') d.name = t.value;
    else if (t.name === 'village') d.village = t.value;
    else return;
    var key = (t.name === 'sys' || t.name === 'dia') ? 'bp' : t.name;
    if (d.uncertain[key] && !d.confirmed[key]) markConfirmed(key); else refreshReview();
  }
  function onReviewChange(e) {
    var t = e.target, d = state.draft; if (t.name !== 'patientId' || !d) return;
    if (t.value === '__new') { d.patientId = null; d.isNew = true; d.name = ''; d.uncertain.name = 'name_new'; delete d.confirmed.name; }
    else if (t.value) { var p = S.patient(t.value); d.patientId = p.id; d.isNew = false; d.name = p.name; d.type = p.type; d.confirmed.name = true; d.uncertain.name = d.uncertain.name || 'name_fuzzy'; }
    else return;
    rerender();
  }
  function rerender() { var y = window.scrollY; var m = app.querySelector('main'); var my = m ? m.scrollTop : 0; render(); window.scrollTo(0, y); var m2 = app.querySelector('main'); if (m2) m2.scrollTop = my; }

  function buildReadback(d) {
    var hi = lang() === 'hi', parts = [];
    var p = d.patientId ? S.patient(d.patientId) : null;
    parts.push(p ? pname(p) : (d.name || (hi ? 'नया मरीज़' : 'New patient')));
    if (d.type === 'pregnancy') { if (d.months) parts.push(hi ? d.months + ' महीने की गर्भवती' : d.months + ' months pregnant'); }
    else if (d.nbDays != null) parts.push(hi ? 'नवजात शिशु, ' + d.nbDays + ' दिन का' : 'newborn, ' + d.nbDays + ' days old');
    if (d.sys && d.dia) parts.push(hi ? 'बीपी ' + d.sys + ' बटा ' + d.dia : 'BP ' + d.sys + ' over ' + d.dia);
    if (d.hb) parts.push(hi ? 'हीमोग्लोबिन ' + d.hb : 'haemoglobin ' + d.hb);
    if (d.weight) parts.push(hi ? 'वजन ' + d.weight + ' किलो' : 'weight ' + d.weight + ' kilos');
    if (d.temp) parts.push(hi ? 'तापमान ' + d.temp + ' डिग्री' : 'temperature ' + d.temp + ' degrees');
    if (d.actions.length) parts.push(hi ? d.actions.map(function (k) { return label('actions', k); }).join(' और ') + ' — दिया गया' : 'given: ' + d.actions.map(function (k) { return label('actions', k); }).join(', '));
    if (d.symptoms.length) parts.push((hi ? 'लक्षण: ' : 'symptoms: ') + d.symptoms.map(function (k) { return label('symptoms', k); }).join(', '));
    if (d.nextVisit) parts.push((hi ? 'अगली विज़िट ' : 'next visit on ') + fmtDate(d.nextVisit, { weekday: 'long', day: 'numeric', month: 'long' }));
    var f = evalDraft(d);
    if (f.length) parts.push(hi ? 'ध्यान दें, ' + f.length + ' चेतावनी है। ANM से जांच करवाएं' : 'Attention: ' + f.length + ' alert. Please get an ANM review');
    var n = pendingCount(d);
    if (n) parts.push(hi ? n + ' पीले बॉक्स की पुष्टि करें' : 'please confirm ' + n + ' highlighted field' + (n > 1 ? 's' : ''));
    parts.push(hi ? 'क्या यह सही है?' : 'Is this correct?');
    return parts.join(hi ? '। ' : '. ');
  }
  function pickVoice(lc) {
    var vs = speechSynthesis.getVoices(), i;
    for (i = 0; i < vs.length; i++) if (vs[i].lang === lc) return vs[i];
    for (i = 0; i < vs.length; i++) if (vs[i].lang && vs[i].lang.slice(0, 2) === lc.slice(0, 2)) return vs[i];
    return null;
  }
  function speak(text, onend, kind) {
    if (!hasTTS) { toast(L('Read-aloud is not supported in this browser.', 'इस ब्राउज़र में पढ़कर सुनाना उपलब्ध नहीं।'), 'warn'); return; }
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text), lc = locale();
    u.lang = lc; u.rate = +settings().rate || 0.95;
    var v = pickVoice(lc); if (v) u.voice = v;
    if (onend) u.onend = onend;
    var tSpeak = LAT.now();
    u.onstart = function () {
      var t = LAT.now();
      LAT.record('tts_start', t - tSpeak, lc);
      if (kind === 'readback' && state.turnStart) { LAT.record('turn_gap', t - state.turnStart); state.turnStart = null; }
    };
    var b = app.querySelector('[data-act="readBack"]');
    if (b) { b.classList.add('speaking'); u.onend = function () { b.classList.remove('speaking'); if (onend) onend(); }; }
    speechSynthesis.speak(u);
  }
  function readBack() { if (state.draft) speak(buildReadback(state.draft), null, 'readback'); }

  function listenOnce(cb, prompt) {
    if (!SR) { toast(L('Voice not supported in this browser — use the buttons.', 'इस ब्राउज़र में आवाज़ उपलब्ध नहीं — बटन इस्तेमाल करें।'), 'warn'); return; }
    if (hasTTS) speechSynthesis.cancel();
    var r = new SR(); r.lang = settings().voiceLang === 'hi' ? 'hi-IN' : 'en-IN'; r.interimResults = false; r.maxAlternatives = 3;
    var ended = null;
    r.onspeechend = function () { ended = LAT.now(); };
    r.onresult = function (e) {
      var a = []; for (var i = 0; i < e.results[0].length; i++) a.push(e.results[0][i].transcript.toLowerCase());
      if (ended) LAT.record('confirm_stt', LAT.now() - ended, r.lang);
      cb(a);
    };
    r.onerror = function () { toast(L('Didn\'t catch that.', 'समझ नहीं आया।'), 'warn'); };
    try { r.start(); toast(prompt || L('Listening…', 'सुन रहे हैं…')); } catch (e) { }
  }

  function saveDraft() {
    var d = state.draft; if (!d) return;
    if (pendingCount(d)) { toast(L('Please confirm the yellow fields first.', 'पहले पीले बॉक्स की पुष्टि करें।'), 'warn'); return; }
    if (!d.patientId && !(d.name || '').trim()) { toast(L('Please enter the patient name.', 'मरीज़ का नाम लिखें।'), 'warn'); return; }
    var p, t = today();
    if (d.patientId) p = S.patient(d.patientId);
    else {
      var nm = d.name.trim(), deva = /[ऀ-ॿ]/.test(nm);
      p = { id: S.newId('p'), name: nm, nameHi: deva ? nm : '', age: d.age || null, village: d.village || '', villageHi: '', husband: '', phone: '',
        ashaId: state.user.id, type: d.type, status: 'active', createdAt: t, visits: [] };
      if (d.type === 'newborn') { p.motherName = d.motherName || ''; }
    }
    if (d.type === 'pregnancy' && d.months) { p.monthsPregnant = d.months; p.monthsAsOf = t; }
    if (d.type === 'newborn' && d.nbDays != null) p.birthDate = P.util.addDays(t, -d.nbDays);
    if (d.age) p.age = d.age;
    p.type = d.type;
    var rec = toRec(d), flags = R.evaluate(rec, { thresholds: settings().thresholds });
    var v = {
      id: S.newId('v'), date: t, by: state.user.id, months: d.type === 'pregnancy' ? d.months : null, nbDays: d.type === 'newborn' ? d.nbDays : null,
      bp: rec.bp, hb: d.hb, weight: d.weight, temp: d.temp, actions: d.actions.slice(), symptoms: d.symptoms.slice(), nextVisit: d.nextVisit,
      transcript: d.transcript, flags: flags, source: d.source || 'voice', confirmedBy: state.user.id
    };
    p.visits = (p.visits || []).concat(v);
    p.nextVisit = d.nextVisit;
    S.savePatient(p);
    S.log(state.user.id, d.isNew ? 'register+visit' : 'visit', p.id);
    state.lastSaved = { pid: p.id, vid: v.id };
    state.draft = null;
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('BolRegister', { body: L('Reminder set: ', 'रिमाइंडर सेट: ') + pname(p) + ' · ' + fmtDate(v.nextVisit, { day: 'numeric', month: 'long' }), icon: 'icons/icon.svg' }); } catch (e) { }
    }
    go('#/saved');
  }

  /* ---------- saved ---------- */
  function visitDetails(v) {
    var rows = [];
    if (v.months) rows.push([L('Months', 'महीने'), v.months]);
    if (v.nbDays != null) rows.push([L('Baby age', 'शिशु की उम्र'), v.nbDays + L(' days', ' दिन')]);
    if (v.bp) rows.push([L('BP', 'बीपी'), v.bp.sys + '/' + v.bp.dia]);
    if (v.hb) rows.push(['Hb', v.hb + ' g/dL']);
    if (v.weight) rows.push([L('Weight', 'वजन'), v.weight + ' kg']);
    if (v.temp) rows.push([L('Temp', 'तापमान'), v.temp + ' °C']);
    if (v.actions && v.actions.length) rows.push([L('Given', 'दिया'), v.actions.map(function (k) { return label('actions', k); }).join(', ')]);
    if (v.symptoms && v.symptoms.length) rows.push([L('Symptoms', 'लक्षण'), v.symptoms.map(function (k) { return label('symptoms', k); }).join(', ')]);
    return '<dl class="kv">' + rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl>';
  }
  V.saved = {
    render: function () {
      var ls = state.lastSaved; var p = ls && S.patient(ls.pid);
      if (!p) { setTimeout(function () { go('#/home'); }); return shell({}, ''); }
      var v = p.visits.filter(function (x) { return x.id === ls.vid; })[0];
      var h = '<div class="saved-hero"><div class="big-check">' + ic('check', 46) + '</div><h2>' + L('Record saved', 'रिकॉर्ड सेव हो गया') + '</h2><p>' + esc(pname(p)) + ' · ' + esc(fmtDate(v.date, { day: 'numeric', month: 'long' })) + '</p></div>' +
        flagsHtml(v.flags) +
        '<div class="card reminder-card"><span class="rc-ic">' + ic('bell') + '</span><div><b>' + L('Follow-up reminder set', 'फॉलो-अप रिमाइंडर सेट') + '</b><span>' + esc(fmtDate(v.nextVisit, { weekday: 'long', day: 'numeric', month: 'long' })) + ' · ' + esc(relDay(v.nextVisit)) + '</span></div></div>' +
        waBtn(p, v.nextVisit, 'block') +
        '<div class="card" style="margin-top:14px"><div class="card-h"><h3>' + L('Saved details', 'सेव की गई जानकारी') + '</h3><span class="tag ok">' + (v.source === 'voice' ? ic('mic', 12) + ' ' + L('Voice', 'आवाज़') : ic('keyboard', 12) + ' ' + L('Typed', 'टाइप')) + '</span></div>' + visitDetails(v) + '</div>' +
        '<div class="btn-col"><a class="btn primary block" href="#/record" data-act="startRecord">' + ic('mic') + ' ' + L('Record next visit', 'अगली विज़िट रिकॉर्ड करें') + '</a>' +
        '<div class="btn-row"><a class="btn ghost" href="#/patient/' + p.id + '">' + L('View patient', 'मरीज़ देखें') + '</a><a class="btn ghost" href="#/dashboard">' + L('Dashboard', 'डैशबोर्ड') + '</a></div></div>';
      return shell({ title: '', active: 'home' }, h);
    },
    mount: function () {
      var ls = state.lastSaved, p = ls && S.patient(ls.pid); if (!p) return;
      var v = p.visits.filter(function (x) { return x.id === ls.vid; })[0];
      var hi = lang() === 'hi';
      var msg = hi ? 'रिकॉर्ड सेव हो गया। अगली विज़िट ' + fmtDate(v.nextVisit, { day: 'numeric', month: 'long' }) + ' को है।' : 'Record saved. Next visit on ' + fmtDate(v.nextVisit, { day: 'numeric', month: 'long' }) + '.';
      if (v.flags.length) msg += hi ? ' ध्यान दें: यह केस फॉलो-अप के लिए चिह्नित है।' : ' Note: this case is flagged for follow-up.';
      if (settings().autoRead) setTimeout(function () { speak(msg); }, 300);
    }
  };

  /* ---------- patients ---------- */
  V.patients = {
    render: function (args, query) {
      if (query.f) state.filter = query.f;
      var f = state.filter, q = state.q.trim().toLowerCase();
      var list = myPatients().filter(function (p) {
        if (f === 'pregnancy' && !(p.type === 'pregnancy' && p.status === 'active')) return false;
        if (f === 'newborn' && p.type !== 'newborn') return false;
        if (f === 'attention' && !attention(p)) return false;
        if (f === 'due' && ['overdue', 'today'].indexOf(dueState(p)) < 0) return false;
        if (q && (p.name + ' ' + (p.nameHi || '') + ' ' + (p.village || '') + ' ' + (p.villageHi || '') + ' ' + (p.motherName || '') + ' ' + (p.motherNameHi || '')).toLowerCase().indexOf(q) < 0) return false;
        return true;
      }).sort(function (a, b) { return (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || pname(a).localeCompare(pname(b)); });
      var chips = [['all', L('All', 'सभी')], ['pregnancy', L('Pregnant', 'गर्भवती')], ['newborn', L('Newborn', 'नवजात')], ['due', L('Due', 'बाकी')], ['attention', L('Attention', 'ध्यान दें')]];
      var h = '<div class="search"><span class="s-ic">' + ic('search', 18) + '</span><input id="q" type="search" value="' + esc(state.q) + '" placeholder="' + esc(L('Search name or village', 'नाम या गांव खोजें')) + '"><button class="icon-btn mic-sm" data-act="voiceSearch" aria-label="voice search">' + ic('mic', 18) + '</button></div>' +
        '<div class="filter-chips">' + chips.map(function (c) { return '<button class="fchip ' + (f === c[0] ? 'on' : '') + '" data-act="filter" data-f="' + c[0] + '">' + esc(c[1]) + '</button>'; }).join('') + '</div>' +
        '<p class="count">' + list.length + ' ' + L('patients', 'मरीज़') + (isSup() ? ' · ' + L('all ASHAs', 'सभी आशा') : '') + '</p>' +
        '<div class="card list" id="plist">' + (list.length ? list.map(function (p) { return pRow(p); }).join('') : '<p class="empty">' + L('No patients match.', 'कोई मरीज़ नहीं मिला।') + '</p>') + '</div>' +
        '<a class="fab" href="#/edit/new" aria-label="' + L('Add patient', 'मरीज़ जोड़ें') + '">' + ic('plus', 26) + '</a>';
      return shell({ title: L('Patients', 'मरीज़'), active: 'patients' }, h);
    },
    mount: function () {
      var q = document.getElementById('q');
      q.addEventListener('input', function () { state.q = q.value; var pos = q.selectionStart; rerender(); var q2 = document.getElementById('q'); q2.focus(); try { q2.setSelectionRange(pos, pos); } catch (e) { } });
    }
  };

  /* ---------- patient detail ---------- */
  V.patient = {
    render: function (args) {
      var p = S.patient(args[0]);
      if (!p || !canSee(p)) return shell({ back: true }, '<p class="empty">' + L('Patient not found', 'मरीज़ नहीं मिला') + '</p>');
      var v = lastVisit(p), a = attention(p), asha = S.user(p.ashaId);
      var h = '<div class="card p-head">' + avatar(p, 'lg') + '<div class="ph-t"><h2>' + esc(pname(p)) + '</h2>' +
        (lang() !== 'hi' && p.nameHi ? '<small class="alt-name">' + esc(p.nameHi) + '</small>' : (lang() === 'hi' && p.nameHi && p.name !== p.nameHi ? '<small class="alt-name">' + esc(p.name) + '</small>' : '')) +
        '<p>' + esc(subline(p)) + '</p><p class="muted">' +
        (p.type === 'newborn' ? L('Mother: ', 'मां: ') + esc(lang() === 'hi' ? (p.motherNameHi || p.motherName) : p.motherName) : (p.age ? L('Age ', 'उम्र ') + p.age : '') + (p.husband ? ' · ' + L('Husband: ', 'पति: ') + esc(p.husband) : '')) +
        '</p><p class="muted">' + ic('phone', 13) + ' ' + maskPhone(p.phone) + (p.rchId ? ' · RCH ' + esc(p.rchId) : ' · <span style="color:var(--red)">' + L('No RCH ID', 'RCH ID नहीं') + '</span>') + (isSup() && asha ? ' · ' + L('ASHA: ', 'आशा: ') + esc(uname(asha)) : '') + '</p></div></div>';
      if (p.type === 'pregnancy' && p.status === 'active') {
        var m = curMonths(p) || 0;
        h += '<div class="card prog"><div class="prog-t"><span>' + L('Pregnancy progress', 'गर्भावस्था प्रगति') + '</span><b>' + monthsLabel(m) + ' / 9 ' + L('months', 'महीने') + '</b></div><div class="bar"><i style="width:' + Math.min(100, m / 9 * 100) + '%"></i></div>' +
          '<div class="tri"><span class="' + (m < 3.5 ? 'on' : '') + '">' + L('1st trimester', 'पहली तिमाही') + '</span><span class="' + (m >= 3.5 && m < 6.5 ? 'on' : '') + '">' + L('2nd', 'दूसरी') + '</span><span class="' + (m >= 6.5 ? 'on' : '') + '">' + L('3rd', 'तीसरी') + '</span></div>' +
          (edd(p) ? '<div class="edd-row">' + ic('calendar', 15) + ' <span>' + L('Expected delivery', 'संभावित प्रसव') + '</span><b>' + esc(eddText(p)) + '</b></div>' : '') +
          (eddIn(p) != null && eddIn(p) <= 30 ? '<div class="prep">' + ic('alert', 15) + ' ' + L('Birth preparedness: plan the hospital delivery, keep 108/102 ambulance number, JSY papers and a companion ready.', 'प्रसव की तैयारी: अस्पताल में प्रसव तय करें, 108/102 एम्बुलेंस नंबर, JSY कागज़ और साथ जाने वाला व्यक्ति तैयार रखें।') + '</div>' : '') + '</div>';
      }
      if (p.type === 'newborn' && p.status === 'active') h += newbornCard(p);
      if (a) {
        h += flagsHtml(v.flags);
        if (isSup()) h += '<button class="btn ghost block" data-act="markReviewed" data-id="' + p.id + '">' + ic('check', 18) + ' ' + L('Mark as reviewed by ANM', 'ANM ने समीक्षा की — चिह्नित करें') + '</button>';
      } else if (p.reviewedAt && v && v.flags && v.flags.length) {
        h += '<div class="flag ok">' + ic('check', 16) + ' ' + L('Alerts reviewed by ANM on ', 'ANM ने समीक्षा की: ') + esc(fmtDate(p.reviewedAt)) + '</div>';
      }
      h += '<div class="mini-stats">' +
        mini(L('BP', 'बीपी'), v && v.bp ? v.bp.sys + '/' + v.bp.dia : '—') +
        mini(p.type === 'newborn' ? L('Temp', 'तापमान') : 'Hb', v ? (p.type === 'newborn' ? (v.temp ? v.temp + '°' : '—') : (v.hb || '—')) : '—') +
        mini(L('Weight', 'वजन'), v && v.weight ? v.weight + ' kg' : '—') +
        mini(L('Next visit', 'अगली विज़िट'), p.nextVisit ? fmtDate(p.nextVisit) : '—', dueState(p)) + '</div>';
      if (p.status === 'active') h += '<a class="btn primary block" href="#/record/' + p.id + '" data-act="startRecord" data-pid="' + p.id + '">' + ic('mic') + ' ' + L('Record visit by voice', 'आवाज़ से विज़िट रिकॉर्ड करें') + '</a>';
      if (p.status === 'active' && p.nextVisit) h += waBtn(p, p.nextVisit, 'block');
      h += '<div class="btn-row"><a class="btn ghost" href="#/edit/' + p.id + '">' + ic('edit', 18) + ' ' + L('Edit details', 'जानकारी बदलें') + '</a>' + (p.phone ? '<a class="btn ghost" href="tel:' + esc(p.phone) + '">' + ic('phone', 18) + ' ' + L('Call', 'कॉल') + '</a>' : '') + '</div>';
      h += '<h3 class="sec-h">' + L('Visit history', 'विज़िट इतिहास') + ' (' + (p.visits || []).length + ')</h3><div class="timeline">' +
        (p.visits || []).slice().reverse().map(function (x) {
          var by = S.user(x.by);
          return '<div class="tl-item ' + R.level(x.flags) + '"><div class="tl-dot"></div><div class="tl-body"><div class="tl-h"><b>' + esc(fmtDate(x.date, { day: 'numeric', month: 'short', year: 'numeric' })) + '</b>' +
            '<span class="src">' + (x.source === 'voice' ? ic('mic', 12) + ' ' + L('voice', 'आवाज़') : x.source === 'text' ? ic('keyboard', 12) + ' ' + L('typed', 'टाइप') : L('paper import', 'कागज़ से')) + '</span></div>' +
            visitDetails(x) + (x.transcript ? '<q>' + esc(x.transcript) + '</q>' : '') +
            (x.flags && x.flags.length ? '<div class="tl-flags">' + x.flags.map(function (f) { return '<span class="chip ' + f.level + '">' + esc((lang() === 'hi' ? f.hi : f.en).split(/[.।](?=\s|$)/)[0]) + '</span>'; }).join('') + '</div>' : '') +
            '<small class="muted">' + L('Recorded by ', 'दर्ज किया: ') + esc(by ? uname(by) : '—') + '</small></div></div>';
        }).join('') + '</div>';
      return shell({ title: L('Patient', 'मरीज़'), back: true, active: 'patients' }, h);
    }
  };
  function mini(k, v, due) { return '<div class="mini ' + (due ? 'due-' + due : '') + '"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>'; }

  /* ---------- edit / add patient ---------- */
  V.edit = {
    render: function (args) {
      var isNew = args[0] === 'new';
      var p = isNew ? { type: 'pregnancy', status: 'active', nextVisit: P.util.addDays(today(), 7) } : S.patient(args[0]);
      if (!p || (!isNew && !canSee(p))) return shell({ back: true }, '<p class="empty">—</p>');
      var cm = curMonths(p);
      function inp(name, lbl, val, type, extra) { return '<label class="f"><span>' + esc(lbl) + '</span><input name="' + name + '" type="' + (type || 'text') + '" value="' + esc(val == null ? '' : val) + '" ' + (extra || '') + '></label>'; }
      var h = '<form id="editForm" class="form card">' +
        '<div class="seg"><button type="button" class="' + (p.type === 'pregnancy' ? 'on' : '') + '" data-act="editType" data-v="pregnancy">' + L('Pregnancy', 'गर्भावस्था') + '</button><button type="button" class="' + (p.type === 'newborn' ? 'on' : '') + '" data-act="editType" data-v="newborn">' + L('Newborn', 'नवजात') + '</button></div>' +
        '<input type="hidden" name="type" value="' + p.type + '">' +
        inp('name', L('Name (English)', 'नाम (अंग्रेज़ी)'), p.name, 'text', 'required') +
        inp('nameHi', L('Name (Hindi)', 'नाम (हिंदी)'), p.nameHi) +
        '<div class="f-preg"' + (p.type === 'newborn' ? ' hidden' : '') + '>' + inp('age', L('Age (years)', 'उम्र (साल)'), p.age, 'number', 'min="12" max="55"') +
        inp('husband', L('Husband\'s name', 'पति का नाम'), p.husband) +
        inp('months', L('Months pregnant (today)', 'गर्भ के महीने (आज)'), cm != null ? monthsLabel(cm) : '', 'number', 'min="1" max="10" step="0.5"') + '</div>' +
        '<div class="f-nb"' + (p.type !== 'newborn' ? ' hidden' : '') + '>' + inp('motherName', L('Mother\'s name', 'मां का नाम'), p.motherName) +
        inp('birthDate', L('Date of birth', 'जन्म तिथि'), p.birthDate, 'date', 'max="' + today() + '"') + '</div>' +
        inp('rchId', L('RCH ID (12 digits, from MCP card)', 'RCH ID (12 अंक, MCP कार्ड से)'), p.rchId, 'text', 'pattern="[0-9]{12}" inputmode="numeric"') +
        inp('village', L('Village', 'गांव'), p.village) +
        inp('phone', L('Phone', 'फ़ोन'), p.phone, 'tel', 'pattern="[0-9]{10}" inputmode="numeric"') +
        inp('nextVisit', L('Next visit', 'अगली विज़िट'), p.nextVisit, 'date') +
        (isNew ? '' : '<label class="f"><span>' + L('Status', 'स्थिति') + '</span><select name="status">' +
          [['active', L('Active', 'सक्रिय')], ['delivered', L('Delivered', 'प्रसव हो गया')], ['closed', L('Closed / moved', 'बंद / स्थानांतरित')]].map(function (o) { return '<option value="' + o[0] + '"' + (p.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>') +
        '<button class="btn primary block" type="submit">' + ic('check') + ' ' + L('Save', 'सेव करें') + '</button></form>';
      return shell({ title: isNew ? L('Add patient', 'नया मरीज़') : L('Edit patient', 'मरीज़ बदलें'), back: true, nav: false }, h);
    },
    mount: function (args) {
      var form = document.getElementById('editForm'); if (!form) return;
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = {}; Array.prototype.forEach.call(form.elements, function (el) { if (el.name) fd[el.name] = el.value.trim(); });
        if (!fd.name) { toast(L('Name is required', 'नाम ज़रूरी है'), 'warn'); return; }
        var isNew = args[0] === 'new';
        var p = isNew ? { id: S.newId('p'), ashaId: state.user.id, status: 'active', createdAt: today(), visits: [] } : S.patient(args[0]);
        p.type = fd.type; p.name = fd.name; p.nameHi = fd.nameHi; p.village = fd.village; p.rchId = fd.rchId || null; p.phone = fd.phone; p.nextVisit = fd.nextVisit || null;
        if (fd.status) p.status = fd.status;
        if (p.type === 'pregnancy') { p.age = fd.age ? +fd.age : null; p.husband = fd.husband; if (fd.months) { p.monthsPregnant = +fd.months; p.monthsAsOf = today(); } }
        else { p.motherName = fd.motherName; p.birthDate = fd.birthDate || today(); }
        S.savePatient(p); S.log(state.user.id, isNew ? 'register' : 'edit', p.id);
        toast(L('Saved', 'सेव हो गया'), 'ok');
        go('#/patient/' + p.id);
      });
    }
  };

  /* ---------- reminders ---------- */
  V.reminders = {
    render: function () {
      var b = reminderBuckets();
      function sect(title, list, cls, why) {
        if (!list.length) return '';
        return '<h3 class="sec-h ' + cls + '">' + esc(title) + ' <span>' + list.length + '</span></h3><div class="card list">' +
          list.map(function (p) { return '<div class="rem-row">' + pRow(p, why(p)) + (p.status === 'active' ? '<a class="rem-mic" href="#/record/' + p.id + '" data-act="startRecord" data-pid="' + p.id + '" aria-label="record">' + ic('mic', 18) + '</a>' : '') + '</div>'; }).join('') + '</div>';
      }
      var h = '';
      if ('Notification' in window && Notification.permission !== 'granted') h += '<button class="banner info btn-banner" data-act="enableNotif">' + ic('bell', 18) + ' ' + L('Turn on phone notifications for visit reminders', 'विज़िट रिमाइंडर के लिए फ़ोन नोटिफ़िकेशन चालू करें') + '</button>';
      h += sect(L('Overdue', 'बाकी (देरी)'), b.overdue, 'red', function (p) { return visitReason(p) + ' · ' + relDay(p.nextVisit); }) +
        sect(L('Today', 'आज'), b.today, 'blue', function (p) { return visitReason(p) + ' · ' + village(p); }) +
        sect(L('Next 7 days', 'अगले 7 दिन'), b.soon, 'muted', function (p) { return visitReason(p) + ' · ' + fmtDate(p.nextVisit, { weekday: 'short', day: 'numeric', month: 'short' }); }) +
        sect(L('Deliveries in next 30 days', 'अगले 30 दिन में प्रसव'), deliveriesSoon(30), 'pink', function (p) { return L('Expected ', 'संभावित ') + eddText(p); }) +
        sect(L('Newborn vaccines due in 7 days', 'अगले 7 दिन में नवजात के टीके'), vaccinesSoon(7), 'blue', function (p) { return vaxText(nextVax(p)); }) +
        sect(L('Needs ANM attention', 'ANM का ध्यान ज़रूरी'), b.attention, 'amber', function (p) { var f = lastVisit(p).flags[0]; return (lang() === 'hi' ? f.hi : f.en).split(/[.।](?=\s|$)/)[0]; });
      if (!h || h.indexOf('sec-h') < 0) h += '<p class="empty">' + L('No reminders. Great work!', 'कोई रिमाइंडर नहीं। बहुत बढ़िया!') + '</p>';
      return shell({ title: L('Reminders', 'रिमाइंडर'), active: 'reminders' }, h);
    }
  };

  /* ---------- dashboard ---------- */
  V.dashboard = {
    render: function () {
      var list = myPatients(), t = today();
      var active = list.filter(function (p) { return p.status === 'active'; });
      var preg = active.filter(function (p) { return p.type === 'pregnancy'; });
      var nb = active.filter(function (p) { return p.type === 'newborn'; });
      var visits = []; list.forEach(function (p) { (p.visits || []).forEach(function (v) { visits.push(v); }); });
      var v30 = visits.filter(function (v) { return P.util.daysBetween(v.date, t) <= 30; });
      var b = reminderBuckets();
      var voiceN = visits.filter(function (v) { return v.source === 'voice'; }).length;
      var br = state.brief;
      var briefH = '<div class="card brief ai-card"><div class="card-h"><h3>' + ic('spark', 18) + ' ' + L('Today’s brief', 'आज का सार') + '</h3><button class="link small" data-act="briefSpeak">' + ic('speaker', 14) + ' ' + L('Listen', 'सुनें') + '</button></div>' +
        '<p>' + esc(localBrief()) + '</p>' +
        (br && br.loading ? '<div class="shimmer"><i></i><i></i><i style="width:55%"></i></div>' :
          br && br.ai ? '<div class="ai-plan">' + aiBadge(br.ai) + '<p>' + esc(br.text) + '</p><p class="ai-note">' + ic('shield', 12) + ' ' + L('AI saw only P1, P2… — no names. A suggestion, not a medical decision.', 'AI ने सिर्फ़ P1, P2… देखा — नाम नहीं। यह सुझाव है, चिकित्सा निर्णय नहीं।') + '</p></div>' :
          (br && br.failed ? '<p class="ai-note warn" title="' + esc(br.err || '') + '">' + esc(br.text || L('AI not reachable right now.', 'अभी AI से जुड़ नहीं पाए।')) + '</p>' : '') +
          '<button class="btn ai-btn block" data-act="aiBrief">' + ic('spark', 18) + ' ' + L('Make my AI visit plan', 'AI से मेरा विज़िट प्लान बनवाएं') + '</button>') + '</div>';
      var h = '<p class="dash-sub">' + (isSup() ? L('All ASHAs under you', 'आपके अंतर्गत सभी आशा') : L('Your register', 'आपका रजिस्टर')) + ' · ' + esc(fmtDate(t, { day: 'numeric', month: 'long', year: 'numeric' })) + '</p>' +
        briefH + '<div class="kpis">' +
        kpi(list.length, L('Registered patients', 'कुल पंजीकृत'), 'users', 'blue', '#/patients?f=all') +
        kpi(preg.length, L('Active pregnancies', 'सक्रिय गर्भावस्था'), 'heart', 'pink', '#/patients?f=pregnancy') +
        kpi(nb.length, L('Newborns in care', 'नवजात देखभाल में'), 'baby', 'teal', '#/patients?f=newborn') +
        kpi(v30.length, L('Visits done (30 days)', 'पूरी विज़िट (30 दिन)'), 'check', 'green', '') +
        kpi(b.overdue.length + b.today.length, L('Pending follow-ups', 'बाकी फॉलो-अप'), 'clock', 'amber', '#/reminders') +
        kpi(b.attention.length, L('Need attention', 'ध्यान ज़रूरी'), 'alert', 'red', '#/patients?f=attention') + '</div>';

      // weekly visits chart
      var weeks = [], max = 1;
      for (var w = 5; w >= 0; w--) {
        var end = P.util.addDays(t, -7 * w), start = P.util.addDays(end, -6);
        var n = visits.filter(function (v) { return v.date >= start && v.date <= end; }).length;
        max = Math.max(max, n); weeks.push({ n: n, lbl: w === 0 ? L('This wk', 'इस हफ़्ते') : fmtDate(start, { day: 'numeric', month: 'short' }) });
      }
      h += '<div class="card"><div class="card-h"><h3>' + L('Visits per week', 'हर हफ़्ते की विज़िट') + '</h3></div><div class="bchart">' +
        weeks.map(function (x) { return '<div class="bc"><span class="bv">' + x.n + '</span><div class="bb" style="height:' + Math.max(4, x.n / max * 100) + '%"></div><span class="bl">' + esc(x.lbl) + '</span></div>'; }).join('') + '</div></div>';
      // trimester split
      var tri = [0, 0, 0]; preg.forEach(function (p) { var m = curMonths(p) || 0; tri[m < 3.5 ? 0 : m < 6.5 ? 1 : 2]++; });
      var tot = Math.max(1, preg.length);
      h += '<div class="card"><div class="card-h"><h3>' + L('Pregnancies by trimester', 'तिमाही के अनुसार गर्भावस्था') + '</h3></div><div class="stack">' +
        tri.map(function (n, i) { return n ? '<i class="t' + i + '" style="width:' + (n / tot * 100) + '%">' + n + '</i>' : ''; }).join('') + '</div>' +
        '<div class="legend"><span class="t0">' + L('1st', 'पहली') + '</span><span class="t1">' + L('2nd', 'दूसरी') + '</span><span class="t2">' + L('3rd (near delivery)', 'तीसरी (प्रसव नज़दीक)') + '</span></div></div>';
      // records needing attention
      h += '<div class="card"><div class="card-h"><h3>' + L('Records requiring attention', 'ध्यान देने वाले रिकॉर्ड') + '</h3><a class="link small" href="#/patients?f=attention">' + L('All', 'सभी') + '</a></div>' +
        (b.attention.length ? b.attention.slice(0, 5).map(function (p) { var f = lastVisit(p).flags[0]; return pRow(p, (lang() === 'hi' ? f.hi : f.en).split(/[.।](?=\s|$)/)[0]); }).join('') : '<p class="empty">' + L('Nothing flagged', 'कुछ चिह्नित नहीं') + '</p>') + '</div>';
      // voice usage
      h += '<div class="card voice-card">' + ic('mic', 20) + '<div><b>' + voiceN + ' ' + L('records captured by voice', 'रिकॉर्ड आवाज़ से दर्ज') + '</b><small>' + L('≈ ' + voiceN * 4 + ' min of writing saved (est. 4 min per paper entry)', '≈ ' + voiceN * 4 + ' मिनट लिखने का समय बचा (अनुमान: 4 मिनट प्रति कागज़ी एंट्री)') + '</small></div></div>';
      var pend = allVisits().filter(function (r) { return !r.v.rchSyncedAt; }).length;
      h += '<a class="card rch-card" href="#/rch"><span class="rc-ic">' + ic('refresh') + '</span><div><b>' + L('RCH / ANMOL sync', 'RCH / ANMOL सिंक') + '</b><span>' + L(pend + ' records waiting · RCH-aligned export', pend + ' रिकॉर्ड बाकी · RCH प्रारूप में एक्सपोर्ट') + '</span></div>' + ic('back', 18).replace('class="ic"', 'class="ic flip"') + '</a>';
      h += '<a class="btn ghost block" href="#/print">' + ic('download', 18) + ' ' + L('Print monthly register (paper format)', 'मासिक रजिस्टर प्रिंट करें (कागज़ी प्रारूप)') + '</a>';
      if (isSup()) {
        h += '<div class="card"><div class="card-h"><h3>' + L('ASHA performance', 'आशा प्रदर्शन') + '</h3></div><table class="tbl"><thead><tr><th>' + L('ASHA', 'आशा') + '</th><th>' + L('Patients', 'मरीज़') + '</th><th>' + L('Visits 30d', 'विज़िट 30दि') + '</th><th>' + L('Overdue', 'बाकी') + '</th><th>' + L('Alerts', 'अलर्ट') + '</th></tr></thead><tbody>' +
          S.users().filter(function (u) { return u.role === 'asha'; }).map(function (u) {
            var ps = S.allPatients().filter(function (p) { return p.ashaId === u.id; });
            var vv = 0; ps.forEach(function (p) { (p.visits || []).forEach(function (v) { if (P.util.daysBetween(v.date, t) <= 30) vv++; }); });
            return '<tr><td>' + esc(uname(u)) + '</td><td>' + ps.length + '</td><td>' + vv + '</td><td>' + ps.filter(function (p) { return dueState(p) === 'overdue'; }).length + '</td><td>' + ps.filter(function (p) { return attention(p); }).length + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<button class="btn ghost block" data-act="exportCsv">' + ic('download', 18) + ' ' + L('Export register (CSV)', 'रजिस्टर एक्सपोर्ट करें (CSV)') + '</button>';
      }
      return shell({ title: L('Dashboard', 'डैशबोर्ड'), active: 'dashboard' }, h);
    }
  };
  function kpi(n, text, icon, color, href) {
    return '<' + (href ? 'a href="' + href + '"' : 'div') + ' class="kpi ' + color + '"><span class="k-ic">' + ic(icon, 18) + '</span><b>' + n + '</b><span>' + esc(text) + '</span></' + (href ? 'a' : 'div') + '>';
  }

  /* ---------- ask the register by voice ---------- */
  function nameList(arr) { var n = arr.slice(0, 5).map(pname); var more = arr.length - n.length; return n.join(', ') + (more > 0 ? L(' and ' + more + ' more', ' और ' + more + ' अन्य') : ''); }
  function patientSummary(p) {
    var v = lastVisit(p), hi = lang() === 'hi', parts = [pname(p)];
    if (p.type === 'pregnancy' && p.status === 'active') parts.push(hi ? monthsLabel(curMonths(p)) + ' महीने की गर्भवती' : monthsLabel(curMonths(p)) + ' months pregnant');
    if (p.type === 'newborn') parts.push(hi ? 'नवजात, ' + nbDays(p) + ' दिन' : 'newborn, ' + nbDays(p) + ' days old');
    if (v) {
      parts.push((hi ? 'पिछली विज़िट ' : 'last visit ') + fmtDate(v.date, { day: 'numeric', month: 'long' }));
      if (v.bp) parts.push(hi ? 'बीपी ' + v.bp.sys + ' बटा ' + v.bp.dia : 'BP ' + v.bp.sys + ' over ' + v.bp.dia);
      if (v.hb) parts.push(hi ? 'हीमोग्लोबिन ' + v.hb : 'haemoglobin ' + v.hb);
      if (v.weight) parts.push(hi ? 'वजन ' + v.weight + ' किलो' : 'weight ' + v.weight + ' kilos');
    }
    if (p.nextVisit && p.status === 'active') parts.push((hi ? 'अगली विज़िट ' : 'next visit ') + relDay(p.nextVisit));
    var a = attention(p); if (a) parts.push(hi ? 'ध्यान दें: ' + v.flags[0].hi.split(/[.।](?=\s|$)/)[0] : 'Attention: ' + v.flags[0].en.split(/[.।](?=\s|$)/)[0]);
    return { text: parts.join(hi ? '। ' : '. '), items: [p] };
  }
  function answerQuery(q) {
    var s = P.normalize(q), b = reminderBuckets(), list = myPatients(), hi = lang() === 'hi';
    var hits = list.filter(function (p) {
      var nm = (p.type === 'newborn' ? (p.motherName || '') : p.name).toLowerCase().split(' ')[0];
      var nh = (p.type === 'newborn' ? (p.motherNameHi || '') : (p.nameHi || '')).split(' ')[0];
      return (nm.length > 2 && s.indexOf(nm) >= 0) || (nh && s.indexOf(nh) >= 0);
    });
    if (/(teek|tika|टीक|टीका|टीके|vaccin|immuni|hbnc)/.test(s)) {
      var vl = myPatients().filter(function (p) { return nextVax(p); }).sort(function (a, b) { return nextVax(a).inDays - nextVax(b).inDays; });
      if (!vl.length) return { text: L('No newborns with vaccines due.', 'किसी नवजात का टीका बाकी नहीं।'), items: [] };
      return { text: vl.slice(0, 4).map(function (p) { return pname(p) + ': ' + vaxText(nextVax(p)); }).join('। ') + L('. Confirm doses on the MCP card.', '। MCP कार्ड से मिलाएं।'), items: vl };
    }
    if (/(deliver|प्रसव|prasav|parsav|डिलीवरी|due date|\bedd\b|bachcha kab|बच्चा कब|बच्चे का जन्म|janm kab|kab hog|कब होग)/.test(s)) {
      if (hits.length && hits[0].type === 'pregnancy') {
        var hp = hits[0];
        if (!edd(hp)) return { text: L(pname(hp) + ': ' + (hp.status === 'delivered' ? 'already delivered.' : 'status ' + hp.status + '.'), pname(hp) + ': ' + (hp.status === 'delivered' ? 'प्रसव हो चुका है।' : 'स्थिति ' + hp.status + '।')), items: [hp] };
        return { text: L(pname(hp) + ' — expected delivery ' + eddText(hp) + '. This is an estimate from the pregnancy month; confirm with the ANM card.', pname(hp) + ' — संभावित प्रसव ' + eddText(hp) + '। यह गर्भ के महीने से अनुमान है; ANM कार्ड से मिलान करें।'), items: [hp] };
      }
      var ds = deliveriesSoon(30);
      if (!ds.length) return { text: L('No deliveries expected in the next 30 days.', 'अगले 30 दिन में कोई प्रसव संभावित नहीं।'), items: [] };
      return { text: L(ds.length + ' deliveries expected in 30 days: ' + ds.slice(0, 5).map(function (p) { return pname(p) + ' (' + eddIn(p) + ' days)'; }).join(', ') + '. Plan hospital delivery and transport.', '30 दिन में ' + ds.length + ' प्रसव संभावित: ' + ds.slice(0, 5).map(function (p) { return pname(p) + ' (' + eddIn(p) + ' दिन)'; }).join(', ') + '। अस्पताल और गाड़ी की तैयारी करवाएं।'), items: ds };
    }
    if (hits.length) return patientSummary(hits[0]);
    if (/(khatr|खतर|risk|जोखिम|ध्यान|attention|danger|high|serious|गंभीर)/.test(s)) {
      if (!b.attention.length) return { text: L('No patient is flagged right now.', 'अभी कोई मरीज़ चिह्नित नहीं है।'), items: [] };
      return { text: L(b.attention.length + ' need attention: ' + nameList(b.attention) + '.', b.attention.length + ' मरीज़ों पर ध्यान देना है: ' + nameList(b.attention) + '।'), items: b.attention };
    }
    if (/(baki|baaki|बाकी|overdue|छूट|chhut|late|देर|miss)/.test(s)) {
      if (!b.overdue.length) return { text: L('No overdue visits. Well done!', 'कोई विज़िट बाकी नहीं। शाबाश!'), items: [] };
      return { text: L(b.overdue.length + ' visits are overdue: ' + nameList(b.overdue) + '.', b.overdue.length + ' विज़िट देरी से बाकी हैं: ' + nameList(b.overdue) + '।'), items: b.overdue };
    }
    if (/(kitn|कितन|how many|count|total|\bkul\b|कुल)/.test(s)) {
      var preg = list.filter(function (p) { return p.status === 'active' && p.type === 'pregnancy'; }).length;
      var nb = list.filter(function (p) { return p.status === 'active' && p.type === 'newborn'; }).length;
      return { text: L(preg + ' active pregnancies and ' + nb + ' newborns in your register.', 'आपके रजिस्टर में ' + preg + ' गर्भवती महिलाएं और ' + nb + ' नवजात हैं।'), items: [] };
    }
    if (/(aaj|आज|today|ghar|घर|plan|visit|विज़िट|विजिट|kaha|कहां|कहाँ|jaana|जाना)/.test(s)) {
      var todo = b.overdue.concat(b.today);
      if (!todo.length) return { text: L('No visits due today.', 'आज कोई विज़िट नहीं है।'), items: [] };
      return { text: L('Today: ' + todo.length + ' visits. ' + nameList(todo) + '.' + (b.overdue.length ? ' ' + b.overdue.length + ' of them are overdue.' : ''), 'आज ' + todo.length + ' घर जाना है: ' + nameList(todo) + '।' + (b.overdue.length ? ' इनमें ' + b.overdue.length + ' देरी से हैं।' : '')), items: todo };
    }
    return null;
  }
  var ASK_EX = [['आज किसके घर जाना है?', 'Whose house do I visit today?'], ['किस पर ध्यान देना है?', 'Who is high risk?'], ['सुनीता का पिछला बीपी?', 'Sunita’s last BP?'], ['कितनी गर्भवती महिलाएं हैं?', 'How many pregnancies?'], ['कौन सी विज़िट बाकी है?', 'Which visits are overdue?'], ['किसकी डिलीवरी पास है?', 'Whose delivery is near?'], ['किस बच्चे का टीका बाकी है?', 'Which baby needs vaccines?'], ['पिछली विज़िट में किसे आयरन नहीं मिला?', 'Who did not get iron at the last visit?'], ['इस हफ़्ते का प्लान बनाओ', 'Plan my week']];
  var AI_EX_FROM = 7; // examples from this index are answered by the AI
  V.ask = {
    render: function () {
      var a = state.askAnswer;
      var h = '<div class="record"><div class="mic-wrap" id="micWrap"><span class="ring r1"></span><span class="ring r2"></span><span class="ring r3"></span>' +
        '<button class="mic-big" data-act="askListen" id="micBtn" aria-label="' + L('Ask by voice', 'बोलकर पूछें') + '">' + ic('mic', 52) + '</button></div>' +
        '<div class="rec-status" id="recStatus">' + L('Ask your register anything', 'अपने रजिस्टर से कुछ भी पूछें') + '</div>' +
        '<form id="askForm" class="ask-form"><input id="askQ" value="' + esc(state.askQ || '') + '" placeholder="' + esc(L('Or type a question…', 'या सवाल लिखें…')) + '" autocomplete="off"><button class="btn primary" type="submit">' + L('Ask', 'पूछें') + '</button></form>' +
        '<div class="chips ask-ex">' + ASK_EX.map(function (x, i) { return '<button class="tchip' + (i >= AI_EX_FROM ? ' ai' : '') + '" data-act="askEx" data-i="' + i + '">' + (i >= AI_EX_FROM ? ic('spark', 13) + ' ' : '') + esc(lang() === 'hi' ? x[0] : x[1]) + '</button>'; }).join('') + '</div>';
      if (a && a.loading) h += aiLoadingCard(L('Thinking over your register…', 'आपके रजिस्टर पर सोच रहे हैं…'));
      else if (a) h += '<div class="card answer' + (a.ai ? ' ai-card' : '') + '"><div class="card-h"><h3>' + (a.ai ? aiBadge(a.ai) : a.offline ? ic('shield', 18) + ' ' + L('On-device answer', 'फ़ोन पर बना जवाब') : ic('speaker', 18) + ' ' + L('Answer', 'जवाब')) + '</h3><button class="link small" data-act="askSpeak">' + ic('speaker', 14) + ' ' + L('Play again', 'फिर सुनें') + '</button></div><p>' + esc(a.text) + '</p>' + (a.items.length ? '<div class="list">' + a.items.slice(0, 8).map(function (p) { return pRow(p); }).join('') + '</div>' : '') + (a.offline ? '<p class="ai-note" title="' + esc(a.err) + '">' + ic('alert', 12) + ' ' + L('AI is busy right now, so this answer comes from your register on the phone.', 'AI अभी व्यस्त है, इसलिए यह जवाब फ़ोन के रजिस्टर से है।') + (a.err ? ' <small class="err-code">' + esc(a.err) + '</small>' : '') + '</p>' : '') + (a.ai ? '<p class="ai-note">' + ic('shield', 12) + ' ' + L('Names never left this phone — the AI saw only P1, P2… Check before acting.', 'नाम इस फ़ोन से बाहर नहीं गए — AI ने सिर्फ़ P1, P2… देखा। काम से पहले जांच लें।') + '</p>' : '') + '</div>';
      h += '</div>';
      return shell({ title: L('Ask by voice', 'बोलकर पूछें'), back: true, nav: false }, h);
    },
    mount: function () {
      document.getElementById('askForm').addEventListener('submit', function (e) { e.preventDefault(); runAsk(document.getElementById('askQ').value); });
      if (state.askSpeakPending && state.askAnswer) { state.askSpeakPending = false; setTimeout(function () { speak(state.askAnswer.text); }, 250); }
    }
  };
  function runAsk(q, forceAI) {
    q = (q || '').trim(); if (!q) return;
    state.askQ = q; S.log(state.user.id, 'ask');
    var local = forceAI ? null : answerQuery(q);
    if (local) { state.askAnswer = local; state.askSpeakPending = true; rerender(); return; }
    var sorry = { text: L('Sorry, I didn’t understand. Try: “Whose house today?” or a patient’s name.', 'माफ़ कीजिए, समझ नहीं आया। ऐसे पूछें: “आज किसके घर जाना है?” या मरीज़ का नाम बोलें।'), items: [] };
    if (!window.BolAI) { state.askAnswer = sorry; state.askSpeakPending = true; rerender(); return; }
    var token = {}; state.askAnswer = { loading: true, token: token }; rerender();
    askAI(q).then(function (res) {
      if (!state.askAnswer || state.askAnswer.token !== token) return;
      state.askAnswer = res || sorry; state.askSpeakPending = true;
      if (location.hash.indexOf('#/ask') === 0) rerender();
    });
  }

  /* ---------- AI over the register (privacy-preserving) ----------
     Each patient becomes a token (P1, P2…) with clinical fields only. Names, husbands, villages and
     phone numbers never leave the phone; the reply's tokens are swapped back to names on the phone. */
  function registerSnapshot() {
    var list = myPatients().filter(function (p) { return p.status === 'active'; });
    var map = {}, names = [], lines = [], t = today();
    var lbl = function (g, k) { var x = R.LABELS && R.LABELS[g] && R.LABELS[g][k]; return x ? x[0] : k; };
    list.forEach(function (p, i) {
      var tok = 'P' + (i + 1); map[tok] = p;
      [p.name, p.nameHi, p.husband, p.motherName, p.motherNameHi, p.village, p.villageHi].forEach(function (n) { if (n) String(n).split(/\s+/).forEach(function (w) { if (w.length > 2) names.push(w); }); });
      var v = lastVisit(p), f = [];
      if (p.type === 'pregnancy') { f.push('pregnant, month ' + (curMonths(p) || '?')); if (p.age) f.push('age ' + p.age); if (edd(p)) f.push('expected delivery ' + edd(p) + ' (in ' + eddIn(p) + ' days)'); }
      else {
        f.push('newborn, ' + nbDays(p) + ' days old');
        var hs = hbnc(p), mis = hs.filter(function (x) { return x.status === 'missed'; }).map(function (x) { return x.day; }), due = hs.filter(function (x) { return x.status === 'due'; }).map(function (x) { return x.day; });
        if (mis.length) f.push('HBNC visits missed: day ' + mis.join(', '));
        if (due.length) f.push('HBNC visit due now: day ' + due.join(', '));
        var nv = nextVax(p); if (nv) f.push('next vaccines ' + nv.en + ' (' + nv.doses.join(', ') + ') on ' + nv.date + ' (in ' + nv.inDays + ' days)');
      }
      if (v) {
        var vf = [];
        if (v.bp) vf.push('BP ' + v.bp.sys + '/' + v.bp.dia);
        if (v.hb) vf.push('Hb ' + v.hb);
        if (v.weight) vf.push('weight ' + v.weight + ' kg');
        if (v.temp) vf.push('temp ' + v.temp + ' C');
        vf.push('given: ' + ((v.actions || []).map(function (k) { return lbl('actions', k); }).join(', ') || 'nothing recorded'));
        if (v.symptoms && v.symptoms.length) vf.push('danger signs: ' + v.symptoms.map(function (k) { return lbl('symptoms', k); }).join(', '));
        f.push('last visit ' + v.date + ' (' + P.util.daysBetween(v.date, t) + ' days ago): ' + vf.join('; '));
        f.push('visits so far ' + (p.visits || []).length);
      } else f.push('no visit yet');
      if (p.nextVisit) { var n = P.util.daysBetween(t, p.nextVisit); f.push('next visit ' + p.nextVisit + (n < 0 ? ' (OVERDUE ' + (-n) + ' days)' : n === 0 ? ' (TODAY)' : ' (in ' + n + ' days)')); }
      var a = attention(p); if (a) f.push('ALERT ' + a + ': ' + v.flags.map(function (x) { return x.en.split(/[.](?=\s|$)/)[0]; }).join('; '));
      if (!p.rchId) f.push('RCH ID missing');
      lines.push(tok + ' | ' + f.join(' | '));
    });
    return { text: lines.join('\n'), map: map, names: names };
  }
  function askAI(q) {
    var snap = registerSnapshot();
    var day = P.util.parseISO(today()).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return window.BolAI.ask(q, snap.text, day + ' (' + today() + ')', snap.names).then(function (r) {
      if (!r || !r.engine) return { text: L('AI is not available on this device right now. Try: “Whose house today?” or a patient’s name.', 'अभी इस डिवाइस पर AI उपलब्ध नहीं। ऐसे पूछें: “आज किसके घर जाना है?” या मरीज़ का नाम बोलें।'), items: [] };
      if (!r.data) {
        try { console.warn('BolRegister AI ask failed:', r.error); } catch (e) { }
        // Never leave the worker empty-handed: answer from the phone's own register.
        var b = reminderBuckets(), items = b.overdue.concat(b.today, b.attention).filter(function (p, i, a) { return a.indexOf(p) === i; });
        return { text: localBrief(), items: items, offline: true, err: r.error || '' };
      }
      var text = r.data.answer.replace(/\bP(\d+)\b/g, function (m) { return snap.map[m] ? pname(snap.map[m]) : m; });
      var items = []; r.data.ids.forEach(function (id) { if (snap.map[id] && items.indexOf(snap.map[id]) < 0) items.push(snap.map[id]); });
      return { text: text, items: items, ai: r.engine };
    }).catch(function () { return null; });
  }
  function aiBadge(engine) {
    var nm = engine === 'builtin' ? L('On-device AI', 'फ़ोन पर AI') : 'Gemini AI';
    return '<span class="ai-badge">' + ic('spark', 14) + ' ' + esc(nm) + '</span>';
  }
  function aiLoadingCard(msg) {
    return '<div class="card answer ai-card"><div class="card-h"><h3><span class="ai-badge">' + ic('spark', 14) + ' AI</span></h3></div><p class="muted">' + esc(msg) + '</p><div class="shimmer"><i></i><i></i><i style="width:60%"></i></div></div>';
  }
  /* Today's brief: instant on-device summary; an AI visit plan can be added on top. */
  function localBrief() {
    var b = reminderBuckets(), ds = deliveriesSoon(30), parts = [];
    var todo = b.overdue.concat(b.today);
    parts.push(todo.length ? L(todo.length + ' visits today' + (b.overdue.length ? ' (' + b.overdue.length + ' overdue)' : '') + ': ' + nameList(todo) + '.', 'आज ' + todo.length + ' विज़िट' + (b.overdue.length ? ' (' + b.overdue.length + ' देरी से)' : '') + ': ' + nameList(todo) + '।') : L('No visits due today.', 'आज कोई विज़िट नहीं।'));
    if (b.attention.length) parts.push(isSup() ? L('Need your review: ' + nameList(b.attention) + '.', 'आपकी समीक्षा ज़रूरी: ' + nameList(b.attention) + '।') : L('Get reviewed by ANM: ' + nameList(b.attention) + '.', 'ANM से जांच करवाएं: ' + nameList(b.attention) + '।'));
    if (ds.length) parts.push(L(ds.length + ' deliveries in 30 days: ' + nameList(ds) + '.', '30 दिन में ' + ds.length + ' प्रसव: ' + nameList(ds) + '।'));
    return parts.join(' ');
  }

  /* ---------- RCH / ANMOL sync (sandbox) ---------- */
  function allVisits() {
    var out = [];
    myPatients().forEach(function (p) { (p.visits || []).forEach(function (v) { out.push({ p: p, v: v }); }); });
    return out.sort(function (a, b) { return a.v.date < b.v.date ? 1 : -1; });
  }
  function rchIssues(p, v) {
    var is = [];
    if (!p.rchId) is.push(L('RCH ID missing', 'RCH ID नहीं है'));
    if (p.type === 'pregnancy' && !v.bp) is.push(L('BP not recorded', 'बीपी दर्ज नहीं'));
    if (p.type === 'pregnancy' && !v.months) is.push(L('Pregnancy month missing', 'गर्भ का महीना नहीं'));
    if (p.type === 'newborn' && !v.weight) is.push(L('Baby weight missing', 'शिशु का वजन नहीं'));
    if (!v.nextVisit) is.push(L('Next due date missing', 'अगली तारीख नहीं'));
    return is;
  }
  function rchRecord(p, v) {
    var a = v.actions || [];
    return {
      rch_id: p.rchId || null, beneficiary_name: p.name, beneficiary_type: p.type === 'newborn' ? 'Infant' : 'PW',
      visit_type: p.type === 'newborn' ? 'HBNC' : 'ANC', visit_date: v.date,
      pregnancy_month: v.months || null, infant_age_days: v.nbDays != null ? v.nbDays : null,
      bp_systolic: v.bp ? v.bp.sys : null, bp_diastolic: v.bp ? v.bp.dia : null, hb_gdl: v.hb || null,
      weight_kg: v.weight || null, temperature_c: v.temp || null,
      ifa_given: a.indexOf('ifa') >= 0, calcium_given: a.indexOf('calcium') >= 0, td_given: a.indexOf('td') >= 0,
      vaccination_given: a.indexOf('vaccine') >= 0, referred: a.indexOf('referral') >= 0,
      danger_signs: v.symptoms || [], high_risk: R.level(v.flags) !== 'normal', alert_level: R.level(v.flags),
      next_due_date: v.nextVisit || null, recorded_by: v.by, capture: v.source === 'voice' ? 'voice' : v.source === 'text' ? 'typed' : 'paper',
      confirmed_by_worker: v.source !== 'paper-import'
    };
  }
  V.rch = {
    render: function () {
      var rows = allVisits(), pending = rows.filter(function (r) { return !r.v.rchSyncedAt; });
      var ready = pending.filter(function (r) { return !rchIssues(r.p, r.v).length; });
      var synced = rows.length - pending.length;
      var MAP = [
        ['RCH ID (12-digit, MCP card)', 'patient.rchId'], ['Visit type / date', 'ANC or HBNC · visit.date'], ['Pregnancy month · infant age', 'visit.months · visit.nbDays'],
        ['BP systolic / diastolic', 'visit.bp'], ['Hb (g/dL) · weight · temperature', 'visit.hb · weight · temp'], ['IFA · calcium · Td · vaccination', 'visit.actions'],
        ['Danger signs · high-risk flag', 'visit.symptoms · rules engine'], ['Referral · next due date', 'actions.referral · visit.nextVisit']
      ];
      var h = '<div class="banner info">' + ic('shield', 18) + '<span><b>' + L('Sandbox mode', 'सैंडबॉक्स मोड') + '.</b> ' +
        L('BolRegister prepares records in RCH-aligned fields, validates them and produces an upload file. Live push to the RCH portal / ANMOL needs state NHM API credentials, which is planned for the pilot. BolRegister adds to RCH and does not replace it.', 'BolRegister रिकॉर्ड को RCH जैसे फ़ील्ड में तैयार करता है, जांचता है और अपलोड फ़ाइल बनाता है। RCH पोर्टल / ANMOL पर सीधा भेजने के लिए राज्य NHM की API अनुमति चाहिए, जो पायलट में जुड़ेगी। यह RCH की जगह नहीं, उसका साथी है।') + '</span></div>' +
        '<div class="kpis">' + kpi(pending.length, L('Waiting to sync', 'सिंक बाकी'), 'clock', 'amber', '') + kpi(ready.length, L('Ready (validated)', 'तैयार (जांचे गए)'), 'check', 'green', '') +
        kpi(pending.length - ready.length, L('Need fixing', 'सुधार ज़रूरी'), 'alert', 'red', '') + kpi(synced, L('Already synced', 'सिंक हो चुके'), 'refresh', 'blue', '') + '</div>';
      h += '<div class="card"><div class="card-h"><h3>' + L('Validation', 'जांच') + '</h3></div>' + (pending.length ? pending.slice(0, 12).map(function (r) {
        var is = rchIssues(r.p, r.v);
        return '<a class="prow" href="#/patient/' + r.p.id + '">' + avatar(r.p) + '<div class="pinfo"><div class="pname">' + esc(pname(r.p)) + '</div><div class="psub">' + esc(fmtDate(r.v.date) + ' · ' + (r.p.rchId ? 'RCH ' + r.p.rchId : '—')) + '</div>' +
          (is.length ? '<div class="psub" style="color:var(--red)">' + esc(is.join(' · ')) + '</div>' : '') + '</div><span class="chip ' + (is.length ? 'urgent' : 'due-soon') + '">' + (is.length ? L('Fix', 'सुधारें') : L('Ready', 'तैयार')) + '</span></a>';
      }).join('') : '<p class="empty">' + L('Everything is synced.', 'सब सिंक हो चुका है।') + '</p>') + '</div>';
      h += '<div class="card"><div class="card-h"><h3>' + L('Field mapping', 'फ़ील्ड मैपिंग') + '</h3></div><table class="tbl small-tbl"><thead><tr><th>' + L('RCH register field', 'RCH रजिस्टर फ़ील्ड') + '</th><th>BolRegister</th></tr></thead><tbody>' +
        MAP.map(function (m) { return '<tr><td>' + esc(m[0]) + '</td><td>' + esc(m[1]) + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<p class="muted small">' + L('Draft mapping, to be matched with the state’s RCH schema during the pilot.', 'प्रारूप मैपिंग — पायलट में राज्य के RCH स्कीमा से मिलाई जाएगी।') + '</p></div>';
      h += '<button class="btn primary block" data-act="rchExport"' + (ready.length ? '' : ' disabled') + '>' + ic('download', 18) + ' ' + L('Download RCH upload file (' + ready.length + ')', 'RCH अपलोड फ़ाइल डाउनलोड करें (' + ready.length + ')') + '</button>' +
        (isSup() ? '<button class="btn ghost block" data-act="rchMark"' + (ready.length ? '' : ' disabled') + '>' + ic('check', 18) + ' ' + L('Mark ' + ready.length + ' as uploaded (sandbox)', ready.length + ' को अपलोड हुआ चिह्नित करें (सैंडबॉक्स)') + '</button>'
          : '<p class="muted small" style="text-align:center">' + L('Your ANM marks records as uploaded after entering them in ANMOL.', 'ANMOL में दर्ज करने के बाद ANM इन्हें अपलोड हुआ चिह्नित करती हैं।') + '</p>');
      return shell({ title: L('RCH / ANMOL sync', 'RCH / ANMOL सिंक'), back: true, nav: false }, h);
    }
  };

  /* ---------- printable register ---------- */
  V.print = {
    render: function () {
      var t = today(), list = myPatients().filter(function (p) { return p.status === 'active'; });
      var monthName = P.util.parseISO(t).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
      var rows = list.map(function (p, i) {
        var v = lastVisit(p), a = attention(p);
        return '<tr><td>' + (i + 1) + '</td><td><b>' + esc(pname(p)) + '</b><br><small>' + esc(village(p)) + '</small></td><td>' +
          (p.type === 'pregnancy' ? L('ANC', 'गर्भ') + ' · ' + monthsLabel(curMonths(p) || 0) + L(' m', ' मा') : L('Newborn', 'नवजात') + ' · ' + nbDays(p) + L(' d', ' दि')) + '</td><td>' +
          (v ? fmtDate(v.date) : '—') + '</td><td>' + (v && v.bp ? v.bp.sys + '/' + v.bp.dia : '—') + '</td><td>' + (v && v.hb ? v.hb : '—') + '</td><td>' + (v && v.weight ? v.weight : '—') + '</td><td>' +
          (v && v.actions.length ? v.actions.map(function (k) { return label('actions', k); }).join(', ') : '—') + '</td><td>' + (p.nextVisit ? fmtDate(p.nextVisit) : '—') + '</td><td>' +
          (a ? '<b class="' + a + '">' + (a === 'urgent' ? L('Urgent', 'तुरंत') : L('Review', 'समीक्षा')) + '</b>' : '✓') + '</td></tr>';
      }).join('');
      var h = '<div class="print-head"><h2>' + L('Maternal & Newborn Visit Register', 'मातृ एवं नवजात विज़िट रजिस्टर') + '</h2><p>' + esc(uname(state.user)) + ' · ' + esc(lang() === 'hi' ? state.user.areaHi : state.user.area) + ' · ' + esc(monthName) + '</p></div>' +
        '<button class="btn primary block no-print" data-act="doPrint">' + ic('download', 18) + ' ' + L('Print / Save as PDF', 'प्रिंट करें / PDF सेव करें') + '</button>' +
        '<div class="print-wrap"><table class="ptbl"><thead><tr><th>#</th><th>' + L('Name / village', 'नाम / गांव') + '</th><th>' + L('Stage', 'अवस्था') + '</th><th>' + L('Last visit', 'पिछली विज़िट') + '</th><th>BP</th><th>Hb</th><th>' + L('Wt', 'वजन') + '</th><th>' + L('Given', 'दिया') + '</th><th>' + L('Next', 'अगली') + '</th><th>' + L('Alert', 'चेतावनी') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<p class="muted small">' + L('Generated by BolRegister from voice records · alerts are rule-based, not a diagnosis.', 'BolRegister द्वारा आवाज़ रिकॉर्ड से बनाया गया · चेतावनी नियम-आधारित है, निदान नहीं।') + '</p>';
      return shell({ title: L('Register', 'रजिस्टर'), back: true, nav: false, cls: 'print-view' }, h);
    }
  };

  /* ---------- voice latency ---------- */
  function latencyCard() {
    var sum = LAT.summary(), keys = Object.keys(sum);
    var names = { stt_final: L('Speech end → final transcript', 'बोलना ख़त्म → पूरा टेक्स्ट'), extract: L('Transcript → record', 'टेक्स्ट → रिकॉर्ड'),
      ai_check: L('AI cross-check', 'AI जांच'), tts_start: L('Read-back request → first audio', 'पढ़ना शुरू होने में'),
      turn_gap: L('Pause: you stop → app speaks', 'ठहराव: आप रुकीं → ऐप बोला'), confirm_stt: L('“Haan” → recognised', '“हाँ” → पहचाना') };
    var rows = keys.length ? keys.map(function (k) {
      var m = sum[k], base = k.split(':')[0], tag = k.split(':')[1];
      return '<tr><td>' + esc(names[base] || base) + (tag ? ' <small class="muted">' + esc(tag) + '</small>' : '') + '</td><td>' + m.n + '</td><td>' + m.p50 + '</td><td>' + m.p95 + '</td></tr>';
    }).join('') : '<tr><td colspan="4" class="muted">' + L('No voice turns yet. Record a visit to measure.', 'अभी कोई माप नहीं। एक विज़िट रिकॉर्ड करें।') + '</td></tr>';
    return '<div class="card"><div class="card-h"><h3>' + L('Voice latency (this phone)', 'आवाज़ की गति (इस फ़ोन पर)') + '</h3></div>' +
      '<p class="muted small">' + L('Measured on this device, in milliseconds. Stays on the phone. The pause includes a deliberate 0.15 s gap before read-back.', 'इसी डिवाइस पर, मिलीसेकंड में। डेटा फ़ोन पर ही रहता है। ठहराव में पढ़ने से पहले जानबूझकर 0.15 सेकंड शामिल है।') + '</p>' +
      '<table class="lat"><thead><tr><th></th><th>n</th><th>p50</th><th>p95</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<button class="btn ghost block" data-act="latCopy">' + L('Copy as JSON', 'JSON कॉपी करें') + '</button>' +
      '<button class="btn ghost block" data-act="latClear">' + L('Clear measurements', 'माप मिटाएं') + '</button></div>';
  }

  /* ---------- settings ---------- */
  V.settings = {
    render: function () {
      var s = settings(), th = s.thresholds, sup = isSup();
      var TH = [
        ['bpSys', L('BP alert — systolic ≥', 'बीपी चेतावनी — ऊपर ≥')], ['bpDia', L('BP alert — diastolic ≥', 'बीपी चेतावनी — नीचे ≥')],
        ['bpSevereSys', L('BP urgent — systolic ≥', 'बीपी गंभीर — ऊपर ≥')], ['bpSevereDia', L('BP urgent — diastolic ≥', 'बीपी गंभीर — नीचे ≥')],
        ['hbLow', L('Hb alert below (g/dL)', 'Hb चेतावनी से कम')], ['hbSevere', L('Hb urgent below (g/dL)', 'Hb गंभीर से कम')],
        ['ageMin', L('Mother age alert below', 'मां की उम्र चेतावनी से कम')], ['ageMax', L('Mother age alert above', 'मां की उम्र चेतावनी से ज़्यादा')],
        ['nbWeightLow', L('Newborn weight alert below (kg)', 'नवजात वजन चेतावनी से कम')], ['nbWeightSevere', L('Newborn weight urgent below (kg)', 'नवजात वजन गंभीर से कम')],
        ['feverC', L('Fever at or above (°C)', 'बुखार ≥ (°C)')]
      ];
      var h = '<div class="card"><div class="card-h"><h3>' + L('Profile', 'प्रोफ़ाइल') + '</h3></div><div class="pb-main"><span class="avatar ' + (sup ? 'sup' : '') + '">' + esc(initials(state.user.name)) + '</span><div class="pb-t"><b>' + esc(uname(state.user)) + '</b><small>' + esc(lang() === 'hi' ? state.user.areaHi : state.user.area) + '</small></div><span class="tag ' + (sup ? 'new' : 'ok') + '">' + (sup ? 'ANM' : 'ASHA') + '</span></div></div>' +
        '<div class="card"><div class="card-h"><h3>' + L('Language & voice', 'भाषा और आवाज़') + '</h3></div>' +
        row(L('App language', 'ऐप की भाषा'), '<div class="seg small"><button class="' + (s.lang === 'hi' ? 'on' : '') + '" data-act="setLang" data-v="hi">हिंदी</button><button class="' + (s.lang === 'en' ? 'on' : '') + '" data-act="setLang" data-v="en">English</button></div>') +
        row(L('Voice input language', 'बोलने की भाषा'), '<div class="seg small"><button class="' + (s.voiceLang === 'hi' ? 'on' : '') + '" data-act="voiceLang" data-v="hi">हिंदी</button><button class="' + (s.voiceLang === 'en' ? 'on' : '') + '" data-act="voiceLang" data-v="en">English</button></div>') +
        row(L('Read back before saving', 'सेव से पहले पढ़कर सुनाएं'), '<label class="switch"><input type="checkbox" data-set="autoRead"' + (s.autoRead ? ' checked' : '') + '><i></i></label>') +
        row(L('Speaking speed', 'बोलने की गति'), '<input type="range" min="0.6" max="1.3" step="0.05" value="' + s.rate + '" data-set="rate">') +
        row(L('Speech recognition', 'आवाज़ पहचान'), '<span class="tag ' + (SR ? 'ok' : 'new') + '">' + (SR ? L('Available', 'उपलब्ध') : L('Text fallback', 'टेक्स्ट विकल्प')) + '</span>') + '</div>' +
        aiSettings() + latencyCard() +
        '<div class="card"><div class="card-h"><h3>' + L('Clinical alert rules', 'क्लिनिकल चेतावनी नियम') + '</h3>' + (sup ? '<span class="tag new">' + L('Editable', 'बदल सकते हैं') + '</span>' : '<span class="tag">' + ic('lock', 12) + ' ' + L('ANM only', 'सिर्फ़ ANM') + '</span>') + '</div>' +
        '<p class="muted small">' + L('Alerts only flag a record and direct the worker to a qualified professional. The app never diagnoses or prescribes.', 'चेतावनी सिर्फ़ रिकॉर्ड को चिह्नित करती है और योग्य स्वास्थ्य कर्मी के पास भेजती है। ऐप कभी निदान या दवा नहीं बताता।') + '</p>' +
        '<form id="thForm" class="th-grid">' + TH.map(function (x) { return '<label><span>' + esc(x[1]) + '</span><input type="number" step="0.1" name="' + x[0] + '" value="' + th[x[0]] + '"' + (sup ? '' : ' disabled') + '></label>'; }).join('') +
        (sup ? '<button class="btn primary block" type="submit">' + L('Save rules', 'नियम सेव करें') + '</button><button class="btn ghost block" type="button" data-act="resetRules">' + L('Restore defaults', 'डिफ़ॉल्ट वापस') + '</button>' : '') + '</form></div>' +
        '<div class="card"><div class="card-h"><h3>' + ic('shield', 18) + ' ' + L('Privacy & security', 'गोपनीयता और सुरक्षा') + '</h3></div><ul class="plain">' +
        '<li>' + L('Patient data stays on this device (no server, no cloud, no API keys).', 'मरीज़ का डेटा सिर्फ़ इसी डिवाइस पर (कोई सर्वर, क्लाउड या API key नहीं)।') + '</li>' +
        '<li>' + L('PIN login; PINs stored only as salted SHA-256 hashes; 5 wrong tries = 30 s lock.', 'PIN लॉगिन; PIN सिर्फ़ SHA-256 हैश में; 5 गलत प्रयास = 30 सेकंड लॉक।') + '</li>' +
        '<li>' + L('Auto-lock after ' + s.lockMinutes + ' minutes of inactivity.', s.lockMinutes + ' मिनट निष्क्रियता के बाद अपने आप लॉक।') + '</li>' +
        '<li>' + L('Role-based access: ASHA sees only her patients; ANM sees all, edits rules, exports.', 'भूमिका-आधारित पहुंच: आशा सिर्फ़ अपने मरीज़ देखती है; ANM सब देखती है, नियम बदलती है, एक्सपोर्ट करती है।') + '</li>' +
        '<li>' + L('Phone numbers masked; every save is written to an audit log.', 'फ़ोन नंबर छिपे; हर सेव ऑडिट लॉग में दर्ज।') + '</li></ul>' +
        (sup ? '<p class="muted small">' + L('Audit log entries: ', 'ऑडिट लॉग एंट्री: ') + S.audit().length + '</p>' : '') + '</div>' +
        '<div class="card"><button class="btn ghost block" data-act="resetDemo">' + ic('refresh', 18) + ' ' + L('Reset demo data', 'डेमो डेटा रीसेट करें') + '</button>' +
        '<button class="btn danger block" data-act="logout">' + ic('logout', 18) + ' ' + L('Log out', 'लॉग आउट') + '</button></div>' +
        '<p class="about">BolRegister v1.0 · Build for Bharat · ' + L('Prototype for demonstration', 'प्रदर्शन हेतु प्रोटोटाइप') + '</p>';
      return shell({ title: L('Settings', 'सेटिंग्स'), back: true }, h);
    },
    mount: function () {
      app.querySelectorAll('[data-set]').forEach(function (el) {
        el.addEventListener('change', function () {
          var k = el.getAttribute('data-set'), patch = {};
          patch[k] = el.type === 'checkbox' ? el.checked : +el.value; S.setSettings(patch);
          if (k === 'rate') speak(L('This is the speaking speed.', 'यह बोलने की गति है।'));
        });
      });
      ['aiKey', 'aiModel'].forEach(function (id) {
        var el = document.getElementById(id); if (!el) return;
        el.addEventListener('change', function () { var a = settings().ai || {}; a[id === 'aiKey' ? 'key' : 'model'] = el.value.trim(); S.setSettings({ ai: a }); toast(L('Saved', 'सेव हो गया'), 'ok'); });
      });
      var f = document.getElementById('thForm');
      if (f && isSup()) f.addEventListener('submit', function (e) {
        e.preventDefault(); var th = {};
        Array.prototype.forEach.call(f.elements, function (el) { if (el.name) th[el.name] = parseFloat(el.value); });
        S.setSettings({ thresholds: th }); S.log(state.user.id, 'rules-updated');
        toast(L('Rules saved — new records will use them.', 'नियम सेव — नए रिकॉर्ड पर लागू होंगे।'), 'ok');
      });
    }
  };
  function aiSettings() {
    var a = settings().ai || { mode: 'auto' };
    return '<div class="card"><div class="card-h"><h3>' + ic('shield', 18) + ' ' + L('AI cross-check', 'AI दोबारा जांच') + '</h3></div>' +
      '<p class="muted small">' + L('A second, independent extraction of every voice note. Agreement shows ✓ AI; any difference turns the field yellow for you to decide. Without AI the app works fully on-device.', 'हर आवाज़ नोट की दूसरी, अलग जांच। मेल खाए तो ✓ AI; अलग हो तो बॉक्स पीला और फ़ैसला आपका। AI के बिना भी ऐप पूरी तरह फ़ोन पर चलता है।') + '</p>' +
      row(L('Mode', 'मोड'), '<div class="seg small">' + [['auto', L('Auto', 'ऑटो')], ['gemini', 'Gemini'], ['off', L('Off', 'बंद')]].map(function (o) { return '<button class="' + (a.mode === o[0] ? 'on' : '') + '" data-act="aiMode" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>') +
      '<p class="muted small">' + L('Auto: uses Chrome’s built-in on-device AI when the device has it (no key, nothing leaves the phone), otherwise your Gemini key if added.', 'ऑटो: डिवाइस पर Chrome का built-in AI हो तो वही (कोई key नहीं, डेटा फ़ोन से बाहर नहीं), वरना आपकी Gemini key।') + '</p>' +
      row(L('BolRegister AI server', 'BolRegister AI सर्वर'), '<span class="tag ' + (window.BolAI && window.BolAI.cfg().proxy ? 'ok">' + L('Connected — no key needed', 'जुड़ा है — key की ज़रूरत नहीं') : 'new">' + L('Not set', 'सेट नहीं')) + '</span>') +
      '<label class="f"><span>' + L('Gemini API key (optional, stays in this browser only)', 'Gemini API key (वैकल्पिक, सिर्फ़ इसी ब्राउज़र में)') + '</span><input type="password" id="aiKey" autocomplete="off" value="' + esc(a.key || '') + '" placeholder="AIza…"></label>' +
      '<label class="f"><span>' + L('Model', 'मॉडल') + '</span><input id="aiModel" value="' + esc(a.model || 'gemini-3.5-flash-lite') + '"></label>' +
      '<p class="muted small">' + L('Privacy: the patient’s name and phone numbers are removed before a note is sent to Gemini.', 'गोपनीयता: Gemini को भेजने से पहले मरीज़ का नाम और फ़ोन नंबर हटा दिए जाते हैं।') + '</p>' +
      '<button class="btn ghost block" data-act="aiTest">' + ic('refresh', 18) + ' ' + L('Test AI connection', 'AI कनेक्शन जांचें') + '</button></div>';
  }
  function row(k, v) { return '<div class="srow"><span>' + esc(k) + '</span>' + v + '</div>'; }

  /* ================= ACTIONS ================= */
  var A = {
    back: function () { if (history.length > 1) history.back(); else go('#/home'); },
    toggleLang: function () { S.setSettings({ lang: lang() === 'hi' ? 'en' : 'hi' }); rerender(); },
    setLang: function (el) { S.setSettings({ lang: el.getAttribute('data-v') }); rerender(); },
    voiceLang: function (el) { S.setSettings({ voiceLang: el.getAttribute('data-v') }); el.parentNode.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b === el); }); },
    pickUser: function (el) { state.loginUser = el.getAttribute('data-id') || null; state.pin = ''; render(); },
    pinKey: function (el) {
      if (lockRemaining()) return;
      var k = el.getAttribute('data-k');
      if (k === 'del') state.pin = state.pin.slice(0, -1); else if (state.pin.length < 4) state.pin += k;
      if (state.pin.length === 4) {
        if (S.verifyPin(state.loginUser, state.pin)) {
          state.user = S.user(state.loginUser); state.loginUser = null; state.pin = ''; state.attempts = 0;
          S.session.set({ uid: state.user.id }); S.log(state.user.id, 'login'); state.lastActive = Date.now();
          go('#/home'); maybeNotifyDue(); return;
        }
        state.attempts++; state.pin = '';
        if (state.attempts >= 5) { state.lockUntil = Date.now() + 30000; state.attempts = 0; }
        render();
        var dots = document.getElementById('pinDots'); if (dots) dots.classList.add('shake');
        var er = document.getElementById('pinErr'); if (er && !er.textContent) er.textContent = L('Wrong PIN, try again', 'गलत PIN, फिर कोशिश करें');
        return;
      }
      render();
    },
    quickLogin: function (el) {
      state.user = S.user(el.getAttribute('data-id')); state.loginUser = null; state.pin = '';
      S.session.set({ uid: state.user.id }); S.log(state.user.id, 'demo-login'); state.lastActive = Date.now();
      go('#/home');
    },
    askListen: function () {
      setRecUI('listening', L('Listening…', 'सुन रहे हैं…'));
      listenOnce(function (alts) { runAsk(alts[0]); }, L('Ask your question…', 'अपना सवाल बोलें…'));
      setTimeout(function () { var w = document.getElementById('micWrap'); if (w && w.className.indexOf('listening') >= 0) setRecUI('idle', L('Ask your register anything', 'अपने रजिस्टर से कुछ भी पूछें')); }, 8000);
    },
    askEx: function (el) { var i = +el.getAttribute('data-i'), x = ASK_EX[i]; runAsk(lang() === 'hi' ? x[0] : x[1], i >= AI_EX_FROM); },
    aiBrief: function () {
      var token = {}; state.brief = { loading: true, token: token }; rerender();
      askAI(L('Make my visit plan for today and this week: who to visit first and why, who needs the ANM, and which deliveries to prepare for.', 'आज और इस हफ़्ते का मेरा विज़िट प्लान बनाओ: पहले किसके घर जाऊं और क्यों, किसे ANM को दिखाना है, और किस प्रसव की तैयारी करनी है।')).then(function (res) {
        if (!state.brief || state.brief.token !== token) return;
        state.brief = res && res.ai ? res : { text: L('AI is busy right now — the summary above comes straight from your register.', 'AI अभी व्यस्त है — ऊपर का सार सीधे आपके रजिस्टर से है।'), items: [], failed: true, err: res && res.err };
        if (location.hash.indexOf('#/dashboard') === 0) rerender();
      });
    },
    briefSpeak: function () { speak(state.brief && state.brief.ai ? state.brief.text : localBrief()); },
    askSpeak: function () { if (state.askAnswer) speak(state.askAnswer.text); },
    rchExport: function () {
      var ready = allVisits().filter(function (r) { return !r.v.rchSyncedAt && !rchIssues(r.p, r.v).length; });
      var payload = { format: 'bolregister-rch-aligned/v1', generated_at: new Date().toISOString(), generated_by: state.user.id,
        note: 'Field names aligned to RCH register sections; final schema to be matched with the state NHM during the pilot. Demo data.',
        records: ready.map(function (r) { return rchRecord(r.p, r.v); }) };
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
      a.download = 'rch-upload-' + today() + '.json'; a.click();
      S.log(state.user.id, 'rch-export', String(ready.length));
      toast(L(ready.length + ' records exported', ready.length + ' रिकॉर्ड एक्सपोर्ट हुए'), 'ok');
    },
    rchMark: function () {
      var n = 0, t = today();
      allVisits().forEach(function (r) { if (!r.v.rchSyncedAt && !rchIssues(r.p, r.v).length) { r.v.rchSyncedAt = t; n++; S.savePatient(r.p); } });
      S.log(state.user.id, 'rch-marked', String(n)); toast(L(n + ' records marked as uploaded', n + ' रिकॉर्ड अपलोड हुए चिह्नित'), 'ok'); rerender();
    },
    tourDone: function () { try { localStorage.setItem('bolregister.tourDone', '1'); } catch (e) { } rerender(); },
    doPrint: function () { window.print(); },
    startRecord: function (el, e) { e.preventDefault(); state.autoStart = true; var pid = el.getAttribute('data-pid'); go(pid ? '#/record/' + pid : '#/record'); },
    micNav: function (el, e) { e.preventDefault(); state.autoStart = true; go('#/record'); },
    typeMode: function (el, e) { e.preventDefault(); state.autoStart = false; state.typeMode = true; go('#/record'); },
    toggleListen: function () { if (state.listening) stopListening(); else startListening(); },
    sample: function (el) { var ta = document.getElementById('transcript'); ta.value = SAMPLES[+el.getAttribute('data-i')]; state.usedVoice = false; ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); toast(L('Demo sentence inserted (text fallback)', 'डेमो वाक्य डाला गया (टेक्स्ट विकल्प)')); },
    process: function (el) { if (state.listening) stopListening(true); processTranscript(el.getAttribute('data-pid')); },
    confirmField: function (el) { markConfirmed(el.getAttribute('data-f')); },
    useAi: function (el) {
      var d = state.draft, k = el.getAttribute('data-f'), v = d.aiNote[k];
      if (k === 'bp') { var b = String(v).split('/'); d.sys = +b[0]; d.dia = +b[1]; }
      else if (k === 'nextVisit') d.nextVisit = v; else d[k] = v;
      d.confirmed[k] = true; rerender();
    },
    aiMode: function (el) { var a = settings().ai || {}; a.mode = el.getAttribute('data-v'); S.setSettings({ ai: a }); rerender(); },
    aiTest: function () {
      var t = 'Sunita, 7 months pregnant, BP 130/90, gave iron tablets, next visit in two weeks.';
      toast(L('Testing AI…', 'AI जांच रहे हैं…'));
      window.BolAI.extract(t, ['Sunita']).then(function (r) {
        if (!r.engine) toast(L('No AI engine available. Add a Gemini key or use Chrome with built-in AI.', 'कोई AI उपलब्ध नहीं। Gemini key डालें या built-in AI वाला Chrome इस्तेमाल करें।'), 'warn');
        else if (r.data) toast(L('AI works ✓ (' + r.engine + '): BP ', 'AI चालू ✓ (' + r.engine + '): बीपी ') + r.data.bp_systolic + '/' + r.data.bp_diastolic, 'ok');
        else toast(L('AI replied but not in the expected format.', 'AI ने जवाब दिया पर सही प्रारूप में नहीं।'), 'warn');
      }).catch(function (e) { toast(L('AI error: ', 'AI त्रुटि: ') + e.message, 'warn'); });
    },
    setType: function (el) { var d = state.draft; d.type = el.getAttribute('data-v'); if (d.type === 'newborn') d.sys = d.dia = null; rerender(); },
    toggleChip: function (el) {
      var d = state.draft, g = el.getAttribute('data-g'), k = el.getAttribute('data-k'), arr = d[g], i = arr.indexOf(k);
      if (i >= 0) arr.splice(i, 1); else arr.push(k);
      el.classList.toggle('on', i < 0);
      if (d.uncertain[g] && !d.confirmed[g]) markConfirmed(g); else refreshReview();
    },
    readBack: function () { readBack(); },
    reRecord: function () { var pid = state.draft && state.draft.patientId; state.autoStart = true; go(pid ? '#/record/' + pid : '#/record'); },
    save: function () { saveDraft(); },
    voiceConfirm: function () {
      listenOnce(function (alts) {
        var t = alts.join(' | ');
        if (/(nahi|nahin|नहीं|नही|\bno\b|galat|गलत|wrong)/.test(t)) { speak(L('Okay. Please correct the details.', 'ठीक है। जानकारी सुधार लें।')); return; }
        if (/(haan|han|\bha\b|हाँ|हां|हा|yes|yeah|sahi|सही|theek|ठीक|save|सेव|\bok\b|okay)/.test(t)) {
          if (pendingCount(state.draft)) speak(L('Please confirm the yellow fields first.', 'पहले पीले बॉक्स की पुष्टि करें।'));
          else saveDraft();
          return;
        }
        toast(L('Heard: ', 'सुना: ') + alts[0]);
      }, L('Listening… say “Yes” or “No”', 'सुन रहे हैं… “हाँ” या “नहीं” बोलें'));
    },
    filter: function (el) { state.filter = el.getAttribute('data-f'); go('#/patients'); },
    voiceSearch: function () { listenOnce(function (alts) { state.q = alts[0].replace(/[.।]/g, ''); rerender(); }, L('Say a name…', 'नाम बोलें…')); },
    markReviewed: function (el) { var p = S.patient(el.getAttribute('data-id')); p.reviewedAt = today(); p.reviewedBy = state.user.id; S.savePatient(p); S.log(state.user.id, 'reviewed', p.id); toast(L('Marked as reviewed', 'समीक्षा दर्ज'), 'ok'); rerender(); },
    editType: function (el) {
      var v = el.getAttribute('data-v'), f = document.getElementById('editForm');
      f.querySelector('[name=type]').value = v;
      f.querySelector('.f-preg').hidden = v !== 'pregnancy'; f.querySelector('.f-nb').hidden = v !== 'newborn';
      el.parentNode.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b === el); });
    },
    enableNotif: function () {
      Notification.requestPermission().then(function (perm) {
        if (perm === 'granted') { toast(L('Notifications on', 'नोटिफ़िकेशन चालू'), 'ok'); maybeNotifyDue(true); }
        else toast(L('Notifications blocked — reminders stay inside the app.', 'नोटिफ़िकेशन बंद — रिमाइंडर ऐप में दिखेंगे।'), 'warn');
        rerender();
      });
    },
    latCopy: function () {
      var txt = JSON.stringify({ device: navigator.userAgent, summary: LAT.summary() }, null, 1);
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { toast(L('Copied', 'कॉपी हो गया'), 'ok'); }, function () { toast(txt); });
      else toast(txt);
    },
    latClear: function () { LAT.clear(); rerender(); },
    exportCsv: function () {
      var rows = [['id', 'name', 'name_hi', 'type', 'status', 'asha', 'village', 'age', 'months_or_days', 'last_visit', 'last_bp', 'last_hb', 'last_weight', 'next_visit', 'alert_level']];
      myPatients().forEach(function (p) {
        var v = lastVisit(p);
        rows.push([p.id, p.name, p.nameHi || '', p.type, p.status, p.ashaId, p.village || '', p.age || '', p.type === 'pregnancy' ? monthsLabel(curMonths(p) || 0) + 'm' : nbDays(p) + 'd',
          v ? v.date : '', v && v.bp ? v.bp.sys + '/' + v.bp.dia : '', v && v.hb || '', v && v.weight || '', p.nextVisit || '', attention(p) || 'normal']);
      });
      var csv = '﻿' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'bolregister-' + today() + '.csv'; a.click();
      S.log(state.user.id, 'export');
    },
    resetRules: function () { var th = {}; for (var k in R.DEFAULT_THRESHOLDS) th[k] = R.DEFAULT_THRESHOLDS[k]; S.setSettings({ thresholds: th }); toast(L('Defaults restored', 'डिफ़ॉल्ट वापस'), 'ok'); rerender(); },
    resetDemo: function () { if (confirm(L('Reset all demo data? Records you added will be removed.', 'सारा डेमो डेटा रीसेट करें? आपके जोड़े रिकॉर्ड हट जाएंगे।'))) { S.reset(); try { localStorage.removeItem('bolregister.tourDone'); } catch (e) { } state.user = S.user(state.user.id); toast(L('Demo data reset', 'डेमो डेटा रीसेट'), 'ok'); go('#/home'); } },
    logout: function () { logout(); }
  };

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el || !app.contains(el) && el.id !== 'toast') return;
    var fn = A[el.getAttribute('data-act')];
    if (fn) fn(el, e);
  });

  /* ---------------- notifications / lock ---------------- */
  function maybeNotifyDue(force) {
    if (!('Notification' in window) || Notification.permission !== 'granted' || !state.user) return;
    var key = 'bolregister.notified.' + state.user.id;
    if (!force && localStorage.getItem(key) === today()) return;
    var b = reminderBuckets(), n = b.today.length + b.overdue.length;
    if (!n) return;
    try { new Notification('BolRegister', { body: L(n + ' visits due today (' + b.overdue.length + ' overdue)', 'आज ' + n + ' विज़िट बाकी (' + b.overdue.length + ' देरी से)'), icon: 'icons/icon.svg' }); localStorage.setItem(key, today()); } catch (e) { }
  }
  function logout(msg) {
    if (state.user) S.log(state.user.id, 'logout');
    stopListening(true); if (hasTTS) speechSynthesis.cancel();
    state.user = null; state.draft = null; S.session.clear();
    if (msg) toast(msg);
    go('#/login');
  }
  ['click', 'keydown', 'touchstart', 'input'].forEach(function (ev) { document.addEventListener(ev, function () { state.lastActive = Date.now(); }, { passive: true }); });
  setInterval(function () {
    if (state.user && !state.listening && Date.now() - state.lastActive > (settings().lockMinutes || 5) * 60000)
      logout(L('Locked after inactivity', 'निष्क्रियता के कारण लॉक'));
  }, 15000);

  /* ---------------- router ---------------- */
  var current = null;
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '') || 'home';
    var qi = h.indexOf('?'), query = {};
    if (qi >= 0) { h.slice(qi + 1).split('&').forEach(function (kv) { var p = kv.split('='); query[p[0]] = decodeURIComponent(p[1] || ''); }); h = h.slice(0, qi); }
    var parts = h.split('/');
    return { name: parts[0], args: parts.slice(1), query: query };
  }
  function render() {
    var r = parseHash();
    if (!state.user && r.name !== 'login') { location.replace('#/login'); return; }
    if (state.user && r.name === 'login') { location.replace('#/home'); return; }
    var view = V[r.name] || V.home;
    if (current && current !== view && current.unmount) current.unmount();
    current = view;
    app.className = 'app' + (view.full ? ' full' : '');
    app.innerHTML = view.render(r.args, r.query);
    document.documentElement.lang = lang() === 'hi' ? 'hi' : 'en';
    if (view.mount) view.mount(r.args, r.query);
  }
  window.addEventListener('hashchange', function () { render(); var m = app.querySelector('main'); if (m) m.scrollTop = 0; window.scrollTo(0, 0); });

  /* ---------------- boot ---------------- */
  var sess = S.session.get();
  if (sess && sess.uid && S.user(sess.uid)) state.user = S.user(sess.uid);
  if (hasTTS) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = function () { }; }
  render();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(function () { });
  window.BolApp = { state: state, render: render }; // for debugging / tests
})();
