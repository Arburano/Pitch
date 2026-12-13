// Скріншоти екранів у трьох layout-класах + збір помилок консолі.
// Використання: запустіть `pnpm --filter @study/app preview` (або dev), потім
//   BASE_URL=http://localhost:4173 OUT=artifacts/screens pnpm screenshots [/route ...]
// Інший додаток — свій BASE_URL і маршрути, напр. Finance (`pnpm --filter @study/finance preview`):
//   BASE_URL=http://localhost:4440 OUT=artifacts/finance pnpm screenshots / "/#/operations" "/#/operations/income"
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4173";
const OUT = process.env.OUT ?? "artifacts/screens";
const LOCALE = process.env.UI_LOCALE; // uk | en — підставляється в налаштування перед завантаженням
const routes = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      "/",
      "/courses",
      "/courses/english",
      "/courses/english/watch",
      "/courses/electronics/practice",
      "/practice",
      "/training",
      "/training/schulte",
      "/training/nback",
      "/progress",
      "/settings",
      "/dev/ui",
    ];
const viewports = [
  { name: "compact", width: 390, height: 844, touch: true },
  { name: "landscape", width: 844, height: 390, touch: true },
  { name: "expanded", width: 1440, height: 900, touch: false },
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
let errors = 0;
for (const vp of viewports) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
  });
  if (LOCALE) {
    await context.addInitScript((locale) => {
      localStorage.setItem("settings", JSON.stringify({ state: { uiLocale: locale }, version: 1 }));
    }, LOCALE);
  }
  for (const route of routes) {
    const page = await context.newPage();
    page.on("console", (m) => {
      if (m.type() === "error") {
        errors++;
        console.error(`[${vp.name} ${route}] ${m.text()}`);
      }
    });
    page.on("pageerror", (e) => {
      errors++;
      console.error(`[${vp.name} ${route}] ${e.message}`);
    });
    await page.goto(BASE_URL + route, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const file = `${OUT}/${route.replace(/\W+/g, "_").replace(/^_|_$/g, "") || "home"}.${vp.name}${LOCALE ? `.${LOCALE}` : ""}.png`;
    await page.screenshot({ path: file });
    console.log(file);
    await page.close();
  }
  await context.close();
}
await browser.close();
if (errors) {
  console.error(`${errors} console error(s)`);
  process.exit(1);
}
