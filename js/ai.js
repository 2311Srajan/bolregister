/*
 * BolRegister — optional AI cross-check of the extraction.
 * The on-device rule engine (parser.js) always runs. If an AI engine is available, it
 * independently extracts the same fields; app.js compares the two. Agreement = "AI verified",
 * disagreement or AI-only values = yellow field the worker must confirm.
 *
 * Engines (first available wins in "auto" mode):
 *   1. Chrome built-in AI (Gemini Nano, Prompt API) — runs on the device, no key, no data leaves the phone.
 *   2. Gemini API with the user's OWN key, entered in Settings and kept only in this browser.
 *   3. BolRegister AI proxy (proxy/worker.js on Cloudflare) — the key lives on the server as a secret,
 *      so evaluators get the AI cross-check with no key at all. URL set in js/config.js (not a secret).
 * In every cloud case the patient's name and phone numbers are removed before the note leaves the device.
 * No engine → app works exactly as before (rules only).
 */
(function (root) {
  'use strict';
  var ACTIONS = ['ifa', 'calcium', 'td', 'vaccine', 'ors', 'referral', 'counselling', 'breastfeeding'];
  var SYMPTOMS = ['bleeding', 'swelling', 'headache', 'blurred_vision', 'fever', 'convulsions', 'reduced_movement', 'breathless', 'vomiting', 'not_feeding', 'jaundice', 'cold_baby', 'abdominal_pain'];

  var SYS = 'You extract structured data from an Indian ASHA health worker\'s spoken home-visit note. ' +
    'The note may be in Hindi (Devanagari), Hinglish (Roman Hindi) or English. ' +
    'Reply with ONLY one JSON object, no prose, with exactly these keys: ' +
    '"is_newborn" (boolean), "months_pregnant" (number or null), "bp_systolic" (number or null), "bp_diastolic" (number or null), ' +
    '"hb" (number or null, g/dL), "weight_kg" (number or null; convert grams to kg), "temperature_c" (number or null; convert Fahrenheit to Celsius), ' +
    '"baby_age_days" (number or null), "next_visit_in_days" (number or null; "two weeks" = 14, "next month" = 30, "kal" = 1), ' +
    '"actions" (array, only from: ' + ACTIONS.join(', ') + '; ifa = iron/folic acid tablets, td = TT/Td injection), ' +
    '"symptoms" (array, only from: ' + SYMPTOMS.join(', ') + '). ' +
    'Rules: use null when a value was not said; never guess; never diagnose; convert Hindi number words to digits ("सात" = 7, "do" = 2); ' +
    '"130 बटा 90" or "130 by 90" means BP 130/90; negated symptoms ("sujan nahi", "no bleeding") are NOT symptoms.';

  function cfg() {
    var s = root.Store && root.Store.getSettings();
    var a = (s && s.ai) || {};
    var conf = root.BOLREGISTER_CONFIG || {};
    return { mode: a.mode || 'auto', key: a.key || '', model: a.model || 'gemini-2.5-flash', proxy: conf.aiProxyUrl || '' };
  }
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
  }
  function builtinAvailable() {
    try {
      if (!('LanguageModel' in root) || !root.LanguageModel.availability) return Promise.resolve(false);
      return root.LanguageModel.availability().then(function (a) { return a === 'available'; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function viaBuiltin(text) {
    return root.LanguageModel.create({ initialPrompts: [{ role: 'system', content: SYS }] }).then(function (s) {
      return s.prompt(text).then(function (out) { try { s.destroy(); } catch (e) { } return out; });
    });
  }
  function viaGemini(text, c) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(c.model) + ':generateContent';
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYS }] },
        contents: [{ role: 'user', parts: [{ text: text }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' }
      })
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      return ((j.candidates || [])[0] || {}).content.parts.map(function (p) { return p.text || ''; }).join('');
    });
  }
  function viaProxy(text, c) {
    return fetch(c.proxy, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text }) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { return j.text || ''; });
  }
  function clean(o) {
    if (!o || typeof o !== 'object') return null;
    function n(v) { var x = v === '' || v == null ? null : +v; return isFinite(x) ? x : null; }
    return {
      is_newborn: !!o.is_newborn,
      months_pregnant: n(o.months_pregnant), bp_systolic: n(o.bp_systolic), bp_diastolic: n(o.bp_diastolic),
      hb: n(o.hb), weight_kg: n(o.weight_kg), temperature_c: n(o.temperature_c), baby_age_days: n(o.baby_age_days),
      next_visit_in_days: n(o.next_visit_in_days),
      actions: (o.actions || []).filter(function (k) { return ACTIONS.indexOf(k) >= 0; }),
      symptoms: (o.symptoms || []).filter(function (k) { return SYMPTOMS.indexOf(k) >= 0; })
    };
  }
  function parseJSON(t) { var m = String(t || '').match(/\{[\s\S]*\}/); return m ? clean(JSON.parse(m[0])) : null; }

  function engine() {
    var c = cfg();
    if (c.mode === 'off') return Promise.resolve(null);
    if (c.mode === 'gemini') return Promise.resolve(c.key ? 'gemini' : (c.proxy ? 'proxy' : null));
    return builtinAvailable().then(function (ok) { return ok ? 'builtin' : (c.key ? 'gemini' : (c.proxy ? 'proxy' : null)); });
  }

  /* Remove the patient's name and any phone-like numbers before text leaves the device. */
  function redact(text, names) {
    var t = String(text || '');
    (names || []).forEach(function (n) {
      if (!n || n.length < 2) return;
      t = t.split(n).join('PATIENT');
      var cap = n.charAt(0).toUpperCase() + n.slice(1); t = t.split(cap).join('PATIENT');
    });
    return t.replace(/\b\d{10,}\b/g, '[number]');
  }

  function extract(text, names) {
    return engine().then(function (e) {
      if (!e) return { engine: null };
      var c = cfg(), safe = redact(text, names);
      var run = e === 'builtin' ? withTimeout(viaBuiltin(safe), 15000) : e === 'proxy' ? withTimeout(viaProxy(safe, c), 12000) : withTimeout(viaGemini(safe, c), 12000);
      return run.then(function (raw) { return { engine: e, data: parseJSON(raw) }; });
    });
  }

  root.BolAI = { extract: extract, engine: engine, redact: redact, cfg: cfg, SYS: SYS };
})(typeof self !== 'undefined' ? self : this);
