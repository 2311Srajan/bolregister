// Run: node tests/eval.js [tests/eval_set_b.json]   — field-level accuracy of the on-device extractor on tests/eval_set.json,
// plus a privacy check of the AI redaction layer. No dependencies.
const P = require('../js/parser.js');
global.self = global; require('../js/ai.js');
const AI = global.self.BolAI;
const set = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './eval_set.json');

const patients = [
  ['p1', 'Sunita Kumari', 'सुनीता कुमारी', 'pregnancy'], ['p2', 'Rekha Devi', 'रेखा देवी', 'pregnancy'],
  ['p3', 'Pooja Yadav', 'पूजा यादव', 'pregnancy'], ['p4', 'Anita Bai', 'अनीता बाई', 'pregnancy'],
  ['p5', 'Kavita Patel', 'कविता पटेल', 'pregnancy'], ['p7', 'Lakshmi Ahirwar', 'लक्ष्मी अहिरवार', 'pregnancy'],
  ['p8', 'Geeta Verma', 'गीता वर्मा', 'pregnancy']
].map(([id, name, nameHi, type]) => ({ id, name, nameHi, type, status: 'active' }))
  .concat([
    { id: 'p6', name: 'Baby of Meera', nameHi: 'मीरा का शिशु', motherName: 'Meera Ahirwar', motherNameHi: 'मीरा अहिरवार', type: 'newborn', status: 'active' },
    { id: 'p9', name: 'Baby of Sarita', nameHi: 'सरिता का शिशु', motherName: 'Sarita Kewat', motherNameHi: 'सरिता केवट', type: 'newborn', status: 'active' }
  ]);

const UNC = { monthsPregnant: 'months', bp: 'bp', hb: 'hb', weight: 'weight', temp: 'temp', patientId: 'name', nextVisitDays: 'nextVisit' };
const groups = set.cases.length === 48 ? [['Hindi (Devanagari)', 0, 12], ['Hinglish', 12, 26], ['English', 26, 38], ['Mixed / spoken style', 38, 48]] : [['All', 0, set.cases.length]];
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

let tot = 0, ok = 0, wrongFlagged = 0, wrongSilent = 0, perfect = 0;
const byField = {}, byGroup = {}, misses = [];
set.cases.forEach((c, i) => {
  const r = P.parse(c.text, { today: set.today, patients });
  const g = groups.find(([, a, b]) => i >= a && i < b)[0];
  byGroup[g] = byGroup[g] || [0, 0];
  let allOk = true;
  Object.keys(c.expect).forEach((f) => {
    const exp = c.expect[f];
    let got = f === 'bp' ? (r.bp ? [r.bp.sys, r.bp.dia] : null) : r[f];
    let good;
    if (f === 'actions' || f === 'symptoms') good = sameSet(got || [], exp);
    else if (f === 'bp') good = !!got && got[0] === exp[0] && got[1] === exp[1];
    else if (typeof exp === 'number') good = got != null && Math.abs(got - exp) < 0.15;
    else good = got === exp;
    tot++; byGroup[g][1]++; byField[f] = byField[f] || [0, 0]; byField[f][1]++;
    if (good) { ok++; byGroup[g][0]++; byField[f][0]++; }
    else {
      allOk = false;
      const flagged = r.uncertain && UNC[f] && r.uncertain[UNC[f]];
      flagged ? wrongFlagged++ : wrongSilent++;
      misses.push(`#${i + 1} ${f}: expected ${JSON.stringify(exp)}, got ${JSON.stringify(got)}${flagged ? ' (flagged yellow)' : ''}`);
    }
  });
  if (allOk) perfect++;
});

// Privacy: every patient name/word must be removed from every note before it can reach a cloud AI.
const nameWords = [];
patients.forEach((p) => [p.name, p.nameHi, p.motherName, p.motherNameHi].forEach((n) => n && n.split(/\s+/).forEach((w) => w.length > 2 && !/^(baby|of|का|शिशु)$/i.test(w) && nameWords.push(w))));
let leaks = 0;
set.cases.forEach((c) => {
  const red = AI.redact(c.text, nameWords);
  nameWords.forEach((w) => { if (new RegExp(/^[A-Za-z]/.test(w) ? '\\b' + w + '\\b' : w, 'i').test(red)) leaks++; });
});

const pct = (a, b) => (100 * a / b).toFixed(1) + '%';
console.log(`BolRegister extraction evaluation — ${set.cases.length} notes, ${tot} fields`);
console.log(`Field accuracy: ${ok}/${tot} = ${pct(ok, tot)}`);
console.log(`Notes fully correct: ${perfect}/${set.cases.length} = ${pct(perfect, set.cases.length)}`);
console.log(`Wrong fields caught by a yellow "confirm" flag: ${wrongFlagged}; wrong and not flagged: ${wrongSilent}`);
groups.forEach(([g]) => console.log(`  ${g}: ${pct(byGroup[g][0], byGroup[g][1])} (${byGroup[g][0]}/${byGroup[g][1]})`));
Object.keys(byField).forEach((f) => console.log(`  field ${f}: ${byField[f][0]}/${byField[f][1]}`));
console.log(`Privacy: ${leaks} name leaks across ${set.cases.length} notes × ${nameWords.length} name words`);
// Extraction latency: every note parsed 50 times on this machine (Node). On a phone, see Settings → Voice latency.
const times = [];
for (let k = 0; k < 50; k++) set.cases.forEach((c) => { const t = process.hrtime.bigint(); P.parse(c.text, { today: set.today, patients }); times.push(Number(process.hrtime.bigint() - t) / 1e6); });
times.sort((a, b) => a - b);
const q = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(3);
console.log(`Extraction latency (Node, ${times.length} parses): p50 ${q(0.5)} ms, p95 ${q(0.95)} ms, max ${times[times.length - 1].toFixed(2)} ms`);
console.log('Misses:\n  ' + misses.join('\n  '));
