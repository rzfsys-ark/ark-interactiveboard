/**
 * ARK Interactive Board — backend server (zero dependencies, Node.js >= 18)
 *
 * Serves the static website AND provides an API:
 *   GET  /api/health                  -> { ok: true }
 *   GET  /api/products                -> catalogue products (public)
 *   GET  /api/settings                -> business/site settings (public, secrets stripped)
 *   POST /api/enquiries               -> save a lead from the enquiry form (public)
 *   POST /api/login { password }      -> owner token  (env OWNER_PASSWORD, default: ark1234)
 *   POST /api/logout                  -> invalidate token (auth)
 *   GET  /api/enquiries               -> list leads (auth)
 *   POST /api/products                -> add product (auth)
 *   PUT  /api/products/:id            -> edit product (auth)
 *   DELETE /api/products/:id          -> delete product (auth)
 *   PUT  /api/settings                -> update site info (auth)
 *   POST /api/reset                   -> restore defaults (auth)
 *
 * Data persists in backend/data.json (auto-created from js/data-v4.js defaults).
 * Run:  PORT=4747 OWNER_PASSWORD=your-strong-password node backend/server.js
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const DATA_FILE = path.join(__dirname, "data.json");
const PORT = process.env.PORT || 4747;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || "ark1234";
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/* ---------- seed defaults from the front-end data file ---------- */
function loadSeedDefaults() {
  try {
    const code = fs.readFileSync(path.join(ROOT, "js", "data-v4.js"), "utf8");
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    if (sandbox.window.ARK_DEFAULTS) return sandbox.window.ARK_DEFAULTS;
  } catch (e) {
    console.error("[backend] could not read seed defaults:", e.message);
  }
  return { settings: {}, products: [] };
}
const SEED = loadSeedDefaults();
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ---------- persistent store ---------- */
let db;
function saveDb() {
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
function loadDb() {
  try {
    db = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    if (db && Array.isArray(db.products) && db.settings) return;
  } catch (e) { /* create fresh below */ }
  db = { settings: clone(SEED.settings || {}), products: clone(SEED.products || []), enquiries: [] };
  saveDb();
  console.log("[backend] created fresh data.json from defaults");
}
loadDb();

/* ---------- auth tokens ---------- */
const tokens = new Map(); // token -> expiry timestamp
const loginAttempts = new Map(); // ip -> { count, first }
function issueToken() {
  const token = crypto.randomBytes(32).toString("hex");
  tokens.set(token, Date.now() + TOKEN_TTL_MS);
  return token;
}
function validToken(req) {
  const h = String(req.headers.authorization || "");
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  const exp = tokens.get(token);
  if (!exp) return false;
  if (Date.now() > exp) { tokens.delete(token); return false; }
  return true;
}
function passwordOk(candidate) {
  const a = Buffer.from(String(candidate || ""));
  const b = Buffer.from(OWNER_PASSWORD);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
function loginRateLimited(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip) || { count: 0, first: now };
  if (now - rec.first > 10 * 60 * 1000) { loginAttempts.set(ip, { count: 0, first: now }); return false; }
  return rec.count >= 10;
}
function recordLoginFail(ip) {
  const rec = loginAttempts.get(ip) || { count: 0, first: Date.now() };
  rec.count++;
  loginAttempts.set(ip, rec);
}

/* ---------- helpers ---------- */
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 4 * 1024 * 1024) { reject(new Error("body too large")); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch (e) { reject(new Error("invalid json")); }
    });
    req.on("error", reject);
  });
}
function publicSettings(settings) {
  const copy = clone(settings || {});
  delete copy.ownerPasswordHash; // never leak the client-side login hash
  return copy;
}
function sanitizeProduct(input, existing) {
  const p = existing ? clone(existing) : {};
  const str = (v, fallback) => (typeof v === "string" ? v : fallback);
  if (input.name !== undefined) p.name = String(input.name || "").trim();
  if (input.size !== undefined) p.size = Number(input.size) || 0;
  if (input.category !== undefined) p.category = String(input.category || "").trim();
  if (input.badge !== undefined) p.badge = str(input.badge, "");
  if (input.image !== undefined) p.image = str(input.image, "");
  if (input.resolution !== undefined) p.resolution = str(input.resolution, "");
  if (input.touchPoints !== undefined) p.touchPoints = str(input.touchPoints, "");
  if (input.os !== undefined) p.os = str(input.os, "");
  if (input.brightness !== undefined) p.brightness = str(input.brightness, "");
  if (input.connectivity !== undefined) p.connectivity = str(input.connectivity, "");
  if (input.warranty !== undefined) p.warranty = str(input.warranty, "");
  if (input.description !== undefined) p.description = str(input.description, "");
  if (input.theme !== undefined) p.theme = str(input.theme, "cyan");
  if (input.features !== undefined) {
    p.features = Array.isArray(input.features) ? input.features.map((f) => String(f)) : [];
  }
  p.price = 0; // prices are not shown on the website
  return p;
}

/* ---------- API ---------- */
async function handleApi(req, res, pathname) {
  const method = req.method;
  const ip = req.socket.remoteAddress || "unknown";

  if (pathname === "/api/health" && method === "GET") {
    return sendJson(res, 200, { ok: true, service: "ark-interactiveboard-backend", products: db.products.length });
  }
  if (pathname === "/api/products" && method === "GET") {
    return sendJson(res, 200, { products: db.products });
  }
  if (pathname === "/api/settings" && method === "GET") {
    return sendJson(res, 200, { settings: publicSettings(db.settings) });
  }
  if (pathname === "/api/enquiries" && method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: "invalid body" }); }
    const message = String(body.message || "").trim().slice(0, 1500);
    if (!message) return sendJson(res, 400, { error: "message is required" });
    const lead = {
      id: crypto.randomBytes(8).toString("hex"),
      name: String(body.name || "").trim().slice(0, 120),
      quantity: Math.max(1, Number(body.quantity) || 1),
      product: String(body.product || "").trim().slice(0, 160),
      message,
      receivedAt: new Date().toISOString()
    };
    db.enquiries.push(lead);
    saveDb();
    return sendJson(res, 201, { ok: true, id: lead.id });
  }
  if (pathname === "/api/login" && method === "POST") {
    if (loginRateLimited(ip)) return sendJson(res, 429, { error: "too many attempts, try again later" });
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: "invalid body" }); }
    if (!passwordOk(body.password)) {
      recordLoginFail(ip);
      return sendJson(res, 401, { error: "incorrect password" });
    }
    loginAttempts.delete(ip);
    return sendJson(res, 200, { ok: true, token: issueToken() });
  }

  // everything below requires owner auth
  const productMatch = pathname.match(/^\/api\/products\/([^/]+)$/);
  const needsAuth =
    (pathname === "/api/logout" && method === "POST") ||
    (pathname === "/api/enquiries" && method === "GET") ||
    (pathname === "/api/products" && method === "POST") ||
    (pathname === "/api/reset" && method === "POST") ||
    (pathname === "/api/settings" && method === "PUT") ||
    (productMatch && (method === "PUT" || method === "DELETE"));
  if (!needsAuth) return sendJson(res, 404, { error: "not found" });
  if (!validToken(req)) return sendJson(res, 401, { error: "owner login required" });

  if (pathname === "/api/logout" && method === "POST") {
    const token = String(req.headers.authorization || "").slice(7);
    tokens.delete(token);
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === "/api/enquiries" && method === "GET") {
    return sendJson(res, 200, { enquiries: db.enquiries });
  }
  if (pathname === "/api/reset" && method === "POST") {
    db.settings = clone(SEED.settings || {});
    db.products = clone(SEED.products || []);
    saveDb();
    return sendJson(res, 200, { ok: true, products: db.products, settings: publicSettings(db.settings) });
  }
  if (pathname === "/api/settings" && method === "PUT") {
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: "invalid body" }); }
    const incoming = (body.settings || body || {});
    delete incoming.ownerPasswordHash;
    Object.keys(incoming).forEach((k) => { db.settings[k] = incoming[k]; });
    saveDb();
    return sendJson(res, 200, { ok: true, settings: publicSettings(db.settings) });
  }
  if (pathname === "/api/products" && method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: "invalid body" }); }
    const input = body.product || body;
    if (!String(input.name || "").trim()) return sendJson(res, 400, { error: "product name is required" });
    const product = sanitizeProduct(input);
    product.id = String(input.id || "").trim() || crypto.randomBytes(6).toString("hex");
    if (db.products.some((p) => p.id === product.id)) product.id = crypto.randomBytes(6).toString("hex");
    if (!product.category) product.category = "E3 Series";
    db.products.push(product);
    saveDb();
    return sendJson(res, 201, { ok: true, product, products: db.products });
  }
  if (productMatch && method === "PUT") {
    const id = decodeURIComponent(productMatch[1]);
    const idx = db.products.findIndex((p) => p.id === id);
    if (idx === -1) return sendJson(res, 404, { error: "product not found" });
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: "invalid body" }); }
    db.products[idx] = sanitizeProduct(body.product || body, db.products[idx]);
    saveDb();
    return sendJson(res, 200, { ok: true, product: db.products[idx], products: db.products });
  }
  if (productMatch && method === "DELETE") {
    const id = decodeURIComponent(productMatch[1]);
    const before = db.products.length;
    db.products = db.products.filter((p) => p.id !== id);
    if (db.products.length === before) return sendJson(res, 404, { error: "product not found" });
    saveDb();
    return sendJson(res, 200, { ok: true, products: db.products });
  }
  return sendJson(res, 404, { error: "not found" });
}

/* ---------- static website ---------- */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};
function serveStatic(req, res, pathname) {
  let filePath = path.resolve(ROOT, "." + decodeURIComponent(pathname));
  if (!(filePath === ROOT || filePath.startsWith(ROOT + path.sep))) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    return res.end("Forbidden");
  }
  let stat = null;
  try { stat = fs.statSync(filePath); } catch (e) { /* not found */ }
  if (!stat || !stat.isFile()) {
    if (!path.extname(pathname)) {
      filePath = path.join(ROOT, "index.html"); // SPA fallback for clean URLs
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("Not Found");
    }
  }
  const ext = path.extname(filePath).toLowerCase();
  const cache = ext === ".html" ? "no-cache" : "public, max-age=3600";
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": cache });
  fs.createReadStream(filePath).pipe(res);
}

/* ---------- server ---------- */
const server = http.createServer((req, res) => {
  let pathname = "/";
  try { pathname = new URL(req.url, "http://localhost").pathname; } catch (e) { /* keep / */ }
  if (pathname.startsWith("/api/")) {
    handleApi(req, res, pathname).catch((err) => {
      console.error("[backend] api error:", err.message);
      if (!res.headersSent) sendJson(res, 500, { error: "server error" });
    });
  } else {
    serveStatic(req, res, pathname);
  }
});
server.listen(PORT, "0.0.0.0", () => {
  console.log("[backend] ARK Interactive Board running at http://0.0.0.0:" + PORT);
  console.log("[backend] owner password " + (process.env.OWNER_PASSWORD ? "(from env)" : "(default — set OWNER_PASSWORD!)"));
});
