// Run: node tests/parser.test.js   (no dependencies)
const assert = require('assert');
const P = require('../js/parser.js');
const R = require('../js/rules.js');

const today = '2026-11-29';
const patients = [
  { id: 'p1', name: 'Sunita Kumari', nameHi: 'सुनीता कुमारी', type: 'pregnancy', status: 'active' },
  { id: 'p2', name: 'Rekha Devi', nameHi: 'रेखा देवी', type: 'pregnancy', status: 'active' },
  { id: 'p6', name: 'Baby of Meera', nameHi: 'मीरा का शिशु', motherName: 'Meera Ahirwar', motherNameHi: 'मीरा अहिरवार', type: 'newborn', status: 'active' }
];
const parse = (t, o) => P.parse(t, Object.assign({ today, patients }, o || {}));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('BolRegister parser tests');

test('English brief example', () => {
  const r = parse('Sunita, 7 months pregnant, BP 130/90, gave iron tablets, next visit in two weeks.');
  assert.strictEqual(r.patientId, 'p1');
  assert.strictEqual(r.monthsPregnant, 7);
  assert.deepStrictEqual(r.bp, { sys: 130, dia: 90 });
  assert.deepStrictEqual(r.actions, ['ifa']);
  assert.strictEqual(r.nextVisitDate, '2026-12-13');
  assert.deepStrictEqual(r.uncertain, {});
});

test('Hindi (Devanagari) example', () => {
  const r = parse('सुनीता, सात महीने की गर्भवती, बीपी 130 बटा 90, आयरन की गोलियां दीं, अगली विज़िट दो हफ्ते बाद।');
  assert.strictEqual(r.patientId, 'p1');
  assert.strictEqual(r.monthsPregnant, 7);
  assert.deepStrictEqual(r.bp, { sys: 130, dia: 90 });
  assert.ok(r.actions.includes('ifa'));
  assert.strictEqual(r.nextVisitDays, 14);
});

test('Devanagari digits', () => {
  const r = parse('सुनीता ७ महीने की गर्भवती, बीपी १२० बटा ८०');
  assert.strictEqual(r.monthsPregnant, 7);
  assert.deepStrictEqual(r.bp, { sys: 120, dia: 80 });
});

test('Hinglish with symptoms and referral', () => {
  const r = parse('Rekha 8 mahine pregnant hai, BP 150 by 100, sar dard aur sujan hai, PHC refer kiya, agli visit 3 din baad');
  assert.strictEqual(r.patientId, 'p2');
  assert.strictEqual(r.monthsPregnant, 8);
  assert.deepStrictEqual(r.bp, { sys: 150, dia: 100 });
  assert.ok(r.symptoms.includes('headache') && r.symptoms.includes('swelling'));
  assert.ok(r.actions.includes('referral'));
  assert.strictEqual(r.nextVisitDays, 3);
  const flags = R.evaluate({ type: 'pregnancy', bp: r.bp, symptoms: r.symptoms });
  assert.ok(flags.some(f => f.id === 'bp_high'));
  assert.strictEqual(R.level(flags), 'attention');
});

test('Negation: "sujan nahi", "no bleeding"', () => {
  const r = parse('Sunita 6 months pregnant, sujan nahi hai, no bleeding, BP 110/70');
  assert.ok(!r.symptoms.includes('swelling'));
  assert.ok(!r.symptoms.includes('bleeding'));
});

test('Newborn by mother name, grams converted', () => {
  const r = parse('Meera ka baby 12 din ka hai, weight 2400 gram, BCG tika laga, next visit in 1 week');
  assert.strictEqual(r.patientId, 'p6');
  assert.strictEqual(r.type, 'newborn');
  assert.strictEqual(r.newbornAgeDays, 12);
  assert.strictEqual(r.weight, 2.4);
  assert.ok(r.actions.includes('vaccine'));
  assert.strictEqual(r.nextVisitDays, 7);
});

test('New patient is flagged for confirmation', () => {
  const r = parse('Priya Sahu, new registration, 22 saal, 3 mahine pregnant, Hb 9.5, iron aur calcium di, agli visit 1 mahine baad');
  assert.strictEqual(r.isNewPatient, true);
  assert.strictEqual(r.name, 'Priya Sahu');
  assert.strictEqual(r.uncertain.name, 'name_new');
  assert.strictEqual(r.age, 22);
  assert.strictEqual(r.monthsPregnant, 3);
  assert.strictEqual(r.hb, 9.5);
  assert.ok(r.actions.includes('ifa') && r.actions.includes('calcium'));
  assert.strictEqual(r.nextVisitDays, 30);
});

test('Misheard name → fuzzy match must be confirmed', () => {
  const r = parse('Sunitha 7 months pregnant BP 120/80');
  assert.strictEqual(r.patientId, 'p1');
  assert.strictEqual(r.uncertain.name, 'name_fuzzy');
});

test('BP without the word "BP" is uncertain', () => {
  const r = parse('Sunita 7 months pregnant 130/90');
  assert.strictEqual(r.uncertain.bp, 'bp_no_kw');
});

test('Implausible BP is uncertain', () => {
  const r = parse('Sunita BP 90/130');
  assert.strictEqual(r.uncertain.bp, 'bp_range');
});

test('Fahrenheit temperature converted and flagged', () => {
  const r = parse('Meera ka baby 5 din ka, temperature 101');
  assert.strictEqual(r.temp, 38.3);
  assert.strictEqual(r.uncertain.temp, 'temp_f');
});

test('Explicit date "next visit 15 December"', () => {
  const r = parse('Sunita BP 120/80, next visit 15 december');
  assert.strictEqual(r.nextVisitDate, '2026-12-15');
});

test('Missing next visit reported', () => {
  const r = parse('Sunita BP 120/80');
  assert.ok(r.missing.includes('nextVisit'));
});

test('Pregnancy weeks converted to months', () => {
  const r = parse('Rekha 28 weeks pregnant, BP 118/76');
  assert.ok(Math.abs(r.monthsPregnant - 6.4) < 0.1);
});

test('Rules: severe Hb and danger sign are urgent', () => {
  const f = R.evaluate({ type: 'pregnancy', hb: 6.5, symptoms: ['bleeding'] });
  assert.strictEqual(R.level(f), 'urgent');
});

test('Rules: thresholds are configurable', () => {
  const f = R.evaluate({ type: 'pregnancy', bp: { sys: 135, dia: 85 } }, { thresholds: { bpSys: 130, bpDia: 85 } });
  assert.ok(f.some(x => x.id === 'bp_high'));
  const g = R.evaluate({ type: 'pregnancy', bp: { sys: 135, dia: 85 } });
  assert.strictEqual(g.length, 0);
});

test('ASR variants: "बाई", "अगले हफ्ते", "next month"', () => {
  const r = parse('सुनीता बीपी 124 बाई 82, आयरन की गोली दी, अगले हफ्ते फिर आएंगे');
  assert.deepStrictEqual(r.bp, { sys: 124, dia: 82 });
  assert.strictEqual(r.nextVisitDays, 7);
  const e = parse('Rekha BP 120/80, see her next month');
  assert.strictEqual(e.nextVisitDays, 30);
});

test('ASR heard "बात" instead of "बटा" (real mic output)', () => {
  const r = parse('सुनीता 7 महीने की गर्भवती बीपी 130 बात 90 आयरन की गोलियां थी अगली विजिट दो हफ्ते बाद');
  assert.strictEqual(r.patientId, 'p1');
  assert.strictEqual(r.monthsPregnant, 7);
  assert.deepStrictEqual(r.bp, { sys: 130, dia: 90 });
  assert.ok(r.actions.includes('ifa'));
  assert.strictEqual(r.nextVisitDays, 14);
});

test('BP spoken in Hindi words: "एक सौ तीस बटा नब्बे", "डेढ़ सौ बटा सौ", "ek sau bees by assi"', () => {
  assert.deepStrictEqual(parse('सुनीता बीपी एक सौ तीस बटा नब्बे').bp, { sys: 130, dia: 90 });
  assert.deepStrictEqual(parse('रेखा बीपी डेढ़ सौ बटा सौ, सिर दर्द').bp, { sys: 150, dia: 100 });
  assert.deepStrictEqual(parse('Sunita bp ek sau bees by assi').bp, { sys: 120, dia: 80 });
  assert.deepStrictEqual(parse('सुनीता बीपी 120 बटा अस्सी').bp, { sys: 120, dia: 80 });
  const r = parse('सुनीता सात महीने, बीपी एक सौ चालीस बात पचासी, अगली विज़िट दो हफ्ते बाद');
  assert.deepStrictEqual(r.bp, { sys: 140, dia: 85 });
  assert.strictEqual(r.monthsPregnant, 7);
  assert.strictEqual(r.nextVisitDays, 14);
});


// ---- AI privacy layer (js/ai.js) ----
global.self = global.self || global;
require('../js/ai.js');
const AI = global.self.BolAI;

test('AI privacy: names (any case, Hindi or English) and phone numbers are removed', () => {
  const out = AI.redact('sunita SUNITA Sunita, सुनीता ठीक है, phone 98765 43210, +91-9876543210', ['Sunita', 'सुनीता']);
  assert.ok(!/sunita/i.test(out) && !out.includes('सुनीता'), out);
  assert.ok(!/98765|9876543210/.test(out), out);
});

test('AI privacy: clinical numbers are NOT redacted (BP 130 90, Hb 10.5, 2 hafte)', () => {
  const out = AI.redact('Sunita BP 130 90 2 hafte, Hb 10.5, 2400 gram', ['Sunita']);
  assert.ok(out.includes('130 90 2') && out.includes('10.5') && out.includes('2400'), out);
});

test('AI ask prompt forbids names, diagnosis and invented data', () => {
  assert.ok(/only by their token/i.test(AI.SYS_ASK));
  assert.ok(/never diagnose/i.test(AI.SYS_ASK));
  assert.ok(/Never invent/i.test(AI.SYS_ASK));
});


// ---- Regression tests for gaps found by tests/eval.js ----
test('Tomorrow without the word "visit" ("see again tomorrow", "कल फिर देखना")', () => {
  assert.strictEqual(parse('Rekha, 8 months, referred to PHC, see again tomorrow').nextVisitDays, 1);
  assert.strictEqual(parse('रेखा देवी आठ महीने, कल फिर देखना है').nextVisitDays, 1);
  assert.strictEqual(parse('Rekha ka kal BP check kiya tha 120/80').nextVisitDays, null); // "kal" = yesterday here
});
test('Spoken decimals ("8 point 9") and symptom variants', () => {
  assert.strictEqual(parse('Rekha hb 8 point 9').hb, 8.9);
  assert.ok(parse('Meera ka baccha, peeliya dikh raha hai').symptoms.includes('jaundice'));
  assert.ok(parse('Rekha, reduced fetal movement').symptoms.includes('reduced_movement'));
  assert.ok(parse('Meera ka baccha doodh nahi le raha').symptoms.includes('not_feeding'));
  assert.ok(parse('Baby of Meera, temperature 38.5').symptoms.includes('fever'));
});


// ---- Newborn schedules (MoHFW HBNC + UIP) ----
test('HBNC: institutional days 3,7,14,21,28,42 with done / due / missed / upcoming', () => {
  const h = R.hbncSchedule('2026-11-10', ['2026-11-13', '2026-11-17'], '2026-11-30');
  assert.deepStrictEqual(h.map(x => x.day), [3, 7, 14, 21, 28, 42]);
  assert.deepStrictEqual(h.map(x => x.status), ['done', 'done', 'missed', 'due', 'upcoming', 'upcoming']);
  assert.strictEqual(R.hbncSchedule('2026-11-29', [], '2026-11-30', true)[0].day, 1); // home delivery adds day 1
});
test('UIP vaccines: birth, 6, 10, 14 weeks with correct due dates', () => {
  const v = R.vaccineSchedule('2026-11-18', '2026-11-30');
  assert.deepStrictEqual(v.map(x => x.date), ['2026-11-18', '2026-12-30', '2027-01-27', '2027-02-24']);
  assert.ok(v[0].doses.includes('BCG') && v[1].doses.includes('Pentavalent-1'));
  assert.strictEqual(R.nextVaccine('2026-11-18', '2026-11-30').key, 'w6');
});

const LAT = require('../js/latency.js');
test('Voice latency log: p50/p95 per metric and tag, ignores bad samples, keeps the last 300', () => {
  LAT.clear();
  [100, 200, 300, 400, 500].forEach((ms) => LAT.record('stt_final', ms, 'hi-IN'));
  LAT.record('extract', 2); LAT.record('extract', -5); LAT.record('turn_gap', 999999);
  const s = LAT.summary();
  assert.deepStrictEqual(s['stt_final:hi-IN'], { n: 5, p50: 300, p95: 480, max: 500 });
  assert.strictEqual(s.extract.n, 1);
  assert.strictEqual(s.turn_gap, undefined);
  for (let i = 0; i < 400; i++) LAT.record('extract', 1);
  assert.strictEqual(LAT.samples().length, 300);
  LAT.clear();
});

console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
