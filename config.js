// Fill this in during setup (README.md, steps 3–6).
// Everything here is safe to publish: these are public identifiers, not secrets.
// Your Anthropic API key never goes in this file. It lives only in the Cloudflare Worker.
window.TRACKER_CONFIG = {
  appName: "Team Tracker",

  // Firebase console → Project settings → Your apps → Web app → "SDK setup and configuration" (Config)
  firebase: {
    apiKey: "AIzaSyC8YcUEkn-mw2jFK6_vTnQqFvDBtiZwN1Q",
    authDomain: "team-tracker-da675.firebaseapp.com",
    projectId: "team-tracker-da675",
    storageBucket: "team-tracker-da675.firebasestorage.app",
    messagingSenderId: "632953374678",
    appId: "1:632953374678:web:067107ff4c352d231ac677"
  },

  // Google Cloud console → APIs & Services → Credentials → OAuth 2.0 Client IDs → "Web client" → Client ID
  googleClientId: "632953374678-7aaoqgoid246nockvrp3cpc5luq168fv.apps.googleusercontent.com",

  // Who can sign in. Use your company domain, and/or list individual addresses.
  // Keep this in step with firestore.rules and the Worker's ALLOWED_EMAIL_DOMAINS / ALLOWED_EMAILS.
  allowedDomains: ["plansas.co"],
  allowedEmails: ["hello@plansas.co"],

  // Your Cloudflare Worker address from step 6, e.g. "https://team-tracker-claude.yourname.workers.dev"
  claudeProxyUrl: "",

  // Claude models used by the accounting agents. Must also be listed in the Worker's ALLOWED_MODELS.
  models: {
    quick: "claude-haiku-5-5",
    default: "claude-sonnet-5-5",
    complex: "claude-opus-5-5"
  },
  maxOutputTokens: 32000
};
