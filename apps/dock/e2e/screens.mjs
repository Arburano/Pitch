/**
 * Скріншоти AI Dock у трьох в'юпортах і сценарій: бібліотека → пошук → схожі → чистка → кошик.
 * Потрібен `pnpm --filter @study/dock preview` (порт 4470).
 */
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.env.OUT ?? "artifacts/dock";
mkdirSync(out, { recursive: true });
const sizes = { compact: [390, 844], landscape: [844, 390], expanded: [1440, 900] };
const browser = await chromium.launch();
const errors = [];

for (const [name, [width, height]] of Object.entries(sizes)) {
  if (process.env.VP && process.env.VP !== name) continue;
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 2,
    hasTouch: name !== "expanded",
  });
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
  const nav = (label) => page.locator("nav").getByRole("button", { name: label }).click();
  const shot = (screen) => page.screenshot({ path: `${out}/${name}-${screen}.png` });

  await page.goto("http://localhost:4470");
  await page.getByRole("button", { name: "IMG_20251214_1130.jpg" }).waitFor();
  await shot("library");
  await page.getByRole("button", { name: "IMG_20251214_1130.jpg" }).click();
  await page.getByRole("button", { name: "Знайти схожі" }).waitFor();
  await page.waitForTimeout(600);
  await shot("details");
  await page.getByRole("button", { name: "Знайти схожі" }).click();
  await nav("Пошук");
  await page.getByRole("searchbox").fill("собака на снігу біля річки");
  await page.getByRole("button", { name: "Карпати 2025.md" }).waitFor();
  await page.waitForTimeout(400);
  await shot("find");

  await nav("Чистка");
  await page.getByRole("button", { name: /^Копії/ }).click();
  await page.getByRole("heading", { name: /Копія|Такий самий/ }).waitFor();
  await shot("cleanup");
  await page.getByRole("button", { name: "Видалити", exact: true }).click();
  await page.getByRole("button", { name: /^У кошик: 1/ }).waitFor();
  await page.getByRole("button", { name: "Повернути" }).click();
  await page.getByRole("button", { name: /^У кошик/ }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Видалити", exact: true }).click();
  await page.getByRole("button", { name: /^У кошик: 1/ }).click();
  await page.waitForTimeout(600);
  await shot("confirm");
  await page.getByRole("button", { name: "Перенести в кошик" }).click();
  await page.getByRole("button", { name: /^У кошик/ }).waitFor({ state: "detached" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false, `${name}: horizontal overflow`);
  await page.close();
}
await browser.close();
assert.deepEqual(errors, []);
console.log(`screens → ${out}`);
