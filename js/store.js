/*
 * BolRegister — on-device data store (localStorage), demo seed data and PIN auth.
 * No server, no API keys. PINs are stored only as salted SHA-256 hashes.
 */
(function (root) {
  'use strict';
  var KEY = 'bolregister.v1', SKEY = 'bolregister.session';
  var P = root.BolParser, R = root.BolRules;
  var db = null;

  /* Compact SHA-256 (works even where crypto.subtle is unavailable, e.g. http on a LAN) */
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var maxWord = Math.pow(2, 32), result = '', words = [], bitLen = ascii.length * 8;
    var hash = [], k = [], pc = 0, isComposite = {}, i, j;
    for (var c = 2; pc < 64; c++) {
      if (!isComposite[c]) {
        for (i = 0; i < 313; i += c) isComposite[i] = c;
        hash[pc] = (Math.pow(c, 0.5) * maxWord) | 0;
        k[pc++] = (Math.pow(c, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) { j = ascii.charCodeAt(i); if (j >> 8) return ''; words[i >> 2] |= j << ((3 - i) % 4) * 8; }
    words[words.length] = (bitLen / maxWord) | 0;
    words[words.length] = bitLen;
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), oldHash = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2], a = hash[0], e = hash[4];
        var t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash);
        hash[4] = (hash[4] + t1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) for (j = 3; j + 1; j--) { var b = (hash[i] >> (j * 8)) & 255; result += (b < 16 ? '0' : '') + b.toString(16); }
    return result;
  }
  function hashPin(uid, pin) { return sha256('bolregister|' + uid + '|' + pin); }

  var DEMO_USERS = [
    { id: 'asha1', name: 'Kamla Devi', nameHi: 'कमला देवी', role: 'asha', area: 'ASHA · Rampur sub-centre', areaHi: 'आशा · रामपुर उप-केंद्र', pin: '1234' },
    { id: 'asha2', name: 'Radha Yadav', nameHi: 'राधा यादव', role: 'asha', area: 'ASHA · Semra sub-centre', areaHi: 'आशा · सेमरा उप-केंद्र', pin: '2345' },
    { id: 'anm1', name: 'Meena Sharma', nameHi: 'मीना शर्मा', role: 'supervisor', area: 'ANM Supervisor · Rampur PHC', areaHi: 'ANM सुपरवाइज़र · रामपुर PHC', pin: '9999' }
  ];

  /* Demo register — dates are relative to today so the demo always looks live */
  var SEED = [
    { id: 'p1', name: 'Sunita Kumari', nameHi: 'सुनीता कुमारी', age: 24, village: 'Rampur', villageHi: 'रामपुर', husband: 'Ramesh', phone: '9876543121', ashaId: 'asha1', type: 'pregnancy', months: 6, asOf: -28, next: 0,
      visits: [{ d: -58, months: 5, bp: [116, 76], hb: 10.4, weight: 52, actions: ['ifa'], tr: 'Sunita paanch mahine, BP 116 by 76, Hb 10.4, iron di' },
               { d: -28, months: 6, bp: [118, 78], hb: 11.2, weight: 53.5, actions: ['ifa', 'calcium'], tr: 'Sunita 6 months pregnant, BP 118/78, Hb 11.2, iron and calcium given' }] },
    { id: 'p2', name: 'Rekha Devi', nameHi: 'रेखा देवी', age: 29, village: 'Rampur', villageHi: 'रामपुर', husband: 'Mahesh', phone: '9826012345', ashaId: 'asha1', type: 'pregnancy', months: 8, asOf: -20, next: -3,
      visits: [{ d: -48, months: 7, bp: [128, 84], hb: 11.1, weight: 58, actions: ['ifa'] },
               { d: -20, months: 8, bp: [142, 94], hb: 11.3, weight: 60, actions: ['ifa', 'counselling'], symptoms: ['swelling'], tr: 'Rekha 8 mahine, BP 142 by 94, pairon mein sujan, salah di' }] },
    { id: 'p3', name: 'Pooja Yadav', nameHi: 'पूजा यादव', age: 19, village: 'Khajuri', villageHi: 'खजूरी', husband: 'Sonu', phone: '9300012876', ashaId: 'asha1', type: 'pregnancy', months: 4, asOf: -10, next: 5,
      visits: [{ d: -40, months: 3, bp: [108, 70], hb: 8.6, weight: 44, actions: ['ifa'] },
               { d: -10, months: 4, bp: [110, 70], hb: 8.1, weight: 45, actions: ['ifa', 'counselling'], tr: 'पूजा चार महीने की गर्भवती, बीपी 110 बटा 70, हीमोग्लोबिन 8.1, आयरन दी' }] },
    { id: 'p4', name: 'Anita Bai', nameHi: 'अनीता बाई', age: 37, village: 'Badi Kheda', villageHi: 'बड़ी खेड़ा', husband: 'Kailash', phone: '9425011223', ashaId: 'asha1', type: 'pregnancy', months: 5, asOf: -15, next: 10,
      visits: [{ d: -15, months: 5, bp: [124, 82], hb: 11.4, weight: 61, actions: ['ifa', 'td'] }] },
    { id: 'p5', name: 'Kavita Patel', nameHi: 'कविता पटेल', age: 26, village: 'Khajuri', villageHi: 'खजूरी', husband: 'Raju', phone: '9981123456', ashaId: 'asha1', type: 'pregnancy', months: 3, asOf: -6, next: 2,
      visits: [{ d: -6, months: 3, bp: [112, 72], hb: 11.6, weight: 50, actions: ['ifa', 'counselling'] }] },
    { id: 'p6', name: 'Baby of Meera', nameHi: 'मीरा का शिशु', motherName: 'Meera Ahirwar', motherNameHi: 'मीरा अहिरवार', village: 'Rampur', villageHi: 'रामपुर', phone: '9754012345', ashaId: 'asha1', type: 'newborn', birth: -12, next: 2,
      visits: [{ d: -9, nbDays: 3, weight: 2.4, temp: 36.9, actions: ['breastfeeding'] },
               { d: -5, nbDays: 7, weight: 2.3, temp: 36.8, actions: ['breastfeeding', 'counselling'], tr: 'Meera ka baby 7 din ka, vajan 2.3 kilo, doodh pee raha hai' }] },
    { id: 'p7', name: 'Lakshmi Ahirwar', nameHi: 'लक्ष्मी अहिरवार', age: 22, village: 'Rampur', villageHi: 'रामपुर', husband: 'Dinesh', phone: '9893011122', ashaId: 'asha1', type: 'pregnancy', months: 8, asOf: -3, next: 0,
      visits: [{ d: -33, months: 7, bp: [118, 76], hb: 11.0, weight: 57, actions: ['ifa', 'calcium'] },
               { d: -3, months: 8, bp: [120, 80], hb: 11.2, weight: 58.5, actions: ['ifa', 'calcium', 'counselling'] }] },
    { id: 'p8', name: 'Geeta Verma', nameHi: 'गीता वर्मा', age: 31, village: 'Badi Kheda', villageHi: 'बड़ी खेड़ा', husband: 'Anil', phone: '9826543210', ashaId: 'asha1', type: 'pregnancy', months: 7, asOf: -32, next: -1,
      visits: [{ d: -32, months: 7, bp: [122, 80], hb: 11.8, weight: 63, actions: ['ifa', 'calcium'] }] },
    { id: 'p9', name: 'Baby of Sarita', nameHi: 'सरिता का शिशु', motherName: 'Sarita Kewat', motherNameHi: 'सरिता केवट', village: 'Khajuri', villageHi: 'खजूरी', phone: '9179012345', ashaId: 'asha1', type: 'newborn', birth: -5, next: 2,
      visits: [{ d: -2, nbDays: 3, weight: 2.9, temp: 37.0, actions: ['breastfeeding', 'vaccine'] }] },
    { id: 'p13', name: 'Rani Kushwaha', nameHi: 'रानी कुशवाहा', age: 30, village: 'Rampur', villageHi: 'रामपुर', husband: 'Suresh', phone: '9165012345', ashaId: 'asha1', type: 'pregnancy', status: 'delivered', months: 9, asOf: -40, next: null,
      visits: [{ d: -40, months: 9, bp: [118, 78], hb: 11.3, weight: 64, actions: ['ifa', 'calcium'] }] },
    { id: 'p10', name: 'Shanti Kushwaha', nameHi: 'शांति कुशवाहा', age: 27, village: 'Semra', villageHi: 'सेमरा', husband: 'Pappu', phone: '9407012345', ashaId: 'asha2', type: 'pregnancy', months: 2, asOf: -7, next: 14,
      visits: [{ d: -7, months: 2, bp: [110, 70], hb: 11.5, weight: 49, actions: ['ifa', 'counselling'] }] },
    { id: 'p11', name: 'Nisha Lodhi', nameHi: 'निशा लोधी', age: 25, village: 'Semra', villageHi: 'सेमरा', husband: 'Vikram', phone: '9752012345', ashaId: 'asha2', type: 'pregnancy', months: 6, asOf: -4, next: -2,
      visits: [{ d: -34, months: 5, bp: [132, 86], hb: 11.0, weight: 55, actions: ['ifa'] },
               { d: -4, months: 6, bp: [152, 102], hb: 11.1, weight: 57, actions: ['ifa', 'referral'], symptoms: ['headache'], tr: 'Nisha 6 mahine, BP 152 by 102, sir dard, PHC refer kiya' }] },
    { id: 'p12', name: 'Farzana Khan', nameHi: 'फ़रज़ाना ख़ान', age: 23, village: 'Semra', villageHi: 'सेमरा', husband: 'Imran', phone: '9893312345', ashaId: 'asha2', type: 'pregnancy', months: 8, asOf: -9, next: -1,
      visits: [{ d: -38, months: 7, bp: [114, 72], hb: 7.9, weight: 51, actions: ['ifa'] },
               { d: -9, months: 8, bp: [116, 74], hb: 6.8, weight: 52, actions: ['ifa', 'referral'] }] }
  ];

  /* Clearly-fake demo RCH IDs (12 digits, start with 9) — real IDs come from the MCP card */
  function demoRch(id) { var n = parseInt(String(id).replace(/\D/g, ''), 10) || 1; return '9' + ('00000000000' + (n * 7919 + 4815162)).slice(-11); }
  function seed() {
    var t = P.util.iso(new Date());
    function rel(n) { return n == null ? null : P.util.addDays(t, n); }
    var vc = 0;
    var patients = SEED.map(function (s) {
      var p = {
        id: s.id, name: s.name, nameHi: s.nameHi, age: s.age || null, village: s.village, villageHi: s.villageHi,
        husband: s.husband || '', phone: s.phone, ashaId: s.ashaId, type: s.type, status: s.status || 'active',
        nextVisit: rel(s.next), createdAt: rel(s.visits[0].d - 3), visits: []
      };
      p.rchId = demoRch(s.id);
      if (s.type === 'pregnancy') { p.monthsPregnant = s.months; p.monthsAsOf = rel(s.asOf); }
      else { p.birthDate = rel(s.birth); p.motherName = s.motherName; p.motherNameHi = s.motherNameHi; }
      s.visits.forEach(function (v, i) {
        var bp = v.bp ? { sys: v.bp[0], dia: v.bp[1] } : null;
        var rec = { type: s.type, bp: bp, hb: v.hb || null, weight: v.weight || null, temp: v.temp || null, age: s.age || null, symptoms: v.symptoms || [] };
        p.visits.push({
          id: 'v' + (++vc), date: rel(v.d), by: s.ashaId, months: v.months || null, nbDays: v.nbDays != null ? v.nbDays : null,
          bp: bp, hb: v.hb || null, weight: v.weight || null, temp: v.temp || null, actions: v.actions || [], symptoms: v.symptoms || [],
          nextVisit: i + 1 < s.visits.length ? rel(s.visits[i + 1].d) : rel(s.next),
          transcript: v.tr || '', flags: R.evaluate(rec, {}), source: v.tr ? 'voice' : 'paper-import',
          rchSyncedAt: v.d <= -10 ? rel(v.d + 2) : null
        });
      });
      return p;
    });
    var thresholds = {}; for (var k in R.DEFAULT_THRESHOLDS) thresholds[k] = R.DEFAULT_THRESHOLDS[k];
    return {
      version: 1,
      users: DEMO_USERS.map(function (u) { return { id: u.id, name: u.name, nameHi: u.nameHi, role: u.role, area: u.area, areaHi: u.areaHi, pinHash: hashPin(u.id, u.pin) }; }),
      patients: patients,
      settings: { lang: 'hi', voiceLang: 'hi', autoRead: true, rate: 0.95, lockMinutes: 5, thresholds: thresholds, ai: { mode: 'auto', key: '', model: 'gemini-2.5-flash' } },
      audit: []
    };
  }

  function persist() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* storage full / private mode */ } }
  function load() {
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
    if (!db || db.version !== 1) { db = seed(); persist(); }
    // light migration for browsers that saved data before these fields existed
    if (!db.settings.ai) db.settings.ai = { mode: 'auto', key: '', model: 'gemini-2.5-flash' };
    db.patients.forEach(function (p) { if (!p.rchId && /^p\d+$/.test(p.id)) p.rchId = demoRch(p.id); });
  }
  load();

  function find(arr, id) { for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i]; return null; }

  root.Store = {
    users: function () { return db.users; },
    user: function (id) { return find(db.users, id); },
    verifyPin: function (id, pin) { var u = find(db.users, id); return !!u && u.pinHash === hashPin(id, pin); },
    patientsFor: function (u) {
      if (!u) return [];
      return u.role === 'supervisor' ? db.patients : db.patients.filter(function (p) { return p.ashaId === u.id; });
    },
    allPatients: function () { return db.patients; },
    patient: function (id) { return find(db.patients, id); },
    savePatient: function (p) {
      for (var i = 0; i < db.patients.length; i++) if (db.patients[i].id === p.id) { db.patients[i] = p; persist(); return p; }
      db.patients.push(p); persist(); return p;
    },
    log: function (userId, action, ref) {
      db.audit.push({ t: new Date().toISOString(), u: userId, a: action, ref: ref || '' });
      if (db.audit.length > 500) db.audit.shift();
      persist();
    },
    audit: function () { return db.audit; },
    getSettings: function () { return db.settings; },
    setSettings: function (patch) { for (var k in patch) db.settings[k] = patch[k]; persist(); },
    newId: function (prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); },
    reset: function () { var lang = db.settings.lang, ai = db.settings.ai; db = seed(); db.settings.lang = lang; if (ai) db.settings.ai = ai; persist(); },
    session: {
      get: function () { try { return JSON.parse(sessionStorage.getItem(SKEY)); } catch (e) { return null; } },
      set: function (v) { try { sessionStorage.setItem(SKEY, JSON.stringify(v)); } catch (e) { } },
      clear: function () { try { sessionStorage.removeItem(SKEY); } catch (e) { } }
    },
    sha256: sha256
  };
})(typeof self !== 'undefined' ? self : this);
