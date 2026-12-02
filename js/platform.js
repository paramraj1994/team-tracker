// platform.js
// Gives the app the services it needs outside Claude:
//   db        -> Cloud Firestore (shared data, live updates)
//   user      -> Firebase Authentication (Google sign-in)
//   room      -> who's online now (presence docs in Firestore)
//   mcp       -> Google Drive REST API ("Google Drive" tools the app calls)
//   assets    -> attachments uploaded to the uploader's Google Drive
//   gmail     -> send email through the Gmail API
//   sample    -> Claude, through your Cloudflare Worker (keeps the API key secret)
//   downloads -> browser downloads
// The app asks for each one with window.claude.use(name), the same way it did inside Claude.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const CFG = window.TRACKER_CONFIG || {};
const gate = document.getElementById("gate");
const gateMsg = document.getElementById("gateMsg");
const gateBtn = document.getElementById("gateBtn");

function showGate(msg, canSignIn) {
  gate.hidden = false;
  gateMsg.textContent = msg;
  gateBtn.hidden = !canSignIn;
}

let resolveReady;
const ready = new Promise((r) => (resolveReady = r));
const caps = {};
window.claude = { use: (name) => ready.then(() => (caps[name] ? caps[name]() : null)) };

const fb = CFG.firebase || {};
if (!fb.apiKey || !fb.projectId) {
  showGate("Setup isn’t finished: fill in config.js with your Firebase settings (see README.md, step 3).", false);
  throw new Error("config.js is missing Firebase settings");
}

const app = initializeApp(fb);
const auth = getAuth(app);
const fs = initializeFirestore(app, { ignoreUndefinedProperties: true });
let me = null;

function allowed(email) {
  email = String(email || "").toLowerCase();
  const domains = (CFG.allowedDomains || []).map((d) => String(d).toLowerCase());
  const emails = (CFG.allowedEmails || []).map((e) => String(e).toLowerCase());
  if (!domains.length && !emails.length) return true;
  return emails.includes(email) || domains.includes(email.split("@")[1]);
}

gateBtn.addEventListener("click", () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  gateBtn.disabled = true;
  signInWithPopup(auth, provider)
    .catch((e) => showGate("Sign-in didn’t finish (" + (e.code || "error") + "). Try again.", true))
    .finally(() => (gateBtn.disabled = false));
});

let started = false;
onAuthStateChanged(auth, async (u) => {
  if (!u) {
    if (started) { location.reload(); return; }
    showGate("Sign in with your work Google account to continue.", true);
    return;
  }
  if (!u.emailVerified || !allowed(u.email)) {
    showGate("The account " + u.email + " doesn’t have access to this tracker. Sign in with your work account.", true);
    await signOut(auth);
    return;
  }
  me = { uid: u.uid, name: u.displayName || u.email, email: u.email, photo: u.photoURL || "" };
  gate.hidden = true;
  setDoc(doc(fs, "users", u.uid), { name: me.name, email: me.email, photo: me.photo, lastSeen: Date.now() }, { merge: true }).catch(() => {});
  if (!started) {
    started = true;
    setupCaps();
    addUserChip();
    resolveReady();
  }
});

/* ---------------- Firestore as "db" ---------------- */
function mapErr(e) {
  const c = (e && e.code) || "";
  const message = String((e && e.message) || c);
  if (c === "permission-denied" || c === "not-found" || c === "invalid-argument" || c === "failed-precondition") return { code: "invalid_argument", message };
  if (c === "resource-exhausted") return { code: "quota_exceeded", message };
  return { code: "unavailable", message };
}
function isPlain(v) { return v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype; }
// Firestore replaces a map on update; the app expects nested objects to merge, so flatten to field paths.
function flatten(obj, prefix, out) {
  for (const k of Object.keys(obj)) {
    const v = obj[k], p = prefix ? prefix + "." + k : k;
    if (isPlain(v) && Object.keys(v).length) flatten(v, p, out);
    else out[p] = v;
  }
  return out;
}
function wrapDocSnap(s) { return { id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata }; }
function wrapQuery(qs) {
  return {
    docs: qs.docs.map((d) => ({ id: d.id, exists: true, data: () => d.data(), metadata: d.metadata })),
    size: qs.size, empty: qs.empty,
    metadata: { fromCache: qs.metadata.fromCache, hasPendingWrites: qs.metadata.hasPendingWrites },
    docChanges: () => qs.docChanges(),
  };
}
function docRef(path) {
  const r = doc(fs, path);
  return {
    id: r.id, path,
    get: () => getDoc(r).then(wrapDocSnap).catch((e) => { throw mapErr(e); }),
    set: (d) => setDoc(r, d).catch((e) => { throw mapErr(e); }),
    update: (d) => updateDoc(r, flatten(d, "", {})).catch((e) => { throw mapErr(e); }),
    delete: () => deleteDoc(r).catch((e) => { throw mapErr(e); }),
    onSnapshot: (next, err) => onSnapshot(r, (s) => next(wrapDocSnap(s)), (e) => err && err(mapErr(e))),
    collection: (p) => colRef(path + "/" + p),
  };
}
function colRef(path) {
  const c = collection(fs, path);
  return {
    path,
    doc: (id) => docRef(id ? path + "/" + id : doc(c).path),
    add: (d) => { const r = doc(c); return setDoc(r, d).then(() => docRef(r.path)).catch((e) => { throw mapErr(e); }); },
    get: () => getDocs(c).then(wrapQuery).catch((e) => { throw mapErr(e); }),
    onSnapshot: (next, err) => onSnapshot(c, (qs) => next(wrapQuery(qs)), (e) => err && err(mapErr(e))),
  };
}
const dbApi = { doc: docRef, collection: colRef };

/* ---------------- Users ---------------- */
const PALETTE = ["#0f6e66", "#3b78d8", "#b4541a", "#7a4fd1", "#c2185b", "#2f9a4e", "#a07800", "#00838f"];
function colorFor(id) { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }
function initialsAvatar(name, color) {
  const ch = (String(name || "?").trim().charAt(0) || "?").toUpperCase().replace(/[<>&"']/g, "?");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="' + color + '"/><text x="32" y="41" font-family="sans-serif" font-size="28" font-weight="700" fill="#fff" text-anchor="middle">' + ch + "</text></svg>";
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
const profCache = {};
const userApi = {
  id: async () => me.uid,
  me: async () => ({ id: me.uid, name: me.name, avatarUrl: me.photo || initialsAvatar(me.name, colorFor(me.uid)), color: colorFor(me.uid), email: me.email, isOwner: true, canEdit: true }),
  isOwner: async () => true,
  canEdit: async () => true,
  can: async () => null,
  name: async () => me.name,
  email: async () => me.email,
  avatarUrl: async () => me.photo || null,
  search: async () => [],
  profiles: async (ids) => {
    ids = [...new Set([].concat(ids || []))];
    const out = {};
    await Promise.all(ids.map(async (id) => {
      if (!profCache[id]) {
        try { const s = await getDoc(doc(fs, "users", id)); profCache[id] = s.exists() ? s.data() : {}; } catch (e) { profCache[id] = {}; }
      }
      const p = profCache[id];
      out[id] = { id, name: p.name || "", avatarUrl: p.photo || initialsAvatar(p.name || "?", colorFor(id)), color: colorFor(id), email: p.email || null, isMe: id === me.uid, guest: false, roles: null };
    }));
    return out;
  },
};

/* ---------------- Presence ("room") ---------------- */
const TAB = Math.random().toString(36).slice(2, 10);
let presState = {}, peerHandlers = [], peersArr = [], presUnsub = null, lastQs = null;
const presId = () => me.uid + "_" + TAB;
function writePresence() { return setDoc(doc(fs, "presence", presId()), { by: me.uid, state: presState, at: Date.now() }).catch(() => {}); }
function rebuildPeers(qs) {
  if (qs) lastQs = qs;
  if (!lastQs) return;
  const now = Date.now();
  const live = [];
  lastQs.docs.forEach((d) => {
    const p = d.data() || {};
    if (now - (p.at || 0) < 75000) live.push({ peer: d.id, by: p.by || null, isMe: p.by === me.uid, sameTab: d.id === presId(), kind: "viewer", guest: false, presence: p.state || {}, updatedAt: p.at || 0 });
    else if (now - (p.at || 0) > 6 * 3600e3) deleteDoc(d.ref).catch(() => {});
  });
  peersArr = live;
  const ch = { peers: peersArr, joined: [], left: [], updated: [] };
  peerHandlers.forEach((h) => { try { h(ch); } catch (e) { console.error(e); } });
}
function startPresence() {
  if (presUnsub) return;
  writePresence();
  setInterval(writePresence, 30000);
  setInterval(() => rebuildPeers(null), 30000);
  presUnsub = onSnapshot(collection(fs, "presence"), (qs) => rebuildPeers(qs), () => {});
  addEventListener("pagehide", () => { deleteDoc(doc(fs, "presence", presId())).catch(() => {}); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") writePresence(); });
}
const roomApi = {
  presence: async (patch) => {
    for (const k in patch) { if (patch[k] === null) delete presState[k]; else presState[k] = patch[k]; }
    await writePresence();
  },
  onPeers: (h) => { peerHandlers.push(h); startPresence(); setTimeout(() => rebuildPeers(null), 0); return () => { peerHandlers = peerHandlers.filter((x) => x !== h); }; },
  peers: () => peersArr,
  connected: () => true,
  onConnection: (h) => { setTimeout(() => h(true), 0); return () => {}; },
  emit: async () => {},
  on: () => () => {},
};

/* ---------------- Google access token (Drive + Gmail) ---------------- */
const SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/gmail.send",
].join(" ");
let gTok = null, gExp = 0, tokenClient = null, pendingTok = null, tokenCb = null;
const haveToken = () => !!gTok && Date.now() < gExp - 60000;
function loadGis() {
  return new Promise((res, rej) => {
    if (window.google && google.accounts && google.accounts.oauth2) return res();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error("Couldn’t load Google sign-in"));
    document.head.appendChild(s);
  });
}
function initTokenClient() {
  if (!CFG.googleClientId) return;
  loadGis().then(() => {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CFG.googleClientId,
      scope: SCOPES,
      hint: me.email,
      callback: (r) => {
        const cb = tokenCb; tokenCb = null;
        if (r.error) { cb && cb.rej({ code: "approval_required", message: r.error_description || r.error }); return; }
        gTok = r.access_token; gExp = Date.now() + (+r.expires_in || 3600) * 1000;
        try { localStorage.setItem("tt-gconsent", "1"); } catch (e) {}
        updateChip();
        window.dispatchEvent(new Event("tt-google-connected"));
        cb && cb.res(gTok);
      },
      error_callback: (e) => { const cb = tokenCb; tokenCb = null; cb && cb.rej({ code: "approval_required", message: (e && e.type) || "popup_closed" }); },
    });
  }).catch(() => {});
}
function getToken() {
  if (haveToken()) return Promise.resolve(gTok);
  if (!tokenClient) return Promise.reject({ code: "server_not_connected", message: "Google sign-in isn’t ready yet." });
  const active = navigator.userActivation ? navigator.userActivation.isActive : true;
  if (!active) return Promise.reject({ code: "approval_required", message: "Click Connect Google first." });
  if (pendingTok) return pendingTok;
  let consented = false; try { consented = localStorage.getItem("tt-gconsent") === "1"; } catch (e) {}
  pendingTok = new Promise((res, rej) => { tokenCb = { res, rej }; tokenClient.requestAccessToken({ prompt: consented ? "" : "consent" }); })
    .finally(() => { pendingTok = null; });
  return pendingTok;
}
async function gfetch(url, opts = {}) {
  const tok = await getToken();
  let r;
  try { r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: "Bearer " + tok } }); }
  catch (e) { throw { code: "server_unavailable", retryable: true, message: String(e) }; }
  if (r.ok) return r;
  let msg = "";
  try { const j = await r.json(); msg = (j.error && (j.error.message || j.error)) || ""; } catch (e) {}
  msg = String(msg);
  if (r.status === 401) { gTok = null; updateChip(); throw { code: "needs_reauth", message: msg }; }
  if (r.status === 403 && /insufficient|scope|permission/i.test(msg) && !/file|access to/i.test(msg)) throw { code: "approval_required", message: msg };
  if (r.status === 429 || r.status >= 500) throw { code: "server_unavailable", retryable: true, message: msg };
  throw { code: "tool_error", message: msg || "HTTP " + r.status };
}
function bytesToB64(u) { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function b64ToBlob(b64, type) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); }

/* ---------------- Google Drive as the "Google Drive" connector ---------------- */
const DAPI = "https://www.googleapis.com/drive/v3";
const FIELDS = "id,name,mimeType,modifiedTime,createdTime,webViewLink,size";
const mapFile = (f) => ({ id: f.id, title: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime, createdTime: f.createdTime, viewUrl: f.webViewLink, fileSize: f.size });
// The app writes Drive queries in the connector's dialect; translate to Drive API v3.
const translateQ = (q) => String(q || "")
  .replace(/(^|[\s(])title(\s+(?:contains|=|!=))/g, "$1name$2")
  .replace(/'\s+in\s+ancestors/g, "' in parents");
async function exportText(id, mime) { return (await gfetch(DAPI + "/files/" + encodeURIComponent(id) + "/export?mimeType=" + encodeURIComponent(mime))).text(); }
async function uploadBlob(blob, meta) {
  const type = meta.mimeType || blob.type || "application/octet-stream";
  if (blob.size <= 5 * 1024 * 1024) {
    const boundary = "tt" + Math.random().toString(36).slice(2);
    const body = new Blob([
      "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n--" + boundary + "\r\nContent-Type: " + type + "\r\n\r\n",
      blob, "\r\n--" + boundary + "--",
    ]);
    const r = await gfetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=" + encodeURIComponent(FIELDS), {
      method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + boundary }, body,
    });
    return mapFile(await r.json());
  }
  const init = await gfetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=" + encodeURIComponent(FIELDS), {
    method: "POST", headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": type }, body: JSON.stringify(meta),
  });
  const loc = init.headers.get("Location");
  if (!loc) throw { code: "tool_error", message: "Upload couldn’t start" };
  const r = await fetch(loc, { method: "PUT", headers: { "Content-Type": type }, body: blob });
  if (!r.ok) throw { code: "tool_error", message: "Upload failed (HTTP " + r.status + ")" };
  return mapFile(await r.json());
}
const drive = {
  async search_files(a) {
    const p = new URLSearchParams({ q: translateQ(a.query), pageSize: String(Math.min(a.pageSize || 25, 100)), fields: "files(" + FIELDS + ")", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
    if (a.orderBy) p.set("orderBy", a.orderBy);
    const j = await (await gfetch(DAPI + "/files?" + p)).json();
    return { files: (j.files || []).map(mapFile) };
  },
  async get_file_metadata(a) {
    return mapFile(await (await gfetch(DAPI + "/files/" + encodeURIComponent(a.fileId) + "?supportsAllDrives=true&fields=" + FIELDS)).json());
  },
  async read_file_content(a) {
    const m = await drive.get_file_metadata(a), t = m.mimeType || "";
    let text;
    if (t === "application/vnd.google-apps.document" || t === "application/vnd.google-apps.presentation") text = await exportText(m.id, "text/plain");
    else if (t === "application/vnd.google-apps.spreadsheet") text = await exportText(m.id, "text/csv");
    else if (/^text\//.test(t) || t === "application/json") text = await (await gfetch(DAPI + "/files/" + m.id + "?alt=media&supportsAllDrives=true")).text();
    else {
      // PDF, Word, Excel, images: let Drive convert a temporary copy, read it, then delete the copy.
      const target = /sheet|excel|csv/.test(t) ? "application/vnd.google-apps.spreadsheet" : "application/vnd.google-apps.document";
      const c = await (await gfetch(DAPI + "/files/" + m.id + "/copy?supportsAllDrives=true&fields=id", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Team Tracker temporary copy - " + m.title, mimeType: target }),
      })).json();
      try { text = await exportText(c.id, target.endsWith("spreadsheet") ? "text/csv" : "text/plain"); }
      finally { gfetch(DAPI + "/files/" + c.id + "?supportsAllDrives=true", { method: "DELETE" }).catch(() => {}); }
    }
    return { fileContent: text, title: m.title, viewUrl: m.viewUrl };
  },
  async download_file_content(a) {
    const m = await drive.get_file_metadata(a);
    const r = /^application\/vnd\.google-apps\./.test(m.mimeType)
      ? await gfetch(DAPI + "/files/" + m.id + "/export?mimeType=" + encodeURIComponent(a.exportMimeType || "text/plain"))
      : await gfetch(DAPI + "/files/" + m.id + "?alt=media&supportsAllDrives=true");
    return { content: bytesToB64(new Uint8Array(await r.arrayBuffer())), mimeType: m.mimeType, title: m.title };
  },
  async create_file(a) {
    let blob;
    const f = a.base64Content && a.base64Content.$file;
    if (f) blob = f.data instanceof Blob ? f.data : new Blob([f.data], { type: f.type });
    else if (typeof a.base64Content === "string") blob = b64ToBlob(a.base64Content, a.contentMimeType || "application/octet-stream");
    else blob = new Blob([a.textContent || ""], { type: a.contentMimeType || "text/plain" });
    const meta = { name: a.title || "Untitled", mimeType: a.contentMimeType || blob.type };
    if (a.parentId) meta.parents = [a.parentId];
    return uploadBlob(blob, meta);
  },
};
const mcpApi = {
  callTool: (server, tool, input) => {
    if (server !== "Google Drive" || !drive[tool]) return Promise.reject({ code: "not_in_manifest", message: tool });
    return drive[tool](input || {}).then((p) => ({ payload: p, content: [] }));
  },
  listTools: async () => ({ servers: [{ server: "Google Drive", authStatus: haveToken() ? "connected" : "unknown", tools: Object.keys(drive).map((n) => ({ name: n, description: "" })) }], fileArgs: true }),
  hasToken: haveToken,
  connect: () => getToken(),
};

/* ---------------- Attachments in Google Drive ---------------- */
let attFolder = null;
async function attachmentsFolder() {
  if (attFolder) return attFolder;
  const name = (CFG.appName || "Team Tracker") + " attachments";
  const s = await drive.search_files({ query: "name = '" + name.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false", pageSize: 1 });
  if (s.files.length) return (attFolder = s.files[0].id);
  const r = await gfetch(DAPI + "/files?fields=id&supportsAllDrives=true", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" }) });
  return (attFolder = (await r.json()).id);
}
const assetsApi = {
  upload: async (file) => {
    const folder = await attachmentsFolder();
    const f = await uploadBlob(file, { name: file.name || "file", mimeType: file.type || "application/octet-stream", parents: [folder] });
    const domain = (CFG.allowedDomains || [])[0];
    if (domain && !/^(gmail|googlemail)\.com$/i.test(domain)) {
      await gfetch(DAPI + "/files/" + f.id + "/permissions?supportsAllDrives=true&sendNotificationEmail=false", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "domain", role: "reader", domain, allowFileDiscovery: false }),
      }).catch(() => {});
    }
    return f;
  },
};

/* ---------------- Gmail ---------------- */
const gmailApi = {
  address: () => me.email,
  send: async ({ to = [], bcc = [], subject = "", body = "" }) => {
    const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
    const clean = (list) => list.map((x) => String(x).replace(/[\r\n,<>]/g, "").trim()).filter(Boolean);
    const lines = [];
    if (to.length) lines.push("To: " + clean(to).join(", "));
    if (bcc.length) lines.push("Bcc: " + clean(bcc).join(", "));
    lines.push("Subject: =?UTF-8?B?" + b64(subject) + "?=", "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(body).replace(/.{76}/g, "$&\r\n"));
    const raw = btoa(lines.join("\r\n")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const r = await gfetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ raw }) });
    return r.json();
  },
};

/* ---------------- Claude through your Worker ---------------- */
function normImg(t) { return /^image\/(png|jpeg|gif|webp)$/.test(t) ? t : "image/jpeg"; }
async function blobB64(b) { return bytesToB64(new Uint8Array(await b.arrayBuffer())); }
async function callClaude(input, opts = {}, asJson) {
  const models = CFG.models || {};
  const model = models[opts.modelTier || "default"] || models.default;
  const msgs = typeof input === "string" ? [{ role: "user", content: input }] : input.map((m) => ({ role: m.role, content: m.content }));
  const blocks = [];
  for (const im of [].concat(opts.images ? Array.from(opts.images.length != null ? opts.images : [opts.images]) : [])) blocks.push({ type: "image", source: { type: "base64", media_type: normImg(im.type), data: await blobB64(im) } });
  for (const d of [].concat(opts.documents || [])) blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: await blobB64(d) } });
  if (blocks.length) { const last = msgs[msgs.length - 1]; msgs[msgs.length - 1] = { role: "user", content: blocks.concat([{ type: "text", text: last.content }]) }; }
  const body = { model, max_tokens: asJson ? (CFG.maxOutputTokens || 32000) : 4000, stream: true, messages: msgs };
  if (asJson) body.system = "Reply with only the JSON value that is asked for: no prose before or after it and no code fences.";
  let r;
  try {
    r = await fetch(String(CFG.claudeProxyUrl).replace(/\/$/, "") + "/v1/messages", {
      method: "POST", signal: opts.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await auth.currentUser.getIdToken()) },
      body: JSON.stringify(body),
    });
  } catch (e) { throw e && e.name === "AbortError" ? { code: "cancelled" } : { code: "upstream_error", message: String(e) }; }
  if (!r.ok) {
    let j = {}; try { j = await r.json(); } catch (e) {}
    const m = String((j.error && (j.error.message || j.error)) || "HTTP " + r.status);
    const code = r.status === 429 ? "rate_limited" : (r.status === 401 || r.status === 403) ? "not_granted" : (r.status === 413 || /too long|too large|exceed/i.test(m)) ? "prompt_too_large" : "upstream_error";
    throw { code, message: m };
  }
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = "", text = "", stop = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        let ev; try { ev = JSON.parse(line.slice(5)); } catch (e) { continue; }
        if (ev.type === "content_block_delta" && ev.delta && ev.delta.type === "text_delta") {
          text += ev.delta.text;
          if (opts.onText && !asJson) { try { opts.onText({ text, delta: ev.delta.text }); } catch (e) { console.error(e); } }
        } else if (ev.type === "message_delta" && ev.delta) stop = ev.delta.stop_reason || stop;
        else if (ev.type === "error") throw { code: "upstream_error", message: (ev.error && ev.error.message) || "error", text };
      }
    }
  } catch (e) {
    if (e && e.name === "AbortError") throw { code: "cancelled", text };
    if (e && e.code) throw e;
    throw { code: "upstream_error", message: String(e), text };
  }
  if (stop === "refusal") throw { code: "refused" };
  if (!text.trim()) throw { code: "empty_completion" };
  return { text, truncated: stop === "max_tokens", modelTierApplied: opts.modelTier || "default" };
}
function parseJsonLoose(t) {
  try { return JSON.parse(t); } catch (e) {}
  const f = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
  if (f) { try { return JSON.parse(f[1]); } catch (e) {} }
  const a = t.search(/[[{]/), b = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {} }
  throw { code: "invalid_json", text: t };
}
const sampleFn = (input, opts) => callClaude(input, opts, false);
sampleFn.json = (input, opts) => callClaude(input, opts, true).then((r) => {
  if (r.truncated) throw { code: "invalid_json", text: r.text, message: "The answer was cut short." };
  return parseJsonLoose(r.text);
});
sampleFn.limits = async () => ({ maxPromptBytes: 4 * 1024 * 1024, images: { maxCount: 5, maxInputBytes: 5 * 1024 * 1024, mediaTypes: ["image/png", "image/jpeg", "image/webp", "image/gif"] }, documents: true });

/* ---------------- Downloads ---------------- */
const downloadsApi = {
  save: async ({ filename, data }) => {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
    const a = document.createElement("a"); a.href = url; a.download = filename || "download"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  },
};

function setupCaps() {
  const google = !!CFG.googleClientId;
  caps.db = () => dbApi;
  caps.user = () => userApi;
  caps.room = () => roomApi;
  caps.downloads = () => downloadsApi;
  caps.mcp = () => (google ? mcpApi : null);
  caps.assets = () => (google ? assetsApi : null);
  caps.gmail = () => (google ? gmailApi : null);
  caps.sample = () => (CFG.claudeProxyUrl ? sampleFn : null);
  initTokenClient();
}

/* ---------------- Signed-in chip in the header ---------------- */
let chip = null, connectBtn = null;
function updateChip() { if (connectBtn) { connectBtn.hidden = !CFG.googleClientId || haveToken(); } }
function addUserChip() {
  const host = document.querySelector(".top .actions");
  if (!host) return;
  chip = document.createElement("div"); chip.className = "userchip";
  const img = document.createElement("img"); img.alt = ""; img.src = me.photo || initialsAvatar(me.name, colorFor(me.uid)); img.referrerPolicy = "no-referrer";
  const nm = document.createElement("span"); nm.textContent = me.email;
  connectBtn = document.createElement("button"); connectBtn.type = "button"; connectBtn.textContent = "Connect Google";
  connectBtn.title = "Allow Google Drive and Gmail for this session";
  connectBtn.addEventListener("click", () => getToken().catch(() => {}));
  const out = document.createElement("button"); out.type = "button"; out.textContent = "Sign out";
  out.addEventListener("click", () => signOut(auth));
  chip.append(img, nm, connectBtn, out);
  host.parentNode.insertBefore(chip, host);
  updateChip();
}
