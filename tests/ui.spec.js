import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const ROUTES = ["start","woerter","karten","grammatik","uebungen","hoeren","lesen","schreiben","sprechen","dialog","tutor","satzlabor","aussprache","pruefung","fehlerbuch","fortschritt","zertifikat","persisch"];

// Open the app with optional saved progress; onboarding skipped unless asked for.
async function open(page, { state = {}, onboarding = false, hash = "start", extra = {}, book = "stw-a1", key = "stwa1" } = {}) {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(([st, ob, ex, bk, k]) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.clear();
      if (bk) localStorage.setItem("lb-book", bk);
      if (!ob) localStorage.setItem("lb-onb", "1");
      localStorage.setItem(k + "-v1", JSON.stringify(ob ? st : { onb: 1, ...st }));
      for (const [a, b] of Object.entries(ex)) localStorage.setItem(a, b);
      sessionStorage.setItem("seeded", "1");
    }
  }, [state, onboarding, extra, book, key]);
  await page.goto(`/#${hash}`);
  await page.waitForSelector("#app > *");
  return errors;
}
const go = async (page, r) => { await page.evaluate(h => { location.hash = h; }, r); await page.waitForTimeout(120); };

test("every section renders without script errors (chapters 1 and 12)", async ({ page }) => {
  const errors = await open(page);
  for (const ch of ["1", "12"]) {
    await page.selectOption("#chsel", ch);
    for (const r of ROUTES) { await go(page, r); await expect(page.locator("#app")).not.toBeEmpty(); }
  }
  expect(errors).toEqual([]);
});

test("grouped navigation shows the right sections", async ({ page, isMobile }) => {
  await open(page);
  const groups = isMobile ? page.locator("#bnav a") : page.locator("#side .sgh");
  await expect(groups).toHaveCount(5);
  await groups.filter({ hasText: "Üben" }).click();
  await expect(page.locator("#subnav a")).toHaveText(["Übungen", "Hören", "Schreiben", "Sprechen"]);
  await expect(page.locator("#subnav a.on")).toHaveAttribute("aria-current", "page");
});

test("mobile bottom bar never covers the page end", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await open(page);
  await expect(page.locator("#groups")).toBeHidden();
  for (const r of ["start", "uebungen", "fortschritt"]) {
    await go(page, r);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(150);
    const footer = await page.locator("footer").boundingBox();
    const bar = await page.locator("#bnav").boundingBox();
    expect(footer.y + footer.height).toBeLessThanOrEqual(bar.y + 1);
  }
});

test("continue card follows dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  const bg = await page.locator(".cont").evaluate(e => getComputedStyle(e).backgroundColor);
  expect(bg).not.toBe("rgb(255, 255, 255)");
});

test("progress counts mastery, not attempts", async ({ page }) => {
  await open(page);
  const ex = await page.evaluate(() => Object.fromEntries(NW.ch[1].exercises.map(e => ["1-" + e.id, 30])));
  await page.evaluate(ex => { const s = JSON.parse(localStorage.getItem("stwa1-v1")); s.ex = ex; s.gv = { 1: 1 }; s.ch = 1; localStorage.setItem("stwa1-v1", JSON.stringify(s)); }, ex);
  await page.reload(); await go(page, "uebungen");
  await expect(page.locator("#cpath .ps").filter({ hasText: "Übungen" })).not.toHaveClass(/\bok\b/);
  await expect(page.locator("#cpath .ps").filter({ hasText: "Grammatik" })).not.toHaveClass(/\bok\b/);
});

test("finishing chapter 12 offers a book review, not 'go to chapter 12'", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const c = NW.ch[12], s = JSON.parse(localStorage.getItem("stwa1-v1"));
    s.ch = 12; s.st = {}; s.ex = {}; s.lis = {}; s.rd = {};
    c.vocab.forEach((_, i) => s.st["12-" + i] = 3);
    c.exercises.forEach(e => s.ex["12-" + e.id] = 100);
    c.listen.forEach(L => s.lis["12-" + L.id] = 100);
    (c.reading || []).forEach(r => s.rd["12-" + r.id] = 100);
    s.wr = { 12: 0.9 }; s.dg = { 12: 90 }; s.gv = { 12: 1 };
    localStorage.setItem("stwa1-v1", JSON.stringify(s));
  });
  await page.reload();
  await expect(page.locator(".cont")).toContainText("finished the last lesson");
  await expect(page.locator(".cont")).not.toContainText("Go to Lektion 12");
});

test("wrong answers show the correct answer and an AI explain button", async ({ page }) => {
  await open(page);
  await go(page, "uebungen");
  await page.locator('[data-x="chk"]').click();
  await expect(page.locator(".fixsol, .opt button.ok, .sol:not(.hide), select.no").first()).toBeVisible();
  await expect(page.locator("[data-aix]")).toBeVisible();
});

test("onboarding traps keyboard focus and closes with Escape", async ({ page }) => {
  await open(page, { onboarding: true });
  await expect(page.locator(".ovl")).toBeVisible();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement.closest(".ovl"))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(page.locator(".ovl")).toHaveCount(0);
});

test.describe("KI-Tutor with a simulated Worker", () => {
  test("shows an answer", async ({ page }) => {
    await page.route("**/chat", r => r.fulfill({ json: { text: "**als** = einmal in der Vergangenheit.", remaining: 39 } }));
    await open(page, { hash: "tutor", extra: { "stwa1-tutor-url": "https://tutor.test" } });
    await page.fill("#tin", "Wann benutze ich als?");
    await page.click("#tsend");
    await expect(page.locator("#tlog .tm.m").last()).toContainText("einmal in der Vergangenheit");
  });
  test("quota error shows a message and Try again works", async ({ page }) => {
    let n = 0;
    await page.route("**/chat", r => (n++ === 0)
      ? r.fulfill({ status: 429, json: { error: "gemini_quota", message: "The free Gemini quota is used up for now." } })
      : r.fulfill({ json: { text: "Jetzt klappt es." } }));
    await open(page, { hash: "tutor", extra: { "stwa1-tutor-url": "https://tutor.test" } });
    await page.fill("#tin", "Hallo");
    await page.click("#tsend");
    await expect(page.locator("#tlog .tm.e")).toContainText("quota");
    await page.click("[data-rt]");
    await expect(page.locator("#tlog .tm.m").last()).toContainText("Jetzt klappt es");
  });
  test("network failure is reported", async ({ page }) => {
    await page.route("**/chat", r => r.abort("failed"));
    await open(page, { hash: "tutor", extra: { "stwa1-tutor-url": "https://tutor.test" } });
    await page.fill("#tin", "Hallo");
    await page.click("#tsend");
    await expect(page.locator("#tlog .tm.e")).toContainText("No connection");
  });
});

test("book viewer opens the learner's own PDF locally and jumps to chapter pages", async ({ page, browser }) => {
  // build a small 30-page test PDF (never a real textbook)
  const gen = await browser.newPage();
  await gen.setContent(Array.from({ length: 30 }, (_, i) => `<div style="page-break-after:always;font:40px sans-serif">PDF-Seite ${i + 1}</div>`).join(""));
  const pdf = await gen.pdf({ format: "A4" });
  await gen.close();
  await open(page, { hash: "grammatik" });
  await page.click("#bookbtn");
  await expect(page.locator("#book")).toBeVisible();
  await page.locator("#bkfile").setInputFiles({ name: "test.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.locator("#bkbody canvas")).toBeVisible({ timeout: 30_000 });
  const p0 = Number(await page.inputValue("#bkpg"));
  await page.click("#bknext");
  await expect(page.locator("#bkpg")).toHaveValue(String(p0 + 1));
  await page.click("[data-bk='kb']");
  await expect(page.locator("#bkfile")).toBeVisible(); // Kursbuch not chosen yet: asks for its own file
});

test("Sprechen has a third level and each item appears once", async ({ page, isMobile }) => {
  await open(page, { hash: "sprechen" });
  await expect(page.locator("#subsub a")).toHaveText(["Sprechaufgaben", "Dialogtraining", "Aussprache"]);
  await page.click("#subsub a:has-text('Dialogtraining')");
  await expect(page.locator("#subnav a.on")).toHaveText("Sprechen");
  await expect(page.locator("#subsub a.on")).toHaveText("Dialogtraining");
  const groups = isMobile ? "#bnav a" : "#side .sgh";
  await page.locator(groups).filter({ hasText: "Werkzeuge" }).click();
  await expect(page.locator("#subnav a")).toHaveText(["KI-Tutor", "Satzlabor", "Dari-Hilfe", "Einstellungen"]);
  // the chapter path is a tracker: no repeated menu links, only one "Weiter" link
  await page.locator(groups).filter({ hasText: "Lernen" }).click();
  expect(await page.locator("#cpath a").count()).toBeLessThanOrEqual(1);
});

test("switching main groups returns to the page you were on", async ({ page, isMobile }) => {
  await open(page);
  const groups = isMobile ? "#bnav a" : "#side .sgh";
  await page.locator(groups).filter({ hasText: "Lernen" }).click();
  await page.click("#subnav a:has-text('Grammatik')");
  await page.locator(groups).filter({ hasText: "Üben" }).click();
  await page.click("#subnav a:has-text('Sprechen')");
  await page.click("#subsub a:has-text('Aussprache')");
  await page.locator(groups).filter({ hasText: "Lernen" }).click();
  await expect(page).toHaveURL(/#grammatik$/);
  await page.locator(groups).filter({ hasText: "Üben" }).click();
  await expect(page).toHaveURL(/#aussprache$/);
});

test("Satzlabor: every structure filter works, a sentence can be built, tools respond", async ({ page }) => {
  const errors = await open(page, { hash: "satzlabor" });
  const n = await page.locator("[data-lf]").count();
  for (let i = 0; i < n; i++) { await page.locator("[data-lf]").nth(i).click(); await expect(page.locator("#labbox h3")).not.toBeEmpty(); }
  await page.locator('[data-lf="all"]').click();
  const words = await page.evaluate(() => NW.global.lab[0].t.map(x => x[0]));
  for (const w of words) await page.locator("#labbox .tiles button", { hasText: new RegExp(`^${w}$`) }).first().click();
  await page.locator('#labbox [data-x="c"]').click();
  await expect(page.locator("#labbox .result")).toHaveText("Richtig!");
  await expect(page.locator("#labbox .field")).toBeVisible();
  await page.fill("#zin", "aufstehen");
  await expect(page.locator("#zn")).toContainText("Ich stehe … auf");
  await page.fill("#zin", "besuchen");
  await expect(page.locator("#zn")).toContainText("not separable");
  const k = await page.locator("#kb .chip").count();
  for (let i = 0; i < k; i++) { await page.locator("#kb .chip").nth(i).click(); await expect(page.locator("#ko .tok").first()).toBeVisible(); }
  await page.locator("#mt [data-m]").nth(1).click();
  await expect(page.locator("#mt td").first()).not.toBeEmpty();
  expect(errors).toEqual([]);
});

test("first visit asks for a book, and the choice sticks", async ({ page }) => {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { localStorage.clear(); sessionStorage.setItem("seeded", "1"); } });
  await page.goto("/");
  await expect(page.locator(".ovl.bkp")).toBeVisible();
  await expect(page.locator(".ovl.bkp [data-book]")).toHaveCount(await page.evaluate(() => NW.books.length));
  await page.locator('[data-book="nw-b1"]').click();
  await page.waitForSelector("#app > *");
  await expect(page.locator("#bkpick")).toContainText("Netzwerk neu B1");
  await expect(page.locator("#chsel option").first()).toContainText("Kapitel 1");
  await page.reload();
  await page.waitForSelector("#app > *");
  await expect(page.locator(".ovl.bkp")).toHaveCount(0);
  await expect(page.locator("#bkpick")).toContainText("Netzwerk neu B1");
  expect(errors).toEqual([]);
});

for (const [book, key, unit] of [["stw-a1", "stwa1", "Lektion"], ["stw-a2", "stwa2", "Lektion"], ["nw-b1", "nwb1", "Kapitel"]]) {
  test(`${book}: every section renders without script errors`, async ({ page }) => {
    const errors = await open(page, { book, key });
    await expect(page.locator("#chsel option").first()).toContainText(`${unit} 1`);
    for (const r of ROUTES) { await go(page, r); await expect(page.locator("#app")).not.toBeEmpty(); }
    expect(errors).toEqual([]);
  });
}

test("existing Netzwerk B1 progress is kept (same storage key)", async ({ page }) => {
  await open(page, { book: "nw-b1", key: "nwb1", state: { ch: 5 } });
  await expect(page.locator("#chsel")).toHaveValue("5");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("nwb1-v1")).ch)).toBe(5);
});

test("switching books keeps each book's progress separate", async ({ page }) => {
  await open(page, { state: { ch: 3 } });
  await page.click("#bkpick");
  await page.locator('[data-book="stw-a2"]').click();
  await page.waitForSelector("#app > *");
  await expect(page.locator("#bkpick")).toContainText("Starten wir! A2");
  await page.click("#bkpick");
  await page.locator('[data-book="stw-a1"]').click();
  await page.waitForSelector("#app > *");
  await expect(page.locator("#chsel")).toHaveValue("3");
});

for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) test(`Arbeitsbuch tab: every A1 Lektion ${n} AB exercise can be solved to 100%`, async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop is enough for the content check");
  test.setTimeout(240000);
  const errors = await open(page, { hash: "uebungen", state: { ch: n } });
  await expect(page.locator("#chsel")).toHaveValue(String(n));
  await page.locator('#extab [data-tab="ab"]').click();
  const ab = await page.evaluate(n => NW.ch[n].ab.map(e => ({ id: e.id, type: e.type, model: e.model, items: e.items })), n);
  expect(ab.length).toBeGreaterThan(50);
  const bad = [];
  for (const e of ab) {
    await page.locator(`#exnav [data-e="${e.id}"]`).click();
    const box = page.locator("#exbox");
    if (e.type === "build") {
      for (let k = 0; k < e.items.length; k++)
        for (const w of e.items[k][1].split(" ")) await box.locator(`[data-p="${k}"] button`).filter({ hasText: new RegExp(`^${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).first().click();
    } else if (e.type === "write") await box.locator("textarea").fill(e.model);
    else if (e.type !== "repeat") await box.locator('[data-x="sol"]').click();
    await box.locator('[data-x="chk"]').click();
    const r = await box.locator(".result").textContent();
    if (!(e.type === "repeat" ? /Practised/ : /100%/).test(r)) bad.push(`${e.id}: ${r}`);
  }
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});

for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) test(`Arbeitsbuch tab: every A2 Lektion ${n} AB exercise can be solved to 100%`, async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop is enough for the content check");
  test.setTimeout(240000);
  const errors = await open(page, { hash: "uebungen", state: { ch: n }, book: "stw-a2", key: "stwa2" });
  await expect(page.locator("#chsel")).toHaveValue(String(n));
  await page.locator('#extab [data-tab="ab"]').click();
  const ab = await page.evaluate(n => NW.ch[n].ab.map(e => ({ id: e.id, type: e.type, model: e.model, items: e.items })), n);
  expect(ab.length).toBeGreaterThan(50);
  const bad = [];
  for (const e of ab) {
    await page.locator(`#exnav [data-e="${e.id}"]`).click();
    const box = page.locator("#exbox");
    if (e.type === "build") {
      for (let k = 0; k < e.items.length; k++)
        for (const w of e.items[k][1].split(" ")) await box.locator(`[data-p="${k}"] button`).filter({ hasText: new RegExp(`^${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).first().click();
    } else if (e.type === "write") await box.locator("textarea").fill(e.model);
    else if (e.type !== "repeat") await box.locator('[data-x="sol"]').click();
    await box.locator('[data-x="chk"]').click();
    const r = await box.locator(".result").textContent();
    if (!(e.type === "repeat" ? /Practised/ : /100%/).test(r)) bad.push(`${e.id}: ${r}`);
  }
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});

test("choosing a book works even when the link names another book (?b=)", async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { localStorage.clear(); localStorage.setItem("lb-onb", "1"); sessionStorage.setItem("seeded", "1"); } });
  await page.goto("/?b=stw-a1#uebungen");
  await page.waitForSelector("#app > *");
  await expect(page.locator("#bkpick")).toContainText("Starten wir! A1");
  await page.click("#bkpick");
  await page.locator('[data-book="stw-a2"]').click();
  await page.waitForSelector("#app > *");
  await expect(page.locator("#bkpick")).toContainText("Starten wir! A2");
  await expect(page.locator("#chsel option").first()).toContainText("Lektion 1");
  expect(await page.evaluate(() => NW.book.id)).toBe("stw-a2");
});

test("whole-book word list can show more than 300 words", async ({ page }) => {
  const errors = await open(page, { hash: "woerter" });
  await page.locator('[data-sc="book"]').click();
  await expect(page.locator("#vgrid .vc")).toHaveCount(300);
  await page.locator("#vmore").click();
  expect(await page.locator("#vgrid .vc").count()).toBeGreaterThan(300);
  expect(errors).toEqual([]);
});

test("after a wrong check, 'try the wrong ones again' clears only the wrong answers", async ({ page }) => {
  const errors = await open(page, { hash: "uebungen", state: { ch: 1 } });
  const id = await page.evaluate(() => NW.ch[1].exercises.find(e => e.type === "gap").id);
  await page.locator(`#exnav [data-e="${id}"]`).click();
  const box = page.locator("#exbox");
  await box.locator('[data-x="sol"]').click();
  await box.locator(".gap").first().fill("xyz");
  await box.locator('[data-x="chk"]').click();
  await expect(box.locator("[data-retry]")).toBeVisible();
  await box.locator("[data-retry]").click();
  await expect(box.locator(".gap").first()).toHaveValue("");
  expect(await box.locator(".gap").nth(1).inputValue()).not.toBe("");
  await expect(box.locator(".fixsol")).toHaveCount(0);
  await expect(box.locator(".rulebox")).toBeHidden();
  expect(errors).toEqual([]);
});

test("wide screens get a side menu that can be hidden and shown again", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  const errors = await open(page, { hash: "hoeren" });
  await expect(page.locator("#side")).toBeVisible();
  await expect(page.locator("#groups")).toBeHidden();
  await expect(page.locator("#side .ss.on")).toHaveText("Hören");
  await expect(page.locator("#crumb")).toContainText("Lektion 1");
  await page.locator("#side a", { hasText: "Grammatik" }).click();
  await expect(page).toHaveURL(/#grammatik/);
  await page.locator("#sidex").click();
  await expect(page.locator("#side")).toBeHidden();
  await expect(page.locator("#groups")).toBeVisible();
  await page.locator("#sideo").click();
  await expect(page.locator("#side")).toBeVisible();
  expect(errors).toEqual([]);
});

test("search finds a word and opens it in the word list", async ({ page }) => {
  const errors = await open(page, { hash: "start" });
  await page.keyboard.press("Control+k");
  await page.locator("#gsq").fill("Familie");
  await page.locator(".gsi", { hasText: "die Familie" }).first().click();
  await expect(page).toHaveURL(/#woerter/);
  await expect(page.locator("#vq")).toHaveValue(/Familie/);
  await expect(page.locator("#vgrid .vc").first()).toContainText("Familie");
  expect(errors).toEqual([]);
});

test("settings: theme, daily goal and language are saved", async ({ page }) => {
  const errors = await open(page, { hash: "einstellungen" });
  await page.locator('#sth [data-v="dark"]').click();
  expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe("dark");
  expect(await page.evaluate(() => localStorage.getItem("lb-theme"))).toBe("dark");
  await page.locator('#sgoal [data-v="20"]').click();
  await page.locator('#slang [data-v="en"]').click();
  await go(page, "start");
  await expect(page.locator(".band").first()).toContainText("of 20 minutes");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("stwa1-v1")).lang)).toBe("en");
  expect(errors).toEqual([]);
});

test("word list: sort and practise the filtered words as flashcards", async ({ page }) => {
  const errors = await open(page, { hash: "woerter" });
  await page.locator('#vgen [data-g="die"]').click();
  await page.locator("#vsort").selectOption("az");
  const n = await page.locator("#vgrid .vc").count();
  await expect(page.locator("#vprac")).toContainText(`${n} words`);
  await page.locator("#vprac").click();
  await expect(page).toHaveURL(/#karten/);
  await expect(page.locator("#fdeck")).toHaveValue("list");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("stwa1-v1")).deckIds.length)).toBe(n);
  expect(errors).toEqual([]);
});

test("feedback explains a wrong ending and links to the grammar", async ({ page }) => {
  const errors = await open(page, { hash: "start" });
  expect(await page.evaluate(() => whyWrong("schönen", "schönem"))).toContain("ending");
  expect(await page.evaluate(() => whyWrong("Entschuldigunx", "Entschuldigung"))).toContain("spelling");
  expect(await page.evaluate(() => whyWrong("den", "dem"))).toContain("article");
  expect(await page.evaluate(() => whyWrong("haus", "Haus"))).toContain("capital");
  expect(errors).toEqual([]);
});

test("start page: greeting, daily goal bar, three plan steps up front", async ({ page }) => {
  const errors = await open(page, { hash: "start" });
  await expect(page.locator(".hero .kicker")).toContainText("Starten wir!");
  await expect(page.locator(".hero .stat .mbar")).toHaveCount(1);
  const open3 = page.locator("#plan > .pl");
  expect(await open3.count()).toBeLessThanOrEqual(3);
  await expect(page.locator("#plan > .pl .num").first()).toHaveText("1");
  if (await page.locator(".plmore").count()) {
    await page.locator(".plmore summary").click();
    await expect(page.locator(".plmore .pl").first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("start page: three key numbers, more on demand; progress page shows this week", async ({ page }) => {
  const errors = await open(page, { hash: "start" });
  await expect(page.locator(".hero .stats.s3").first().locator(".stat")).toHaveCount(3);
  await expect(page.locator(".hero details.more .stat").first()).toBeHidden();
  await page.locator(".hero details.more summary").click();
  await expect(page.locator(".hero details.more .stat").first()).toBeVisible();
  await expect(page.locator(".areas .sk")).toHaveCount(6);
  await go(page, "fortschritt");
  await expect(page.locator("#app")).toContainText("This week");
  await expect(page.locator("#app")).toContainText("How are these numbers calculated?");
  expect(errors).toEqual([]);
});

test("laptop width shows a compact icon side menu; tablet width keeps the top menu", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop only");
  const errors = await open(page, { hash: "hoeren" });
  await expect(page.locator("#side")).toBeVisible();
  await expect(page.locator("#side .ss").first()).toBeHidden();
  await expect(page.locator("#subnav a.on")).toHaveText("Hören");
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(page.locator("#side")).toBeHidden();
  await expect(page.locator("#groups")).toBeVisible();
  expect(errors).toEqual([]);
});

test("search: arrow keys choose a result, Enter opens it, Tab stays inside, Escape closes", async ({ page }) => {
  const errors = await open(page, { hash: "start" });
  await page.keyboard.press("Control+k");
  await page.locator("#gsq").fill("Familie");
  await expect(page.locator(".gsi.sel")).toHaveCount(1);
  const second = await page.locator(".gsi").nth(1).innerText();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".gsi").nth(1)).toHaveClass(/sel/);
  for (let i = 0; i < 30; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement.closest(".ovl"))).toBe(true);
  await page.locator("#gsq").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".ovl.gs")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await page.locator("#gsq").fill("Familie");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".ovl.gs")).toHaveCount(0);
  expect(second.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("start page explains each recommendation and shows this week; progress shows trends", async ({ page }) => {
  const errors = await open(page, { hash: "start" });
  await expect(page.locator("#plan .why1").first()).toContainText("Why:");
  await expect(page.locator("#app")).toContainText("This week:");
  await go(page, "fortschritt");
  await expect(page.locator("#app")).toContainText("Activity over time");
  await expect(page.locator("#app")).toContainText("Proficiency over time");
  await expect(page.locator(".chart")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("settings: lesson audio can be saved for offline use and deleted", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop is enough");
  const errors = await open(page, { hash: "einstellungen" });
  await page.locator("#oflL").click();
  await expect(page.locator("#oflmsg")).toContainText("Saved", { timeout: 30000 });
  await expect(page.locator("#offst")).not.toContainText(/^0 of/);
  await page.locator("#oflD").click();
  await expect(page.locator("#offst")).toContainText(/^0 of/);
  expect(errors).toEqual([]);
});

test("grader: exact = correct, punctuation/capitals/umlaut spelling = almost, other letters = wrong", async ({ page }) => {
  const errors = await open(page, { hash: "start" });
  const g = (y, a) => page.evaluate(([y, a]) => grade(y, a).r, [y, a]);
  expect(await g("Ich komme aus Berlin", ["Ich komme aus Berlin."])).toBe("ok");
  expect(await g("  Ich  komme aus Berlin. ", ["Ich komme aus Berlin."])).toBe("ok");
  expect(await g("nimmst", ["nimmst", "nimmt"])).toBe("ok");
  expect(await g("Ja das stimmt", ["Ja, das stimmt."])).toBe("near");
  expect(await g("ich komme aus berlin", ["Ich komme aus Berlin."])).toBe("near");
  expect(await g("Muenchen", ["München"])).toBe("near");
  expect(await g("Strasse", ["Straße"])).toBe("near");
  expect(await g("den", ["dem"])).toBe("no");
  expect(await g("Ich gehe morgen in Schule.", ["Ich gehe morgen in die Schule."])).toBe("no");
  expect(await g("Berlin aus komme ich", ["Ich komme aus Berlin"])).toBe("no");
  expect(await g("", ["Hallo"])).toBe("no");
  expect(await g("Hallo", [""])).toBe("no");
  expect(errors).toEqual([]);
});

test("a gap with only a capital-letter slip is marked 'almost' with the reason", async ({ page }) => {
  const errors = await open(page, { hash: "uebungen", state: { ch: 1 } });
  const id = await page.evaluate(() => NW.ch[1].exercises.find(e => e.type === "gap" && /\{[A-ZÄÖÜ]/.test(e.text)).id);
  await page.locator(`#exnav [data-e="${id}"]`).click();
  const box = page.locator("#exbox");
  await box.locator('[data-x="sol"]').click();
  const gaps = box.locator(".gap");
  const n = await gaps.count();
  for (let i = 0; i < n; i++) { const v = await gaps.nth(i).inputValue(); if (/^[A-ZÄÖÜ]/.test(v)) { await gaps.nth(i).fill(v.toLowerCase()); break; } }
  await box.locator('[data-x="chk"]').click();
  await expect(box.locator(".gap.near")).toHaveCount(1);
  await expect(box.locator(".result")).toContainText("Check the capital letters");
  expect(errors).toEqual([]);
});

// Solve one exercise the way a learner would: from its data, without "Show solution".
async function solveLikeLearner(box, e, skip = -1) {
  const exact = s => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
  if (e.type === "gap") { const a = [...e.text.matchAll(/\{([^}]+)\}/g)].map(m => m[1].split("/")[0]); for (let i = 0; i < a.length; i++) if (i !== skip) await box.locator(".gap").nth(i).fill(a[i]); }
  else if (e.type === "choice") { const a = [...e.text.matchAll(/\[([^\]]+)\]/g)].map(m => m[1].split("|").find(o => o.endsWith("*")).slice(0, -1)); for (let i = 0; i < a.length; i++) if (i !== skip) await box.locator(".opt").nth(i).locator("button").filter({ hasText: exact(a[i]) }).first().click(); }
  else if (e.type === "match") { for (let i = 0; i < e.pairs.length; i++) if (i !== skip) await box.locator("select").nth(i).selectOption(e.pairs[i][1]); }
  else if (e.type === "order") { for (let i = 0; i < e.items.length; i++) await box.locator(`[data-o="${i}"]`).click(); }
  else if (e.type === "build") { for (let k = 0; k < e.items.length; k++) for (const w of e.items[k][1].split(" ")) await box.locator(`[data-p="${k}"] button`).filter({ hasText: exact(w) }).first().click(); }
  else if (e.type === "dict") { for (let i = 0; i < e.items.length; i++) if (i !== skip) await box.locator(`[data-di="${i}"]`).fill(e.items[i]); }
  else if (e.type === "write") await box.locator("textarea").fill(e.model);
}

test("learner journey: every exercise type, from a fresh state, solved without 'Show solution', then wrong → retry → right", async ({ page }) => {
  test.setTimeout(240000);
  const errors = await open(page, { hash: "uebungen", state: { ch: 1, exTab: "ab" }, book: "stw-a2", key: "stwa2" });
  const picks = await page.evaluate(() => { const out = {}; for (const n of Object.keys(NW.ch).map(Number).sort((a, b) => a - b)) for (const e of NW.ch[n].ab || []) if (!out[e.type]) out[e.type] = { n, e }; return out; });
  expect(Object.keys(picks).sort()).toEqual(["build", "choice", "dict", "gap", "match", "order", "repeat", "write"]);
  for (const [type, { n, e }] of Object.entries(picks)) {
    await page.locator("#chsel").selectOption(String(n));
    if (!(await page.locator('#extab [data-tab="ab"].on').count())) await page.locator('#extab [data-tab="ab"]').click();
    await page.locator(`#exnav [data-e="${e.id}"]`).click();
    const box = page.locator("#exbox");
    await expect(box.locator(".sol:not(.hide), .fixsol")).toHaveCount(0);           // nothing revealed before checking
    await solveLikeLearner(box, e);
    await box.locator('[data-x="chk"]').click();
    expect(await box.locator(".result").textContent(), `${type} ${e.id}`).toMatch(type === "repeat" ? /Practised/ : /100%/);
    if (["gap", "choice", "match", "dict"].includes(type)) {
      await box.locator('[data-x="rst"]').click();
      await solveLikeLearner(box, e, 0);                                              // leave the first item empty = wrong
      await box.locator('[data-x="chk"]').click();
      expect(await box.locator(".result").textContent(), `${type} wrong`).not.toMatch(/100%/);
      await box.locator("[data-retry]").click();
      await solveLikeLearner(box, e);
      await box.locator('[data-x="chk"]').click();
      expect(await box.locator(".result").textContent(), `${type} after retry`).toMatch(/100%/);
    }
  }
  expect(errors).toEqual([]);
});

test("grader: hyphens matter, apostrophes are only 'almost'", async ({ page }) => {
  const errors = await open(page, { hash: "start" });
  const g = (y, a) => page.evaluate(([y, a]) => grade(y, a).r, [y, a]);
  expect(await g("Bahn fahrt", ["Bahn-Fahrt"])).toBe("no");
  expect(await g("E Mail", ["E-Mail"])).toBe("no");
  expect(await g("gehts", ["geht's"])).toBe("near");
  expect(await g("E-Mail", ["E-Mail"])).toBe("ok");
  expect(errors).toEqual([]);
});

// Never create real certificates from tests: the registry and sync server are simulated.
async function mockRegistry(page, mode = "ok", db = {}) {
  const store = {};
  await page.route("https://lernbegleiter-certs.ighafoor0312.workers.dev/**", async route => {
    const req = route.request(), url = new URL(req.url());
    if (mode === "down") return route.abort();
    const h = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
    const send = (status, body) => route.fulfill({ status, headers: h, body: JSON.stringify(body) });
    if (req.method() === "POST" && url.pathname === "/sync/new") { db.code = "LB-TEST-2345"; db.v = 0; db.books = {}; return send(201, { code: db.code, v: 0 }); }
    const sm = url.pathname.match(/^\/sync\/(.+)$/);
    if (sm) {
      if (sm[1] !== db.code) return send(404, { error: "Code not found" });
      if (req.method() === "GET") return send(200, { v: db.v, books: db.books });
      const b = JSON.parse(req.postData()); if (b.base !== db.v) return send(409, { v: db.v, books: db.books });
      db.v++; db.books = b.books; return send(200, { v: db.v });
    }
    if (req.method() === "POST" && url.pathname === "/issue") {
      const b = JSON.parse(req.postData());
      const st = db.code === b.code && db.books && db.books[b.book.replace("-", "").replace("stw", "stw")];
      const key = { "stw-a1": "stwa1", "stw-a2": "stwa2", "nw-b1": "nwb1" }[b.book];
      const prog = db.books && db.books[key];
      if (!prog || !prog.exam || !prog.exam.length) return send(422, { error: "Not finished yet", missing: ["Final exam: no mock exam"] });
      const vals = Object.values(prog.ex || {}); const avg = Math.round(vals.reduce((a, x) => a + x, 0) / (vals.length || 1));
      const id = `LB-${b.book.slice(-2).toUpperCase()}-20261218-TEST${Object.keys(store).length}A`.slice(0, 21);
      store[id] = { id, name: b.name, book: b.book, level: avg >= 95 ? "Excellence" : avg >= 80 ? "Achievement" : "Completed", avg, lessons: 12, date: "18.12.2026", status: "valid", revokedAt: null };
      return send(201, store[id]);
    }
    const m = url.pathname.match(/^\/c\/(.+)$/);
    if (m) { const r = store[m[1]] || (m[1] === "LB-A2-20261218-REVOKD" ? { id: m[1], name: "Old Name", book: "stw-a2", level: "Completed", avg: 70, lessons: 12, date: "01.12.2026", status: "revoked" } : null);
      return send(r ? 200 : 404, r || { error: "Not found" }); }
    return send(404, {});
  });
  return store;
}

test("certificate: locked until the book is finished, then claim and show it", async ({ page }) => {
  const store = await mockRegistry(page);
  const errors = await open(page, { hash: "zertifikat", book: "stw-a2", key: "stwa2" });
  await expect(page.locator("#cert")).toContainText("Finish the whole book");
  await expect(page.locator(".csteps li")).toHaveCount(7);
  await expect(page.locator("#certc")).toHaveCount(0);
  await page.evaluate(() => {
    const S = JSON.parse(localStorage.getItem("stwa2-v1"));
    Object.assign(S, { st: {}, rc: {}, box: {}, ex: {}, lis: {}, rd: {}, wr: {}, dg: {}, gv: {} });
    for (const n of Object.keys(NW.ch)) {
      const c = NW.ch[n];
      c.vocab.forEach((v, i) => { const id = n + "-" + i; S.st[id] = 3; S.rc[id] = ["2026-11-01", "2026-11-10"]; S.box[id] = 5; });
      c.exercises.concat(c.ab || []).forEach(e => { S.ex[n + "-" + e.id] = 97; });
      c.listen.forEach(t => { S.lis[n + "-" + t.id] = 100; });
      (c.reading || []).forEach(t => { S.rd[n + "-" + t.id] = 100; });
      S.wr[n] = 1; S.dg[n] = 100; S.gv[n] = 1;
    }
    S.exam = [{ d: "2026-12-01", chs: "1,2", p: 85, parts: { Lesen: [9, 10], "Hören": [8, 10] }, min: 30 }];
    localStorage.setItem("stwa2-v1", JSON.stringify(S));
  });
  await page.reload();
  await page.waitForSelector("#cert");
  await expect(page.locator("#cert")).toContainText("Book Excellence");
  await expect(page.locator("#certc")).toBeDisabled();
  await page.locator("#certn").fill("Abbas Testname");
  await page.locator("#certc").click();
  await expect(page.locator("#cert .czn")).toHaveText("Abbas Testname");
  await expect(page.locator("#cert .czseal")).toContainText("Premium");
    await expect(page.locator("#cert .czf")).toContainText("Not an official language certificate");
  await expect(page.locator("#cert .czq svg")).toHaveCount(1);
  expect(await page.locator("#cert .cz").innerText()).not.toMatch(/[\u0600-\u06FF]/);
  await expect(page.locator("#certp")).toBeVisible();
  await expect(page.locator("#cert")).toContainText("Registered online");
  await expect(page.locator("#certr")).toHaveCount(0);
  expect(Object.keys(store).length).toBe(1);
  const url = await page.evaluate(() => certURL(JSON.parse(localStorage.getItem("stwa2-v1")).cert));
  expect(url).toMatch(/verify\.html\?id=LB-/);
  await page.goto("/" + url.slice(url.indexOf("verify.html")));
  await expect(page.locator(".st")).toHaveText(/Verified/);
  await expect(page.locator(".nm")).toHaveText("Abbas Testname");
  await page.goto("/verify.html?id=LB-A2-20261218-ZZZZZZ");
  await expect(page.locator(".st")).toHaveText(/Not found/);
  await page.goto("/verify.html?id=LB-A2-20261218-REVOKD");
  await expect(page.locator(".st")).toHaveText(/Revoked/);
  expect(errors).toEqual([]);
});

test("certificate: without the registry it is saved locally and can be registered later", async ({ page }) => {
  await mockRegistry(page, "down");
  await open(page, { hash: "zertifikat", book: "stw-a2", key: "stwa2" });
  await page.evaluate(() => {
    const S = JSON.parse(localStorage.getItem("stwa2-v1"));
    S.cert = { id: "LB-STW-A2-20261218-ABCD", name: "Offline Learner", level: "Achievement", date: "18.12.2026", book: "stw-a2", avg: 88, lessons: 12, srv: false };
    S.ex = { "1-a": 88 }; S.box = { "1-0": 3 }; S.exam = [{ d: "2026-12-01", chs: "1", p: 85, parts: { Lesen: [9, 10], "Hören": [8, 10] }, min: 30 }];
    localStorage.setItem("stwa2-v1", JSON.stringify(S));
  });
  await page.reload();
  await page.waitForSelector("#cert");
  await expect(page.locator("#cert")).toContainText("not yet registered online");
  await page.locator("#certr").click();
  await expect(page.locator("#certr")).toHaveText("Register online");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mockRegistry(page);
  await page.locator("#certr").click();
  await expect(page.locator("#cert")).toContainText("Registered online");
});

test("accessibility: no serious or critical axe violations on the main pages", async ({ page }) => {
  test.setTimeout(120000);
  await open(page, { hash: "start" });
  const found = [];
  for (const r of ["start", "woerter", "uebungen", "hoeren", "fortschritt", "zertifikat", "einstellungen"]) {
    await go(page, r);
    const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    for (const v of res.violations.filter(v => ["serious", "critical"].includes(v.impact)))
      found.push(`${r}: ${v.id} (${v.impact}) ×${v.nodes.length} · ${v.nodes.slice(0, 2).map(n => n.target.join(" ")).join(" | ")}`);
  }
  expect(found).toEqual([]);
});

// Tests use their own admin password: the page's password hash is swapped on the fly (the real one is not in the repo).
async function adminPage(page) {
  const crypto = await import("node:crypto");
  const h = crypto.createHash("sha256").update("test-pass").digest("hex");
  await page.route(u => u.pathname === "/" || u.pathname.endsWith("/index.html"), async route => {
    const r = await route.fetch(); let body = await r.text();
    body = body.replace(/ADMIN_H='[0-9a-f]{64}'/, `ADMIN_H='${h}'`);
    await route.fulfill({ response: r, body });
  });
  await page.addInitScript(() => { localStorage.setItem("lb-onb", "1"); localStorage.setItem("lb-book", "stw-a1"); });
}

test("admin can issue a real certificate with the admin token; check page says issued by the administrator", async ({ page }) => {
  await adminPage(page);
  const rec = { id: "LB-A1-20261219-ADM123", name: "Ali Test", book: "stw-a1", level: "Achievement", avg: 88, lessons: 12, date: "19.12.2026", status: "valid", revokedAt: null, issuedBy: "admin" };
  let auth = null, sent = null;
  await page.route("https://lernbegleiter-certs.ighafoor0312.workers.dev/**", async route => {
    const u = new URL(route.request().url());
    if (u.pathname === "/admin/issue") {
      auth = route.request().headers()["authorization"]; sent = route.request().postDataJSON();
      if (auth !== "Bearer good-token") return route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"Unauthorized"}' });
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(rec) });
    }
    if (u.pathname === "/c/" + rec.id) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rec) });
    return route.fulfill({ status: 404, body: "{}" });
  });
  await page.goto("/?admin=1#zertifikat");
  await page.locator("#admpw").fill("test-pass");
  await page.locator("#admgo").click();
  await page.locator("#cdn").fill("Ali Test");
  await page.locator("#cdt").fill("bad-token");
  await page.locator("#cdi").click();
  await expect(page.locator("#cdimsg")).toHaveText("Wrong admin token.");
  await page.locator("#cdt").fill("good-token");
  await page.locator("#cdi").click();
  await expect(page.locator("#cdimsg")).toContainText(rec.id);
  expect(sent).toEqual({ name: "Ali Test", book: "stw-a1", level: "Achievement" });
  await expect(page.locator("#cdv .czn")).toHaveText("Ali Test");
  await expect(page.locator("#cdv .czwm")).toHaveCount(0);
  const url = await page.evaluate(() => certURL(window._cissued));
  expect(url).toMatch(/verify\.html\?id=LB-A1-20261219-ADM123$/);
  await page.goto("/verify.html?id=" + rec.id);
  await expect(page.locator(".st")).toHaveText(/Verified/);
  await expect(page.locator("#out")).toContainText("issued directly by the Lernbegleiter administrator");
});

test("admin preview needs the password; samples are marked and their QR says SAMPLE", async ({ page }) => {
  await adminPage(page);
  await page.goto("/?admin=1#zertifikat");
  await page.waitForSelector("#admpw");
  await expect(page.locator("#cdn")).toHaveCount(0);
  await page.locator("#admpw").fill("wrong");
  await page.locator("#admgo").click();
  await expect(page.locator("#admmsg")).toHaveText("Wrong password.");
  await page.locator("#admpw").fill("test-pass");
  await page.locator("#admgo").click();
  await expect(page.locator("#cdv .czn")).toHaveText("Sample Learner");
  await page.locator("#cdn").fill("Test Admin");
  await page.locator("#cdl").selectOption("Excellence");
  await expect(page.locator("#cdv .czn")).toHaveText("Test Admin");
  await expect(page.locator("#cdv .czseal")).toContainText("Premium");
  await expect(page.locator("#cdv .czwm")).toHaveText("SAMPLE");
  await expect(page.locator("#cdv .czq svg")).toHaveCount(1);
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem("stwa1-v1") || "{}").cert) || null)).toBeNull();
  const url = await page.evaluate(() => certURL(certDemo()));
  expect(url).toMatch(/verify\.html\?sample=1$/);
  await page.reload();
  await expect(page.locator("#cdv .czn")).toHaveText("Sample Learner");   // password remembered: preview opens without asking
  await expect(page.locator("#admpw")).toHaveCount(0);
  await page.goto("/verify.html?sample=1");
  await expect(page.locator(".st")).toHaveText(/Sample/);
});

test("check page: only registered certificates verify; old-style and bare links do not", async ({ page }) => {
  await page.goto("/verify.html?id=LB-STW-A2-20261218-ABCD&n=Someone&b=stw-a2&l=Excellence&d=18.12.2026&a=97&k=12&c=XYZ");
  await expect(page.locator(".st")).toHaveText(/Not registered/);
  await expect(page.locator(".nm")).toHaveCount(0);
  await page.goto("/verify.html");
  await expect(page.locator(".st")).toHaveText(/No certificate/);
});

test("certificate is easy to find: menu entry, Start card and Fortschritt link", async ({ page, isMobile }) => {
  const errors = await open(page, { hash: "start" });
  await expect(page.locator('#app a[href="#zertifikat"]').first()).toBeVisible();
  expect(await page.locator('a[href="#zertifikat"]').count()).toBeGreaterThan(1);
  await expect(page.locator("#app")).toContainText("steps done");
  await page.locator('#app a[href="#zertifikat"]').first().click();
  await expect(page.locator("#app h2").first()).toContainText("Zertifikat");
  await expect(page.locator(".cmedal")).toHaveCount(3);
  await page.locator('.csteps a[href="#karten"]').click();
  await expect(page).toHaveURL(/#karten/);
  expect(errors).toEqual([]);
});

// Simulated sync server: two "devices" share one personal code.
async function mockSync(page, db) {
  await page.route("https://lernbegleiter-certs.ighafoor0312.workers.dev/sync/**", async route => {
    const req = route.request(), url = new URL(req.url()), h = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
    if (req.method() === "POST" && url.pathname === "/sync/new") { db.code = "LB-TEST-2345"; db.v = 0; db.books = {}; return route.fulfill({ status: 201, headers: h, body: JSON.stringify({ code: db.code, v: 0 }) }); }
    const code = url.pathname.split("/").pop();
    if (code !== db.code) return route.fulfill({ status: 404, headers: h, body: JSON.stringify({ error: "Code not found" }) });
    if (req.method() === "GET") return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ v: db.v, books: db.books }) });
    const b = JSON.parse(req.postData());
    if (b.base !== db.v) return route.fulfill({ status: 409, headers: h, body: JSON.stringify({ v: db.v, books: db.books }) });
    db.v++; db.books = b.books; db.puts = (db.puts || 0) + 1;
    return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ v: db.v }) });
  });
}

test("personal code: save progress on one device and load it on another", async ({ browser }) => {
  const db = {};
  const a = await browser.newPage(); await mockSync(a, db);
  await open(a, { hash: "einstellungen", book: "stw-a2", key: "stwa2" });
  await a.evaluate(() => { const S = JSON.parse(localStorage.getItem("stwa2-v1")); S.box = { "1-0": 4, "1-1": 2 }; S.ex = { "1-a": 90 }; localStorage.setItem("stwa2-v1", JSON.stringify(S)); });
  await a.reload(); await a.waitForSelector("#sync-new");
  await a.locator("#sync-new").click();
  await expect(a.locator("#sync-code")).toHaveText("LB-TEST-2345");
  expect(db.books.stwa2.box["1-0"]).toBe(4);
  const b = await browser.newPage(); await mockSync(b, db);
  await open(b, { hash: "einstellungen", book: "stw-a2", key: "stwa2" });
  await b.locator("#sync-in").fill("LB-WXYZ-2345");
  await b.locator("#sync-use").click();
  await expect(b.locator("#sync-msg")).toContainText("not found");
  await b.locator("#sync-in").fill("lb test 2345");
  await b.locator("#sync-use").click();
  await expect(b.locator("#sync-code")).toHaveText("LB-TEST-2345");
  expect(await b.evaluate(() => JSON.parse(localStorage.getItem("stwa2-v1")).box["1-0"])).toBe(4);
  await a.close(); await b.close();
});

// Classes: a simulated server for the join flow and the teacher panel.
async function mockClasses(page, db) {
  await page.route("https://lernbegleiter-certs.ighafoor0312.workers.dev/**", async route => {
    const req = route.request(), p = new URL(req.url()).pathname;
    const h = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
    const send = (status, body) => route.fulfill({ status, headers: h, body: JSON.stringify(body) });
    const body = () => JSON.parse(req.postData() || "{}");
    if (p === "/sync/new") { db.code = "LB-TEST-2345"; db.v = 0; return send(201, { code: db.code, v: 0 }); }
    if (p.startsWith("/sync/")) { if (req.method() === "GET") return send(200, { v: db.v, books: db.books || {} }); const b = body(); db.v++; db.books = b.books; return send(200, { v: db.v }); }
    if (p === "/class/join") { const b = body(); if (b.class !== "KL-AB23") return send(404, { error: "Class not found" }); db.member = b; return send(200, { id: "KL-AB23", name: "A2 Abendkurs", display: b.name }); }
    if (p === "/class/leave") { db.member = null; return send(200, { ok: true }); }
    if (p === "/class/KL-AB23/homework") { if (req.method() !== "POST" || !(body() || {}).code) return send(401, {}); db.hwCode = body().code; return send(200, { homework: db.hw || [] }); }
    if (p === "/t/classes/KL-AB23/homework") { if (req.headers()["authorization"] !== "Bearer good-key") return send(401, {}); db.newHw = body(); return send(201, { id: "HW-NEW", ...db.newHw }); }
    if (p.startsWith("/t/")) {
      if (req.headers()["authorization"] !== "Bearer good-key") return send(401, { error: "Teacher key needed" });
      if (p === "/t/classes" && req.method() === "POST") return send(201, { id: "KL-NEW2", name: body().name, students: 0 });
      if (p === "/t/classes") return send(200, { classes: [{ id: "KL-AB23", name: "A2 Abendkurs", created: 1, students: 1 }] });
      if (p === "/t/classes/KL-AB23") return send(200, { id: "KL-AB23", name: "A2 Abendkurs", students: [
        { mid: "m1", name: "Sara K.", joined: 1, synced: Date.now(), books: { "stw-a2": { lessonsTouched: 3, lessonsTotal: 12, words: 120, mastered: 40, vocab: 1006, exDone: 80, exTotal: 950, avg: 84, lis: 5, lisTotal: 36, rd: 2, rdTotal: 24, days7: 4, min7: 95, weak: [{ tag: "dativ", pct: 41, n: 22 }], exam: 72, exams: [{ d: "2026-12-10", p: 72 }], cert: null, mistakes: 6 } } },
        { mid: "m2", name: "Omid R.", joined: 1, synced: Date.now() - 10 * 864e5, books: { "stw-a1": { lessonsTouched: 0, lessonsTotal: 12, words: 0, mastered: 0, vocab: 900, exDone: 0, exTotal: 900, avg: null, lis: 0, lisTotal: 30, rd: 0, rdTotal: 20, days7: 0, min7: 0, weak: [], exam: null, exams: [], cert: null, mistakes: 0, goethe: [{ d: "18.12.2026", p: 55, h: 9, l: 10, w: 8, s: 6 }, { d: "19.12.2026", p: 83, h: 13, l: 13, w: 12, s: 12 }], goetheBest: 83 } } }],
        homework: [{ id: "HW-1", book: "stw-a2", lesson: 3, parts: ["ex", "words"], note: "Bring questions", due: "2026-01-05", created: 1, title: "Familie und Freunde",
          students: { m1: { pct: 100, parts: { ex: [73, 73], words: [58, 58] } }, m2: { pct: 20, parts: { ex: [10, 73], words: [5, 58] }, exPass: 4 } } }] });
    }
    return send(404, {});
  });
}

test("class: a student joins with a class code from a link and can leave", async ({ page }) => {
  const db = {};
  await mockClasses(page, db);
  await page.addInitScript(() => { localStorage.setItem("lb-onb", "1"); localStorage.setItem("lb-book", "stw-a2"); });
  await page.goto("/?class=KL-AB23");
  await expect(page.locator("#cls-code")).toHaveValue("KL-AB23");
  await page.locator("#cls-join").click();
  await expect(page.locator("#cls-msg")).toContainText("Type your name");
  await page.locator("#cls-name").fill("Sara K.");
  await page.locator("#cls-join").click();
  await expect(page.locator("#classcard")).toContainText("A2 Abendkurs");
  expect(db.member.code).toBe("LB-TEST-2345");      // a personal code was created and used
  await expect(page.locator("#synccard")).toContainText("LB-TEST-2345");
  await page.goto("/#start");
  await expect(page.locator("#klwhat")).toBeVisible();
  await page.locator("#klwhat").click();
  await expect(page.getByRole("dialog", { name: "What does my teacher see?" })).toContainText("Never shared");
  await page.keyboard.press("Escape");
  await expect(page.locator(".klm")).toHaveCount(0);
  await page.goto("/#einstellungen");
  await page.locator("#cls-leave").click();
  await page.locator("#cls-leave").click();
  await expect(page.locator("#cls-join")).toBeVisible();
  expect(db.member).toBeNull();
  await page.goto("/#start");
  await page.locator("#kljoin").click();
  await expect(page.locator("#cls-code")).toBeFocused();
});

test("teacher panel: key needed, class overview, details, sorting", async ({ page }) => {
  await mockClasses(page, {});
  await page.goto("/teacher.html");
  await page.locator("#k").fill("bad");
  await page.locator("#go").click();
  await expect(page.locator("#m")).toHaveText("Wrong teacher key.");
  await page.locator("#k").fill("good-key");
  await page.locator("#go").click();
  await page.locator('[data-c="KL-AB23"]').click();
  await expect(page.locator("tr.st")).toHaveCount(2);
  await expect(page.locator(".kpi").nth(2)).toContainText("1");           // one inactive student
  await expect(page.locator("tr.st").first()).toContainText("Omid R.");   // sorted by name
  await page.locator("tr.st", { hasText: "Sara K." }).click();
  await expect(page.locator("tr.det")).toContainText("Dativ");
  await expect(page.locator("tr.det")).toContainText("72%");
  await expect(page.locator("tr.st", { hasText: "Omid R." })).toContainText("83/100");   // best Goethe A1 mock exam
  await page.locator("tr.st", { hasText: "Omid R." }).click();
  const gd = page.locator("tr.det", { hasText: "Modelltest A1" });
  await expect(gd).toHaveCount(1);                                         // only for the A1 book row
  await expect(gd).toContainText("19.12.2026: 83/100 passed");
  await expect(gd).toContainText("18.12.2026: 55/100 not passed");
  await page.locator("tr.st", { hasText: "Omid R." }).click();
  await page.locator('th[data-k="avg"]').click();
  await expect(page.locator("tr.st").first()).toContainText("Sara K.");
  await expect(page.locator("#cls")).toContainText("?class=KL-AB23");
  await expect(page.locator("#cpm")).toBeVisible();
  expect(await page.evaluate(() => typeof joinMsg)).toBe("undefined");   // page code stays private to its scope
  await page.locator(".leg summary").click();
  await expect(page.locator(".leg dl")).toContainText("Red after 7 days");
  await page.reload();                                                     // key remembered
  await expect(page.locator('[data-c="KL-AB23"]')).toBeVisible();
});

test("homework: students see it on Start with progress, and Start opens the lesson", async ({ page }) => {
  const db = { hw: [
    { id: "HW-1", book: "stw-a2", lesson: 3, parts: ["ex", "words"], note: "Bring questions", due: "2099-01-01", created: 1 },
    { id: "HW-2", book: "stw-a1", lesson: 5, parts: ["lis"], note: "", due: "2000-01-01", created: 2 }] };
  await mockClasses(page, db);
  await page.addInitScript(() => {
    localStorage.setItem("lb-onb", "1"); localStorage.setItem("lb-book", "stw-a2");
    localStorage.setItem("lb-class", JSON.stringify({ id: "KL-AB23", name: "A2 Abendkurs", display: "Sara" }));
    localStorage.setItem("stwa2-v1", JSON.stringify({ box: { "3-0": 1, "3-1": 2 } }));
    localStorage.setItem("lb-sync", JSON.stringify({ code: "LB-AAAA-BBBB", v: 1 }));
  });
  await page.goto("/#start");
  await expect(page.locator(".hwc")).toContainText("Homework");
  expect(db.hwCode).toBe("LB-AAAA-BBBB");                                      // fetched with the personal code
  await expect(page.locator(".hwc")).toContainText("Status unavailable");       // other book, never opened
  await expect(page.locator(".hwc")).toContainText("Words 2/");
  await expect(page.locator(".hwc")).toContainText("Bring questions");
  await expect(page.locator(".hwc")).toContainText("Starten wir! A1");          // other book
  await expect(page.locator("[data-hwbook]")).toBeVisible();
  await page.locator('[data-hwgo="HW-1"]').click();
  await expect(page).toHaveURL(/#uebungen/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("stwa2-v1")).ch)).toBe(3);
});

test("homework: finished homework from another book stays marked done", async ({ page }) => {
  const db = { hw: [{ id: "HW-2", book: "stw-a1", lesson: 5, parts: ["lis"], note: "", due: "2000-01-01", created: 2 }] };
  await mockClasses(page, db);
  await page.addInitScript(() => {
    localStorage.setItem("lb-onb", "1"); localStorage.setItem("lb-book", "stw-a2");
    localStorage.setItem("lb-class", JSON.stringify({ id: "KL-AB23", name: "A2 Abendkurs", display: "Sara" }));
    localStorage.setItem("lb-sync", JSON.stringify({ code: "LB-AAAA-BBBB", v: 1 }));
    localStorage.setItem("lb-hwc", JSON.stringify({ "HW-2": { parts: { lis: [3, 3] }, pct: 100, at: 1 } }));   // saved while A1 was open
  });
  await page.goto("/#start");
  await expect(page.locator(".hwc")).toContainText("all done");
  await expect(page.locator(".hwc")).toContainText("Listening 3/3");
  await expect(page.locator("[data-hwbook]")).toHaveCount(0);
});

test("homework: progress made in a book is remembered after switching to another book", async ({ page }) => {
  const db = { hw: [{ id: "HW-9", book: "stw-a2", lesson: 3, parts: ["words"], note: "", due: "2099-01-01", created: 1 }] };
  await mockClasses(page, db);
  await page.addInitScript(() => {
    localStorage.setItem("lb-onb", "1"); localStorage.setItem("lb-book", "stw-a2");
    localStorage.setItem("lb-class", JSON.stringify({ id: "KL-AB23", name: "A2 Abendkurs", display: "Sara" }));
    localStorage.setItem("lb-sync", JSON.stringify({ code: "LB-AAAA-BBBB", v: 1 }));
    localStorage.setItem("lb-hw", JSON.stringify({ at: Date.now(), list: [{ id: "HW-9", book: "stw-a2", lesson: 3, parts: ["words"], note: "", due: "2099-01-01", created: 1 }] }));
  });
  await page.addInitScript(() => localStorage.setItem("stwa2-v1", JSON.stringify({ ch: 3, deck: "all" })));
  await page.goto("/#karten");                       // straight to practice, never via Start
  await page.waitForTimeout(500);
  await page.keyboard.press("Space");
  await page.keyboard.press("3");

  await expect.poll(async () => page.evaluate(() => { const c = JSON.parse(localStorage.getItem("lb-hwc") || "{}")["HW-9"]; return c ? c.parts.words[0] : -1; })).toBeGreaterThan(0);
});

test("homework: due labels use calendar days, whatever the time of day", async ({ page }) => {
  const day = o => { const x = new Date(); x.setDate(x.getDate() + o); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const db = { hw: [0, 1, -1].map((o, i) => ({ id: "HW-" + i, book: "stw-a2", lesson: 3 + i, parts: ["lis"], note: "", due: day(o), created: i })) };
  await mockClasses(page, db);
  await page.addInitScript(() => {
    localStorage.setItem("lb-onb", "1"); localStorage.setItem("lb-book", "stw-a2");
    localStorage.setItem("lb-class", JSON.stringify({ id: "KL-AB23", name: "A2 Abendkurs", display: "Sara" }));
    localStorage.setItem("lb-sync", JSON.stringify({ code: "LB-AAAA-BBBB", v: 1 }));
  });
  await page.goto("/#start");
  const items = page.locator(".hwi");
  await expect(items).toHaveCount(3);
  await expect(page.locator(".hwc")).toContainText("1 day late");
  await expect(page.locator(".hwc")).toContainText("due today");
  await expect(page.locator(".hwc")).toContainText("due tomorrow");
});

test("homework: teacher sets homework and sees who is done", async ({ page }) => {
  const db = {};
  await mockClasses(page, db);
  await page.addInitScript(() => localStorage.setItem("lb-teacher", "good-key"));
  await page.goto("/teacher.html");
  await page.locator('[data-c="KL-AB23"]').click();
  await expect(page.locator(".hw")).toContainText("Lektion 3 · Familie und Freunde");
  await expect(page.locator(".hw")).toContainText("1 of 2 done");
  await expect(page.locator(".hw")).toContainText("1 late");
  await page.locator('[data-hwo="HW-1"]').click();
  await expect(page.locator(".hwr").first()).toContainText("Omid R.");          // least done first
  await expect(page.locator(".hwr").first()).toContainText("Exercises 10/73 (4 passed)");
  await page.locator(".hwnew summary").click();
  await page.locator("#hwl").selectOption("4");
  await page.locator('.hwparts input[value="lis"]').check();
  await page.locator("#hwn").fill("Until Thursday");
  await page.locator("#hwadd").click();
  await expect.poll(() => db.newHw && db.newHw.lesson).toBe(4);
  expect(db.newHw).toMatchObject({ book: "stw-a2", parts: ["ex", "words", "lis"], note: "Until Thursday" });
});
