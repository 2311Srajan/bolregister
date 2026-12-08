"""Scripted voice turn in headless Chrome, with a mocked speech service (300 ms to final transcript,\n50 ms to first TTS audio). Prints the latency log. Needs: pip install playwright && playwright install chromium\nRun: python tests/voice_latency_browser.py [runs]"""
import json, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8765", "-d", str(Path(__file__).resolve().parent.parent)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
# Mock speech: recognition "hears" a note, speech ends, final result arrives 300 ms later. TTS starts 50 ms after speak().
MOCK = """
class FakeSR { constructor(){ this.lang='hi-IN'; }
  start(){ setTimeout(()=>{ this.onstart&&this.onstart(); this.onspeechstart&&this.onspeechstart();
    setTimeout(()=>{ this.onspeechend&&this.onspeechend();
      setTimeout(()=>{ const r=[{transcript:this.interimResults?'Sunita 7 months pregnant BP 130/90 gave iron tablets next visit in two weeks':'haan save karo'}]; r.isFinal=true;
        this.onresult&&this.onresult({resultIndex:0, results:[r]}); this.onend&&this.onend(); }, 300); }, 200); }, 50); }
  stop(){} abort(){} }
window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
const realSpeak = speechSynthesis.speak.bind(speechSynthesis);
speechSynthesis.speak = (u) => setTimeout(()=>{ u.onstart && u.onstart(); setTimeout(()=>u.onend&&u.onend(), 100); }, 50);
"""
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.add_init_script(MOCK)
    pg.goto("http://localhost:8765/"); pg.wait_for_timeout(800)
    pg.click('[data-act="quickLogin"]'); pg.wait_for_timeout(800)
    pg.goto("http://localhost:8765/#/record"); pg.wait_for_timeout(600)
    pg.click('#micBtn'); pg.wait_for_timeout(5000)
    assert pg.evaluate("location.hash") == "#/review", "voice turn did not reach the review screen"
    summary = pg.evaluate("BolLatency.summary()")
    print(json.dumps(summary, indent=1))
    b.close()
srv.terminate()
assert not errors, errors
