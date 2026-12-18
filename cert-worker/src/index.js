// Lernbegleiter certificate registry.
// POST /issue        -> stores a certificate, returns its server-issued ID
// GET  /c/:id        -> public record (or 404), used by verify.html
// POST /revoke/:id   -> marks a certificate revoked (needs Authorization: Bearer <ADMIN_TOKEN>)
// The server proves a certificate was issued by Lernbegleiter and has not been changed.
// It cannot prove the learning itself: progress is still recorded on the learner's device.

const BOOKS = { "stw-a1": "A1", "stw-a2": "A2", "nw-b1": "B1" };
const LEVELS = ["Completed", "Achievement", "Excellence"];
const ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

function cors(req, env) {
  const o = req.headers.get("Origin") || "";
  const ok = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).includes(o);
  return {
    "Access-Control-Allow-Origin": ok ? o : "null",
    "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Vary": "Origin",
  };
}
const json = (data, status, h) => new Response(JSON.stringify(data), { status, headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

function randomCode(n) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map(x => ALPH[x % ALPH.length]).join("");
}
function today() {
  const d = new Date(), p = x => String(x).padStart(2, "0");
  return { dotted: `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`, compact: `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` };
}
function publicRecord(r) {
  return { id: r.id, name: r.name, book: r.book, level: r.level, avg: r.avg, lessons: r.lessons, date: r.date, status: r.status, revokedAt: r.revokedAt || null };
}

async function issue(req, env, h) {
  // Simple abuse limit: 10 certificates per IP per day.
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const t = today();
  const rk = `rate:${ip}:${t.compact}`;
  const used = parseInt((await env.CERTS.get(rk)) || "0", 10);
  if (used >= 10) return json({ error: "Too many certificates today. Try again tomorrow." }, 429, h);

  let b;
  try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  const name = String(b.name || "").replace(/\s+/g, " ").trim();
  const book = String(b.book || "");
  const level = String(b.level || "");
  const avg = Math.round(Number(b.avg));
  const lessons = Math.round(Number(b.lessons));
  if (name.length < 2 || name.length > 60 || /[<>]/.test(name)) return json({ error: "Name must be 2–60 characters." }, 400, h);
  if (!BOOKS[book]) return json({ error: "Unknown book" }, 400, h);
  if (!LEVELS.includes(level)) return json({ error: "Unknown level" }, 400, h);
  if (!(avg >= 0 && avg <= 100) || !(lessons >= 1 && lessons <= 30)) return json({ error: "Invalid numbers" }, 400, h);
  // The level must match the average the app reports (same rule as the app).
  const expect = avg >= 95 ? "Excellence" : avg >= 80 ? "Achievement" : "Completed";
  if (level !== expect) return json({ error: "Level does not match the average" }, 400, h);

  let id;
  for (let i = 0; i < 5; i++) {
    id = `LB-${BOOKS[book]}-${t.compact}-${randomCode(6)}`;
    if (!(await env.CERTS.get(`cert:${id}`))) break;
  }
  const rec = { id, name, book, level, avg, lessons, date: t.dotted, status: "valid", issuedAt: new Date().toISOString(), replaces: b.replaces ? String(b.replaces).slice(0, 40) : null };
  await env.CERTS.put(`cert:${id}`, JSON.stringify(rec));
  await env.CERTS.put(rk, String(used + 1), { expirationTtl: 60 * 60 * 26 });
  return json(publicRecord(rec), 201, h);
}

async function lookup(id, env, h) {
  if (!/^LB-[A-Z0-9]{2}-\d{8}-[A-Z0-9]{6}$/.test(id)) return json({ error: "Not found" }, 404, h);
  const raw = await env.CERTS.get(`cert:${id}`);
  if (!raw) return json({ error: "Not found" }, 404, h);
  return json(publicRecord(JSON.parse(raw)), 200, h);
}

async function revoke(req, id, env, h) {
  const auth = req.headers.get("Authorization") || "";
  if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: "Unauthorized" }, 401, h);
  const raw = await env.CERTS.get(`cert:${id}`);
  if (!raw) return json({ error: "Not found" }, 404, h);
  const rec = JSON.parse(raw);
  rec.status = "revoked"; rec.revokedAt = new Date().toISOString();
  await env.CERTS.put(`cert:${id}`, JSON.stringify(rec));
  return json(publicRecord(rec), 200, h);
}


// ---- Progress sync with a personal code (D1) ----
// POST /sync/new          -> { code, v:0 }   (max 5 new codes per IP per day)
// GET  /sync/<code>       -> { v, books, updated } or 404 (max 30 wrong codes per IP per day)
// PUT  /sync/<code>       body { base, books } -> { v } or 409 { v, books } if another device saved first
// The code itself is the key: whoever knows it can read and write that progress.
const CODE_RE = /^LB-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const MAX_BYTES = 1_500_000;

async function hit(env, key, limit) {
  const now = Date.now(), exp = now + 24 * 3600 * 1000;
  const row = await env.DB.prepare("SELECT n, exp FROM hits WHERE k = ?").bind(key).first();
  if (row && row.exp > now) {
    if (row.n >= limit) return false;
    await env.DB.prepare("UPDATE hits SET n = n + 1 WHERE k = ?").bind(key).run();
  } else {
    await env.DB.prepare("INSERT INTO hits (k, n, exp) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = 1, exp = excluded.exp").bind(key, exp).run();
  }
  return true;
}

async function syncNew(req, env, h) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (!(await hit(env, `new:${ip}`, 5))) return json({ error: "Too many new codes today. Try again tomorrow." }, 429, h);
  for (let i = 0; i < 5; i++) {
    const code = `LB-${randomCode(4)}-${randomCode(4)}`;
    const now = Date.now();
    const r = await env.DB.prepare("INSERT OR IGNORE INTO sync (code, v, data, created, updated) VALUES (?, 0, '{}', ?, ?)").bind(code, now, now).run();
    if (r.meta.changes) return json({ code, v: 0 }, 201, h);
  }
  return json({ error: "Please try again" }, 500, h);
}

async function syncGet(req, code, env, h) {
  const row = await env.DB.prepare("SELECT v, data, updated FROM sync WHERE code = ?").bind(code).first();
  if (!row) {
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    if (!(await hit(env, `miss:${ip}`, 30))) return json({ error: "Too many wrong codes. Try again tomorrow." }, 429, h);
    return json({ error: "Code not found" }, 404, h);
  }
  return json({ v: row.v, books: JSON.parse(row.data), updated: row.updated }, 200, h);
}

async function syncPut(req, code, env, h) {
  const len = +(req.headers.get("Content-Length") || 0);
  if (len > MAX_BYTES) return json({ error: "Progress too large" }, 413, h);
  const text = await req.text();
  if (text.length > MAX_BYTES) return json({ error: "Progress too large" }, 413, h);
  let b; try { b = JSON.parse(text); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  if (!b || typeof b.books !== "object" || Array.isArray(b.books) || !Number.isInteger(b.base)) return json({ error: "Invalid body" }, 400, h);
  for (const k of Object.keys(b.books)) if (!/^[a-z0-9]{2,12}$/.test(k) || typeof b.books[k] !== "object") return json({ error: "Invalid book" }, 400, h);
  const now = Date.now();
  const r = await env.DB.prepare("UPDATE sync SET v = v + 1, data = ?, updated = ? WHERE code = ? AND v = ?").bind(JSON.stringify(b.books), now, code, b.base).run();
  if (r.meta.changes) return json({ v: b.base + 1, updated: now }, 200, h);
  const row = await env.DB.prepare("SELECT v, data, updated FROM sync WHERE code = ?").bind(code).first();
  if (!row) return json({ error: "Code not found" }, 404, h);
  return json({ v: row.v, books: JSON.parse(row.data), updated: row.updated }, 409, h);
}

export default {
  async fetch(req, env) {
    const h = cors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "");
    try {
      if (req.method === "POST" && p === "/issue") return await issue(req, env, h);
      let m = p.match(/^\/c\/([A-Za-z0-9-]+)$/);
      if (req.method === "GET" && m) return await lookup(m[1].toUpperCase(), env, h);
      m = p.match(/^\/revoke\/([A-Za-z0-9-]+)$/);
      if (req.method === "POST" && m) return await revoke(req, m[1].toUpperCase(), env, h);
      if (req.method === "POST" && p === "/sync/new") return await syncNew(req, env, h);
      m = p.match(/^\/sync\/([A-Za-z0-9-]+)$/);
      if (m) {
        const code = m[1].toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "Code not found" }, 404, h);
        if (req.method === "GET") return await syncGet(req, code, env, h);
        if (req.method === "PUT") return await syncPut(req, code, env, h);
      }
      if (req.method === "GET" && (p === "" || p === "/")) return json({ ok: true, service: "Lernbegleiter certificates" }, 200, h);
      return json({ error: "Not found" }, 404, h);
    } catch (e) {
      return json({ error: "Server error" }, 500, h);
    }
  },
};
