// Знімки кожного екрана макета: node design/study/v2/shots.mjs <тека>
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
await p.locator("#go").click();
await p.waitForTimeout(2200);
await p.locator("#go").click();
for (const f of await p.locator("figure").all()) {
  const id = await f.getAttribute("id");
  const over = await f.locator(".scr").evaluateAll((e) => e.map((x) => x.scrollHeight - x.clientHeight));
  if (over.some((x) => x > 1)) console.log(id, "нижче краю:", over.join());
  await f.locator("> div").screenshot({ path: `${out}/${id}.png`, omitBackground: true });
}
await b.close();
