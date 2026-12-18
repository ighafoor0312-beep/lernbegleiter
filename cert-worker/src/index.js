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
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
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
      if (req.method === "GET" && (p === "" || p === "/")) return json({ ok: true, service: "Lernbegleiter certificates" }, 200, h);
      return json({ error: "Not found" }, 404, h);
    } catch (e) {
      return json({ error: "Server error" }, 500, h);
    }
  },
};
