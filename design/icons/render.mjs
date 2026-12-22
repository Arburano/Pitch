// node design/icons/render.mjs <тека для png> [сцени…] — рендер сцен gear.ts у прозорі PNG 1024×1024.
import { execFileSync } from "node:child_process";
import { createReadStream, mkdirSync, readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../..");
const body = join(repo, "packages/body3d");
const [out, ...only] = process.argv.slice(2);
const all = ["dumbbell", "kettlebell", "set", "scales", "humanscales", "yoke", "top", "topwhite", "onscale", "finance", "finance2", "workspace", "workspace2", "study", "study2", "archive", "archive2", "barbell", "carry"];
const tokens = readFileSync(join(repo, "packages/ui/src/styles/tokens.css"), "utf8");
const accent = (name) => tokens.match(new RegExp(`--c-accent-${name}:\\s*(#[0-9a-f]{6})`))[1];
const acc = { finance: accent("cyan"), workspace: accent("green"), study: accent("purple"), archive: accent("blue") };
const fonts = join(repo, "apps/sport/public/fonts");
const face = ["cyrillic", "latin"]
  .map((s) => `@font-face{font-family:F;font-weight:800;src:url(/fonts/FiraSansExtraCondensed-${s}-800.woff2);unicode-range:${s === "latin" ? "U+0-2FF" : "U+400-4FF"}}`)
  .join("") + "@font-face{font-family:O;font-weight:100 900;src:url(/fonts/Onest-Variable.ttf)}";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? "/opt/node22/lib/node_modules/x.js")("playwright");
mkdirSync(out, { recursive: true });
const pnpm = join(repo, "node_modules/.pnpm");
const esbuild = readdirSync(pnpm).filter((d) => /^esbuild@/.test(d)).pop();
execFileSync(
  join(pnpm, esbuild, "node_modules/esbuild/bin/esbuild"),
  [join(here, "gear.ts"), "--bundle", "--format=esm", `--outfile=${join(out, "gear.js")}`, "--log-level=error"],
  { env: { ...process.env, NODE_PATH: join(body, "node_modules") }, stdio: "inherit" },
);
const server = http
  .createServer((q, r) => {
    const path = q.url.split("?")[0];
    const js = path === "/gear.js";
    r.setHeader("content-type", js ? "text/javascript" : path === "/" ? "text/html" : "application/octet-stream");
    if (path.startsWith("/fonts/")) return createReadStream(join(fonts, path.slice(7))).pipe(r);
    if (path === "/") return r.end(`<style>${face}</style><body style="margin:0;background:transparent;overflow:hidden"><script type=module src=/gear.js></script>`);
    createReadStream(js ? join(out, "gear.js") : join(body, path)).on("error", () => r.destroy()).pipe(r);
  })
  .listen(0);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const queue = only.length ? only : [...all];
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let n = queue.shift(); n; n = queue.shift()) {
      const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
      page.on("pageerror", (e) => console.error(n, e.message));
      await page.goto(`http://localhost:${server.address().port}/?acc=${encodeURIComponent(JSON.stringify(acc))}#${n}`);
      await page.waitForFunction("window.done", null, { timeout: 50000 });
      await page.screenshot({ path: join(out, `${n}.png`), omitBackground: true });
      await page.close();
    }
  }),
);
await browser.close();
server.close();
