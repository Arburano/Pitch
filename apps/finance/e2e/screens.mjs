// Скріншоти Finance у трьох в'юпортах (uk, частина — en) + сценарії «Налаштувати бюджет» і
// «Підписки» (фільтр дня, редактор, збереження) + помилки консолі.
// Потрібен запущений preview: `pnpm --filter @study/finance build && pnpm --filter @study/finance preview`
// Запуск (з кореня): BASE_URL=http://localhost:4440 OUT=artifacts/finance node apps/finance/e2e/screens.mjs
// Playwright — з кореня репозиторію або через NODE_PATH.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4440";
const OUT = process.env.OUT ?? "artifacts/finance";
const TALL = process.env.TALL === "1"; // повна висота сторінки (для перевірки, не для артефактів)
const viewports = [
  { name: "compact", width: 390, height: 844, touch: true },
  { name: "landscape", width: 844, height: 390, touch: true },
  { name: "expanded", width: 1440, height: 900, touch: false },
];
const routes = [
  ["home", "/"],
  ["operations", "/#/operations"],
  ["operations_income", "/#/operations/income"],
  ["structure", "/#/analytics"],
  ["dynamics", "/#/analytics/dynamics"],
  ["summary", "/#/analytics/summary"],
  ["budget", "/#/budget"],
  ["budhist", "/#/budget/history"],
  ["subs", "/#/subs"],
];
const english = new Set(["structure", "dynamics", "summary", "budget", "budhist", "subs", "home"]);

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
  // Дочекатися, поки зникнуть скелетони (дані прочитані).
  await page
    .waitForFunction(() => !document.querySelector("[aria-busy='true'], [aria-busy='']"), null, {
      timeout: 20_000,
    })
    .catch(() => {});
  await page.waitForTimeout(400);
}

async function shot(page, name) {
  const file = `${OUT}/${name}.png`;
  if (TALL) {
    const h = await page.evaluate(() =>
      Math.max(...[...document.querySelectorAll("main, main *")].map((e) => e.scrollHeight)),
    );
    await page.setViewportSize({
      width: page.viewportSize().width,
      height: Math.min(h + 200, 4000),
    });
  }
  await page.screenshot({ path: file });
  console.log(file);
}

for (const vp of viewports) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
  });
  // Перша сторінка засіює демо-базу (6 місяців) — один раз на контекст.
  for (const [name, path] of routes) {
    for (const lang of english.has(name) ? ["uk", "en"] : ["uk"]) {
      const page = await context.newPage();
      const tag = `${vp.name} ${name} ${lang}`;
      watch(page, tag);
      const url = new URL(path, BASE_URL);
      url.search = `?lang=${lang}`;
      await page.goto(url.toString(), { waitUntil: "networkidle" });
      await ready(page);
      await shot(page, `${name}.${vp.name}${lang === "en" ? ".en" : ""}`);
      await page.close();
    }
  }

  // Сценарій: відкрити «Налаштувати бюджет», змінити ліміт Кафе, зберегти — рядок оновився.
  const page = await context.newPage();
  watch(page, `${vp.name} budget-sheet`);
  await page.goto(`${BASE_URL}/?lang=uk#/budget`, { waitUntil: "networkidle" });
  await ready(page);
  await page.getByRole("button", { name: "Налаштувати бюджет" }).click();
  const cafe = page.getByLabel("Кафе", { exact: true });
  await cafe.waitFor();
  await page.waitForTimeout(400);
  await shot(page, `budget-sheet.${vp.name}`);
  const next = vp.name === "compact" ? "6000" : vp.name === "landscape" ? "6500" : "7000";
  await cafe.fill(next);
  await page.getByRole("button", { name: "Зберегти" }).click();
  await page.waitForTimeout(800);
  const text = (await page.locator("main").textContent()) ?? "";
  if (
    !text.replace(/\s/g, "").includes(`${Number(next).toLocaleString("uk-UA").replace(/\s/g, "")}₴`)
  ) {
    errors.push(`[${vp.name} budget-sheet] new Кафе limit ${next} is not shown`);
  }
  await page.close();

  // Сценарій: Підписки — тап по дню фільтрує список, «+» відкриває редактор, тап по рядку —
  // редагування; зміна суми зберігається й видна в списку.
  const subs = await context.newPage();
  watch(subs, `${vp.name} subs-sheet`);
  await subs.goto(`${BASE_URL}/?lang=uk#/subs`, { waitUntil: "networkidle" });
  await ready(subs);
  const marked = subs.locator("button[aria-label*='списань']").first();
  await marked.click();
  await subs.waitForTimeout(300);
  await shot(subs, `subs-day.${vp.name}`);
  if ((await subs.getByText("Усі дні").count()) === 0) {
    errors.push(`[${vp.name} subs] day filter did not apply`);
  }
  await subs.getByText("Усі дні").click();
  await subs.getByRole("button", { name: "Додати підписку" }).first().click();
  await subs.getByLabel("Назва").waitFor();
  await subs.waitForTimeout(500);
  await shot(subs, `subs-new.${vp.name}`);
  await subs.keyboard.press("Escape");
  await subs.waitForTimeout(500);
  await subs.getByRole("button", { name: /Хмара 50 ГБ/ }).click();
  const amount = subs.getByLabel("Сума", { exact: true });
  await amount.waitFor();
  await subs.waitForTimeout(500);
  await shot(subs, `subs-edit.${vp.name}`);
  await amount.fill("59");
  await subs.getByRole("button", { name: "Зберегти" }).click();
  await subs.waitForTimeout(900);
  const row = (await subs.getByRole("button", { name: /Хмара 50 ГБ/ }).textContent()) ?? "";
  if (!row.replace(/\s/g, "").includes("59₴")) {
    errors.push(`[${vp.name} subs-sheet] new amount 59 ₴ is not shown: ${row}`);
  }
  await subs.close();
  await context.close();
}
await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`${errors.length} error(s)`);
  process.exit(1);
}
console.log("no console errors");
