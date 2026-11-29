# BolRegister AI proxy (Cloudflare Worker)

Lets every visitor (including evaluators) get the **AI cross-check without any API key**.
The Gemini key is stored on Cloudflare as an encrypted **secret**. It is never in the app or this repo.

What it does: accepts a short, already-anonymised visit note (patient name and phone numbers are removed in the browser), sends it to Gemini with BolRegister's fixed extraction prompt, and returns JSON. It cannot be used as a general chatbot.

Protections: allowed origins only (`2311srajan.github.io`, localhost), 800-character cap, about 20 requests per minute per IP.

## Deploy (about 10 minutes, free)
1. Sign up at https://dash.cloudflare.com (free plan).
2. **Workers & Pages → Create → Create Worker**. Name it `bolregister-ai`, then **Deploy**.
3. **Edit code**: delete everything, paste `proxy/worker.js`, then **Deploy**.
4. **Settings → Variables and Secrets → Add**. Type **Secret**, name `GEMINI_API_KEY`, value = your Gemini key. Save and deploy.
5. Open the worker URL (`https://bolregister-ai.<you>.workers.dev`). It should say *"BolRegister AI proxy is running. Key configured: yes"*.
6. Put that URL in `js/config.js` → `aiProxyUrl`, then commit.

Optional: add a plain variable `MODEL` (default `gemini-2.5-flash`).
