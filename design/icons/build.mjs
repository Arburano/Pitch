// node design/icons/build.mjs <тека рендерів render.mjs> [app finance …] — збирає й ставить іконки додатків.
// PNG усіх розмірів, ico, icns і шари адаптивної іконки Android робить `tauri icon`.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APPS, layers } from "./scales.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "../..");
const renders = resolve(process.argv[2]);
const only = process.argv.slice(3);
const tokens = readFileSync(join(repo, "packages/ui/src/styles/tokens.css"), "utf8");
const acc = Object.fromEntries([...tokens.matchAll(/--c-accent-(\w+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
acc.orange = tokens.match(/--c-load: (#[0-9a-f]{6})/)[1];
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? "/opt/node22/lib/node_modules/x.js")("playwright");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
const shot = async (body, path) => {
  const html = join(renders, "_layer.html");
  writeFileSync(html, `<body style="margin:0;background:transparent">${body}`);
  await page.goto(`file://${html}`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path, omitBackground: true });
};
for (const app of only.length ? only : Object.keys(APPS).filter((a) => !a.endsWith("2"))) {
  const out = join(renders, "icons", app);
  mkdirSync(out, { recursive: true });
  for (const [name, body] of Object.entries(layers(app, renders, acc))) await shot(body, join(out, `${name}.png`));
  // Одноколірна іконка (Android 13): яскравість стає прозорістю, тінь зникає.
  const src = readFileSync(join(out, "fg.png")).toString("base64");
  const mono = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: 1024, height: 1024 });
    const x = c.getContext("2d");
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, 1024, 1024);
    for (let i = 0; i < d.data.length; i += 4) {
      const [r, g, b, a] = d.data.subarray(i, i + 4);
      const v = (0.25 * Math.max(r, g, b) + 0.75 * (0.3 * r + 0.59 * g + 0.11 * b)) / 255;
      d.data.fill(255, i, i + 3);
      d.data[i + 3] = a * Math.min(1, v * 1.05);
    }
    x.putImageData(d, 0, 0);
    return c.toDataURL("image/png").split(",")[1];
  }, src);
  writeFileSync(join(out, "mono.png"), Buffer.from(mono, "base64"));
  const manifest = { default: "desktop.png", bg_color: "#212427", android_bg: "bg.png", android_fg: "fg.png", android_fg_scale: 100, android_monochrome: "mono.png" };
  writeFileSync(join(out, "icons.json"), JSON.stringify(manifest));
  const dir = join(repo, "apps", app);
  execFileSync("pnpm", ["exec", "tauri", "icon", join(out, "icons.json")], { cwd: dir, stdio: "pipe" });
  rmSync(join(dir, "src-tauri/icons/ios"), { recursive: true, force: true }); // iOS не збираємо
  copyFileSync(join(dir, "src-tauri/icons/128x128.png"), join(dir, "public/favicon.png"));
  console.log(app);
}
await browser.close();
