/*
 * BolRegister — configurable clinical alert rules.
 * These rules NEVER diagnose or prescribe. They only flag a record for review
 * and direct the ASHA worker to a qualified health professional (ANM / Medical Officer).
 * Thresholds are editable by the ANM supervisor in Settings.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BolRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_THRESHOLDS = {
    bpSys: 140, bpDia: 90,            // alert
    bpSevereSys: 160, bpSevereDia: 110, // urgent
    hbLow: 11, hbSevere: 7,           // g/dL
    ageMin: 18, ageMax: 35,           // years (pregnancy)
    nbWeightLow: 2.5, nbWeightSevere: 1.8, // kg (newborn)
    feverC: 38                        // °C
  };

  var LABELS = {
    actions: {
      ifa: ['Iron (IFA) tablets', 'आयरन की गोलियां'],
      calcium: ['Calcium tablets', 'कैल्शियम की गोलियां'],
      td: ['Td / TT injection', 'टीडी / टीटी का टीका'],
      vaccine: ['Vaccination', 'टीकाकरण'],
      ors: ['ORS', 'ओआरएस'],
      referral: ['Referred to PHC', 'PHC रेफ़र'],
      counselling: ['Counselling', 'सलाह'],
      breastfeeding: ['Breastfeeding support', 'स्तनपान सहायता']
    },
    symptoms: {
      bleeding: ['Bleeding', 'खून आना'],
      swelling: ['Swelling', 'सूजन'],
      headache: ['Headache', 'सिरदर्द'],
      blurred_vision: ['Blurred vision', 'धुंधला दिखना'],
      fever: ['Fever', 'बुखार'],
      convulsions: ['Fits / convulsions', 'दौरे / झटके'],
      reduced_movement: ['Reduced baby movement', 'बच्चे की हलचल कम'],
      breathless: ['Breathlessness', 'सांस फूलना'],
      vomiting: ['Vomiting', 'उल्टी'],
      not_feeding: ['Not feeding', 'दूध नहीं पी रहा'],
      jaundice: ['Yellow skin / eyes', 'पीलिया'],
      cold_baby: ['Baby cold to touch', 'शिशु ठंडा'],
      abdominal_pain: ['Abdominal pain', 'पेट दर्द']
    }
  };

  var URGENT_PREG = ['bleeding', 'convulsions', 'blurred_vision', 'reduced_movement', 'breathless'];
  var URGENT_NB = ['not_feeding', 'jaundice', 'cold_baby', 'convulsions', 'fever', 'breathless'];

  var DISCLAIMER = {
    en: 'Rule-based alert — not a diagnosis. Decisions are made by a qualified health professional.',
    hi: 'यह नियम-आधारित चेतावनी है, निदान नहीं। फ़ैसला योग्य स्वास्थ्य कर्मी ही करेंगे।'
  };

  function evaluate(rec, ctx) {
    var th = {}, k;
    for (k in DEFAULT_THRESHOLDS) th[k] = DEFAULT_THRESHOLDS[k];
    if (ctx && ctx.thresholds) for (k in ctx.thresholds) if (ctx.thresholds[k] != null && ctx.thresholds[k] !== '') th[k] = +ctx.thresholds[k];
    var flags = [];
    function add(id, level, en, hi) { flags.push({ id: id, level: level, en: en, hi: hi }); }
    var nb = rec.type === 'newborn';
    var sy = rec.symptoms || [];

    if (!nb && rec.bp && rec.bp.sys && rec.bp.dia) {
      var s = rec.bp.sys, d = rec.bp.dia, v = s + '/' + d;
      if (s >= th.bpSevereSys || d >= th.bpSevereDia)
        add('bp_severe', 'urgent',
          'BP ' + v + ' is at/above the urgent limit (' + th.bpSevereSys + '/' + th.bpSevereDia + '). Refer to PHC / Medical Officer today.',
          'बीपी ' + v + ' गंभीर सीमा (' + th.bpSevereSys + '/' + th.bpSevereDia + ') पर या ऊपर है। आज ही PHC / डॉक्टर के पास भेजें।');
      else if (s >= th.bpSys || d >= th.bpDia)
        add('bp_high', 'attention',
          'BP ' + v + ' crosses the alert limit (' + th.bpSys + ' systolic or ' + th.bpDia + ' diastolic). Get it re-checked by the ANM.',
          'बीपी ' + v + ' चेतावनी सीमा पार है (ऊपर वाला ' + th.bpSys + ' या नीचे वाला ' + th.bpDia + ' से ज़्यादा/बराबर)। ANM से दोबारा जांच करवाएं।');
    }

    if (!nb && rec.hb) {
      if (rec.hb < th.hbSevere)
        add('hb_severe', 'urgent',
          'Hb ' + rec.hb + ' g/dL is below ' + th.hbSevere + '. Refer to PHC / Medical Officer for review.',
          'हीमोग्लोबिन ' + rec.hb + ' है, ' + th.hbSevere + ' से कम। जांच के लिए PHC / डॉक्टर के पास भेजें।');
      else if (rec.hb < th.hbLow)
        add('hb_low', 'attention',
          'Hb ' + rec.hb + ' g/dL is below ' + th.hbLow + '. Inform the ANM; ensure IFA is being taken.',
          'हीमोग्लोबिन ' + rec.hb + ' है, ' + th.hbLow + ' से कम। ANM को बताएं; आयरन की गोली नियमित लेने को कहें।');
    }

    if (!nb && rec.age && (rec.age < th.ageMin || rec.age > th.ageMax))
      add('age', 'attention',
        'Mother\'s age ' + rec.age + ' is outside ' + th.ageMin + '–' + th.ageMax + '. Ensure ANM review at every ANC visit.',
        'मां की उम्र ' + rec.age + ' साल, ' + th.ageMin + '–' + th.ageMax + ' से बाहर। हर जांच में ANM से समीक्षा करवाएं।');

    if (nb && rec.weight) {
      if (rec.weight < th.nbWeightSevere)
        add('nb_weight_severe', 'urgent',
          'Baby weight ' + rec.weight + ' kg is below ' + th.nbWeightSevere + ' kg. Refer to PHC / SNCU today.',
          'शिशु का वजन ' + rec.weight + ' किलो, ' + th.nbWeightSevere + ' से कम। आज ही PHC / SNCU भेजें।');
      else if (rec.weight < th.nbWeightLow)
        add('nb_weight_low', 'attention',
          'Baby weight ' + rec.weight + ' kg is below ' + th.nbWeightLow + ' kg. Plan extra home visits and inform the ANM.',
          'शिशु का वजन ' + rec.weight + ' किलो, ' + th.nbWeightLow + ' से कम। अतिरिक्त गृह-भेंट करें और ANM को बताएं।');
    }

    if (rec.temp && rec.temp >= th.feverC)
      add('temp', nb ? 'urgent' : 'attention',
        'Temperature ' + rec.temp + '°C is at/above ' + th.feverC + '°C. ' + (nb ? 'Refer the baby to PHC today.' : 'Inform the ANM.'),
        'तापमान ' + rec.temp + '°C, ' + th.feverC + '°C या ज़्यादा। ' + (nb ? 'शिशु को आज ही PHC भेजें।' : 'ANM को बताएं।'));

    var urgentList = nb ? URGENT_NB : URGENT_PREG;
    sy.forEach(function (key) {
      var lbl = LABELS.symptoms[key]; if (!lbl) return;
      if (key === 'fever' && rec.temp) return; // already covered by temperature rule
      if (urgentList.indexOf(key) >= 0)
        add('sym_' + key, 'urgent',
          'Danger sign reported: ' + lbl[0] + '. Refer to PHC now; call 108 if severe.',
          'खतरे का संकेत: ' + lbl[1] + '। तुरंत PHC भेजें; गंभीर हो तो 108 पर कॉल करें।');
    });
    if (!nb && sy.indexOf('headache') >= 0 && sy.indexOf('swelling') >= 0)
      add('sym_headache_swelling', 'attention',
        'Headache with swelling reported. Check BP and get ANM review.',
        'सिरदर्द के साथ सूजन बताई गई। बीपी जांचें और ANM से समीक्षा करवाएं।');
    else if (!nb && (sy.indexOf('headache') >= 0 || sy.indexOf('swelling') >= 0 || sy.indexOf('abdominal_pain') >= 0 || sy.indexOf('vomiting') >= 0 || (sy.indexOf('fever') >= 0 && !rec.temp)))
      add('sym_other', 'attention',
        'Symptom reported. Mention it to the ANM at the next contact.',
        'लक्षण बताया गया। अगली बार ANM को ज़रूर बताएं।');

    return flags;
  }

  function level(flags) {
    if (!flags || !flags.length) return 'normal';
    for (var i = 0; i < flags.length; i++) if (flags[i].level === 'urgent') return 'urgent';
    return 'attention';
  }

  /* ---------- Newborn schedules (MoHFW) ----------
   * HBNC home visits: institutional delivery days 3, 7, 14, 21, 28, 42; home delivery adds day 1.
   * UIP vaccines: birth (BCG, OPV-0, Hep-B birth dose), 6 weeks, 10 weeks, 14 weeks.
   * The app does not record each dose separately, so vaccines show due dates; the MCP card is the record. */
  function dnum(iso) { var p = String(iso).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5; }
  function diso(n) { return new Date(n * 864e5).toISOString().slice(0, 10); }
  function hbncSchedule(birthIso, visitIsos, todayIso, homeDelivery) {
    if (!birthIso) return [];
    var b = dnum(birthIso), age = dnum(todayIso) - b;
    var days = (homeDelivery ? [1] : []).concat([3, 7, 14, 21, 28, 42]);
    var ages = (visitIsos || []).map(function (v) { return dnum(v) - b; });
    return days.map(function (d, i) {
      var end = i + 1 < days.length ? days[i + 1] - 2 : 48;   // window: one day early up to the day before the next visit
      var done = ages.some(function (a) { return a >= d - 1 && a <= end; });
      var st = done ? 'done' : age < d - 1 ? 'upcoming' : age <= end ? 'due' : 'missed';
      return { day: d, date: diso(b + d), status: st };
    });
  }
  var VACCINES = [
    { key: 'birth', at: 0, en: 'At birth', hi: 'जन्म पर', doses: ['BCG', 'OPV-0', 'Hep-B birth dose'], note: ['OPV-0 only within 15 days; Hep-B within 24 hours', 'OPV-0 केवल 15 दिन तक; Hep-B 24 घंटे में'] },
    { key: 'w6', at: 42, en: '6 weeks', hi: '6 हफ़्ते', doses: ['Pentavalent-1', 'OPV-1', 'Rotavirus-1', 'fIPV-1', 'PCV-1'] },
    { key: 'w10', at: 70, en: '10 weeks', hi: '10 हफ़्ते', doses: ['Pentavalent-2', 'OPV-2', 'Rotavirus-2'] },
    { key: 'w14', at: 98, en: '14 weeks', hi: '14 हफ़्ते', doses: ['Pentavalent-3', 'OPV-3', 'fIPV-2', 'Rotavirus-3', 'PCV-2'] }
  ];
  function vaccineSchedule(birthIso, todayIso) {
    if (!birthIso) return [];
    var b = dnum(birthIso), t = dnum(todayIso);
    return VACCINES.map(function (v) { return { key: v.key, en: v.en, hi: v.hi, doses: v.doses, note: v.note, date: diso(b + v.at), inDays: b + v.at - t }; });
  }
  function nextVaccine(birthIso, todayIso) {
    var l = vaccineSchedule(birthIso, todayIso).filter(function (v) { return v.inDays >= 0; });
    return l[0] || null;
  }

  return { DEFAULT_THRESHOLDS: DEFAULT_THRESHOLDS, LABELS: LABELS, DISCLAIMER: DISCLAIMER, evaluate: evaluate, level: level,
    hbncSchedule: hbncSchedule, vaccineSchedule: vaccineSchedule, nextVaccine: nextVaccine };
});
