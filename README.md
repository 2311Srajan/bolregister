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
| Confirmation screen | Editable fields, read-back aloud (TTS), uncertain fields must be confirmed, so **nothing uncertain is saved silently** |
| Maternal health monitoring | Pregnancy progress + trimester, ANC history timeline, newborn (HBNC) visits |
| Configurable clinical rules | `js/rules.js`: BP, Hb, maternal age, newborn weight, fever, danger signs. Thresholds can be edited by the ANM in Settings. Rules only **flag and refer**; they never diagnose or prescribe |
| Smart reminders | Overdue / today / next 7 days / needs ANM attention, HBNC schedule suggestions, browser notifications |
| Dashboard & analytics | Registered patients, active pregnancies, newborns, visits (30 d), pending follow-ups, records needing attention, weekly chart, trimester split, per-ASHA table (ANM), CSV export |
| Patient management | Search (typed or **voice search**), filters, view, edit, add, status (active / delivered / closed) |
| Hindi + English | Full UI in both languages with a one-tap switch. Voice input language can be set separately |
| Ask by voice | Ask the register a question and hear the answer aloud: “आज किसके घर जाना है?”, “किस पर ध्यान देना है?”, “सुनीता का पिछला बीपी?” |
| Reach the family | One-tap **WhatsApp reminder** in Hindi to the beneficiary's number |
| Fits today's system | **Printable monthly register** (paper format, A4, Save-as-PDF) generated from the voice records, so the ASHA can still submit paper while the system shifts to digital |
| Easy to evaluate | **One-tap demo login** ("Try as ASHA / ANM") and a 60-second guided tour |
| Fallback | No speech support or no internet? Use the text box plus 5 demo sentences, clearly labelled *demo / text fallback* |
| Privacy & security | Data stays on device (localStorage), no server, **no API keys**. PIN stored as salted SHA-256, 5 wrong tries = 30 s lock, auto-lock after 5 min, role-based access, masked phone numbers, audit log |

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

> Live voice needs Chrome/Edge over **https or localhost**, plus mic permission. Chrome's speech service needs internet. Everything else works offline (it's a PWA).

### Deploy a live link (GitHub Pages, ~2 minutes)
Repo → **Settings → Pages → Deploy from branch → `main` / root** → open `https://2311srajan.github.io/bolregister/`.

### Tests
```bash
node tests/parser.test.js   # 17 tests: Hindi, Hinglish, English, negation, newborn, uncertainty, rules
```

## Pitch deck
[docs/BolRegister_Pitch_Deck.pdf](docs/BolRegister_Pitch_Deck.pdf)

## Architecture
```
index.html            app shell (PWA)
css/styles.css        mobile-first UI: soft blue/white, 48px+ touch targets
js/parser.js          voice-note → structured record (+ uncertainty per field)
js/rules.js           configurable clinical alert rules (flag & refer only)
js/store.js           on-device store, demo seed data, PIN hashing
js/app.js             screens, speech recognition, read-back, reminders, dashboard
sw.js                 offline cache
tests/                parser + rules tests (plain Node)
```
Why a rule-based extractor instead of a cloud LLM? It runs offline in villages, costs nothing per record, needs no secret keys, keeps patient data on the phone, and its behaviour can be checked and audited, which matters for health data. The parser sits behind one function (`BolParser.parse`), so an LLM or Bhashini/IndicWhisper backend can be swapped in later.

## Safety
- AI never diagnoses or prescribes. Alerts say *"get it reviewed by the ANM / refer to PHC"* and every alert carries a disclaimer.
- Uncertain extractions (new name, fuzzy match, BP without the word "BP", unit conversions, suggested dates) **block saving** until a person confirms them.
- All demo patients are fictional.

## Roadmap
Bhashini / IndicWhisper for 10+ Indian languages offline · encrypted sync to ANMOL / RCH portal · SMS reminders to beneficiaries · supervisor web console · pilot with 50–100 ASHAs.

## License
MIT
