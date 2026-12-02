// Cloudflare Worker: a small, private gateway between the tracker and the Claude API.
// - Keeps your Anthropic API key secret (it is stored as a Worker secret, never in the website).
// - Only answers requests from your website's address (ALLOWED_ORIGINS).
// - Only answers people who are signed in to your Firebase project with an allowed email.
// - Only allows the Claude models you list (ALLOWED_MODELS) and caps the answer length.

const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let jwksCache = null, jwksAt = 0;

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const origins = list(env.ALLOWED_ORIGINS);
    const cors = {
      "Access-Control-Allow-Origin": origins.includes(origin) ? origin : (origins[0] || ""),
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/") return json({ ok: true, service: "team-tracker-claude" }, 200, cors);
    if (req.method !== "POST" || url.pathname !== "/v1/messages") return json({ error: { message: "Not found" } }, 404, cors);
    if (!origins.includes(origin)) return json({ error: { message: "This website isn't allowed to use this Worker (check ALLOWED_ORIGINS)." } }, 403, cors);
    if (!env.ANTHROPIC_API_KEY) return json({ error: { message: "ANTHROPIC_API_KEY secret is not set." } }, 500, cors);

    let claims;
    try {
      claims = await verifyFirebaseToken((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), env.FIREBASE_PROJECT_ID);
    } catch (e) {
      return json({ error: { message: "Sign-in check failed. Reload the page and sign in again." } }, 401, cors);
    }
    const email = String(claims.email || "").toLowerCase();
    const domains = list(env.ALLOWED_EMAIL_DOMAINS).map((d) => d.toLowerCase());
    const emails = list(env.ALLOWED_EMAILS).map((e) => e.toLowerCase());
    if (!claims.email_verified || !(emails.includes(email) || domains.includes(email.split("@")[1]))) {
      return json({ error: { message: "Your account isn't allowed to use the accounting agents." } }, 403, cors);
    }

    let body;
    try { body = await req.json(); } catch (e) { return json({ error: { message: "Bad request" } }, 400, cors); }
    const models = list(env.ALLOWED_MODELS);
    if (!models.includes(body.model)) return json({ error: { message: "Model not allowed: " + body.model } }, 400, cors);
    if (!Array.isArray(body.messages) || !body.messages.length) return json({ error: { message: "No messages" } }, 400, cors);

    const payload = {
      model: body.model,
      max_tokens: Math.max(1, Math.min(Number(body.max_tokens) || 4096, Number(env.MAX_OUTPUT_TOKENS) || 32000)),
      messages: body.messages,
      stream: body.stream === true,
    };
    if (typeof body.system === "string") payload.system = body.system;

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const headers = new Headers(cors);
    headers.set("Content-Type", r.headers.get("Content-Type") || "application/json");
    headers.set("Cache-Control", "no-store");
    return new Response(r.body, { status: r.status, headers });
  },
};

function list(s) { return String(s || "").split(",").map((x) => x.trim()).filter(Boolean); }
function json(obj, status, headers) { return new Response(JSON.stringify(obj), { status, headers: { ...headers, "Content-Type": "application/json" } }); }
function b64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function signingKeys() {
  if (jwksCache && Date.now() - jwksAt < 3600e3) return jwksCache;
  const r = await fetch(JWKS_URL);
  jwksCache = (await r.json()).keys || [];
  jwksAt = Date.now();
  return jwksCache;
}
// Verifies a Firebase Authentication ID token (RS256, signed by Google).
async function verifyFirebaseToken(token, projectId) {
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID not set");
  const [h, p, s] = String(token).split(".");
  if (!h || !p || !s) throw new Error("malformed");
  const dec = new TextDecoder();
  const header = JSON.parse(dec.decode(b64url(h)));
  const claims = JSON.parse(dec.decode(b64url(p)));
  if (header.alg !== "RS256") throw new Error("alg");
  let jwk = (await signingKeys()).find((k) => k.kid === header.kid);
  if (!jwk) { jwksCache = null; jwk = (await signingKeys()).find((k) => k.kid === header.kid); }
  if (!jwk) throw new Error("kid");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(h + "." + p));
  if (!ok) throw new Error("signature");
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId || claims.iss !== "https://securetoken.google.com/" + projectId) throw new Error("audience");
  if (!(claims.exp > now) || claims.iat > now + 300 || !claims.sub) throw new Error("expired");
  return claims;
}
