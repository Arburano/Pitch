/**
 * Перевірка справжньої моделі в Chromium (WASM): фото, відео, звук, текст, зламаний файл.
 * Потрібен `pnpm --filter @study/dock dev`. `MODEL_CACHE=<тека>` — ваги з диска замість мережі.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const cache = process.env.MODEL_CACHE;
const browser = await chromium.launch();
const context = await browser.newContext();
const missing = [];
// Ваги — сотні МБ: віддає локальний сервер, Playwright лише перенаправляє на нього.
const server = createServer((request, response) => {
  const path = join(cache ?? "", decodeURIComponent(request.url ?? ""));
  const headers = {
    "access-control-allow-origin": "*",
    "cross-origin-resource-policy": "cross-origin",
  };
  if (!existsSync(path)) {
    missing.push(request.url);
    response.writeHead(404, headers).end();
    return;
  }
  response.writeHead(200, { ...headers, "content-length": statSync(path).size });
  if (request.method === "HEAD") response.end();
  else createReadStream(path).pipe(response);
});
await new Promise((resolve) => server.listen(8765, "127.0.0.1", resolve));
if (cache)
  await context.route("https://huggingface.co/**", (route) => {
    const file = new URL(route.request().url()).pathname.replace("/resolve/main/", "/");
    return route.fulfill({
      status: 302,
      headers: { location: `http://127.0.0.1:8765${file}`, "access-control-allow-origin": "*" },
    });
  });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
  console.error(`${Math.round(process.uptime())}s ${m.text().slice(0, 200)}`);
});
context.on(
  "request",
  (r) =>
    r.url().startsWith("http") &&
    /huggingface|onnx|ort-/.test(r.url()) &&
    console.error(`${Math.round(process.uptime())}s GET ${r.url().slice(0, 140)}`),
);
await page.goto("http://localhost:1470/e2e/model.html");
await page.waitForFunction(() => "result" in window, undefined, { timeout: 1_500_000 });
const result = await page.evaluate(() => window.result);
console.log(JSON.stringify({ ...result, missing, errors: errors.slice(0, 8) }, null, 1));
await browser.close();
server.close();
