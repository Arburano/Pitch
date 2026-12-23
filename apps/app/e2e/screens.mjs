// Сценарії Study зі скріншотами у трьох в'юпортах: плеєр зі словником → картка → повторення → слова.
// Використання (спершу `pnpm --filter @study/app build && pnpm --filter @study/app preview`):
//   node apps/app/e2e/screens.mjs                 # усе
//   VP=compact ONLY=player node apps/app/e2e/screens.mjs
// Тестове відео малює ffmpeg (потрібен у PATH); словник — крихітний пакет замість завантаження.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const OUT = process.env.OUT ?? "artifacts/study";
const only = process.env.ONLY?.split(",");
const VIEWPORTS = {
  compact: { width: 390, height: 844, touch: true },
  landscape: { width: 844, height: 390, touch: true },
  expanded: { width: 1440, height: 900, touch: false },
};
const names = process.env.VP ? process.env.VP.split(",") : Object.keys(VIEWPORTS);

const tmp = join(tmpdir(), "study-e2e");
mkdirSync(tmp, { recursive: true });
mkdirSync(OUT, { recursive: true });
const VIDEO = join(tmp, "The Quiet Harbor S01E03.webm");
if (!existsSync(VIDEO))
  execFileSync("ffmpeg", [
    ..."-loglevel error -y -framerate 2 -loop 1 -i".split(" "),
    "apps/app/src/assets/art/dark-song.webp",
    ..."-t 90 -r 2 -vf scale=640:-2,crop=640:360 -c:v libvpx -deadline realtime -cpu-used 8 -b:v 300k".split(
      " ",
    ),
    VIDEO,
  ]);
const LINES = [
  "Nobody has seen the harbor like this.",
  "The fishermen left before dawn.",
  "I should have warned them.",
  "You can't give up now, not after all of this.",
  "She caught the last ferry\nand never came back.",
  "Every lighthouse has a keeper.",
];
const ts = (s) => `00:0${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")},000`;
const SRT = join(tmp, "harbor.srt");
writeFileSync(
  SRT,
  Array.from({ length: 18 }, (_, i) => {
    const text = LINES[i % LINES.length];
    return `${i + 1}\n${ts(2 + i * 5)} --> ${ts(6 + i * 5)}\n${text}\n`;
  }).join("\n"),
);
const DICT = gzipSync(
  [
    { v: 1, source: "test", built: "2026-12-01T00:00:00Z" },
    {
      w: "harbor",
      p: "noun",
      g: ["A sheltered place for ships."],
      i: "/ˈhɑːrbər/",
      t: ["гавань", "порт"],
      r: 3900,
    },
    { w: "harbor", p: "verb", g: ["To hide someone."], t: ["переховувати"], r: 3900 },
    {
      w: "see",
      p: "verb",
      g: ["To perceive with the eyes."],
      i: "/siː/",
      t: ["бачити"],
      f: ["saw", "seen"],
      r: 60,
    },
    {
      w: "warn",
      p: "verb",
      g: ["To make someone aware of danger."],
      i: "/wɔːrn/",
      t: ["попереджати", "застерігати"],
      f: ["warned"],
      r: 3400,
    },
    { w: "give", p: "verb", g: ["To transfer."], i: "/ɡɪv/", t: ["давати"], r: 90 },
    {
      w: "give up",
      p: "verb",
      g: ["To stop trying; to surrender."],
      i: "/ɡɪv ʌp/",
      t: ["здаватися", "кидати"],
    },
    {
      w: "dawn",
      p: "noun",
      g: ["The first light of the day."],
      i: "/dɔːn/",
      t: ["світанок"],
      r: 3700,
    },
    { w: "ferry", p: "noun", g: ["A boat for passengers."], i: "/ˈfɛri/", t: ["пором"], r: 6100 },
    {
      w: "fisherman",
      p: "noun",
      g: ["Someone who fishes."],
      t: ["рибалка"],
      f: ["fishermen"],
      r: 7400,
    },
    { w: "lighthouse", p: "noun", g: ["A tower with a light."], t: ["маяк"], r: 11000 },
    {
      w: "keeper",
      p: "noun",
      g: ["Someone who takes care of something."],
      t: ["доглядач"],
      r: 5600,
    },
    {
      w: "catch",
      p: "verb",
      g: ["To capture; to board in time."],
      i: "/kætʃ/",
      t: ["ловити", "встигнути"],
      f: ["caught"],
      r: 900,
    },
  ]
    .map((l) => JSON.stringify(l))
    .join("\n"),
);

const browser = await chromium.launch();
let errors = 0;
for (const name of names) {
  const vp = VIEWPORTS[name];
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
    locale: "uk-UA",
  });
  context.setDefaultTimeout(8000);
  await context.route("**/en-uk.jsonl.gz", (r) =>
    r.fulfill({ body: DICT, contentType: "application/gzip" }),
  );
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    errors++;
    console.error(name, "pageerror", e.message);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    errors++;
    console.error(name, m.text());
  });
  const shot = (n) => page.screenshot({ path: join(OUT, `${n}.${name}.png`) });
  const on = (n) => !only || only.includes(n);
  const button = (label) =>
    page.getByRole("button", { name: label, exact: typeof label === "string" });

  // База mock-платформи живе в пам'яті вкладки: між екранами переходимо без перезавантаження.
  const go = (path) =>
    page.evaluate((to) => {
      history.pushState({}, "", to);
      dispatchEvent(new PopStateEvent("popstate"));
    }, path);
  await page.goto(`${BASE}/settings`);

  if (on("player")) {
    await page.getByRole("button", { name: /Завантажити словник/ }).click();
    await page.getByText(/Встановлено:/).waitFor();
    await go("/languages/watch");
    await page.getByLabel("Вибрати відеофайл").setInputFiles(VIDEO);
    await page.getByLabel(/Вибрати субтитри/).setInputFiles(SRT);
    await page.getByText("harbor.srt").waitFor();
    await shot("picker");
    await button("Дивитися").click();
    await page.waitForFunction(() => (document.querySelector("video")?.readyState ?? 0) >= 2);
    await page.getByLabel("Позиція у відео").fill("18");
    await page.waitForTimeout(400);
    await shot("player");
    await button("give").first().click();
    await button("Додати слово").waitFor();
    await page.waitForTimeout(200);
    await shot("player-word");
    await button("Додати слово").click();
    await button("Прибрати").waitFor();
    await button("Закрити").last().click();
    await page.getByLabel("Позиція у відео").fill("13");
    await page.waitForTimeout(400);
    await button("warned").first().click();
    await button("Додати слово").click();
    await button("Прибрати").waitFor();
    await shot("player-added");
    if (name === "expanded") {
      await button("Закрити").last().click();
      await page.keyboard.press("f");
      await page.waitForTimeout(500);
      await shot("player-fullscreen");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
    }
    await button("Налаштування плеєра").first().click();
    await page.waitForTimeout(400);
    await shot("player-menu");
    await page.keyboard.press("Escape");
    // Повторення: дві нові картки.
    await go("/languages");
    await page.getByText("Мої слова").waitFor();
    await shot("languages");
    await go("/review");
    await button("Показати").waitFor();
    await page.waitForTimeout(300);
    await shot("review");
    await button("Показати").click();
    await page.waitForTimeout(200);
    await shot("review-answer");
    await page.getByRole("button", { name: /^Легко/ }).click();
    await button("Показати").click();
    await page.getByRole("button", { name: /^Легко/ }).click();
    await page.getByText("На сьогодні все").waitFor();
    await shot("review-done");
    await go("/languages/words");
    await button(/give up/).waitFor();
    await shot("words");
    await button(/give up/).click();
    await page.waitForTimeout(400);
    await shot("words-details");
  }
  await context.close();
}
await browser.close();
if (errors) {
  console.error(`${errors} помилок у консолі`);
  process.exit(1);
}
