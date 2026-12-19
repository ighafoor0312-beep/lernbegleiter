import BOOKINFO from "./bookinfo.js";
import { examSubmit, adminExams } from "./exam.js";
// Lernbegleiter certificate registry.
// POST /issue        -> stores a certificate, returns its server-issued ID
// GET  /c/:id        -> public record (or 404), used by verify.html
// POST /revoke/:id   -> marks a certificate revoked (needs Authorization: Bearer <ADMIN_TOKEN>)
// POST /admin/issue  -> admin issues a certificate directly, without a progress check (needs ADMIN_TOKEN)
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
  if (r.kind === "exam") return { id: r.id, kind: "exam", exam: r.exam, name: r.name, points: r.points, praed: r.praed, parts: r.parts, date: r.date, status: r.status, revokedAt: r.revokedAt || null, issuedBy: "exam" };
  return { id: r.id, name: r.name, book: r.book, level: r.level, avg: r.avg, lessons: r.lessons, date: r.date, status: r.status, revokedAt: r.revokedAt || null, issuedBy: r.checked === "admin" ? "admin" : "progress" };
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
  const code = String(b.code || "").toUpperCase();
  if (name.length < 2 || name.length > 60 || /[<>]/.test(name)) return json({ error: "Name must be 2–60 characters." }, 400, h);
  const key = Object.keys(BOOKINFO).find(k => BOOKINFO[k].id === book);
  if (!key || !BOOKS[book]) return json({ error: "Unknown book" }, 400, h);
  if (!CODE_RE.test(code)) return json({ error: "A personal code is needed to claim a certificate." }, 400, h);
  const row = await env.DB.prepare("SELECT data FROM sync WHERE code = ?").bind(code).first();
  if (!row) return json({ error: "Personal code not found" }, 404, h);
  const info = BOOKINFO[key];
  const chk = checkProgress(info, JSON.parse(row.data)[key]);
  if (!chk.ok) return json({ error: "Not finished yet", missing: chk.missing }, 422, h);
  const level = chk.level, avg = chk.avg, lessons = info.lessons;
  let id;
  for (let i = 0; i < 5; i++) {
    id = `LB-${BOOKS[book]}-${t.compact}-${randomCode(6)}`;
    if (!(await env.CERTS.get(`cert:${id}`))) break;
  }
  const rec = { id, name, book, level, avg, lessons, date: t.dotted, status: "valid", issuedAt: new Date().toISOString(), checked: "server", codeHash: await sha(code), replaces: b.replaces ? String(b.replaces).slice(0, 40) : null };
  await env.CERTS.put(`cert:${id}`, JSON.stringify(rec));
  await env.CERTS.put(rk, String(used + 1), { expirationTtl: 60 * 60 * 26 });
  return json(publicRecord(rec), 201, h);
}

async function lookup(id, env, h) {
  if (!/^LB-[A-Z0-9]{2,3}-\d{8}-[A-Z0-9]{6}$/.test(id)) return json({ error: "Not found" }, 404, h);
  const raw = await env.CERTS.get(`cert:${id}`);
  if (!raw) return json({ error: "Not found" }, 404, h);
  return json(publicRecord(JSON.parse(raw)), 200, h);
}

// Admin-issued certificate: no personal code or progress check; the record says so ("checked: admin").
async function adminIssue(req, env, h) {
  const auth = req.headers.get("Authorization") || "";
  if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: "Unauthorized" }, 401, h);
  let b;
  try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  const name = String(b.name || "").replace(/\s+/g, " ").trim();
  const book = String(b.book || "");
  const level = String(b.level || "");
  if (name.length < 2 || name.length > 60 || /[<>]/.test(name)) return json({ error: "Name must be 2–60 characters." }, 400, h);
  const key = Object.keys(BOOKINFO).find(k => BOOKINFO[k].id === book);
  if (!key || !BOOKS[book]) return json({ error: "Unknown book" }, 400, h);
  if (!LEVELS.includes(level)) return json({ error: "Unknown level" }, 400, h);
  const avg = { Completed: 72, Achievement: 88, Excellence: 97 }[level];
  const t = today();
  let id;
  for (let i = 0; i < 5; i++) {
    id = `LB-${BOOKS[book]}-${t.compact}-${randomCode(6)}`;
    if (!(await env.CERTS.get(`cert:${id}`))) break;
  }
  const rec = { id, name, book, level, avg, lessons: BOOKINFO[key].lessons, date: t.dotted, status: "valid", issuedAt: new Date().toISOString(), checked: "admin", replaces: null };
  await env.CERTS.put(`cert:${id}`, JSON.stringify(rec));
  return json(publicRecord(rec), 201, h);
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

// Shape checks for saved progress, so malformed or edited data cannot break teacher reports or the certificate check.
const OBJ_FIELDS = ["st", "rc", "rd", "dg", "rub", "box", "due", "lapse", "star", "ex", "tags", "log", "min", "can", "draft", "lastEx", "lis", "rev", "wr", "gv"];
const SCORE_FIELDS = ["ex", "lis", "rd"], MAX_KEYS = 20000, MAX_LIST = 2000;
const isObj = o => o !== null && typeof o === "object" && !Array.isArray(o);
function badProgress(st) {
  if (!isObj(st)) return "book";
  for (const f of OBJ_FIELDS) if (f in st && st[f] != null) {
    if (!isObj(st[f])) return f;
    if (Object.keys(st[f]).length > MAX_KEYS) return f + " too large";
  }
  for (const f of SCORE_FIELDS) for (const v of Object.values(st[f] || {}))
    if (v != null && !(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100)) return f + " score";
  for (const f of ["box", "st", "min"]) for (const v of Object.values(st[f] || {}))
    if (v != null && !(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100000)) return f + " value";
  for (const f of ["mist", "exam"]) if (f in st && st[f] != null && (!Array.isArray(st[f]) || st[f].length > MAX_LIST)) return f;
  const num = (v, max) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
  for (const f of ["dg", "wr"]) for (const v of Object.values(st[f] || {})) if (v != null && !num(v, 100)) return f + " value";
  for (const v of Object.values(st.rc || {}))   // review dates per word
    if (!Array.isArray(v) || v.length > 400 || v.some(d => typeof d !== "string" || d.length > 30)) return "rc";
  for (const v of Object.values(st.log || {}))  // study log: one entry per day
    if (!(isObj(v) || typeof v === "number" || typeof v === "boolean") || (isObj(v) && Object.values(v).some(x => !num(x, 1e6)))) return "log";
  for (const v of Object.values(st.tags || {}))  // grammar tags: answers and correct answers
    if (!isObj(v) || !num(v.n, 1e7) || !num(v.ok, 1e7) || v.ok > v.n || (v.h != null && (!Array.isArray(v.h) || v.h.length > 200))) return "tags";
  if (st.goethe != null && (!Array.isArray(st.goethe) || st.goethe.length > 50 ||  // Goethe A1 mock exam attempts
      st.goethe.some(a => !isObj(a) || !num(a.p, 100) || ["h", "l", "w", "s"].some(k => !num(a[k], 15)) || (a.d != null && (typeof a.d !== "string" || a.d.length > 30))))) return "goethe";
  for (const e of st.exam || [])  // mock exams: [points, max] per part
    if (!isObj(e) || (e.parts != null && (!isObj(e.parts) || Object.values(e.parts).some(x => !Array.isArray(x) || x.length !== 2 || !num(x[0], 1e4) || !num(x[1], 1e4) || x[0] > x[1])))) return "exam";
  return null;
}
async function syncPut(req, code, env, h) {
  const len = +(req.headers.get("Content-Length") || 0);
  if (len > MAX_BYTES) return json({ error: "Progress too large" }, 413, h);
  const text = await req.text();
  if (text.length > MAX_BYTES) return json({ error: "Progress too large" }, 413, h);
  let b; try { b = JSON.parse(text); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  if (!b || typeof b.books !== "object" || Array.isArray(b.books) || !Number.isInteger(b.base)) return json({ error: "Invalid body" }, 400, h);
  for (const k of Object.keys(b.books)) if (!/^[a-z0-9]{2,12}$/.test(k) || typeof b.books[k] !== "object") return json({ error: "Invalid book" }, 400, h);
  for (const k of Object.keys(b.books)) { const bad = badProgress(b.books[k]); if (bad) return json({ error: "Invalid progress: " + bad }, 400, h); }
  const now = Date.now();
  const r = await env.DB.prepare("UPDATE sync SET v = v + 1, data = ?, updated = ? WHERE code = ? AND v = ?").bind(JSON.stringify(b.books), now, code, b.base).run();
  if (r.meta.changes) return json({ v: b.base + 1, updated: now }, 200, h);
  const row = await env.DB.prepare("SELECT v, data, updated FROM sync WHERE code = ?").bind(code).first();
  if (!row) return json({ error: "Code not found" }, 404, h);
  return json({ v: row.v, books: JSON.parse(row.data), updated: row.updated }, 409, h);
}

// One lesson's learning-path progress, the same 7 steps as steps() in the app (each 0..1).
function lessonSteps(info, st, n) {
  const fr = (a, b) => b ? Math.min(1, a / b) : 0, ex = st.ex || {}, sc = id => +ex[id] || 0;
  const box = st.box || {}, s3 = st.st || {}, rc = st.rc || {}, lis = st.lis || {}, rd = st.rd || {};
  const stage = id => { const s = +s3[id] || 0; if (s >= 3) { const d = Array.isArray(rc[id]) ? rc[id] : []; if (d.length >= 2 && (new Date(d[d.length - 1]) - new Date(d[0])) / 864e5 >= 3) return 4; if ((+box[id] || 0) >= 5) return 4; } return s; };
  const P = info.path[n], nv = info.vocabBy[n] || 0, pre = n + "-";
  let known = 0; for (let i = 0; i < nv; i++) if (stage(pre + i) >= 3) known++;
  const L = info.lis.filter(id => id.startsWith(pre)), R = info.rd.filter(id => id.startsWith(pre));
  const wr = (st.wr || {})[n], dg = (st.dg || {})[n];
  return [
    fr(known, nv * 0.6),
    P.gx.length ? fr(P.gx.filter(id => sc(id) >= 70).length, P.gx.length) : ((st.gv || {})[n] ? 1 : 0),
    fr(P.kb.filter(id => sc(id) >= 70).length, P.kb.length * 0.8),
    fr(L.filter(id => (+lis[id] || 0) >= 60).length, L.length),
    fr(R.filter(id => (+rd[id] || 0) >= 60).length, R.length),
    wr != null ? Math.min(1, +wr / 0.6 || 0) : 0,
    dg != null ? Math.min(1, +dg / 60 || 0) : 0,
  ];
}
const lessonDone = (info, st, n) => lessonSteps(info, st, n).every(x => x >= 1);

// Server-side eligibility: computed from the progress saved under the learner's personal code,
// with the same rules as certReqs() in the app. The client's own numbers are not trusted.
function checkProgress(info, st) {
  const box = st && st.box || {}, ex = st && st.ex || {}, lis = st && st.lis || {}, rd = st && st.rd || {};
  const seen = Object.keys(box).filter(k => /^\d+-\d+$/.test(k)).length;
  const done = info.ex.filter(id => typeof ex[id] === "number");
  const avg = done.length ? done.reduce((a, id) => a + Math.max(0, Math.min(100, ex[id])), 0) / done.length : 0;
  const exams = (st && Array.isArray(st.exam) ? st.exam : []).filter(e => e && e.parts && e.parts.Lesen && e.parts["Hören"])
    .map(e => Math.round((e.parts.Lesen[0] / e.parts.Lesen[1] + e.parts["Hören"][0] / e.parts["Hören"][1]) / 2 * 100)).filter(Number.isFinite);
  const best = exams.length ? Math.max(...exams) : null;
  const ns = Object.keys(info.path), lessons = ns.filter(n => lessonDone(info, st || {}, n)).length;
  const R = [
    ["Lessons", lessons >= ns.length, `${lessons} / ${ns.length} lessons completed`],
    ["Vocabulary", seen >= info.vocab * 0.9, `${seen} / ${info.vocab} words practised`],
    ["Exercises", done.length >= info.ex.length && avg >= 60, `${done.length} / ${info.ex.length} exercises, ${Math.round(avg)}% average`],
    ["Listening", info.lis.every(id => (lis[id] || 0) >= 60), `${info.lis.filter(id => (lis[id] || 0) >= 60).length} / ${info.lis.length} listening tasks`],
    ["Reading", info.rd.every(id => (rd[id] || 0) >= 60), `${info.rd.filter(id => (rd[id] || 0) >= 60).length} / ${info.rd.length} reading texts`],
    ["Final exam", best != null && best >= 60, best == null ? "no mock exam" : `best mock exam ${best}%`],
  ];
  const ok = R.every(r => r[1]);
  return { ok, avg: Math.round(avg), level: avg >= 95 ? "Excellence" : avg >= 80 ? "Achievement" : "Completed", missing: R.filter(r => !r[1]).map(r => `${r[0]}: ${r[2]}`) };
}
async function sha(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 24); }


// ---- Classes and the teacher panel ----
// Students:  GET /class/<id> (class name) · POST /class/join {class, code, name} · POST /class/leave {class, code}
//            POST /class/<id>/homework {code} (members only)
// Teacher (Authorization: Bearer TEACHER_TOKEN):
//   GET /t/classes · POST /t/classes {name} · GET /t/classes/<id> (students with progress summaries)
//   POST /t/classes/<id>/remove {mid}
// The teacher never sees a student's personal code, only a summary computed here.
const CLASS_RE = /^KL-[A-Z2-9]{4}$/;
const teacherOk = (req, env) => !!env.TEACHER_TOKEN && (req.headers.get("Authorization") || "") === `Bearer ${env.TEACHER_TOKEN}`;
const dkey = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;

function summarize(info, st) {
  if (!st) return null;
  const box = st.box || {}, ex = st.ex || {}, lis = st.lis || {}, rd = st.rd || {}, s3 = st.st || {}, rc = st.rc || {};
  let mastered = 0;
  for (const id of Object.keys(s3)) {
    if ((s3[id] || 0) < 3) continue;
    const d = rc[id] || [];
    if ((d.length >= 2 && (new Date(d[d.length - 1]) - new Date(d[0])) / 864e5 >= 3) || (box[id] || 0) >= 5) mastered++;
  }
  const done = info.ex.filter(id => typeof ex[id] === "number");
  const avg = done.length ? Math.round(done.reduce((a, id) => a + Math.max(0, Math.min(100, ex[id])), 0) / done.length) : null;
  const log = st.log || {}, min = st.min || {};
  const today = new Date(); let days7 = 0, min7 = 0;
  for (let i = 0; i < 7; i++) { const d = new Date(today); d.setUTCDate(d.getUTCDate() - i); const k = dkey(d); if (log[k]) days7++; min7 += +min[k] || 0; }
  const lastDay = Object.keys(log).sort().pop() || null;
  const tags = Object.entries(st.tags || {}).filter(([, t]) => t && t.n >= 4).map(([k, t]) => ({ tag: k, pct: Math.round(t.ok / t.n * 100), n: t.n })).sort((a, b) => a.pct - b.pct).slice(0, 3);
  const exams = (Array.isArray(st.exam) ? st.exam : []).filter(e => e && e.parts && e.parts.Lesen && e.parts["Hören"])
    .map(e => ({ d: e.d, p: Math.round((e.parts.Lesen[0] / e.parts.Lesen[1] + e.parts["Hören"][0] / e.parts["Hören"][1]) / 2 * 100) }))
    .filter(e => Number.isFinite(e.p) && e.p >= 0 && e.p <= 100);
  const num = (x, max) => Number.isFinite(+x) && +x >= 0 && +x <= max;
  const goethe = (Array.isArray(st.goethe) ? st.goethe : []).filter(a => a && num(a.p, 100) && ["h", "l", "w", "s"].every(k => num(a[k], 15)))
    .map(a => ({ d: String(a.d || "").slice(0, 12), p: +a.p, h: +a.h, l: +a.l, w: +a.w, s: +a.s })).slice(-5);
  const lessons = new Set([...Object.keys(ex), ...Object.keys(box)].map(k => k.split("-")[0])).size;
  return {
    lessonsTouched: lessons, lessonsTotal: info.lessons,
    words: Object.keys(box).length, mastered, vocab: info.vocab,
    exDone: done.length, exTotal: info.ex.length, avg,
    lis: info.lis.filter(id => (lis[id] || 0) >= 60).length, lisTotal: info.lis.length,
    rd: info.rd.filter(id => (rd[id] || 0) >= 60).length, rdTotal: info.rd.length,
    days7, min7: Math.round(min7), lastDay, weak: tags,
    exam: exams.length ? Math.max(...exams.map(e => e.p)) : null, exams: exams.slice(-5),
    cert: st.cert && st.cert.srv ? { level: st.cert.level, id: st.cert.id, date: st.cert.date } : null,
    mistakes: Array.isArray(st.mist) ? st.mist.length : 0,
    goethe, goetheBest: goethe.length ? Math.max(...goethe.map(a => a.p)) : null,
  };
}

async function classGet(id, env, h) {
  if (!CLASS_RE.test(id)) return json({ error: "Class not found" }, 404, h);
  const c = await env.DB.prepare("SELECT id, name FROM classes WHERE id = ?").bind(id).first();
  return c ? json(c, 200, h) : json({ error: "Class not found" }, 404, h);
}
async function classJoin(req, env, h) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (!(await hit(env, `join:${ip}`, 20))) return json({ error: "Too many tries today." }, 429, h);
  let b; try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  const cid = String(b.class || "").toUpperCase(), code = String(b.code || "").toUpperCase();
  const name = String(b.name || "").replace(/\s+/g, " ").trim();
  if (!CLASS_RE.test(cid)) return json({ error: "Class not found" }, 404, h);
  if (!CODE_RE.test(code)) return json({ error: "A personal code is needed." }, 400, h);
  if (name.length < 2 || name.length > 40 || /[<>]/.test(name)) return json({ error: "Name must be 2–40 characters." }, 400, h);
  const c = await env.DB.prepare("SELECT id, name FROM classes WHERE id = ?").bind(cid).first();
  if (!c) return json({ error: "Class not found" }, 404, h);
  const s = await env.DB.prepare("SELECT code FROM sync WHERE code = ?").bind(code).first();
  if (!s) return json({ error: "Personal code not found" }, 404, h);
  await env.DB.prepare("INSERT INTO members (class_id, code, mid, display, joined) VALUES (?, ?, ?, ?, ?) ON CONFLICT(class_id, code) DO UPDATE SET display = excluded.display")
    .bind(cid, code, await sha(cid + ":" + code), name, Date.now()).run();
  return json({ id: c.id, name: c.name, display: name }, 200, h);
}
async function classLeave(req, env, h) {
  let b; try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  const cid = String(b.class || "").toUpperCase(), code = String(b.code || "").toUpperCase();
  await env.DB.prepare("DELETE FROM members WHERE class_id = ? AND code = ?").bind(cid, code).run();
  return json({ ok: true }, 200, h);
}
async function tClasses(req, env, h) {
  if (req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
    const name = String(b.name || "").trim().slice(0, 60);
    if (name.length < 2) return json({ error: "Name the class" }, 400, h);
    for (let i = 0; i < 5; i++) {
      const id = `KL-${randomCode(4)}`;
      const r = await env.DB.prepare("INSERT OR IGNORE INTO classes (id, name, created) VALUES (?, ?, ?)").bind(id, name, Date.now()).run();
      if (r.meta.changes) return json({ id, name, students: 0 }, 201, h);
    }
    return json({ error: "Try again" }, 500, h);
  }
  const r = await env.DB.prepare("SELECT c.id, c.name, c.created, COUNT(m.code) AS students FROM classes c LEFT JOIN members m ON m.class_id = c.id GROUP BY c.id ORDER BY c.created DESC").all();
  return json({ classes: r.results }, 200, h);
}
async function tClass(id, env, h) {
  const c = await env.DB.prepare("SELECT id, name, created FROM classes WHERE id = ?").bind(id).first();
  if (!c) return json({ error: "Class not found" }, 404, h);
  const r = await env.DB.prepare("SELECT m.mid, m.display, m.joined, s.data, s.updated FROM members m LEFT JOIN sync s ON s.code = m.code WHERE m.class_id = ? ORDER BY m.display").bind(id).all();
  const students = r.results.map(m => {
    const books = m.data ? JSON.parse(m.data) : {};
    const per = {};
    for (const k of Object.keys(BOOKINFO)) { const sm = summarize(BOOKINFO[k], books[k]); if (sm && (sm.words || sm.exDone || sm.goethe.length)) per[BOOKINFO[k].id] = sm; }
    return { mid: m.mid, name: m.display, joined: m.joined, synced: m.updated || null, books: per };
  });
  const hr = await env.DB.prepare("SELECT * FROM homework WHERE class_id = ? ORDER BY due, created").bind(id).all();
  const byMid = Object.fromEntries(r.results.map(m => [m.mid, m.data ? JSON.parse(m.data) : {}]));
  const homework = hr.results.map(hwRow).map(hw => {
    const key = Object.keys(BOOKINFO).find(k => BOOKINFO[k].id === hw.book);
    return { ...hw, title: key ? BOOKINFO[key].titles[hw.lesson] || "" : "",
      students: key ? Object.fromEntries(students.map(s => [s.mid, hwProgress(BOOKINFO[key], hw, byMid[s.mid][key])])) : {} };
  });
  return json({ ...c, students, homework }, 200, h);
}
async function tRemove(req, id, env, h) {
  let b; try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  await env.DB.prepare("DELETE FROM members WHERE class_id = ? AND mid = ?").bind(id, String(b.mid || "")).run();
  return json({ ok: true }, 200, h);
}

// ---- Homework ----
// parts: any of "ex" (all exercises of the lesson), "words" (all words practised), "lis" (listening ≥60%), "rd" (reading ≥60%)
const PARTS = ["ex", "words", "lis", "rd"];
function hwProgress(info, hw, st) {
  st = st || {};
  const pre = hw.lesson + "-", has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  const out = {}; let pass = null;   // exercises scored 60%+ ("passed"), besides done
  for (const p of hw.parts) {
    if (p === "ex") { const L = info.ex.filter(id => id.startsWith(pre)), E = st.ex || {}; out.ex = [L.filter(id => typeof E[id] === "number").length, L.length]; pass = L.filter(id => typeof E[id] === "number" && E[id] >= 60).length; }
    if (p === "words") { const n = info.vocabBy[hw.lesson] || 0; let d = 0; for (let i = 0; i < n; i++) if (has(st.box, pre + i)) d++; out.words = [d, n]; }
    if (p === "lis") { const L = info.lis.filter(id => id.startsWith(pre)); out.lis = [L.filter(id => ((st.lis || {})[id] || 0) >= 60).length, L.length]; }
    if (p === "rd") { const L = info.rd.filter(id => id.startsWith(pre)); out.rd = [L.filter(id => ((st.rd || {})[id] || 0) >= 60).length, L.length]; }
  }
  const v = Object.values(out), done = v.reduce((a, x) => a + x[0], 0), tot = v.reduce((a, x) => a + x[1], 0);
  return { parts: out, pct: tot ? Math.round(done / tot * 100) : 0, ...(pass != null ? { exPass: pass } : {}) };
}
const hwRow = r => ({ id: r.id, book: r.book, lesson: r.lesson, parts: JSON.parse(r.parts), note: r.note || "", due: r.due, created: r.created });
const realDate = d => { const t = new Date(d + "T00:00:00Z"); return !isNaN(t) && t.toISOString().slice(0, 10) === d; };
async function classHomework(req, id, env, h) {
  if (!CLASS_RE.test(id)) return json({ error: "Class not found" }, 404, h);
  let b; try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  const code = String(b.code || "").toUpperCase();
  if (!CODE_RE.test(code)) return json({ error: "A personal code is needed." }, 401, h);
  const mem = await env.DB.prepare("SELECT 1 FROM members WHERE class_id = ? AND code = ?").bind(id, code).first();
  if (!mem) return json({ error: "Not a member of this class" }, 403, h);
  const r = await env.DB.prepare("SELECT * FROM homework WHERE class_id = ? ORDER BY due, created").bind(id).all();
  return json({ homework: r.results.map(hwRow) }, 200, h);
}
async function tHomework(req, id, env, h) {
  const c = await env.DB.prepare("SELECT id FROM classes WHERE id = ?").bind(id).first();
  if (!c) return json({ error: "Class not found" }, 404, h);
  let b; try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  const key = Object.keys(BOOKINFO).find(k => BOOKINFO[k].id === b.book);
  const lesson = parseInt(b.lesson, 10), parts = Array.isArray(b.parts) ? PARTS.filter(p => b.parts.includes(p)) : [];
  const due = String(b.due || ""), note = String(b.note || "").trim().slice(0, 300);
  if (!key) return json({ error: "Choose a book" }, 400, h);
  if (!(lesson >= 1 && lesson <= BOOKINFO[key].lessons)) return json({ error: "Choose a lesson" }, 400, h);
  if (!parts.length) return json({ error: "Choose at least one part" }, 400, h);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !realDate(due)) return json({ error: "Choose a due date" }, 400, h);
  const hid = "HW-" + randomCode(6);
  await env.DB.prepare("INSERT INTO homework (id, class_id, book, lesson, parts, note, due, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(hid, id, b.book, lesson, JSON.stringify(parts), note, due, Date.now()).run();
  return json({ id: hid, book: b.book, lesson, parts, note, due }, 201, h);
}
async function tHomeworkDel(req, id, env, h) {
  let b; try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  await env.DB.prepare("DELETE FROM homework WHERE class_id = ? AND id = ?").bind(id, String(b.id || "")).run();
  return json({ ok: true }, 200, h);
}

export default {
  async fetch(req, env) {
    const h = cors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "");
    try {
      if (req.method === "POST" && p === "/issue") return await issue(req, env, h);
      if (req.method === "POST" && p === "/admin/issue") return await adminIssue(req, env, h);
      let m = p.match(/^\/c\/([A-Za-z0-9-]+)$/);
      if (req.method === "GET" && m) return await lookup(m[1].toUpperCase(), env, h);
      m = p.match(/^\/revoke\/([A-Za-z0-9-]+)$/);
      if (req.method === "POST" && m) return await revoke(req, m[1].toUpperCase(), env, h);
      if (req.method === "POST" && p === "/exam/submit") return await examSubmit(req, env, h, { json, hit, today, randomCode });
      if (req.method === "GET" && p === "/admin/exams") return await adminExams(req, env, h, { json });
      if (req.method === "POST" && p === "/sync/new") return await syncNew(req, env, h);
      m = p.match(/^\/sync\/([A-Za-z0-9-]+)$/);
      if (m) {
        const code = m[1].toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "Code not found" }, 404, h);
        if (req.method === "GET") return await syncGet(req, code, env, h);
        if (req.method === "PUT") return await syncPut(req, code, env, h);
      }
      if (req.method === "POST" && p === "/class/join") return await classJoin(req, env, h);
      if (req.method === "POST" && p === "/class/leave") return await classLeave(req, env, h);
      m = p.match(/^\/class\/([A-Za-z0-9-]+)\/homework$/);
      if (req.method === "POST" && m) return await classHomework(req, m[1].toUpperCase(), env, h);
      m = p.match(/^\/class\/([A-Za-z0-9-]+)$/);
      if (req.method === "GET" && m) return await classGet(m[1].toUpperCase(), env, h);
      if (p.startsWith("/t/")) {
        if (!teacherOk(req, env)) return json({ error: "Teacher key needed" }, 401, h);
        if (p === "/t/classes" && (req.method === "GET" || req.method === "POST")) return await tClasses(req, env, h);
        m = p.match(/^\/t\/classes\/([A-Za-z0-9-]+)$/);
        if (req.method === "GET" && m) return await tClass(m[1].toUpperCase(), env, h);
        m = p.match(/^\/t\/classes\/([A-Za-z0-9-]+)\/homework$/);
        if (req.method === "POST" && m) return await tHomework(req, m[1].toUpperCase(), env, h);
        m = p.match(/^\/t\/classes\/([A-Za-z0-9-]+)\/homework\/delete$/);
        if (req.method === "POST" && m) return await tHomeworkDel(req, m[1].toUpperCase(), env, h);
        m = p.match(/^\/t\/classes\/([A-Za-z0-9-]+)\/remove$/);
        if (req.method === "POST" && m) return await tRemove(req, m[1].toUpperCase(), env, h);
      }
      if (req.method === "GET" && (p === "" || p === "/")) return json({ ok: true, service: "Lernbegleiter certificates" }, 200, h);
      return json({ error: "Not found" }, 404, h);
    } catch (e) {
      return json({ error: "Server error" }, 500, h);
    }
  },
};
