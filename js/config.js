/* BolRegister public config — no secrets here.
 * aiProxyUrl: URL of the BolRegister AI proxy (proxy/worker.js deployed on Cloudflare).
 * The Gemini key lives on the proxy as a server secret, never in this repo. Leave empty to disable. */
self.BOLREGISTER_CONFIG = {
  aiProxyUrl: 'https://bolregister-ai.09srajanmishra.workers.dev/'
};
