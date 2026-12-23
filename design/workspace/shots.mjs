// Renders mockup frames of design/workspace/index.html into design/workspace/shots/*.png.
// Run: NODE_PATH=<dir with playwright> node design/workspace/shots.mjs   (ONLY=25,N1,D5 — частина)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2000, height: 1200 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(join(here, "index.html")).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
const names = await page.$$eval("[data-name]", (els) => els.map((e) => e.getAttribute("data-name")));
const file = (n) => {
  const m = /^(\d+)(б?)$/.exec(n);
  if (m) return `phone-${m[1].padStart(2, "0")}${m[2] ? "b" : ""}.png`;
  if (n.startsWith("D")) return `desk-${n}.png`;
  if (n.startsWith("N")) return `shade-${n}.png`;
  return `other-${n}.png`;
};
let count = 0;
for (const n of names) {
  if (only && !only.has(n)) continue;
  await page.locator(`[data-name="${n}"]`).screenshot({ path: join(here, "shots", file(n)) });
  count++;
}
await browser.close();
console.log(`shots: ${count}`);
