import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Goethe A1 mock exam: full run in fast mode (no audio, short pauses).
test("Goethe A1 mock exam: all four parts, scoring and result", async ({ page }) => {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/goethe-a1.html?fast=1");
  await expect(page.locator("h1")).toHaveText("Modelltest A1");
  await page.evaluate(() => localStorage.setItem("lb-sync", JSON.stringify({ code: "LB-TEST-0000", v: 3, dirty: 0 })));
  const set = await (await page.request.get("/exams/goethe-a1/set1.json")).json();

  // Hören: answer every item correctly in the booklet, then submit the answer sheet.
  await page.locator('[data-go="hoeren"]').click();
  await page.locator("#hgo").click();
  // Fast mode runs the whole audio part in about a second, so answer on the answer sheet (3-minute transfer step).
  await expect(page.locator("#hsub")).toBeVisible({ timeout: 20000 });
  for (const t of set.hoeren.teile) for (const i of t.items.filter(i => i.n))
    await page.locator(`#ab-h-${i.n} button[data-k="${i.a}"]`).click();
  await expect(page.locator("#ab-h-15 button.on")).toHaveCount(1);
  await page.locator("#hsub").click();
  await expect(page.locator(".big")).toHaveText("15 / 15");
  await page.locator('[data-go="home"]').click();

  // Lesen + Schreiben: Lesen all correct, form 4 of 5 correct, a text for Teil 2.
  await page.locator('[data-go="lesen"]').click();
  await page.locator("#lgo").click();
  const L = set.lesen;
  for (const i of [...L.teil1.texts.flatMap(x => x.items), ...L.teil2.items, ...L.teil3.items].filter(i => i.n))
    await page.locator(`[data-s="l"][data-n="${i.n}"][data-v="${i.a}"]`).click();
  await page.fill("#f1", "Neapel");
  await page.fill("#f2", "Gartenstraße 7");
  await page.fill("#f3", "0176 / 552 31 90");
  await page.locator('input[name="f4"][value="1"]').check();
  await page.locator('input[name="f5"][value="1"]').check(); // wrong
  await page.fill("#w2", "Liebe Frau Schneider, es tut mir leid. Ich kann morgen nicht kommen, ich bin krank. Was sind die Hausaufgaben? Viele Grüße, Sara");
  await page.locator("#lsub").click();
  await expect(page.locator(".sec").first()).toHaveText("Schreiben · Teil 2");
  await expect(page.getByText("4 / 5 Punkte")).toBeVisible();
  for (const k of ["0", "1", "2"]) await page.locator(`.ch[data-k="${k}"] button[data-v="3"]`).click();
  await page.locator('.ch[data-k="k"] button[data-v="0.5"]').click();
  await expect(page.locator("#rsum")).toHaveText("Teil 2: 10 / 10 Punkte"); // 9.5 rounds up
  await page.locator("#rsave").click();

  // Sprechen: go through every step without a microphone, then rate.
  await page.locator('[data-go="sprechen"]').click();
  await page.locator("#sgo").click();
  for (let n = 0; n < 40; n++) {
    if (await page.locator("#rsave").count()) break;
    const card = page.locator("[data-c]").first();
    const skip = page.locator("[data-skip]");
    if (await card.count()) await card.click();
    else if (await skip.count()) await skip.click();
    else await page.waitForTimeout(50);
  }
  for (const k of ["a", "b", "c"]) await page.locator(`.ch[data-k="${k}"] button[data-v="1"]`).click();
  for (const k of ["q1", "q2", "b1", "b2"]) await page.locator(`.ch[data-k="${k}"] button[data-v="2"]`).click();
  for (const k of ["a1", "a2", "r1", "r2"]) await page.locator(`.ch[data-k="${k}"] button[data-v="0.5"]`).click();
  await expect(page.locator("#rsum")).toHaveText("Sprechen: 13 / 15 Punkte");
  await page.locator("#rsave").click();

  // Result: (15 + 15 + 14 + 13) × 1.66 = 94.62 → 95, sehr gut.
  await page.locator('[data-go="result"]').click();
  await expect(page.locator(".big")).toHaveText("95 / 100 · sehr gut");
  // Saved into the A1 book state (travels with the sync code to the teacher panel) and marked for upload.
  const saved = await page.evaluate(() => ({ g: JSON.parse(localStorage.getItem("stwa1-v1")).goethe, sy: JSON.parse(localStorage.getItem("lb-sync")) }));
  expect(saved.g.map(a => [a.p, a.h, a.l, a.w, a.s])).toEqual([[95, 15, 15, 14, 13]]);
  expect(saved.sy.dirty).toBe(1);
  await page.locator('[data-go="home"]').click();
  await expect(page.locator("table.res")).toContainText("95 Punkte");
  await page.locator('[data-go="result"]').click();
  const a11y = await new AxeBuilder({ page }).analyze();
  expect(a11y.violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id)).toEqual([]);
  expect(errors).toEqual([]);

  // Fortschritt in the A1 book shows the attempt (sync code removed so the app never calls the live server).
  await page.evaluate(() => { localStorage.removeItem("lb-sync"); localStorage.setItem("lb-onb", "1"); });
  await page.goto("/index.html?b=stw-a1#fortschritt");
  await expect(page.locator("#goethe-prog")).toContainText("95 / 100");
  await expect(page.locator("#goethe-prog")).toContainText("sehr gut");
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
