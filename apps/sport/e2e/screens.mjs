// Скріншоти Sport у трьох в'юпортах (uk, частина — en) + повний сценарій сесії: почати
// тренування → записати підхід → таймер відпочинку (+15 с, Далі) → диски → суперсет → завершення
// з RPE → Тренування з оновленою смугою тижня; плюс день плану й минуле тренування. Помилки
// консолі — у кінці (код 1).
// Потрібен запущений preview: `pnpm --filter @study/sport build && pnpm --filter @study/sport preview`
// Запуск (з кореня): BASE_URL=http://localhost:4460 OUT=artifacts/sport node apps/sport/e2e/screens.mjs
// Playwright — з кореня репозиторію або через NODE_PATH. ONLY=train,session — частина.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4460";
const OUT = process.env.OUT ?? "artifacts/sport";
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const want = (name) => !ONLY || ONLY.has(name);
const viewports = [
  { name: "compact", width: 390, height: 844, touch: true },
  { name: "landscape", width: 844, height: 390, touch: true },
  { name: "expanded", width: 1440, height: 900, touch: false },
];
const routes = [
  ["train", "/"],
  ["plan", "/#/plan"],
  ["analytics", "/#/analytics"],
  ["exercises", "/#/exercises"],
  ["settings", "/#/settings"],
];
const english = new Set(["train", "plan"]);

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const errors = [];

function watch(page, tag) {
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[${tag}] ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[${tag}] ${e.message}`));
}

async function ready(page) {
  await page.waitForSelector("h1", { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page
    .waitForFunction(() => !document.querySelector("[aria-busy='true'], [aria-busy='']"), null, {
      timeout: 20_000,
    })
    .catch(() => {});
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  const file = `${OUT}/${name}.png`;
  await page.screenshot({ path: file });
  console.log(file);
}

function check(cond, msg) {
  if (!cond) errors.push(msg);
}

for (const vp of viewports) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
  });
  // Перша сторінка засіює демо-базу (план + 20 тижнів) — один раз на контекст.
  for (const [name, path] of routes) {
    if (!want(name)) continue;
    for (const lang of english.has(name) ? ["uk", "en"] : ["uk"]) {
      const page = await context.newPage();
      watch(page, `${vp.name} ${name} ${lang}`);
      const url = new URL(path, BASE_URL);
      url.search = `?lang=${lang}`;
      await page.goto(url.toString(), { waitUntil: "networkidle" });
      await ready(page);
      await shot(page, `${name}.${vp.name}${lang === "en" ? ".en" : ""}`);
      if (name === "train" && lang === "uk" && vp.name === "compact") {
        await page.mouse.wheel(0, 700);
        await page.waitForTimeout(300);
        await shot(page, `train-scrolled.${vp.name}`);
      }
      await page.close();
    }
  }

  // День плану й минуле тренування.
  if (want("details")) {
    const page = await context.newPage();
    watch(page, `${vp.name} details`);
    await page.goto(`${BASE_URL}/?lang=uk#/plan`, { waitUntil: "networkidle" });
    await ready(page);
    await page
      .getByRole("link", { name: /Верх A/ })
      .first()
      .click();
    await ready(page);
    await shot(page, `plan-day.${vp.name}`);
    await page.goto(`${BASE_URL}/?lang=uk#/`, { waitUntil: "networkidle" });
    await ready(page);
    await page
      .getByRole("link", { name: /Останнє|Низ B|Верх B/ })
      .first()
      .click();
    await ready(page);
    await shot(page, `workout.${vp.name}`);
    await page.close();
  }

  // Сценарій сесії: почати → підхід → відпочинок → диски → суперсет → завершити.
  if (want("session")) {
    const page = await context.newPage();
    watch(page, `${vp.name} session`);
    await page.goto(`${BASE_URL}/?lang=uk#/`, { waitUntil: "networkidle" });
    await ready(page);
    // День «Верх A» через «⇄» (розминки, суперсет і дроп-сет — незалежно від дня тижня).
    await page.getByRole("button", { name: "Інший день або вільне тренування" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(400);
    await shot(page, `switch-day.${vp.name}`);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Верх A/ })
      .click();
    await page.waitForURL(/#\/session/);
    await ready(page);
    await page.getByRole("button", { name: "Підхід виконано" }).waitFor();
    await shot(page, `session.${vp.name}`);

    // Розминка не запускає таймер — записуємо, доки не стартує відпочинок.
    let resting = false;
    for (let i = 0; i < 5 && !resting; i++) {
      await page.getByRole("button", { name: "Підхід виконано" }).click();
      await page.waitForTimeout(500);
      resting = await page
        .getByRole("timer")
        .isVisible()
        .catch(() => false);
    }
    check(resting, `[${vp.name} session] rest timer did not start after logging sets`);
    await shot(page, `session-rest.${vp.name}`);
    const before = await page.getByRole("timer").getAttribute("aria-label");
    await page.getByRole("button", { name: "Плюс 15 секунд" }).click();
    await page.waitForTimeout(300);
    const after = await page.getByRole("timer").getAttribute("aria-label");
    check(before !== after, `[${vp.name} session] +15 s did not change the timer`);
    await page.getByRole("button", { name: "Далі" }).click();
    await page.waitForTimeout(400);

    // Диски: шторка на телефоні, блок у правій колонці на ПК.
    if (vp.name === "expanded") {
      await page
        .getByText(/Диски · /)
        .first()
        .waitFor();
    } else {
      await page.getByRole("button", { name: "Диски" }).click();
      await page.getByRole("dialog").waitFor();
      await page.waitForTimeout(500);
      await shot(page, `session-plates.${vp.name}`);
      await page.getByRole("button", { name: "Закрити" }).click();
      await page.waitForTimeout(400);
    }

    // Суперсет: вправа 5 (махи + згинання).
    if (vp.name === "expanded") {
      await page
        .getByRole("button", { name: /Махи гантелями/ })
        .first()
        .click();
    } else {
      await page.getByRole("tab", { name: /Вправа 5/ }).click();
    }
    await page.waitForTimeout(400);
    await shot(page, `session-superset.${vp.name}`);

    await page.goto(`${BASE_URL}/?lang=uk#/session/finish`);
    await ready(page);
    await page.getByRole("radio", { name: "8", exact: true }).click();
    await page.waitForTimeout(400);
    await shot(page, `finish.${vp.name}`);
    await page.getByRole("button", { name: "Зберегти" }).click();
    await page.waitForURL((u) => !u.hash.includes("session"));
    await ready(page);
    const text = (await page.locator("main").first().textContent()) ?? "";
    check(!/Продовжити ·/.test(text), `[${vp.name} session] workout is still active after finish`);
    await shot(page, `train-after.${vp.name}`);
    await page.close();
  }
  await context.close();
}
await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`${errors.length} error(s)`);
  process.exit(1);
}
console.log("no console errors");
