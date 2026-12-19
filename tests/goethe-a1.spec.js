import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const API = "https://lernbegleiter-certs.ighafoor0312.workers.dev";
const CERT = { id: "LB-GA1-20261219-ABC234", points: 83, praed: "gut", parts: { h: 21.6, l: 24.9, w: 18.3, s: 18.3 }, date: "19.12.2026" };
const RES = (name) => ({ id: "EX-20261219-XYZ234", name, date: "19.12.2026",
  scores: { h: 13, l: 15, w1: 4, w2: 7, w: 11, s1: 3, s2: 4, s3: 4, s: 11, total: 83, praed: "gut", passed: true, w2d: { p: [3, 1.5, 1.5], k: 1 }, sd: {} },
  feedback: { w: "Gute E-Mail.", s: "Gut verständlich." },
  solutions: { h: { 1: 1, 2: 0, 3: 0, 4: 2, 5: 1, 6: 0, 7: 1, 8: 0, 9: 1, 10: 0, 11: 2, 12: 0, 13: 2, 14: 0, 15: 1 }, l: { 1: 1, 2: 0, 3: 0, 4: 1, 5: 1, 6: 1, 7: 0, 8: 1, 9: 1, 10: 0, 11: 1, 12: 1, 13: 0, 14: 0, 15: 1 },
    w1: { 1: "neapel", 2: "gartenstraße 7", 3: "01765523190", 4: "nur Wochenende", 5: "jeden Monat" }, w1ok: { 1: true, 2: true, 3: true, 4: true, 5: false } },
  cert: CERT });

// Full run in fast mode (no audio, no microphone); the server is simulated.
test("Modelltest A1: name, parts in order, server scoring, result, certificate", async ({ page }) => {
  const errors = [], sent = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route(API + "/exam/submit", async route => { const b = JSON.parse(route.request().postData()); sent.push(b);
    await route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" }, body: JSON.stringify(RES(b.name)) }); });
  await page.goto("/goethe-a1.html?fast=1");
  await expect(page.locator("h1")).toHaveText("Modelltest A1");
  // The public exam file has no answers for scored items.
  const set = await (await page.request.get("/exams/goethe-a1/set1.json")).json();
  expect(set.hoeren.teile.flatMap(t => t.items).filter(i => i.n && "a" in i)).toEqual([]);
  expect(set.schreiben.teil1.fields.filter(f => f.acc)).toEqual([]);

  // A full name is needed, and the parts come in order.
  await expect(page.locator('[data-go="hoeren"]')).toBeDisabled();
  await expect(page.locator('[data-go="lesen"]')).toBeDisabled();
  await page.fill("#nm", "Sara");
  await expect(page.locator('[data-go="hoeren"]')).toBeDisabled();
  await page.fill("#nm", "Sara  Ahmadi");
  await page.evaluate(() => localStorage.setItem("lb-sync", JSON.stringify({ code: "LB-TEST-0000", v: 3, dirty: 0 })));

  await page.locator('[data-go="hoeren"]').click();
  await page.locator("#hgo").click();
  await expect(page.locator("#hsub")).toBeVisible({ timeout: 20000 });
  for (let n = 1; n <= 15; n++) await page.locator(`#ab-h-${n} button[data-k="0"]`).click();
  await page.locator("#hsub").click();
  await expect(page.locator("#nm")).toHaveAttribute("readonly", "");

  await page.locator('[data-go="lesen"]').click();
  await page.locator("#lgo").click();
  await page.locator('[data-s="l"][data-n="1"][data-v="1"]').click();
  await page.locator('[data-s="l"][data-n="6"][data-v="1"]').click();
  await page.fill("#f1", "Neapel");
  await page.locator('input[name="f4"][value="1"]').check();
  await page.fill("#w2", "Liebe Frau Schneider, es tut mir leid. Ich bin krank. Was sind die Hausaufgaben? Viele Grüße");
  await page.locator("#lsub").click();
  await page.locator("#lsub").click();   // "Trotzdem abgeben"

  await page.locator('[data-go="sprechen"]').click();
  await page.locator("#sgo").click();
  for (let n = 0; n < 60; n++) {
    if (sent.length) break;
    const card = page.locator("[data-c]").first(), done = page.locator("[data-done]");
    if (await card.count()) await card.click().catch(() => {});
    else if (await done.count()) await done.click().catch(() => {});
    else await page.waitForTimeout(60);
  }
  await expect(page.locator(".big")).toHaveText("83 / 100 · gut");
  expect(sent).toHaveLength(1);
  const b = sent[0];
  expect(b.name).toBe("Sara Ahmadi");
  expect(b.set).toBe("goethe-a1-1");
  expect(b.h[15]).toBe(0);
  expect(b.l[6]).toBe(1);
  expect(b.w.f1).toBe("Neapel");
  expect(b.w.f4).toBe(1);
  expect(Object.keys(b.cards).sort()).toEqual(["b1", "b2", "q1", "q2"]);

  // Saved for sync / teacher panel.
  const saved = await page.evaluate(() => ({ g: JSON.parse(localStorage.getItem("stwa1-v1")).goethe, sy: JSON.parse(localStorage.getItem("lb-sync")) }));
  expect(saved.g.map(a => [a.p, a.h, a.l, a.w, a.s, a.cert])).toEqual([[83, 13, 15, 11, 11, CERT.id]]);
  expect(saved.sy.dirty).toBe(1);

  // Solutions come from the server answer.
  await page.locator('[data-go="loesungen"]').click();
  await expect(page.locator(".item").first()).toContainText("Lösung: b");
  await page.locator('[data-go="ergebnis"]').click();

  // Certificate.
  await page.locator('a[href="#zertifikat"]').click();
  await expect(page.locator(".cname")).toHaveText("Sara Ahmadi");
  await expect(page.locator(".cgauge .num")).toHaveText("83");
  await expect(page.locator(".cmeta code")).toHaveText(CERT.id);
  await expect(page.locator(".cqr svg")).toBeVisible();
  await expect(page.locator(".cdis")).toContainText("kein Zeugnis des Goethe-Instituts");
  const a11y = await new AxeBuilder({ page }).analyze();
  expect(a11y.violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id + ": " + v.nodes.map(n => n.target.join(" ")).join(", "))).toEqual([]);
  expect(errors).toEqual([]);

  // Fortschritt in the A1 book shows the attempt (sync code removed so the app never calls the live server).
  await page.evaluate(() => { localStorage.removeItem("lb-sync"); localStorage.setItem("lb-onb", "1"); });
  await page.goto("/index.html?b=stw-a1#fortschritt");
  await expect(page.locator("#goethe-prog")).toContainText("83 / 100");
});

test("Modelltest A1: a scoring error can be retried", async ({ page }) => {
  let calls = 0;
  await page.route(API + "/exam/submit", route => { calls++; return route.fulfill({ status: calls === 1 ? 502 : 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
    body: JSON.stringify(calls === 1 ? { error: "ai", message: "Die automatische Bewertung ist gerade nicht erreichbar." } : RES("Omid Rahimi")) }); });
  await page.addInitScript(() => { if (!sessionStorage.getItem("x")) { sessionStorage.setItem("x", 1); localStorage.setItem("lb-goethe-a1", JSON.stringify({ name: "Omid Rahimi", h: {}, l: {}, w: {}, done: { h: 1, l: 1, s: 1 } })); } });
  await page.goto("/goethe-a1.html?fast=1#abgabe");
  await expect(page.locator(".warn")).toContainText("gerade nicht erreichbar");
  await page.locator("#retry").click();
  await expect(page.locator(".big")).toHaveText("83 / 100 · gut");
});

test("check page shows a Modelltest certificate", async ({ page }) => {
  await page.route(API + "/c/**", route => route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
    body: JSON.stringify({ ...CERT, kind: "exam", exam: "goethe-a1", name: "Sara Ahmadi", status: "valid", issuedBy: "exam" }) }));
  await page.goto("/verify.html?id=" + CERT.id);
  await expect(page.locator(".st")).toContainText("Verified");
  await expect(page.locator("#out")).toContainText("83 / 100 · gut");
  await expect(page.locator("#out")).toContainText("not an official Goethe-Institut certificate");
});

test("admin page: token, results with full names, revoke", async ({ page }) => {
  const rows = [{ id: "EX-1", exam: "goethe-a1-1", name: "Sara Ahmadi", created: Date.now(), total: 83, passed: true, praed: "gut", h: 13, l: 15, w: 11, s: 11, cert: CERT.id, certStatus: "valid" },
    { id: "EX-2", exam: "goethe-a1-1", name: "Omid Rahimi", created: Date.now() - 1e6, total: 41, passed: false, praed: "nicht bestanden", h: 8, l: 9, w: 5, s: 3, cert: null, certStatus: null }];
  let revoked = null;
  await page.route(API + "/**", route => { const r = route.request(), p = new URL(r.url()).pathname, h = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
    if (r.headers()["authorization"] !== "Bearer good-admin") return route.fulfill({ status: 401, headers: h, body: "{}" });
    if (p === "/admin/exams") return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ results: rows }) });
    if (p.startsWith("/revoke/")) { revoked = p.split("/").pop(); return route.fulfill({ status: 200, headers: h, body: "{}" }); }
    return route.fulfill({ status: 404, headers: h, body: "{}" }); });
  await page.goto("/admin.html");
  await page.fill("#k", "bad");
  await page.locator("#go").click();
  await expect(page.locator("#m")).toHaveText("Wrong admin token.");
  await page.fill("#k", "good-admin");
  await page.locator("#go").click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.locator("tbody tr").first()).toContainText("Sara Ahmadi");
  await expect(page.locator("tbody tr").first()).toContainText("passed");
  await page.locator("#p").selectOption("fail");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toContainText("Omid Rahimi");
  await page.locator("#p").selectOption("all");
  await page.locator(`[data-rv="${CERT.id}"]`).click();
  await page.locator(`[data-rv="${CERT.id}"]`).click();
  await expect(page.locator("tbody tr").first()).toContainText("revoked");
  expect(revoked).toBe(CERT.id);
});

test("only the A1 book links to the Goethe A1 mock exam", async ({ page }) => {
  await page.goto("/index.html?b=stw-a1#pruefung");
  await expect(page.locator("#goethe-a1")).toHaveAttribute("href", "goethe-a1.html");
  for (const b of ["stw-a2", "nw-b1"]) {
    await page.goto(`/index.html?b=${b}#pruefung`);
    await expect(page.locator(".sechead h2")).toBeVisible();
    await expect(page.locator("#goethe-a1")).toHaveCount(0);
  }
});
