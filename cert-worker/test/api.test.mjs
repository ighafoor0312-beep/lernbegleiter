// Integration tests for the certificate / sync / class worker.
// Starts `wrangler dev --local` with a throw-away database and calls the real endpoints.
// Run from the repo root:  npm run test:worker
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import BOOKINFO from "../src/bookinfo.js";
import EXAMKEY from "../src/examkey.js";

const DIR = new URL("..", import.meta.url).pathname;
const PORT = 8800 + Math.floor(Math.random() * 100);
const U = `http://127.0.0.1:${PORT}`;
const TEACHER = "test-teacher-key", ADMIN = "test-admin-key";
const persist = fs.mkdtempSync(path.join(os.tmpdir(), "lb-worker-"));
const wrangler = ["-y", "wrangler@4"];
let dev;

before(async () => {
  const env = { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" };
  execFileSync("npx", [...wrangler, "d1", "execute", "lernbegleiter-sync", "--local", "--persist-to", persist, "--file", "schema.sql"], { cwd: DIR, env, stdio: "ignore" });
  dev = spawn("npx", [...wrangler, "dev", "--local", "--port", String(PORT), "--persist-to", persist,
    "--var", `TEACHER_TOKEN:${TEACHER}`, "--var", `ADMIN_TOKEN:${ADMIN}`, "--var", "EXAM_FAKE_AI:1"], { cwd: DIR, env, stdio: "ignore", detached: true });
  for (let i = 0; i < 90; i++) { try { await fetch(U + "/"); return; } catch { await new Promise(r => setTimeout(r, 1000)); } }
  throw new Error("wrangler dev did not start");
});
after(() => { try { process.kill(-dev.pid); } catch {} fs.rmSync(persist, { recursive: true, force: true }); });

const call = async (method, p, body, headers = {}) => {
  const r = await fetch(U + p, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch {}
  return { s: r.status, j };
};
const T = { Authorization: `Bearer ${TEACHER}` };
const newCode = async () => (await call("POST", "/sync/new")).j.code;
const save = async (code, books) => { const g = await call("GET", "/sync/" + code); return call("PUT", "/sync/" + code, { base: g.j.v, books }); };

// Progress that meets every certificate rule for a book (key = bookinfo key, e.g. "stwa1").
function finished(key, { lessons = true } = {}) {
  const info = BOOKINFO[key], st = { box: {}, st: {}, rc: {}, ex: {}, lis: {}, rd: {}, wr: {}, dg: {}, gv: {}, exam: [{ d: "1.1.2026", parts: { Lesen: [9, 10], "Hören": [9, 10] } }] };
  for (const [n, c] of Object.entries(info.vocabBy)) for (let i = 0; i < c; i++) st.box[`${n}-${i}`] = 1;
  for (const id of info.ex) st.ex[id] = 90;
  for (const id of info.lis) st.lis[id] = 100;
  for (const id of info.rd) st.rd[id] = 100;
  if (lessons) for (const n of Object.keys(info.path)) {
    for (let i = 0; i < info.vocabBy[n]; i++) { st.st[`${n}-${i}`] = 3; st.box[`${n}-${i}`] = 5; }
    st.wr[n] = 0.8; st.dg[n] = 80; st.gv[n] = 1;
  }
  return st;
}

test("sync: create, read, save, and conflict on a stale base", async () => {
  const code = await newCode();
  assert.match(code, /^LB-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const g = await call("GET", "/sync/" + code);
  assert.equal(g.s, 200);
  assert.equal((await call("PUT", "/sync/" + code, { base: g.j.v, books: { stwa1: { ex: { "1-a": 50 } } } })).s, 200);
  const stale = await call("PUT", "/sync/" + code, { base: g.j.v, books: { stwa1: {} } });
  assert.equal(stale.s, 409);
  assert.equal(stale.j.books.stwa1.ex["1-a"], 50);
  assert.equal((await call("GET", "/sync/LB-ZZZZ-ZZZZ")).s, 404);
});

test("sync: malformed or edited progress is rejected", async () => {
  const code = await newCode();
  const bad = [
    { ex: { "1-a": 500 } }, { ex: [1, 2] }, { lis: { "1-x": "hi" } }, { box: { "1-0": -1 } },
    { exam: { a: 1 } }, { exam: [{ parts: { Lesen: [11, 10] } }] }, { exam: [{ parts: { Lesen: "x" } }] },
    { tags: { verb: { n: 1, ok: 5 } } }, { tags: { verb: 3 } }, { rc: { "1-0": "2026-01-01" } },
    { log: { "2026-01-01": "yes" } }, { dg: { 1: 1000 } }, "not an object",
    { goethe: { a: 1 } }, { goethe: [{ p: 120, h: 1, l: 1, w: 1, s: 1 }] }, { goethe: [{ p: 50, h: 16, l: 1, w: 1, s: 1 }] },
  ];
  for (const b of bad) {
    const g = await call("GET", "/sync/" + code);
    const r = await call("PUT", "/sync/" + code, { base: g.j.v, books: { stwa1: b } });
    assert.equal(r.s, 400, "should reject " + JSON.stringify(b));
  }
  const ok = await save(code, { stwa1: { log: { "2026-01-01": { cards: 2 } }, tags: { verb: { n: 2, ok: 1, h: [1, 0] } }, rc: { "1-0": ["2026-01-01"] }, exam: [{ parts: { Lesen: [5, 10], "Hören": [6, 10] } }] } });
  assert.equal(ok.s, 200);
});

test("certificates: the server checks every rule, including lessons", async () => {
  const code = await newCode();
  assert.equal((await call("POST", "/issue", { name: "Sara Test", book: "stw-a1" })).s, 400);   // no code
  let r = await call("POST", "/issue", { name: "Sara Test", book: "stw-a1", code });
  assert.equal(r.s, 422);
  assert.ok(r.j.missing.some(m => m.startsWith("Lessons")));

  await save(code, { stwa1: finished("stwa1", { lessons: false }) });   // everything except the learning path
  r = await call("POST", "/issue", { name: "Sara Test", book: "stw-a1", code });
  assert.equal(r.s, 422);
  assert.deepEqual(r.j.missing.map(m => m.split(":")[0]), ["Lessons"]);

  await save(code, { stwa1: finished("stwa1") });
  r = await call("POST", "/issue", { name: "Sara Test", book: "stw-a1", code });
  assert.equal(r.s, 201, JSON.stringify(r.j));
  const id = r.j.id;
  assert.equal((await call("GET", "/c/" + id)).j.status, "valid");
  assert.equal((await call("POST", "/revoke/" + id)).s, 401);
  assert.equal((await call("POST", "/revoke/" + id, undefined, { Authorization: `Bearer ${ADMIN}` })).s, 200);
  assert.equal((await call("GET", "/c/" + id)).j.status, "revoked");
});

test("classes and homework: teacher key, membership and validation", async () => {
  assert.equal((await call("GET", "/t/classes")).s, 401);
  assert.equal((await call("GET", "/t/classes", undefined, { Authorization: "Bearer wrong" })).s, 401);
  const c = (await call("POST", "/t/classes", { name: "Test class" }, T)).j;
  const code = await newCode(), other = await newCode();

  for (const due of ["2026-02-31", "2026-13-01", "tomorrow"])
    assert.equal((await call("POST", `/t/classes/${c.id}/homework`, { book: "stw-a2", lesson: 3, parts: ["ex"], due }, T)).s, 400, due);
  assert.equal((await call("POST", `/t/classes/${c.id}/homework`, { book: "stw-a2", lesson: 3, parts: ["ex"], due: "2027-01-15" })).s, 401);
  const hw = await call("POST", `/t/classes/${c.id}/homework`, { book: "stw-a2", lesson: 3, parts: ["ex", "words"], due: "2027-01-15", note: "Seite 40" }, T);
  assert.equal(hw.s, 201);

  assert.equal((await call("GET", `/class/${c.id}/homework`)).s, 404);                            // no public list
  assert.equal((await call("POST", `/class/${c.id}/homework`, {})).s, 401);
  assert.equal((await call("POST", `/class/${c.id}/homework`, { code })).s, 403);                 // not a member yet
  assert.equal((await call("POST", "/class/join", { class: c.id, code, name: "Sara" })).s, 200);
  const list = await call("POST", `/class/${c.id}/homework`, { code });
  assert.equal(list.s, 200);
  assert.equal(list.j.homework[0].note, "Seite 40");
  assert.equal((await call("POST", `/class/${c.id}/homework`, { code: other })).s, 403);

  const [e1, e2] = BOOKINFO.stwa2.ex.filter(id => id.startsWith("3-"));
  await save(code, { stwa2: { ex: { [e1]: 80, [e2]: 30 } } });
  const view = await call("GET", "/t/classes/" + c.id, undefined, T);
  assert.equal(view.s, 200);
  assert.equal(view.j.students.length, 1);
  assert.ok(!JSON.stringify(view.j).includes(code), "teacher view must not show the personal code");
  const prog = view.j.homework[0].students[view.j.students[0].mid];
  assert.equal(prog.parts.ex[0], 2);      // both tried
  assert.equal(prog.exPass, 1);           // only the 80% one passed

  // Goethe A1 mock exam attempts (A1 book) reach the teacher view, even without other A1 progress.
  const att = [{ d: "18.12.2026", at: 1, p: 55, h: 9, l: 10, w: 8, s: 6 }, { d: "19.12.2026", at: 2, p: 83, h: 13, l: 13, w: 12, s: 12 }];
  assert.equal((await save(code, { stwa2: { ex: { [e1]: 80, [e2]: 30 } }, stwa1: { goethe: att } })).s, 200);
  const gm = (await call("GET", "/t/classes/" + c.id, undefined, T)).j.students[0].books["stw-a1"];
  assert.equal(gm.goetheBest, 83);
  assert.deepEqual(gm.goethe.map(a => a.p), [55, 83]);
  assert.equal(gm.goethe[1].w, 12);

  assert.equal((await call("POST", "/class/leave", { class: c.id, code })).s, 200);
  assert.equal((await call("GET", "/t/classes/" + c.id, undefined, T)).j.students.length, 0);
  assert.equal((await call("POST", `/t/classes/${c.id}/homework/delete`, { id: hw.j.id }, T)).s, 200);
  assert.equal((await call("GET", "/t/classes/" + c.id, undefined, T)).j.homework.length, 0);
});

test("admin-issued certificates: admin token required, marked as issued by the administrator", async () => {
  const body = { name: "Ali Test", book: "stw-a1", level: "Achievement" };
  assert.equal((await call("POST", "/admin/issue", body)).s, 401);
  assert.equal((await call("POST", "/admin/issue", body, { Authorization: "Bearer test-teacher-key" })).s, 401);
  const A = { Authorization: "Bearer test-admin-key" };
  assert.equal((await call("POST", "/admin/issue", { ...body, level: "Gold" }, A)).s, 400);
  assert.equal((await call("POST", "/admin/issue", { ...body, book: "x" }, A)).s, 400);
  const r = await call("POST", "/admin/issue", body, A);
  assert.equal(r.s, 201);
  assert.match(r.j.id, /^LB-A1-\d{8}-[A-Z0-9]{6}$/);
  assert.equal(r.j.issuedBy, "admin");
  const pub = await call("GET", "/c/" + r.j.id);
  assert.equal(pub.s, 200);
  assert.equal(pub.j.status, "valid");
  assert.equal(pub.j.issuedBy, "admin");
});

test("Modelltest A1: server scoring, certificate, admin list", { skip: !EXAMKEY["goethe-a1-1"] && "answer key not available (private)" }, async () => {
  const k = EXAMKEY["goethe-a1-1"], A = { Authorization: `Bearer ${ADMIN}` };
  const sp = Object.fromEntries(["a", "b", "c", "q1", "a1", "q2", "a2", "b1", "r1", "b2", "r2"].map(x => [x, "U".repeat(3000)]));
  const w = Object.fromEntries(k.w1.map(f => ["f" + f.n, f.choice ? f.a : f.acc[0]]));
  w.t2 = "Liebe Frau Schneider, es tut mir leid. Ich bin krank. Was sind die Hausaufgaben? Viele Grüße";
  assert.equal((await call("POST", "/exam/submit", { set: "goethe-a1-1", name: "X", h: {}, l: {}, w: {}, sp: {} })).s, 400);       // name too short
  assert.equal((await call("POST", "/exam/submit", { set: "nope", name: "Sara Ahmadi", h: {}, l: {}, w: {}, sp: {} })).s, 400);
  const ok = await call("POST", "/exam/submit", { set: "goethe-a1-1", name: "Sara  Ahmadi", h: k.h, l: k.l, w, sp, cards: { q1: "Obst", q2: "Kino", b1: "Fenster", b2: "Uhr" } });
  assert.equal(ok.s, 200);
  assert.equal(ok.j.name, "Sara Ahmadi");
  assert.deepEqual([ok.j.scores.h, ok.j.scores.l, ok.j.scores.w, ok.j.scores.s, ok.j.scores.total], [15, 15, 15, 15, 100]);
  assert.equal(ok.j.scores.praed, "sehr gut");
  assert.ok(ok.j.cert && ok.j.cert.id.startsWith("LB-GA1-"));
  const pub = await call("GET", "/c/" + ok.j.cert.id);
  assert.equal(pub.j.kind, "exam");
  assert.equal(pub.j.points, 100);
  assert.equal(pub.j.name, "Sara Ahmadi");
  // Half the listening answers wrong, no text, no recordings: fails, no certificate.
  const h = Object.fromEntries(Object.entries(k.h).map(([n, a], i) => [n, i % 2 ? (a + 1) % 3 : a]));
  const bad = await call("POST", "/exam/submit", { set: "goethe-a1-1", name: "Omid Rahimi", h, l: k.l, w: {}, sp: {} });
  assert.equal(bad.s, 200);
  assert.equal(bad.j.scores.passed, false);
  assert.equal(bad.j.cert, null);
  assert.equal(bad.j.scores.s, 0);
  // Admin sees both, newest first; nobody else does.
  assert.equal((await call("GET", "/admin/exams")).s, 401);
  const list = await call("GET", "/admin/exams", undefined, A);
  assert.deepEqual(list.j.results.slice(0, 2).map(r => [r.name, r.passed]), [["Omid Rahimi", false], ["Sara Ahmadi", true]]);
  assert.equal(list.j.results[1].certStatus, "valid");
  assert.equal((await call("POST", "/revoke/" + ok.j.cert.id, {}, A)).s, 200);
  assert.equal((await call("GET", "/admin/exams", undefined, A)).j.results[1].certStatus, "revoked");
});
