/*
 * BolRegister AI proxy (Cloudflare Worker, free tier).
 * Keeps the Gemini API key on the server as a secret (GEMINI_API_KEY), never in the app or the repo.
 * It only does one job: extract BolRegister visit fields from a short, already-anonymised note.
 * Requests are accepted only from the BolRegister site, are capped at 800 characters, and are rate-limited.
 *
 * Deploy: Cloudflare dashboard -> Workers & Pages -> Create Worker -> paste this file -> Deploy.
 * Then Settings -> Variables and Secrets -> add Secret GEMINI_API_KEY. Optional plain variable MODEL.
 */
const ALLOWED_ORIGINS = ['https://2311srajan.github.io', 'http://localhost:8080', 'http://127.0.0.1:8080'];
const ACTIONS = ['ifa', 'calcium', 'td', 'vaccine', 'ors', 'referral', 'counselling', 'breastfeeding'];
const SYMPTOMS = ['bleeding', 'swelling', 'headache', 'blurred_vision', 'fever', 'convulsions', 'reduced_movement', 'breathless', 'vomiting', 'not_feeding', 'jaundice', 'cold_baby', 'abdominal_pain'];
const SYS = 'You extract structured data from an Indian ASHA health worker\'s spoken home-visit note. ' +
    'The note may be in Hindi (Devanagari), Hinglish (Roman Hindi) or English. ' +
    'Reply with ONLY one JSON object, no prose, with exactly these keys: ' +
    '"is_newborn" (boolean), "months_pregnant" (number or null), "bp_systolic" (number or null), "bp_diastolic" (number or null), ' +
    '"hb" (number or null, g/dL), "weight_kg" (number or null; convert grams to kg), "temperature_c" (number or null; convert Fahrenheit to Celsius), ' +
    '"baby_age_days" (number or null), "next_visit_in_days" (number or null; "two weeks" = 14, "next month" = 30, "kal" = 1), ' +
    '"actions" (array, only from: ' + ACTIONS.join(', ') + '; ifa = iron/folic acid tablets, td = TT/Td injection), ' +
    '"symptoms" (array, only from: ' + SYMPTOMS.join(', ') + '). ' +
    'Rules: use null when a value was not said; never guess; never diagnose; convert Hindi number words to digits ("सात" = 7, "do" = 2); ' +
    '"130 बटा 90" or "130 by 90" means BP 130/90; negated symptoms ("sujan nahi", "no bleeding") are NOT symptoms.';
const hits = new Map(); // best-effort per-IP limit (per worker instance)

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : 'null',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin'
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (req.method === 'GET') return new Response('BolRegister AI proxy is running. Key configured: ' + (env.GEMINI_API_KEY ? 'yes' : 'NO'), { headers: cors });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405, cors);
    if (!allowed) return json({ error: 'origin not allowed' }, 403, cors);
    if (!env.GEMINI_API_KEY) return json({ error: 'server key not configured' }, 500, cors);

    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
    if (recent.length >= 20) return json({ error: 'rate limit, try again in a minute' }, 429, cors);
    recent.push(now); hits.set(ip, recent);

    let body;
    try { body = await req.json(); } catch (e) { return json({ error: 'bad json' }, 400, cors); }
    const text = String((body && body.text) || '').slice(0, 800);
    if (!text.trim()) return json({ error: 'empty text' }, 400, cors);

    const model = env.MODEL || 'gemini-2.5-flash';
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYS }] },
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' }
      })
    });
    if (!r.ok) return json({ error: 'gemini error ' + r.status }, 502, cors);
    const j = await r.json();
    const cand = (j.candidates || [])[0] || {};
    const out = ((cand.content || {}).parts || []).map((p) => p.text || '').join('');
    return json({ text: out }, 200, cors);
  }
};
