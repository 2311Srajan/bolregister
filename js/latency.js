/* BolRegister voice latency log: times each stage of a voice turn on the worker's own phone.
 *
 *   stt_final      speech ends (or Stop is tapped) -> final transcript from the speech service
 *   extract        transcript -> structured record (on-device parser)
 *   ai_check       AI cross-check round trip, tagged with the engine used
 *   tts_start      read-back requested -> first audio from text-to-speech
 *   turn_gap       speech ends -> read-back starts speaking (what the worker feels as the pause)
 *   confirm_stt    "haan / yes" ends -> recognised and acted on (voice confirmation turn)
 *
 * Samples stay on the device (localStorage, last 300). Nothing is sent anywhere.
 * Works in the browser (window.BolLatency) and in Node for tests (module.exports).
 */
(function (root) {
  var KEY = 'bolregister.latency.v1', MAX = 300, mem = [];
  var now = function () { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); };

  function load() {
    try { var s = root.localStorage && root.localStorage.getItem(KEY); return s ? JSON.parse(s) : mem; } catch (e) { return mem; }
  }
  function store(list) {
    mem = list;
    try { if (root.localStorage) root.localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* storage full or blocked: keep in memory */ }
  }
  function record(metric, ms, tag) {
    if (!(ms >= 0) || ms > 120000) return;  // ignore clock glitches and abandoned turns
    var list = load();
    list.push({ m: metric, ms: Math.round(ms), tag: tag || null, at: Date.now() });
    store(list.slice(-MAX));
  }
  function quantile(sorted, q) {
    if (!sorted.length) return null;
    var pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo));
  }
  function summary() {
    var by = {};
    load().forEach(function (s) {
      var k = s.m + (s.tag ? ':' + s.tag : '');
      (by[k] = by[k] || []).push(s.ms);
    });
    var out = {};
    Object.keys(by).sort().forEach(function (k) {
      var v = by[k].slice().sort(function (a, b) { return a - b; });
      out[k] = { n: v.length, p50: quantile(v, 0.5), p95: quantile(v, 0.95), max: v[v.length - 1] };
    });
    return out;
  }
  function clear() { store([]); }

  var api = { now: now, record: record, summary: summary, clear: clear, samples: load, quantile: quantile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BolLatency = api;
})(typeof window !== 'undefined' ? window : globalThis);
