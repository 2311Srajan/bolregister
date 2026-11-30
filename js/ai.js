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
 * If an engine fails, the next one is tried automatically.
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
    return { mode: a.mode || 'auto', key: a.key || '', model: a.model || 'gemini-3.5-flash-lite', proxy: conf.aiProxyUrl || '' };
  }
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
  }
  var LM_LANG = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
  function builtinAvailable() {
    try {
      if (!('LanguageModel' in root) || !root.LanguageModel.availability) return Promise.resolve(false);
      return root.LanguageModel.availability(LM_LANG).then(function (a) { return a === 'available'; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function viaBuiltin(text, sys) {
    var opts = { initialPrompts: [{ role: 'system', content: sys || SYS }] };
    opts.expectedInputs = LM_LANG.expectedInputs; opts.expectedOutputs = LM_LANG.expectedOutputs;
    return root.LanguageModel.create(opts).then(function (s) {
      return s.prompt(text).then(function (out) { try { s.destroy(); } catch (e) { } return out; },
        function (err) { try { s.destroy(); } catch (e) { } throw err; });
    });
  }
  function viaGemini(text, c, sys, temp) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(c.model) + ':generateContent';
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys || SYS }] },
        contents: [{ role: 'user', parts: [{ text: text }] }],
        generationConfig: { temperature: temp || 0, responseMimeType: 'application/json' }
      })
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var cand = (j.candidates || [])[0] || {};
      return ((cand.content || {}).parts || []).map(function (p) { return p.text || ''; }).join('');
    });
  }
  function viaProxy(text, c, app) {
    var body = { text: text }; if (app) body.app = app;
    return fetch(c.proxy, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        if (r.ok) return r.json();
        return r.text().then(function (b) { var m = ''; try { m = JSON.parse(b).error || ''; } catch (e) { } throw new Error('HTTP ' + r.status + (m ? ' ' + m : '')); });
      })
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
  function rawJSON(t) { var m = String(t || '').match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; }
  function parseJSON(t) { return clean(rawJSON(t)); }

  /* Ordered list of engines to try. If one fails (e.g. Chrome AI reports "available" but its service
     is not running, or the proxy is rate-limited) the next one is tried, so one broken engine never
     switches the AI check off. */
  function engines() {
    var c = cfg();
    if (c.mode === 'off') return Promise.resolve([]);
    var cloud = [];
    if (c.key) cloud.push('gemini');
    if (c.proxy) cloud.push('proxy');
    if (c.mode === 'gemini') return Promise.resolve(cloud);
    return builtinAvailable().then(function (ok) { return (ok ? ['builtin'] : []).concat(cloud); });
  }
  function engine() { return engines().then(function (l) { return l[0] || null; }); }

  function run(e, text, sys, app, temp) {
    var c = cfg();
    if (e === 'builtin') return withTimeout(viaBuiltin(text, sys), 20000);
    if (e === 'proxy') return withTimeout(viaProxy(text, c, app), 15000);
    return withTimeout(viaGemini(text, c, sys, temp), 15000);
  }
  /* Try each engine in turn; resolve with the first output that `accept` turns into a value. */
  function firstWorking(list, text, sys, app, temp, accept) {
    var i = 0, lastErr = null;
    function next() {
      if (i >= list.length) { var err = lastErr || new Error('no engine'); err.tried = list; throw err; }
      var e = list[i++];
      return run(e, text, sys, app, temp).catch(function (err) {
        if (/HTTP (429|5\d\d)|timeout/.test(err.message) && e !== 'builtin') return new Promise(function (r) { setTimeout(r, 1200); }).then(function () { return run(e, text, sys, app, temp); });
        throw err;
      }).then(function (raw) {
        var v = accept(raw);
        if (v == null) throw new Error('bad format');
        return { engine: e, data: v };
      }).catch(function (err) { lastErr = err; return next(); });
    }
    return Promise.resolve().then(next);
  }

  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  /* Remove the patient's name (any case, Hindi or English), family names, villages and any
     phone-like numbers before text leaves the device. */
  function redact(text, names) {
    var t = String(text || '');
    var list = (names || []).filter(function (n) { return n && String(n).trim().length >= 2; })
      .map(function (n) { return String(n).trim(); })
      .sort(function (a, b) { return b.length - a.length; });
    list.forEach(function (n) {
      var latin = /^[A-Za-z]/.test(n);
      var re = latin ? new RegExp('\\b' + escRe(n) + '\\b', 'gi') : new RegExp(escRe(n), 'g');
      t = t.replace(re, 'PATIENT');
    });
    return t.replace(/(\+?91[\s-]?)?\b\d[\d\s-]{8,}\d\b/g, function (m) { return m.replace(/\D/g, '').length >= 10 ? '[number]' : m; });
  }

  function extract(text, names) {
    return engines().then(function (list) {
      if (!list.length) return { engine: null };
      var safe = redact(text, names);
      return firstWorking(list, safe, SYS, null, 0, parseJSON).catch(function (err) {
        return { engine: (err.tried || list)[0], data: null, error: err.message };
      });
    });
  }

  /* ---------- Ask the register (AI) ----------
   * The app sends an anonymised snapshot: patients appear only as P1, P2… with clinical fields;
   * no names, phone numbers, husbands or villages. The AI answers using those tokens and the app
   * swaps the real names back in on the phone. */
  var SYS_ASK = 'You are the assistant inside BolRegister, a register app used by an ASHA health worker in rural India. ' +
    'You receive TODAY, REGISTER (one line per beneficiary, identified only as P1, P2, … with clinical fields) and a QUESTION. ' +
    'Answer ONLY from REGISTER. Never invent patients, numbers or dates. Refer to patients only by their token (P3), never make up names. ' +
    'You never diagnose or prescribe medicine; for risky readings say to get it reviewed by the ANM or refer to the PHC. ' +
    'If the question is not about this register, say briefly that you can only help with the register. ' +
    'Reply in the same language and script as the question: Hindi in Devanagari gets Hindi in Devanagari, Hinglish gets Hinglish, English gets English. ' +
    'Be short and practical, at most 3 sentences or a short list, easy to hear read aloud. ' +
    'Reply with ONLY one JSON object: {"answer": one plain string (use line breaks for a list), "ids": array of up to 8 tokens from REGISTER that the answer is about}.';

  /* Models sometimes return the answer as a list (plans) or nested object; accept all of them. */
  function toText(a) {
    if (a == null) return '';
    if (typeof a === 'string') return a;
    if (Array.isArray(a)) return a.map(function (x) { var t = toText(x).trim(); return t ? '• ' + t.replace(/^[•\-*]\s*/, '') : ''; }).filter(Boolean).join('\n');
    if (typeof a === 'object') return Object.keys(a).map(function (k) { return toText(a[k]); }).filter(Boolean).join('\n');
    return String(a);
  }
  function cleanAsk(o, raw) {
    if (Array.isArray(o)) o = o[0];
    var ans = o && typeof o === 'object' ? toText(o.answer != null ? o.answer : (o.text != null ? o.text : o.response)) : '';
    if (!ans.trim() && raw && !/^\s*[\[{]/.test(raw)) ans = String(raw); // plain-text reply
    if (!ans.trim()) return null;
    var ids = o && (o.ids || o.place_ids || o.patients);
    ids = (Array.isArray(ids) ? ids : []).map(String).filter(function (x) { return /^P\d+$/.test(x); });
    if (!ids.length) ids = (ans.match(/\bP\d+\b/g) || []);
    return { answer: ans.trim().slice(0, 1200), ids: ids.slice(0, 8) };
  }
  function rawAny(t) {
    t = String(t || '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(t); } catch (e) { }
    var m = t.match(/[\[{][\s\S]*[\]}]/); if (m) { try { return JSON.parse(m[0]); } catch (e) { } }
    return null;
  }
  function ask(question, registerText, todayLabel, names) {
    var q = redact(question, names).slice(0, 300);
    var payload = 'TODAY: ' + todayLabel + '\nREGISTER:\n' + registerText + '\nQUESTION: ' + q;
    return engines().then(function (list) {
      if (!list.length) return { engine: null };
      return firstWorking(list, payload, SYS_ASK, 'ask', 0.2, function (raw) { return cleanAsk(rawAny(raw), raw); })
        .catch(function (err) { return { engine: (err.tried || list)[0], data: null, error: err.message }; });
    });
  }

  root.BolAI = { extract: extract, ask: ask, engine: engine, engines: engines, redact: redact, cfg: cfg, SYS: SYS, SYS_ASK: SYS_ASK };
})(typeof self !== 'undefined' ? self : this);
