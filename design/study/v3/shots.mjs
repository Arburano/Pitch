// Знімки кожного екрана макета: node design/study/v3/shots.mjs <тека>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1700, height: 1000 }, deviceScaleFactor: 2 });
p.on("pageerror", (e) => console.error("ERR", e.message));
await p.goto(new URL("index.html", import.meta.url).href);
await p.evaluate(() => document.fonts.ready);
for (const f of await p.locator("figure").all()) {
  const id = await f.getAttribute("id");
  await f.locator("> div").screenshot({ path: `${out}/${id}.png`, omitBackground: true });
}
await b.close();
