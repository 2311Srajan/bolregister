/*
 * BolRegister — on-device voice-note extraction engine
 * Understands Hindi (Devanagari), Hinglish (Roman Hindi) and Indian English.
 * Rule-based, transparent, works fully offline, needs no API key.
 * Every field it is not sure about is flagged so the worker must confirm it.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BolParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- date helpers ---------------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseISO(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(isoStr, n) { var d = parseISO(isoStr); d.setDate(d.getDate() + n); return iso(d); }
  function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }

  /* ---------------- number normalisation ---------------- */
  var DEV_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };
  var UNIT = '(?:mahine|mahina|mahino|mahinon|months?|महीने|महीना|महिने|महिना|माह|hafte|hafta|haftey|weeks?|हफ्ते|हफ़्ते|हफ्ता|हफ़्ता|सप्ताह|din|days?|दिन|saal|sal|years?|साल|वर्ष|goli|goliyan|goliya|tablets?|गोली|गोलियां|गोलियाँ|kg|kilo|किलो)';
  var EN_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };
  var HI_ROMAN = { ek: 1, 'do': 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhah: 6, chhe: 6, che: 6, chah: 6, saat: 7, sat: 7, aath: 8, aat: 8, nau: 9, das: 10, gyarah: 11, barah: 12, pandrah: 15, bees: 20, tees: 30 };
  var HI_DEV = { 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'छे': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12, 'पंद्रह': 15, 'बीस': 20, 'तीस': 30 };

  function alt(obj) { return Object.keys(obj).sort(function (a, b) { return b.length - a.length; }).join('|'); }

  var RE_EN_NUM = new RegExp('\\b(' + alt(EN_NUM) + ')\\b', 'g');
  var RE_HI_ROMAN = new RegExp('\\b(' + alt(HI_ROMAN) + ')\\b(?=\\s+' + UNIT + ')', 'g');
  var RE_HI_DEV = new RegExp('(^|[\\s,.।])(' + alt(HI_DEV) + ')(?=\\s+' + UNIT + ')', 'g');

  /* Hindi number words used for BP / Hb readings: "एक सौ बीस बटा अस्सी" -> "120 बटा 80" */
  var HI_TENS = { 'दस': 10, 'बीस': 20, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'साठ': 60, 'पैंसठ': 65, 'सत्तर': 70, 'बहत्तर': 72, 'पचहत्तर': 75, 'छिहत्तर': 76, 'अठहत्तर': 78,
    'अस्सी': 80, 'बयासी': 82, 'चौरासी': 84, 'पचासी': 85, 'अट्ठासी': 88, 'नब्बे': 90, 'बानवे': 92, 'चौरानवे': 94, 'पंचानवे': 95, 'छियानवे': 96,
    'bees': 20, 'tees': 30, 'chalis': 40, 'chaalis': 40, 'pachas': 50, 'pachaas': 50, 'sattar': 70, 'assi': 80, 'nabbe': 90, 'nabbey': 90 };
  var TENS_ALT = alt(HI_TENS), B0 = '(^|[\\s,.।])', B1 = '(?=[\\s,.।]|$)';
  var SEP = '(?:बटा|बट्टा|बटे|बात|बाय|बाई|by|bata|baat|over|/)';
  var RE_SAU = new RegExp(B0 + '(?:(एक|ek|डेढ़|डेढ|dedh|दो|do)\\s+)?(?:सौ|sau)(?:\\s+(' + TENS_ALT + '))?' + B1, 'g');
  var RE_TENS_SEP = new RegExp(B0 + '(' + TENS_ALT + ')(?=\\s*' + SEP + ')', 'g');
  var RE_SEP_TENS = new RegExp('(' + SEP + '\\s*)(' + TENS_ALT + ')' + B1, 'g');
  function hindiNumbers(s) {
    s = s.replace(RE_SAU, function (m, p, mult, tens) {
      var base = /डेढ|dedh/.test(mult || '') ? 150 : /दो|^do$/.test(mult || '') ? 200 : 100;
      return p + (base + (tens ? HI_TENS[tens] : 0));
    });
    s = s.replace(RE_TENS_SEP, function (m, p, w) { return p + HI_TENS[w]; });
    s = s.replace(RE_SEP_TENS, function (m, sep, w) { return sep + HI_TENS[w]; });
    return s;
  }

  function normalize(text) {
    var s = String(text || '');
    if (s.normalize) s = s.normalize('NFC');
    s = s.replace(/[०-९]/g, function (d) { return DEV_DIGITS[d]; });
    s = s.toLowerCase();
    s = hindiNumbers(s);
    s = s.replace(/\ba (week|month|day)\b/g, '1 $1');
    s = s.replace(RE_EN_NUM, function (m) { return String(EN_NUM[m]); });
    s = s.replace(RE_HI_ROMAN, function (m) { return String(HI_ROMAN[m]); });
    s = s.replace(RE_HI_DEV, function (m, p, w) { return p + HI_DEV[w]; });
    s = s.replace(/(?:saadhe|saade|sadhe|sade|साढ़े|साढे)\s*(\d+)/g, function (m, n) { return String(+n + 0.5); });
    s = s.replace(/(?:dedh|derh|डेढ़|डेढ)(?=\s)/g, '1.5').replace(/(?:dhai|dhaai|ढाई)(?=\s)/g, '2.5');
    s = s.replace(/(\d+)\s*(?:point|poin|pt|पॉइंट|पॉइन्ट|प्वाइंट|दशमलव)\s*(\d+)/g, '$1.$2');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  /* ---------------- vocab ---------------- */
  var MONTH_NAMES = { jan: 0, january: 0, 'जनवरी': 0, feb: 1, february: 1, 'फरवरी': 1, 'फ़रवरी': 1, mar: 2, march: 2, 'मार्च': 2, apr: 3, april: 3, 'अप्रैल': 3, may: 4, 'मई': 4, jun: 5, june: 5, 'जून': 5, jul: 6, july: 6, 'जुलाई': 6, aug: 7, august: 7, 'अगस्त': 7, sep: 8, sept: 8, september: 8, 'सितंबर': 8, 'सितम्बर': 8, oct: 9, october: 9, 'अक्टूबर': 9, nov: 10, november: 10, 'नवंबर': 10, 'नवम्बर': 10, dec: 11, december: 11, 'दिसंबर': 11, 'दिसम्बर': 11 };

  var KW_VISIT = '(?:next visit|next checkup|next check up|next appointment|follow ?-?up|agl[aie] (?:visit|jaanch|janch|checkup|mulakat)|अगली (?:विज़िट|विजिट|जांच|जाँच|मुलाकात|मुलाक़ात|बार)|अगला (?:विज़िट|विजिट|चेकअप|दौरा)|फॉलो ?-?अप|फ़ॉलो ?-?अप)';
  var VUNIT = '(days?|din|दिन|weeks?|hafte|hafta|haftey|हफ्ते|हफ़्ते|हफ्ता|हफ़्ता|सप्ताह|months?|mahine|mahina|महीने|महीना)';
  var NUM = '(\\d+(?:\\.\\d+)?)';

  var RE = {
    visitDate: new RegExp(KW_VISIT + '[^.।]{0,20}?(\\d{1,2})\\s*(?:st|nd|rd|th|tarikh|तारीख|तारीख़)?\\s*(?:ko\\s*|को\\s*)?(' + alt(MONTH_NAMES) + ')(?![a-z])'),
    visitKw: new RegExp(KW_VISIT + '[^0-9.।]{0,25}?' + NUM + '\\s*' + VUNIT),
    visitIn: new RegExp('(?:\\bin|\\bafter)\\s+' + NUM + '\\s*(days?|weeks?|months?)'),
    visitBaad: new RegExp(NUM + '\\s*' + VUNIT + '\\s*(?:ke baad|के बाद|baad|bad|बाद|mein|me|में|later)(?![a-z])'),
    visitNext: /(?:\bnext|\bagle|\bagli|अगले|अगली)\s+(week|hafte|हफ्ते|हफ़्ते|month|mahine|महीने)/,
    visitTomorrow2: /(?:(?:\bsee|\bvisit|\bcheck|\bcome|again)\s+(?:again\s+|her\s+)?(tomorrow)|(?:\btomorrow|\bkal\b|कल)\s*(?:fir|phir|फिर|dobara|दोबारा|again|aana|आना|aaungi|आऊंगी|dekhna|देखना|visit|विज़िट|check))/,
    visitTomorrow: new RegExp(KW_VISIT + '[^.।]{0,20}?(tomorrow|\\bkal\\b|कल|parso\\w*|परसों)'),

    pregKw: /(pregnan|garbh|गर्भ|प्रेग्न|प्रेगन|\bpreg\b|mahine ki|महीने की|महीने का गर्भ|months? along)/,
    newbornKw: /(newborn|new born|\bbaby\b|bachcha|bachche|bacha|बच्चा|बच्चे|बच्ची|शिशु|नवजात|navjaat|infant|बेबी)/,
    months: /(\d+(?:\.\d+)?)\s*(?:months?|mahine|mahina|mahino|महीने|महीना|महिने|महिना|माह)/,
    weeks: /(\d+)\s*(?:weeks?|hafte|हफ्ते|हफ़्ते|सप्ताह)/,

    bpKw: /(?:\bbp\b|\bb\.p\.?|बीपी|बी\.पी\.?|blood pressure|ब्लड प्रेशर|रक्तचाप)[^0-9]{0,12}?(\d{2,3})\s*(?:\/|\\|by|bata|batta|baat|bat|बटा|बट्टा|बटे|बात|बाय|बाई|over|upar|ऊपर|par|पर|-)\s*(\d{2,3})/,
    bpKwSpace: /(?:\bbp\b|बीपी|blood pressure)[^0-9]{0,8}?(\d{2,3})\s+(\d{2,3})(?!\s*(?:kg|kilo|किलो|din|दिन|days?))/,
    bpBare: /(\d{2,3})\s*(?:\/|by|bata|बटा|बट्टा|बटे|बात|बाय|बाई|over)\s*(\d{2,3})/,

    hb: /(?:\bhb\b|\bh\.b\.?|haemoglobin|hemoglobin|himoglobin|हीमोग्लोबिन|हिमोग्लोबिन|एचबी|एच\.बी\.?)[^0-9]{0,12}?(\d{1,2}(?:\.\d{1,2})?)/,
    temp: /(?:\btemp(?:erature)?\b|tapman|तापमान|टेम्परेचर|bukhar|बुखार|\bfever\b)[^0-9]{0,12}?(\d{2,3}(?:\.\d)?)/,
    weight: /(?:weight|\bwt\b|vajan|wajan|vazan|वजन|वज़न)[^0-9]{0,12}?(\d{1,4}(?:\.\d{1,2})?)\s*(kg|kilo|किलो|ग्राम|grams?|gm|g\b)?/,
    weightBare: /(\d{1,4}(?:\.\d{1,2})?)\s*(kg|kilo|किलो|ग्राम|grams?|gm)/,
    age: /(?:umar|umr|उम्र|\bage\b)[^0-9]{0,8}?(\d{2})|(\d{2})\s*(?:saal|sal|years?|yrs|साल|वर्ष|baras)/,
    nbAge: /(\d{1,3})\s*(?:din|दिन|days?)\s*(?:ka|ki|का|की|old|purana|पुराना|पुरानी)/,
    ifaCount: /(\d{1,3})\s*(?:iron|ifa|आयरन|tablets?|goli|goliyan|गोली|गोलियां|गोलियाँ)/
  };

  var ACTIONS = [
    { key: 'ifa', re: /(?:\biron\b|\bifa\b|आयरन|आइरन|लौह|\bfolic\b|फोलिक)/ },
    { key: 'calcium', re: /(?:calcium|कैल्शियम|कैल्सियम)/ },
    { key: 'td', re: /(?:\btt\b|\btd\b|tetanus|टिटनेस|टीटी|टीडी|\btika\b|\bteeka\b|टीका|injection|इंजेक्शन)/ },
    { key: 'vaccine', re: /(?:\bbcg\b|\bopv\b|polio|पोलियो|hepatitis|penta|vaccin|टीकाकरण|बीसीजी)/ },
    { key: 'ors', re: /(?:\bors\b|ओआरएस)/ },
    { key: 'referral', re: /(?:refer|रेफर|रेफ़र|hospital (?:bheja|bhej|le ja)|अस्पताल (?:भेज|ले)|\bphc\b (?:bheja|bhej)|पीएचसी)/ },
    { key: 'counselling', re: /(?:counsel|\bsalah\b|सलाह|samjhaya|समझाया|समझाई)/ },
    { key: 'breastfeeding', re: /(?:breast ?feed|स्तनपान|doodh pila|दूध पिला)/ }
  ];

  var SYMPTOMS = [
    { key: 'bleeding', re: /(?:bleeding|\bkhoon aa|\bkhun aa|\bkhoon beh|खून आ|खून बह|रक्तस्राव|spotting)/ },
    { key: 'swelling', re: /(?:swelling|\bsujan\b|\bsoojan\b|सूजन)/ },
    { key: 'headache', re: /(?:headache|\bsir ?dard|\bsar ?dard|सिर ?दर्द|सर ?दर्द|सिरदर्द)/ },
    { key: 'blurred_vision', re: /(?:blurr|dhundhla|dhundla|धुंधला|धुँधला|kam dikh|कम दिख)/ },
    { key: 'fever', re: /(?:\bfever\b|bukhar|बुखार)/ },
    { key: 'convulsions', re: /(?:convuls|\bfits?\b|\bdaura|दौरा|दौरे|jhatke|झटके)/ },
    { key: 'reduced_movement', re: /(?:(?:movement|halchal|harkat|हलचल|हरकत)\s*(?:kam|कम|less)|less movement|reduced (?:fetal |foetal |baby'?s? )?movements?|not moving)/, noNeg: true },
    { key: 'breathless', re: /(?:breathless|saans phool|sans phool|सांस फूल|साँस फूल|saans lene me|सांस लेने में)/ },
    { key: 'vomiting', re: /(?:vomit|\bulti\b|उल्टी)/ },
    { key: 'not_feeding', re: /(?:not feeding|doodh nahi pee|doodh nahi pi|doodh nahi le|dudh nahi pee|dudh nahi le|feed nahi|दूध नहीं पी|दूध नहीं ले)/, noNeg: true },
    { key: 'jaundice', re: /(?:jaundice|piliya|peeliya|pilia|पीलिया|पिलिया)/ },
    { key: 'cold_baby', re: /(?:\bthanda\b|ठंडा|hypotherm|cold to touch)/ },
    { key: 'abdominal_pain', re: /(?:pet dard|pet me dard|पेट (?:में )?दर्द|abdominal pain|stomach pain)/ }
  ];

  var STOP = {};
  ('bp hb ki ka ke ko hai he hain thi tha aaj aj visit patient mahila name naam is was she her today the a an new nayi nai naya ' +
   'pregnant garbhvati months month mahine mahina baby bachcha newborn gave given di diya diye iron tablets tablet goli next agla agli ' +
   'and aur mein me se ne weight vajan check checkup ghar gaya gayi gai madam ji didi behen bahan registration register ' +
   'mrs smt shrimati उसका उसकी ' +
   'है की का के को आज नाम महिला गर्भवती महीने बच्चा शिशु नवजात बीपी और ने से में जी दीदी बहन विज़िट विजिट अगली दी दिया नई नया श्रीमती मरीज़ मरीज').split(/\s+/).forEach(function (w) { STOP[w] = 1; });

  /* ---------------- helpers ---------------- */
  function tokens(s) { return s.split(/[\s,.;:!?।'"()]+/).filter(Boolean); }

  function lev(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    for (i = 0; i <= m; i++) { d[i] = [i]; }
    for (j = 0; j <= n; j++) { d[0][j] = j; }
    for (i = 1; i <= m; i++) for (j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }

  function negated(str, idx, len) {
    var after = str.slice(idx + len, idx + len + 24);
    var before = str.slice(Math.max(0, idx - 14), idx);
    if (/^[^,.।;]{0,14}?(?:nahi|nahin|nahee|नहीं|नही|\bnot\b|\bna\b|\bnil\b)/.test(after)) return true;
    if (/(?:\bno|\bnot|\bwithout|\bbina|बिना)\s*$/.test(before)) return true;
    return false;
  }

  function unitDays(u) {
    if (/^(d|दिन)/.test(u)) return 1;
    if (/^(w|h|हफ|हफ़|सप)/.test(u)) return 7;
    return 30;
  }

  function resolveDate(day, month, today) {
    var t = parseISO(today);
    var d = new Date(t.getFullYear(), month, day);
    if (d < t) d = new Date(t.getFullYear() + 1, month, day);
    return iso(d);
  }

  function cap(w) { return /^[a-z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w; }

  function matchPatients(s, patients, isNewborn) {
    var toks = tokens(s);
    var hits = [];
    patients.forEach(function (p) {
      var nm = (p.type === 'newborn' ? (p.motherName || '') : (p.name || '')).toLowerCase();
      var nh = p.type === 'newborn' ? (p.motherNameHi || '') : (p.nameHi || '');
      var first = nm.split(' ')[0], firstHi = nh.split(' ')[0];
      if (!first && !firstHi) return;
      var score = 0, fuzzy = false;
      toks.forEach(function (t) {
        if ((first && t === first) || (firstHi && t === firstHi)) score = Math.max(score, 2);
        else if (first.length >= 4 && t.length >= 4 && /^[a-z]+$/.test(t) && lev(t, first) <= 1 && score < 2) { score = 1; fuzzy = true; }
      });
      if (!score) return;
      if (score >= 2) fuzzy = false;
      if ((nm && s.indexOf(nm) >= 0) || (nh && s.indexOf(nh) >= 0)) score += 1;
      if ((p.type === 'newborn') === !!isNewborn) score += 0.5;
      if (p.status && p.status !== 'active') score -= 0.25;
      hits.push({ p: p, score: score, fuzzy: fuzzy });
    });
    hits.sort(function (a, b) { return b.score - a.score; });
    return hits;
  }

  function guessName(s) {
    var seg = s.split(/[,.।;]| hai | है /)[0];
    var out = [];
    var toks = tokens(seg);
    for (var i = 0; i < toks.length && out.length < 2; i++) {
      var t = toks[i];
      if (STOP[t] || /\d/.test(t) || !/^[a-zऀ-ॿ]+$/.test(t) || t.length < 2) { if (out.length) break; else continue; }
      out.push(t);
    }
    return out.map(cap).join(' ');
  }

  /* ---------------- main ---------------- */
  function parse(text, opts) {
    opts = opts || {};
    var patients = opts.patients || [];
    var today = opts.today || iso(new Date());
    var raw = String(text || '').trim();
    var s = normalize(raw);
    var out = {
      transcript: raw, normalized: s, patientId: null, name: '', motherName: '', isNewPatient: false, candidates: [],
      type: 'pregnancy', monthsPregnant: null, bp: null, hb: null, weight: null, temp: null, age: null,
      newbornAgeDays: null, actions: [], ifaCount: null, symptoms: [], nextVisitDate: null, nextVisitDays: null,
      uncertain: {}, missing: [], script: /[ऀ-ॿ]/.test(raw) ? 'deva' : 'latin'
    };
    var work = ' ' + s + ' ';
    var m;
    function cut(mm) { work = work.replace(mm[0], ' '); }

    /* 1. next visit (removed from text first so "two weeks" is not read as pregnancy weeks) */
    var days = null, date = null;
    if ((m = work.match(RE.visitDate))) { date = resolveDate(+m[1], MONTH_NAMES[m[2]], today); cut(m); }
    else if ((m = work.match(RE.visitKw))) { days = Math.round(parseFloat(m[1]) * unitDays(m[2])); cut(m); }
    else if ((m = work.match(RE.visitIn))) { days = Math.round(parseFloat(m[1]) * unitDays(m[2])); cut(m); }
    else if ((m = work.match(RE.visitBaad))) { days = Math.round(parseFloat(m[1]) * unitDays(m[2])); cut(m); }
    else if ((m = work.match(RE.visitNext))) { days = /^(w|h|हफ)/.test(m[1]) ? 7 : 30; cut(m); }
    else if ((m = work.match(RE.visitTomorrow))) { days = /parso|परसों/.test(m[1]) ? 2 : 1; cut(m); }
    else if ((m = work.match(RE.visitTomorrow2))) { days = 1; cut(m); }
    if (days != null && days > 0 && days <= 180) { out.nextVisitDays = days; out.nextVisitDate = addDays(today, days); }
    else if (date) { out.nextVisitDate = date; out.nextVisitDays = daysBetween(today, date); }

    /* 2. type */
    var hasPregKw = RE.pregKw.test(work);
    var monthsMatch = RE.months.test(work);
    var nbKw = RE.newbornKw.test(work);
    var isNewborn = nbKw && !hasPregKw && !monthsMatch;

    /* 3. patient */
    var hits = matchPatients(work, patients, isNewborn);
    if (hits.length) {
      var top = hits[0];
      var clear = top.score >= 2 && (hits.length === 1 || top.score > hits[1].score);
      out.patientId = top.p.id; out.name = top.p.name;
      out.candidates = hits.slice(0, 4).map(function (h) { return h.p.id; });
      if (top.fuzzy) out.uncertain.name = 'name_fuzzy';
      else if (!clear) out.uncertain.name = 'name_ambiguous';
      out.type = top.p.type === 'newborn' ? 'newborn' : 'pregnancy';
    } else if (opts.patientId) {
      var hint = patients.filter(function (p) { return p.id === opts.patientId; })[0];
      if (hint) { out.patientId = hint.id; out.name = hint.name; out.type = hint.type === 'newborn' ? 'newborn' : 'pregnancy'; }
    }
    if (!out.patientId) {
      out.type = isNewborn ? 'newborn' : 'pregnancy';
      var g = guessName(s);
      if (g) {
        out.isNewPatient = true; out.uncertain.name = 'name_new';
        if (out.type === 'newborn') { out.motherName = g; out.name = out.script === 'deva' ? g + ' का शिशु' : 'Baby of ' + g; }
        else out.name = g;
      } else out.missing.push('name');
    }

    /* 4. blood pressure */
    var bpConf = 'high';
    if ((m = work.match(RE.bpKw)) || (m = work.match(RE.bpKwSpace))) { cut(m); }
    else if ((m = work.match(RE.bpBare))) { cut(m); bpConf = 'low'; }
    if (m) {
      var sys = +m[1], dia = +m[2];
      out.bp = { sys: sys, dia: dia };
      if (sys < 70 || sys > 250 || dia < 40 || dia > 160 || dia >= sys) out.uncertain.bp = 'bp_range';
      else if (bpConf === 'low') out.uncertain.bp = 'bp_no_kw';
    }

    /* 5. haemoglobin */
    if ((m = work.match(RE.hb))) {
      cut(m); out.hb = parseFloat(m[1]);
      if (out.hb < 3 || out.hb > 20) out.uncertain.hb = 'hb_range';
    }

    /* 6. temperature */
    if ((m = work.match(RE.temp))) {
      var tv = parseFloat(m[1]);
      if (tv > 45 && tv < 115) { tv = Math.round((tv - 32) * 5 / 9 * 10) / 10; out.uncertain.temp = 'temp_f'; }
      if (tv >= 30 && tv <= 44) { out.temp = tv; work = work.replace(m[1], ' '); }
    }

    /* 7. weight */
    if ((m = work.match(RE.weight)) || (m = work.match(RE.weightBare))) {
      cut(m);
      var wv = parseFloat(m[1]); var unit = m[2] || '';
      if (/ग्राम|gram|gm|^g$/.test(unit) || (out.type === 'newborn' && wv > 100)) { wv = Math.round(wv) / 1000; }
      else if (out.type === 'newborn' && wv > 10 && !unit) { wv = wv / 1000; out.uncertain.weight = 'weight_unit'; }
      out.weight = Math.round(wv * 100) / 100;
      var okW = out.type === 'newborn' ? (out.weight >= 0.5 && out.weight <= 8) : (out.weight >= 25 && out.weight <= 150);
      if (!okW) out.uncertain.weight = 'weight_range';
    }

    /* 8. ages */
    if (out.type === 'newborn') {
      if ((m = work.match(RE.nbAge))) { cut(m); out.newbornAgeDays = +m[1]; }
    } else if ((m = work.match(RE.age))) {
      var av = +(m[1] || m[2]);
      if (av >= 12 && av <= 55) { out.age = av; cut(m); }
    }

    /* 9. pregnancy duration */
    if (out.type === 'pregnancy') {
      if ((m = work.match(RE.months))) {
        cut(m); out.monthsPregnant = parseFloat(m[1]);
        if (out.monthsPregnant < 1 || out.monthsPregnant > 10) out.uncertain.months = 'months_range';
        else if (!hasPregKw) out.uncertain.months = 'months_no_kw';
      } else if ((m = work.match(RE.weeks))) {
        var wk = +m[1];
        if (wk >= 4 && wk <= 42) {
          cut(m); out.monthsPregnant = Math.round(wk / 4.345 * 10) / 10;
          if (!hasPregKw) out.uncertain.months = 'months_no_kw';
        }
      }
    }

    /* 10. actions & symptoms (with simple negation: "sujan nahi", "no bleeding") */
    ACTIONS.forEach(function (a) {
      var mm = work.match(a.re);
      if (mm && !negated(work, mm.index, mm[0].length)) out.actions.push(a.key);
    });
    if (out.type === 'newborn' && out.actions.indexOf('td') >= 0) {
      out.actions.splice(out.actions.indexOf('td'), 1);
      if (out.actions.indexOf('vaccine') < 0) out.actions.push('vaccine');
    }
    if ((m = work.match(RE.ifaCount)) && out.actions.indexOf('ifa') >= 0) out.ifaCount = +m[1];

    SYMPTOMS.forEach(function (sy) {
      var mm = work.match(sy.re);
      if (mm && (sy.noNeg || !negated(work, mm.index, mm[0].length))) out.symptoms.push(sy.key);
    });
    // A measured temperature of 38 °C or more is fever even if the word was not said.
    if (out.temp != null && out.temp >= 38 && out.symptoms.indexOf('fever') < 0) out.symptoms.push('fever');

    if (!out.nextVisitDate) out.missing.push('nextVisit');
    return out;
  }

  return {
    parse: parse,
    normalize: normalize,
    util: { iso: iso, parseISO: parseISO, addDays: addDays, daysBetween: daysBetween }
  };
});
