# 🎙️ BolRegister — बोलो, रजिस्टर भरो

**A voice-first maternal & newborn health register for ASHA workers.**
After a home visit, the worker speaks one sentence in Hindi, Hinglish or English. BolRegister turns it into a structured record, reads it back aloud for confirmation, saves it, flags risky readings for review, and reminds her of the next visit.

> Build for Bharat · Round 2 · Theme: **Healthcare access** · Live demo: https://2311srajan.github.io/bolregister/

---

## The problem
India has ~10 lakh ASHA & Anganwadi workers. After every home visit they fill paper registers by hand, often late at night. Records end up incomplete, delayed or wrong, and high-risk pregnancies and newborns get noticed late. Most health apps assume comfortable typing on a phone, but many of these workers aren't.

## The core flow (end to end)
1. **Open** → PIN login (ASHA or ANM supervisor)
2. **Speak** → tap the big mic: *"Sunita, 7 months pregnant, BP 130/90, gave iron tablets, next visit in two weeks."*
3. **Review AI-extracted fields** → name matched to the register, months, BP, Hb, weight, actions, symptoms, next-visit date
4. **Confirm** → the app **reads everything back aloud** in Hindi or English. Uncertain fields are highlighted **yellow**, and Save stays locked until she confirms each one. She can also confirm by voice ("हाँ, सेव करो").
5. **Dashboard updates** → visits, pending follow-ups, records needing attention
6. **Follow-up reminder** → set automatically (and as a phone notification if allowed)

## Features (mapped to the brief)
| Requirement | What's built |
|---|---|
| Voice recording | Web Speech API (`hi-IN` / `en-IN`), live transcript, pulsing mic, waveform, timer, auto-stop |
| AI extraction | On-device engine (`js/parser.js`) for Devanagari, Roman Hindi and English: Hindi number words (सात, do hafte, साढ़े), Devanagari digits, "130 बटा 90", negation ("sujan nahi"), °F→°C, grams→kg, fuzzy name matching |
| **AI cross-check** | A second, independent extraction by AI: Chrome's **built-in on-device AI** (Gemini Nano, no key, nothing leaves the phone) or **Gemini** with your own key (entered in Settings, stored only in the browser, never in this repo). Fields both engines agree on get **✓ AI**. Disagreements and AI-only values turn **yellow** so the worker decides ("Keep mine" / "Use AI value"). The patient's name and phone numbers are removed before anything is sent to Gemini. A small **AI proxy** ([proxy/](proxy/), a Cloudflare Worker) keeps the key as a server secret, so evaluators get the AI cross-check with **no key at all** |
| Confirmation screen | Editable fields, read-back aloud (TTS), uncertain fields must be confirmed, so **nothing uncertain is saved silently** |
| Maternal health monitoring | Pregnancy progress + trimester, ANC history timeline, newborn (HBNC) visits |
| Configurable clinical rules | `js/rules.js`: BP, Hb, maternal age, newborn weight, fever, danger signs. Thresholds can be edited by the ANM in Settings. Rules only **flag and refer**; they never diagnose or prescribe |
| Smart reminders | Overdue / today / next 7 days / needs ANM attention, HBNC schedule suggestions, browser notifications |
| Dashboard & analytics | Registered patients, active pregnancies, newborns, visits (30 d), pending follow-ups, records needing attention, weekly chart, trimester split, per-ASHA table (ANM), CSV export |
| Patient management | Search (typed or **voice search**), filters, view, edit, add, status (active / delivered / closed) |
| Hindi + English | Full UI in both languages with a one-tap switch. Voice input language can be set separately |
| **RCH / ANMOL-ready** | Records are kept in RCH-aligned fields (RCH ID, ANC/HBNC visit, BP, Hb, IFA/Td, danger signs, high-risk flag, next due date). The app checks them, shows what needs fixing and exports an upload file. The ANM marks records as uploaded. *Sandbox: a live push to the RCH portal / ANMOL needs state NHM API credentials, planned for the pilot. BolRegister adds to RCH and does not replace it.* |
| Ask by voice | Ask the register a question and hear the answer aloud: “आज किसके घर जाना है?”, “किस पर ध्यान देना है?”, “सुनीता का पिछला बीपी?” |
| ✨ **AI register assistant** | Any free-form question (“इस हफ़्ते का प्लान बनाओ”, “who didn't get iron last visit?”) goes to AI when the on-device answers don't cover it. **Privacy by design:** the app sends only an anonymised snapshot, where every patient is `P1, P2…` with clinical fields. Names, husbands, villages and phone numbers never leave the phone; the app swaps names back in locally. Answers come in the language of the question and are read aloud |
| ✨ **AI visit plan** | Dashboard “Today's brief”: an instant on-device summary (visits due, ANM review, deliveries in 30 days) plus a one-tap AI plan for who to visit first and why |
| Expected delivery (EDD) | Estimated delivery date on every pregnancy, a **“Deliveries in next 30 days”** reminder list, birth-preparedness prompt (hospital, 108/102, JSY), and voice questions like “सुनीता की डिलीवरी कब है?” |
| Resilient AI | Engines are tried in order (Chrome on-device AI → own key → BolRegister proxy). If one fails, the next is used, and with none the app keeps working fully offline |
| Reach the family | One-tap **WhatsApp reminder** in Hindi to the beneficiary's number |
| Fits today's system | **Printable monthly register** (paper format, A4, Save-as-PDF) generated from the voice records, so the ASHA can still submit paper while the system shifts to digital |
| Easy to evaluate | **One-tap demo login** ("Try as ASHA / ANM") and a 60-second guided tour |
| Fallback | No speech support or no internet? Use the text box plus 5 demo sentences, clearly labelled *demo / text fallback* |
| Privacy & security | Data stays on device (localStorage), no server, **no API keys in the app**. Text sent to AI is redacted (names in any case/script, phone numbers) and this is covered by tests. PIN stored as salted SHA-256, 5 wrong tries = 30 s lock, auto-lock after 5 min, role-based access, masked phone numbers, audit log |

## Run it with one command (Docker)
```bash
git clone https://github.com/2311Srajan/bolregister && cd bolregister
docker compose up --build
# open http://localhost:8080
```

## Run it without Docker (no build, no keys, no dependencies)
```bash
git clone https://github.com/2311Srajan/bolregister && cd bolregister
python3 -m http.server 8000     # or: npx serve .
# open http://localhost:8000 in Chrome (desktop or Android)
```
Demo PINs: **Kamla (ASHA) 1234**, **Radha (ASHA) 2345**, **Meena (ANM supervisor) 9999**.

> Live voice needs Chrome/Edge over **https or localhost**, plus mic permission. Chrome's speech service needs internet. Everything else works offline (it's a PWA, installable on Android with proper icons).

### Deploy a live link (GitHub Pages, ~2 minutes)
Repo → **Settings → Pages → Deploy from branch → `main` / root** → open `https://2311srajan.github.io/bolregister/`.

### Tests
```bash
node tests/parser.test.js                 # 27 tests: Hindi, Hinglish, English, negation, newborn, uncertainty, rules, AI privacy, latency log
node tests/eval.js                        # accuracy on 48 held-out notes (set A): 95.8% of fields before fixes
node tests/eval.js tests/eval_set_b.json  # fresh set B, 24 notes never used for tuning: 99.0% of fields, 0 name leaks
```

## Voice latency (turn-taking)

A voice app feels slow if the worker finishes speaking and waits in silence. `js/latency.js` times each stage of a voice turn on the phone itself, and **Settings → Voice latency** shows p50 / p95 per stage (samples stay on the device; "Copy as JSON" to share them):

| Stage | From → to |
|---|---|
| `stt_final` | speech ends (or Stop tapped) → final transcript |
| `extract` | transcript → structured record |
| `ai_check` | AI cross-check round trip, per engine |
| `tts_start` | read-back requested → first audio |
| `turn_gap` | worker stops speaking → app starts speaking |
| `confirm_stt` | "haan" ends → recognised and acted on |

**What it found.** In a scripted browser test (mocked speech service: 300 ms to the final transcript, 50 ms to first TTS audio; real AI proxy), the pause between the worker stopping and the app speaking was **~1.97 s** (5 runs). Speech, extraction, AI and TTS accounted for about 0.6 s of it. The rest was fixed UI waits: the "processing" animation was held for at least 1.15 s and read-back waited another 0.45 s. Both were cut (to 0.45 s, overlapping the AI call, and 0.15 s). Same test after the fix: **~0.97 s**. Reproduce with `python tests/voice_latency_browser.py` (Playwright).

On-device extraction is not the bottleneck: p50 0.05 ms, p95 0.14 ms over 1,200 parses in Node (`node tests/eval.js`). Real speech-service latency depends on the phone and network, so measure it on a real phone in Settings.

## Pitch deck
[docs/BolRegister_Pitch_Deck.pdf](docs/BolRegister_Pitch_Deck.pdf)

## Architecture
```
index.html            app shell (PWA, installable on Android with proper icons)
css/styles.css        mobile-first UI: soft blue/white, 48px+ touch targets
js/parser.js          voice-note → structured record (+ uncertainty per field)
js/ai.js              AI cross-check + AI register assistant (Chrome built-in AI / Gemini BYO key / AI proxy), redaction, engine fallback
js/config.js          public config (AI proxy URL, no secrets)
proxy/worker.js       Cloudflare Worker: holds the Gemini key as a secret
js/rules.js           configurable clinical alert rules (flag & refer only)
js/store.js           on-device store, demo seed data, PIN hashing
js/app.js             screens, speech recognition, read-back, reminders, dashboard
js/latency.js         on-device voice latency log (p50/p95 per stage)
sw.js                 offline cache
tests/                parser + rules tests (plain Node)
```
Why on-device extraction first, with AI as a cross-check? It runs offline in villages, costs nothing per record, needs no secret keys, keeps patient data on the phone, and its behaviour can be checked and audited, which matters for health data. AI is added as an **independent second opinion**, not a replacement. Two engines that disagree are a safety signal, so the worker confirms. With no AI available the app still works fully offline.

## Safety
- AI never diagnoses or prescribes. Alerts say *"get it reviewed by the ANM / refer to PHC"* and every alert carries a disclaimer.
- Uncertain extractions (new name, fuzzy match, BP without the word "BP", unit conversions, suggested dates) **block saving** until a person confirms them.
- The AI assistant sees only anonymised tokens, is told never to diagnose or invent data, and every AI answer is labelled as a suggestion to check.
- All demo patients are fictional.

## My role
A solo entry for Scaler's Build for Bharat hackathon. I used Claude Code to build faster. I decided what to build and tested it.

- **Mine:** the idea of a voice-first register for ASHA workers, the choice of features, and trying the app with a real microphone.
- **Built with Claude Code:** most commits here were written with it, including the parser, the AI cross-check and proxy, newborn care and the tests. They carry a co-author line.

## Roadmap
Bhashini / IndicWhisper for 10+ Indian languages offline · encrypted sync to ANMOL / RCH portal · SMS reminders to beneficiaries · supervisor web console · pilot with 50–100 ASHAs.

## License
MIT
