// Mock exams (Modelltest A1, Goethe-Zertifikat A1 format): server-side scoring and certificates.
// POST /exam/submit   body { set, name, h:{n:k}, l:{n:k}, w:{f1..f5, t2}, sp:{key: base64 WAV} }
//                     -> { id, name, scores, feedback, solutions, cert|null }   (10 submissions per IP per day)
// GET  /admin/exams   -> { results: [...] }   (needs Authorization: Bearer <ADMIN_TOKEN>)
// Hören, Lesen and the form are scored with the answer key (examkey.js, never sent to the browser).
// Schreiben Teil 2 and Sprechen are rated by Gemini with the official criteria.
// Scoring as in the Durchführungsbestimmungen (Stand 1.9.2025): raw points per part x 1.66, total rounded, pass >= 60.
import KEY from "./examkey.js";

const PRAED = p => p >= 90 ? "sehr gut" : p >= 80 ? "gut" : p >= 70 ? "befriedigend" : p >= 60 ? "ausreichend" : "nicht bestanden";
const snap = (v, allowed) => { const x = +v; if (!Number.isFinite(x)) return 0; return allowed.reduce((b, a) => Math.abs(a - x) < Math.abs(b - x) ? a : b, allowed[0]); };
const norm = s => String(s || "").toLowerCase().replace(/\s+/g, " ").replace(/[.,;]+$/, "").trim();
const SP_KEYS = ["a", "b", "c", "q1", "a1", "q2", "a2", "b1", "r1", "b2", "r2"];
const SP_MAX = { a: 1, b: 1, c: 1, q1: 2, a1: 1, q2: 2, a2: 1, b1: 2, r1: 1, b2: 2, r2: 1 };
const MAX_AUDIO = 14_000_000;   // all recordings together, base64 characters

async function gemini(env, parts, schema) {
  if (env.EXAM_FAKE_AI === "1") return null;   // tests: deterministic stand-in, see fakeAI()
  const models = [env.GEMINI_MODEL || "gemini-flash-latest", env.GEMINI_FALLBACK || "gemini-flash-lite-latest"];
  // Short "thinking" and a time limit per call, so a learner waits seconds, not minutes.
  const call = async (model, thinking) => {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 40000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", signal: ac.signal, headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: schema, ...(thinking ? { thinkingConfig: { thinkingBudget: 512 } } : {}) } }),
      });
      return { r, d: await r.json().catch(() => ({})) };
    } catch { return { r: { ok: false, status: 0 }, d: {} }; } finally { clearTimeout(t); }
  };
  for (const model of models) {
    let { r, d } = await call(model, true);
    if (r.status === 400 && /thinking/i.test(JSON.stringify(d))) ({ r, d } = await call(model, false));
    const t = d?.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || "").join("");
    if (r.ok && t) { try { return JSON.parse(t); } catch {} }
  }
  throw new Error("ai");
}

const RULES = "Bewerte streng und fair wie eine lizenzierte Prüferin im Goethe-Zertifikat A1: Start Deutsch 1. Volle Punktzahl = Aufgabe voll erfüllt und verständlich; halbe Punktzahl = wegen sprachlicher oder inhaltlicher Mängel nur teilweise erfüllt; 0 Punkte = nicht erfüllt und/oder unverständlich. Bewerte A1-Niveau: einfache Sätze genügen, kleine Fehler sind erlaubt, wenn man alles versteht.";

async function rateWriting(env, k, text) {
  if (!text.trim()) return { p: [0, 0, 0], k: 0, fb: "Kein Text." };
  if (env.EXAM_FAKE_AI === "1") return fakeAI(text);
  const prompt = `${RULES}\n\nSchreiben Teil 2. Aufgabe: ${k.situation}\n${k.points.map((p, i) => `Inhaltspunkt ${i + 1}: ${p}`).join("\n")}\nUmfang: circa 30 Wörter.\n\nKriterien: Pro Inhaltspunkt 3, 1.5 oder 0 Punkte. Kommunikative Gestaltung des Textes (Anrede, Gruß, der Textsorte angemessene Wendungen): 1, 0.5 oder 0 Punkte. Orthografiefehler nur abziehen, wenn das Verständnis leidet. Ein Text ohne Bezug zur Aufgabe bekommt 0 Punkte.\nGib "feedback" als zwei kurze Sätze auf einfachem Deutsch an die Kandidatin oder den Kandidaten.\n\nText der Kandidatin oder des Kandidaten:\n"""${text.slice(0, 2000)}"""`;
  const r = await gemini(env, [{ text: prompt }], { type: "OBJECT", properties: { p1: { type: "NUMBER" }, p2: { type: "NUMBER" }, p3: { type: "NUMBER" }, k: { type: "NUMBER" }, feedback: { type: "STRING" } }, required: ["p1", "p2", "p3", "k", "feedback"] });
  return { p: [r.p1, r.p2, r.p3].map(v => snap(v, [3, 1.5, 0])), k: snap(r.k, [1, 0.5, 0]), fb: String(r.feedback || "").slice(0, 400) };
}
function fakeAI(text) {   // tests only: full marks for a text that greets, gives a reason and asks, else half
  const t = text.toLowerCase(), ok = /liebe|hallo|sehr geehrte/.test(t) && /\?/.test(t) && /grüße|gruß|tschüs/.test(t);
  return ok ? { p: [3, 3, 3], k: 1, fb: "Test" } : { p: [1.5, 1.5, 1.5], k: 0.5, fb: "Test" };
}

async function rateSpeaking(env, k, cards, sp) {
  const out = Object.fromEntries(SP_KEYS.map(x => [x, 0]));
  const have = SP_KEYS.filter(x => typeof sp[x] === "string" && sp[x].length > 2000);
  if (!have.length) return { pts: out, fb: "Keine Aufnahmen: Im Prüfungsteil Sprechen gibt es 0 Punkte." };
  if (env.EXAM_FAKE_AI === "1") { for (const x of have) out[x] = SP_MAX[x]; return { pts: out, fb: "Test" }; }
  const th = k.themes, c = Object.fromEntries(Object.entries(cards && typeof cards === "object" ? cards : {}).map(([x, v]) => [x, String(v).slice(0, 40).replace(/["“”„]/g, "")]));
  const task = {
    a: `Teil 1, sich vorstellen (Stichwörter: ${k.keys.join(" ")}). Max. 1 Punkt.`,
    b: "Teil 1, den eigenen Familiennamen buchstabieren. Max. 1 Punkt.",
    c: "Teil 1, die eigene Handynummer sagen. Max. 1 Punkt.",
    q1: `Teil 2, eine Frage zum Thema „${th[0].t}“ mit dem Wort „${c.q1 || "?"}“ stellen. Max. 2 Punkte.`,
    a1: `Teil 2, auf die Frage „${th[0].partner}“ antworten. Max. 1 Punkt.`,
    q2: `Teil 2, eine Frage zum Thema „${th[1].t}“ mit dem Wort „${c.q2 || "?"}“ stellen. Max. 2 Punkte.`,
    a2: `Teil 2, auf die Frage „${th[1].partner}“ antworten. Max. 1 Punkt.`,
    b1: `Teil 3, eine Bitte zum Bild „${c.b1 || "?"}“ formulieren (eine Bitte, keine reine Frage). Max. 2 Punkte.`,
    r1: `Teil 3, auf die Bitte „${k.partner[0]}“ reagieren. Max. 1 Punkt.`,
    b2: `Teil 3, eine Bitte zum Bild „${c.b2 || "?"}“ formulieren (eine Bitte, keine reine Frage). Max. 2 Punkte.`,
    r2: `Teil 3, auf die Bitte „${k.partner[1]}“ reagieren. Max. 1 Punkt.`,
  };
  const parts = [{ text: `${RULES}\n\nPrüfungsteil Sprechen. Du hörst die Aufnahmen einer Kandidatin oder eines Kandidaten. Bewerte jede Aufnahme einzeln nach ihrer Aufgabe. Erlaubte Punkte: bei max. 2 Punkten 2, 1 oder 0; bei max. 1 Punkt 1, 0.5 oder 0. Stille, Lärm oder eine andere Sprache als Deutsch: 0 Punkte. Gib "feedback" als zwei kurze Sätze auf einfachem Deutsch.` }];
  for (const x of have) { parts.push({ text: `Aufnahme "${x}": ${task[x]}` }); parts.push({ inlineData: { mimeType: "audio/wav", data: sp[x] } }); }
  const props = Object.fromEntries(have.map(x => [x, { type: "NUMBER" }]));
  const r = await gemini(env, parts, { type: "OBJECT", properties: { ...props, feedback: { type: "STRING" } }, required: [...have, "feedback"] });
  for (const x of have) out[x] = snap(r[x], SP_MAX[x] === 2 ? [2, 1, 0] : [1, 0.5, 0]);
  return { pts: out, fb: String(r.feedback || "").slice(0, 400) };
}

export async function examSubmit(req, env, h, { json, hit, today, randomCode }) {
  const len = +(req.headers.get("Content-Length") || 0);
  if (len > MAX_AUDIO + 200_000) return json({ error: "Too large" }, 413, h);
  let b; try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, h); }
  const k = KEY[b && b.set];
  if (!k) return json({ error: "Unknown exam" }, 400, h);
  const name = String(b.name || "").replace(/\s+/g, " ").trim();
  if (name.length < 3 || name.length > 60 || /[<>]/.test(name)) return json({ error: "Bitte geben Sie Ihren vollständigen Namen ein (3–60 Zeichen)." }, 400, h);
  const H = b.h || {}, L = b.l || {}, W = b.w || {}, SP = b.sp || {};
  if ([H, L, W, SP].some(o => typeof o !== "object" || Array.isArray(o))) return json({ error: "Invalid body" }, 400, h);
  if (Object.values(SP).reduce((n, v) => n + (typeof v === "string" ? v.length : 0), 0) > MAX_AUDIO) return json({ error: "Recordings too large" }, 413, h);
  if (!env.GEMINI_API_KEY && env.EXAM_FAKE_AI !== "1") return json({ error: "not_configured", message: "Die automatische Bewertung ist noch nicht eingerichtet." }, 503, h);
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (!(await hit(env, `exam:${ip}:${today().compact}`, 10))) return json({ error: "Heute sind keine weiteren Abgaben möglich. Bitte versuchen Sie es morgen wieder." }, 429, h);

  const h15 = Object.entries(k.h).reduce((p, [n, a]) => p + (+H[n] === a ? 1 : 0), 0);
  const l15 = Object.entries(k.l).reduce((p, [n, a]) => p + (+L[n] === a ? 1 : 0), 0);
  const w1d = {};
  const w1 = k.w1.reduce((p, f) => {
    const v = W["f" + f.n]; let ok;
    if (f.choice) ok = v != null && v !== "" && +v === f.a;
    else if (f.digits) ok = String(v || "").replace(/\D/g, "") === f.acc[0];
    else ok = f.acc.includes(norm(v));
    w1d[f.n] = ok; return p + (ok ? 1 : 0);
  }, 0);
  let wr, sr;
  try { [wr, sr] = await Promise.all([rateWriting(env, k.w2, String(W.t2 || "")), rateSpeaking(env, k.sp, b.cards, SP)]); }
  catch { return json({ error: "ai", message: "Die automatische Bewertung ist gerade nicht erreichbar. Bitte versuchen Sie es in ein paar Minuten noch einmal." }, 502, h); }
  const w2 = Math.round(wr.p.reduce((a, x) => a + x, 0) + wr.k);
  const w = w1 + w2;
  const s1 = sr.pts.a + sr.pts.b + sr.pts.c, s2 = sr.pts.q1 + sr.pts.a1 + sr.pts.q2 + sr.pts.a2, s3 = sr.pts.b1 + sr.pts.r1 + sr.pts.b2 + sr.pts.r2;
  const s = Math.round(s1 + s2 + s3);
  const total = Math.round((h15 + l15 + w + s) * 1.66);
  const passed = total >= 60;
  const t = today(), now = Date.now();
  const id = `EX-${t.compact}-${randomCode(6)}`;
  const scores = { h: h15, l: l15, w1, w2, w, s1, s2, s3, s, total, praed: PRAED(total), passed, w2d: { p: wr.p, k: wr.k }, sd: sr.pts };
  let cert = null;
  if (passed) {
    let cid;
    for (let i = 0; i < 5; i++) { cid = `LB-GA1-${t.compact}-${randomCode(6)}`; if (!(await env.CERTS.get(`cert:${cid}`))) break; }
    const parts = { h: +(h15 * 1.66).toFixed(1), l: +(l15 * 1.66).toFixed(1), w: +(w * 1.66).toFixed(1), s: +(s * 1.66).toFixed(1) };
    cert = { id: cid, kind: "exam", exam: k.exam, set: b.set, name, points: total, praed: scores.praed, parts, date: t.dotted, status: "valid", issuedAt: new Date().toISOString(), checked: "exam", result: id };
    await env.CERTS.put(`cert:${cid}`, JSON.stringify(cert));
  }
  await env.DB.prepare("INSERT INTO exams (id, exam, name, created, total, passed, scores, cert, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, b.set, name, now, total, passed ? 1 : 0, JSON.stringify(scores), cert ? cert.id : null, ip.slice(0, 64)).run();
  const solutions = { h: k.h, l: k.l, w1: Object.fromEntries(k.w1.map(f => [f.n, f.choice ? f.choice[f.a] : f.acc[0]])), w1ok: w1d };
  return json({ id, name, date: t.dotted, scores, feedback: { w: wr.fb, s: sr.fb }, solutions, cert: cert ? { id: cert.id, points: cert.points, praed: cert.praed, parts: cert.parts, date: cert.date } : null }, 200, h);
}

export async function adminExams(req, env, h, { json }) {
  const auth = req.headers.get("Authorization") || "";
  if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: "Unauthorized" }, 401, h);
  const rows = (await env.DB.prepare("SELECT id, exam, name, created, total, passed, scores, cert FROM exams ORDER BY created DESC LIMIT 1000").all()).results || [];
  const certs = await Promise.all(rows.map(r => r.cert ? env.CERTS.get(`cert:${r.cert}`) : null));
  return json({ results: rows.map((r, i) => { const sc = JSON.parse(r.scores || "{}"), c = certs[i] ? JSON.parse(certs[i]) : null;
    return { id: r.id, exam: r.exam, name: r.name, created: r.created, total: r.total, passed: !!r.passed, praed: sc.praed, h: sc.h, l: sc.l, w: sc.w, s: sc.s, cert: r.cert, certStatus: c ? c.status : null }; }) }, 200, h);
}
