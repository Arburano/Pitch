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
const AUDIO = join(tmp, "Nobody - The Lighthouse.wav");
if (!existsSync(AUDIO))
  execFileSync("ffmpeg", [
    ..."-loglevel error -y -f lavfi -i sine=frequency=330:duration=40 -ar 8000 -ac 1".split(" "),
    AUDIO,
  ]);
// Рядки власні: тексти справжніх пісень у репозиторій не кладемо.
const LYRICS = [
  "[00:01.0]Row the tin boat to the harbor",
  "[00:05.0]Every lighthouse has a keeper",
  "[00:09.0]Nobody has seen the harbor like this",
  "[00:13.0]I should have warned them",
  "[00:17.0]You can't give up now",
  "[00:21.0]She caught the last ferry at dawn",
  "[00:26.0]",
  "[00:30.0]Every lighthouse has a keeper",
].join("\n");
// EPUB з власним текстом: два розділи, цитата, список, картинка.
const { strToU8, zipSync } = createRequire(
  new URL("../../../packages/books/package.json", import.meta.url),
)("fflate");
const page1 = `<h1>Згадувати, а не перечитувати</h1>
<p>Коли текст перечитують, він стає знайомим. Знайоме легко сплутати з вивченим: очі біжать рядком, усе зрозуміло, і здається, що на іспиті буде так само.</p>
<p>Насправді на іспиті тексту перед очима немає. Там треба <b>дістати думку з пам'яті</b>, а цього перечитування не тренує. Тренує спроба згадати: закрити книгу і сказати своїми словами, про що був розділ.</p>
<p>Спроба може бути невдалою, і це нормально. Помилка показує, чого саме бракує, а повернутися до тексту після неї набагато корисніше, ніж прочитати його ще раз від початку.</p>
<h2>Три прості правила</h2>
<ul><li>Після кожного розділу закрий книгу на хвилину.</li><li>Запиши дві чи три головні думки.</li><li>Повернись до них завтра і через тиждень.</li></ul>
<blockquote><p>Пам'ять росте там, де їй доводиться працювати.</p></blockquote>
<p>Найлегше почати з малого. Одне речення наприкінці сторінки вже краще, ніж жодного, бо воно змушує вибрати головне.</p>`.repeat(
  1,
);
const page2 = `<h1>Інтервали</h1>${Array.from(
  { length: 14 },
  (_, i) =>
    `<p>Проміжок між повтореннями має рости. Перший раз варто повернутися наступного дня, потім через кілька днів, а далі через тижні. Абзац номер ${i + 1}.</p>`,
).join("")}`;
const page3 = `<h1>The Keeper</h1><p>Every lighthouse has a keeper. Nobody has seen the harbor like this, she wrote, and closed the notebook.</p><p>You can't give up now, not after all of this. The ferry left before dawn.</p>`;
const xhtml = (body) =>
  strToU8(`<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`);
const epub = (file, title, author, lang, pages) => {
  const items = pages.map((p, i) => [`p${i}`, /<h1>(.*?)<\/h1>/.exec(p)[1], p]);
  const path = join(tmp, file);
  writeFileSync(
    path,
    zipSync({
      "META-INF/container.xml": strToU8(
        '<container><rootfiles><rootfile full-path="b.opf"/></rootfiles></container>',
      ),
      "b.opf": strToU8(
        `<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:language>${lang}</dc:language></metadata><manifest><item id="nav" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/>${items.map(([id]) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`).join("")}</manifest><spine>${items.map(([id]) => `<itemref idref="${id}"/>`).join("")}</spine></package>`,
      ),
      "nav.xhtml": xhtml(
        `<nav><ol>${items.map(([id, name]) => `<li><a href="${id}.xhtml">${name}</a></li>`).join("")}</ol></nav>`,
      ),
      ...Object.fromEntries(items.map(([id, , p]) => [`${id}.xhtml`, xhtml(p)])),
    }),
  );
  return path;
};
const EPUB = epub("memory.epub", "Як учитися надовго", "Проба Пера", "uk", [page1, page2]);
const EPUB_EN = epub("keeper.epub", "The Keeper", "Nobody", "en", [page3]);
// Відповіді Gemini підмінені: ключ і мережа тестам не потрібні.
const STUDY = {
  theses: [
    {
      claim: "Перечитування дає відчуття знання, а не саме знання.",
      question: "Чому перечитування обманює?",
      p: 1,
      quote: "Знайоме легко сплутати з вивченим",
    },
    {
      claim: "Пам'ять тренує спроба згадати із закритою книгою.",
      question: "Що насправді тренує пам'ять?",
      p: 2,
      quote: "закрити книгу і сказати своїми словами",
    },
    {
      claim: "Помилка корисна: вона показує, чого бракує.",
      question: "Навіщо згадувати, якщо виходить з помилками?",
      p: 3,
      quote: "Помилка показує, чого саме бракує",
    },
    { claim: "Вигадана теза", question: "?", p: 3, quote: "мозок працює на десять відсотків" },
  ],
  weak: [
    {
      text: "Не сказано, наскільки саме згадування ефективніше.",
      p: 3,
      quote: "повернутися до тексту після неї набагато корисніше",
    },
  ],
  terms: [
    {
      term: "Перечитування",
      meaning: "повторний прохід очима без спроби відтворити думку",
      p: 2,
      quote: "а цього перечитування не тренує",
    },
  ],
};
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
const scenarios = [
  "player",
  "songs",
  "books",
  "courses",
  "demos",
  "recall",
  "brain",
  "session",
  "check",
  "quicktest",
  "reading",
].filter((s) => !only || only.includes(s));
// Кожен сценарій — у новій вкладці з порожньою базою.
for (const [name, scenario] of names.flatMap((n) => scenarios.map((s) => [n, s]))) {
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
  await context.route("https://lrclib.net/**", (r) =>
    r.fulfill({
      json: [
        {
          id: 1,
          trackName: "The Lighthouse",
          artistName: "Nobody",
          duration: 40,
          syncedLyrics: LYRICS,
        },
        {
          id: 2,
          trackName: "The Lighthouse (live)",
          artistName: "Nobody",
          duration: 95,
          plainLyrics: "Row the tin boat",
        },
      ],
    }),
  );
  await context.route("https://generativelanguage.googleapis.com/**", (r) => {
    const prompt = r.request().postDataJSON().contents[0].parts[0].text;
    const lines = [...prompt.matchAll(/^\d+\. (.*)$/gm)].map(([, text]) => ({
      translation: "Тільки не здавайся тепер",
      expressions: text.includes("give up")
        ? [{ text: "give up", meaning: "здаватися", note: "У співі звучить злито: «гівап»." }]
        : [],
    }));
    const system = r.request().postDataJSON().systemInstruction?.parts[0].text ?? "";
    const answer = system.includes('"theses"')
      ? STUDY
      : system.includes("multiple-choice")
        ? {
            questions: [0, 1, 2, 3].map((p) => ({
              q: `Коли повторити вперше? (${p + 1})`,
              options: ["Через місяць", "Наступного дня", "Через рік", "Ніколи"],
              answer: 1,
              p,
            })),
          }
        : system.includes("retold a chapter")
          ? {
              items: [
                { n: 1, covered: true, note: "" },
                { n: 2, covered: false, note: "" },
                { n: 3, covered: true, note: "Не сказано, коли саме повертатися." },
              ],
            }
          : system.includes("flashcard")
            ? { question: "Чому перечитане здається вивченим?" }
            : system.startsWith("Explain the passage")
              ? {
                  text: "Знайоме відчуття тексту мозок приймає за знання. Насправді ти впізнаєш слова, але ще не можеш сам відтворити думку.",
                }
              : { lines };
    const text = JSON.stringify(answer);
    return r.fulfill({ json: { candidates: [{ content: { parts: [{ text }] } }] } });
  });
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
  const shot = (n, options) => page.screenshot({ path: join(OUT, `${n}.${name}.png`), ...options });
  const button = (label) =>
    page.getByRole("button", { name: label, exact: typeof label === "string" });

  const back = () => page.getByRole("link", { name: "Назад" });

  // База mock-платформи живе в пам'яті вкладки: між екранами переходимо без перезавантаження.
  const go = (path) =>
    page.evaluate((to) => {
      history.pushState({}, "", to);
      dispatchEvent(new PopStateEvent("popstate"));
    }, path);
  // Перевірка здібностей триває 12 хвилин, сесія — до 8: для них годинник сторінки йде у 8 разів швидше.
  if (scenario === "check" || scenario === "session" || scenario === "quicktest")
    await context.addInitScript((k) => {
      const now = performance.now.bind(performance);
      const { setTimeout: later, setInterval: every, requestAnimationFrame: frame } = window;
      performance.now = () => now() * k;
      window.setTimeout = (f, ms = 0, ...rest) => later(f, ms / k, ...rest);
      window.setInterval = (f, ms = 0, ...rest) => every(f, ms / k, ...rest);
      window.requestAnimationFrame = (f) => frame.call(window, (t) => f(t * k));
      const stamp = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
      Object.defineProperty(Event.prototype, "timeStamp", {
        get() {
          return stamp.get.call(this) * k;
        },
      });
    }, 8);
  await page.goto(`${BASE}/settings`);
  const dictionary = async () => {
    await page.getByRole("button", { name: /Завантажити словник/ }).click();
    await page.getByText(/Встановлено:/).waitFor();
  };

  if (scenario === "player") {
    await dictionary();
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

  if (scenario === "songs") {
    await dictionary();
    await go("/languages/song");
    await page.getByLabel("Вибрати аудіофайл").setInputFiles(AUDIO);
    await page.getByText("Nobody - The Lighthouse.wav").waitFor();
    await button("Знайти текст").click();
    await page
      .getByText(/з часом рядків/)
      .first()
      .waitFor();
    await shot("song-add");
    await page
      .getByText(/з часом рядків/)
      .first()
      .click();
    await button("Зберегти пісню").click();
    await button("Слухати").waitFor();
    await page.waitForTimeout(600);
    await shot("song-before");
    await button("Слухати").click();
    await page.getByLabel("Позиція у відео").fill("9");
    await page.waitForTimeout(500);
    await shot("song-listen");
    await button("harbor").first().click();
    await button("Додати слово").click();
    await button("Прибрати").waitFor();
    await page.waitForTimeout(200);
    await shot("song-word");
    await button("Згорнути").click();
    // Розбір висловів: ключ → пояснення, що надсилається → відповідь (підмінена) → картка вислову.
    await go("/settings");
    await page.getByPlaceholder("AIza…").fill("test-key");
    await button("Зберегти ключі").click();
    await go("/languages");
    await button("Відкрити пісню").click();
    await button("Розібрати вислови").click();
    await page.waitForTimeout(400);
    await shot("ai-notice");
    await button("Зрозуміло, надсилати").click();
    await page.getByText(/Розібрано: 1/).waitFor();
    await button("Слухати").click();
    await page.getByLabel("Позиція у відео").fill("18");
    await button("Додати вислів").click();
    await page.waitForTimeout(400);
    await shot("song-expression");
    await button("Згорнути").click();
    await button("Вписати пропущене").click();
    await page.getByLabel("Яке слово ти чуєш?").fill("harbor");
    await page.waitForTimeout(300);
    await shot("song-gaps");
    await button("Перевірити").click();
    await shot("song-gaps-checked");
    await page.getByRole("button", { name: "До пісні" }).click();
    await go("/languages");
    await page.waitForTimeout(500);
    await shot("languages-song");
    await go("/review");
    await button("Послухати рядок пісні").click();
    await page.waitForTimeout(300);
    await shot("review-song");
  }

  if (scenario === "books") {
    await dictionary();
    // PDF малює сам Chromium — справжній файл для pdf.js.
    const PDF = join(tmp, `report-${name}.pdf`);
    const printer = await (await browser.newContext()).newPage();
    await printer.setContent(`<h1>Звіт</h1>${page1}${page2}`);
    await printer.pdf({ path: PDF, format: "A5" });
    await printer.context().close();
    await go("/library");
    await page.waitForTimeout(400);
    await shot("library-empty");
    const add = () => page.getByLabel(/Додати книгу/);
    await add().setInputFiles(EPUB);
    await page.getByRole("heading", { name: "Згадувати, а не перечитувати" }).waitFor();
    await page.waitForTimeout(400);
    await shot("reader");
    /** Виділити текст, як це робить палець: Selection API → той самий selectionchange. */
    const select = (needle) =>
      page.evaluate((text) => {
        const walker = document.createTreeWalker(
          document.querySelector("article"),
          NodeFilter.SHOW_TEXT,
        );
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const at = n.data.indexOf(text);
          if (at >= 0) return getSelection().setBaseAndExtent(n, at, n, at + text.length);
        }
        throw new Error(`немає тексту: ${text}`);
      }, needle);
    await select("Знайоме легко сплутати з вивченим");
    await button("Факт").waitFor();
    await page.waitForTimeout(200);
    await shot("reader-select");
    await button("Факт").click();
    await button("Прибрати виділення").waitFor();
    await button("Закрити").click();
    await select("закрити книгу і сказати своїми словами");
    await button("Нотатка").first().click();
    await page
      .getByLabel("Нотатка", { exact: true })
      .fill("Спробувати сьогодні з розділом про інтервали");
    await button("Зберегти").click();
    await button("Зробити картку").waitFor();
    await page.waitForTimeout(300);
    await shot("reader-note");
    await button("Зробити картку").click();
    await page.getByLabel("Питання", { exact: true }).fill("Що робити замість перечитування?");
    await shot("reader-card");
    await button("Додати картку").click();
    await page.getByText("У картках").waitFor();
    await button("Закрити").click();
    await button("Вигляд").last().click();
    await page.waitForTimeout(500);
    await shot("reader-look");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    await button("Зміст").last().click();
    await page.waitForTimeout(400);
    await shot("reader-toc");
    await page.getByLabel("Шукати в книзі").fill("проміжок");
    await page.getByText("Проміжок").nth(3).waitFor();
    await shot("reader-search");
    await page
      .getByRole("button", { name: /Абзац|Проміжок/ })
      .nth(8)
      .click();
    await page.waitForTimeout(700);
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(500);
    await shot("reader-place");
    await back().last().click();
    await page.getByText("Цитати й нотатки").waitFor();
    // Англійська книга: торкання слова → та сама картка, що й у відео.
    await add().setInputFiles(EPUB_EN);
    await page.getByRole("heading", { name: "The Keeper" }).waitFor();
    await page.waitForTimeout(300);
    const box = await page.evaluate(() => {
      const node = document.querySelector("article [data-b]").firstChild;
      const range = document.createRange();
      const at = node.data.indexOf("harbor");
      range.setStart(node, at);
      range.setEnd(node, at + 6);
      const r = range.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    });
    await page.mouse.click(...box);
    await button("Додати слово").click();
    await button("Прибрати").waitFor();
    await page.waitForTimeout(200);
    await shot("reader-word");
    await back().last().click();
    await add().setInputFiles(PDF);
    await page.getByText("Звіт").first().waitFor();
    await page.waitForTimeout(500);
    await shot("reader-pdf");
    await back().last().click();
    await page.getByText("Цитати й нотатки").waitFor();
    await page.waitForTimeout(300);
    await shot("library");
    await page.getByText("Цитати й нотатки").click();
    await page.getByText("Знайоме легко сплутати").waitFor();
    await shot("quotes");
    await page.getByText("закрити книгу і сказати").click();
    await page.getByRole("heading", { name: "Згадувати, а не перечитувати" }).waitFor();
    await go("/");
    await page.waitForTimeout(400);
    await shot("home-book");
    await go("/review");
    await page.getByText("Що робити замість перечитування?").waitFor();
  }

  // Курс: каталог → план → урок → питання → картки → наступний урок.
  if (scenario === "courses") {
    await page.goto(`${BASE}/courses`);
    await page.getByRole("heading", { name: "Усі курси" }).waitFor();
    await page.waitForTimeout(400);
    await shot("courses");
    await page
      .getByRole("link", { name: /Як працюють LLM|LLM/ })
      .first()
      .click();
    await page.getByRole("link", { name: "Почати курс" }).waitFor();
    await shot("course");
    await page.getByRole("link", { name: "Почати курс" }).click();
    await button(/^Перевірити себе/).waitFor();
    await shot("lesson");
    await button(/^Перевірити себе/).click();
    for (let i = 0; ; i++) {
      await page.locator("button[data-right]").waitFor();
      if (i === 0) await page.locator("li button:not([data-right])").first().click();
      else await page.locator("button[data-right]").click();
      if (i === 0) await shot("lesson-quiz");
      const finish = button("Завершити");
      const next = button("Далі");
      await finish.or(next).waitFor();
      if (await finish.isVisible()) {
        await finish.click();
        break;
      }
      await next.click();
    }
    await page.getByText("Урок пройдено").waitFor();
    await button(/^Додати \d+ карт/).click();
    await page.getByText("Картки вже в повторенні").waitFor();
    await shot("lesson-done");
    await go("/courses");
    await page.getByRole("link", { name: /урок 2 з/ }).waitFor();
    await go("/");
    await page.getByRole("link", { name: /урок 2 з/ }).waitFor();
    await page.waitForTimeout(400);
    await shot("home-course", { fullPage: true });
    await go("/progress");
    await page.waitForTimeout(400);
  }
  // Кожен інтерактив: знаходимо його в уроках і знімаємо, головні ще й крутимо.
  if (scenario === "demos") {
    const list = JSON.parse(process.env.DEMO_LESSONS ?? "[]").concat(["llm/tokens", "llm/vram"]);
    for (const path of [...new Set(list)]) {
      await page.goto(`${BASE}/courses/${path}`);
      await button(/^Перевірити себе/).waitFor();
      await page.addStyleTag({ content: "nav { display: none !important }" });
      const demos = page.locator("section[aria-label]");
      for (let i = 0; i < (await demos.count()); i++) {
        const demo = demos.nth(i);
        await demo.scrollIntoViewIfNeeded();
        await page.waitForTimeout(path.startsWith("anatomy") ? 6000 : 250);
        await demo.screenshot({
          path: join(OUT, `demo-${path.replace("/", "-")}-${i}.${name}.png`),
        });
      }
    }
  }
  if (scenario === "recall") {
    await page.getByPlaceholder("AIza…").fill("test-key");
    await button("Зберегти ключі").click();
    await go("/library");
    await page.getByLabel(/Додати книгу/).setInputFiles(EPUB);
    await page.getByRole("heading", { name: "Згадувати, а не перечитувати" }).waitFor();
    await page.evaluate(() => {
      const node = document.querySelector("article [data-b]").firstChild;
      getSelection().setBaseAndExtent(node, 0, node, 48);
    });
    await button("Пояснити").click();
    await button("Зрозуміло, надсилати").click();
    await button("Зберегти як нотатку").waitFor();
    await page.waitForTimeout(500);
    await shot("reader-explain");
    await button("Зберегти як нотатку").click();
    await button("Зробити картку").click();
    await button("Придумати питання").click();
    await page.getByText("Чому перечитане здається вивченим?").waitFor();
    await button("Закрити").click();
    await page.getByRole("link", { name: "Розбір" }).click();
    await page.waitForTimeout(300);
    await shot("study-before");
    await button("Розібрати розділ").click();
    await page.getByText("Головні думки").waitFor();
    if (await page.getByText("Вигадана теза").count()) throw new Error("вигадана теза на екрані");
    await button("Додати в картки").first().click();
    await button("Прибрати з карток").waitFor();
    await page.waitForTimeout(200);
    await shot("study");
    await page.getByRole("link", { name: "Переказати" }).click();
    await page
      .getByRole("textbox")
      .fill(
        "Якщо просто перечитувати, здається, що все знаєш, але це обман. Помилки показують, де прогалини.",
      );
    await shot("recall");
    await button("Перевірити").click();
    await page.getByText("Згадано 2 з 3").waitFor();
    await page.waitForTimeout(300);
    await shot("recall-result");
    await button(/Додати 1 пропущену/).click();
    await page.getByText("Пропущене вже в картках").waitFor();
    await button("Зберегти в нотатку до розділу").click();
    await page.getByRole("link", { name: "До розділу" }).click();
    await page.getByText(/Якщо просто перечитувати/).waitFor();
    await page.getByText(/Якщо просто перечитувати/).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot("reader-end");
    await go("/review");
    await page.getByText("Чому перечитування обманює?").waitFor();
  }

  // Вправи й тести проходять по-справжньому: відповіді читаються з екрана.
  const tapAll = async (selector) => {
    const list = await page.locator(selector).all();
    for (const el of list) await el.click({ force: true });
  };
  if (scenario === "brain") {
    await go("/brain");
    await page.getByText("Сесія дня").waitFor();
    await page.waitForTimeout(300);
    await shot("brain");
    for (const id of ["arrows", "switch", "compare", "search", "backward"]) {
      await go(`/brain/${id}`);
      await button("Почати").click();
      await page.waitForTimeout(id === "backward" ? 900 : 1150);
      await shot(`game-${id}`);
      if (id !== "search") continue;
      for (let i = 0; i < 12; i++) await page.locator("[data-target]").click();
      await page.getByText("Результат").waitFor();
      await shot("game-search-result");
    }
    await go("/brain");
    await page.getByRole("link", { name: /Почати, 4 вправи/ }).click();
    await button("Почати").waitFor();
    await page.waitForTimeout(300);
    await shot("session-rules");
    await go("/settings");
    await page.getByText("Нагадувати про перевірку здібностей").scrollIntoViewIfNeeded();
    await shot("settings-check");
  }

  if (scenario === "reading") {
    const answer = async (n) => {
      for (let i = 0; i < n; i++) await page.locator("[data-right]").click();
    };
    await go("/brain/reading");
    await page.getByText("Виміряти швидкість").waitFor();
    await shot("reading-empty");
    await go("/brain/reading/normal");
    await page.getByRole("button", { name: "Почати" }).click();
    await page.getByText("Прочитано").waitFor();
    await shot("reading-normal");
    await page.waitForTimeout(8000);
    await page.getByRole("button", { name: "Прочитано" }).click();
    await page.locator("[data-right]").waitFor();
    await shot("reading-question");
    await answer(4);
    await page.getByText("Зараховано.").waitFor();
    await shot("reading-result");

    for (const mode of ["guide", "groups", "rsvp"]) {
      await go(`/brain/reading/${mode}`);
      await page.getByRole("button", { name: "Почати" }).waitFor();
      if (mode === "guide") await shot("reading-rules");
      await page.getByRole("button", { name: "Почати" }).click();
      await page.waitForFunction(
        () => Number(document.querySelector("[data-index]")?.getAttribute("data-index")) >= 45,
        null,
        { polling: 100, timeout: 40_000 },
      );
      await page.waitForTimeout(300);
      await shot(`reading-${mode}`);
      if (mode !== "guide") continue;
      // До кінця, з двома помилками: швидкість не зараховується і наступна буде меншою.
      await page.locator("[data-right]").waitFor({ timeout: 45_000 });
      await answer(2);
      for (let i = 0; i < 2; i++) await page.locator("li button:not([data-right])").first().click();
      await page.getByText("Не зараховано").waitFor();
      await shot("reading-failed");
    }

    await go("/brain/reading/find");
    await page.getByRole("button", { name: "Почати" }).click();
    await page.locator("[data-right]").waitFor();
    await shot("reading-find");
    await answer(4);
    await page.getByText("Зараховано.").waitFor();
    await go("/brain/reading");
    await page.getByText("Твоя звична швидкість").waitFor();
    await page.waitForTimeout(300);
    await shot("reading-home");

    // Уривок зі своєї книги: питання складає Gemini.
    await go("/settings");
    await page.getByPlaceholder("AIza…").fill("test-key");
    await button("Зберегти ключі").click();
    await go("/library");
    await page.getByLabel(/Додати книгу/).setInputFiles(EPUB);
    await page.getByRole("heading", { name: "Згадувати, а не перечитувати" }).waitFor();
    await go("/brain/reading");
    await page.getByRole("radio", { name: "Мої книги" }).click();
    await button("Як учитися надовго").waitFor();
    await shot("reading-book");
    await go("/brain/reading/normal");
    await button("Почати").click();
    await button("Зрозуміло, надсилати").click();
    await page.getByText("Прочитано").waitFor();
    await page.waitForTimeout(1500);
    await button("Прочитано").click();
    await page.locator("[data-right]").waitFor();
    await answer(4);
    await page.getByText("Зараховано.").waitFor();
  }

  // Швидкий тест: чотири етапи з розминкою, паузою й підказками → профіль.
  if (scenario === "quicktest") {
    const press = (locator) => locator.dispatchEvent("pointerdown", { button: 0 });
    const NAMES = { left: "Вгору ліворуч", up: "Вгору", right: "Вгору праворуч" };
    const arrow = async () => {
      const d = await page.locator("[data-lit]").getAttribute("data-lit");
      await press(button(NAMES[d]));
    };
    const row = async (length) => {
      await page.getByText(`Натиснуто 0 з ${length}`).waitFor();
      for (let i = 0; i < length; i++) await press(page.locator(`[data-order="${i}"]`));
    };
    const right = () => page.locator("button[data-right]");
    const go2 = async (name, answer) => {
      await page.getByRole("heading", { name }).waitFor();
      await page.waitForTimeout(150);
      await shot(`quick-${name}`);
      await button("Спробувати").click();
      for (let i = 0; i < 2; i++) await answer();
      await button("Почати").click();
    };
    await go("/brain");
    await page.getByRole("link", { name: /Швидкий тест/ }).click();
    await go2("Увага", arrow);
    for (let i = 0; i < 12; i++) await arrow();
    await shot("quick-attention");
    await button("Пауза").click();
    await button("Продовжити").waitFor();
    await shot("quick-pause");
    await button("Продовжити").click();
    await go2("Пам'ять", () => row(3));
    await row(3);
    await row(4);
    await page.getByText(/порожні кола/).waitFor();
    await shot("quick-tip");
    await button("Зрозуміло").click();
    await page.locator("[data-order]").first().waitFor();
    await shot("quick-memory-show");
    await page.getByText("Натиснуто 0 з 5").waitFor();
    await press(page.locator('[data-order="0"]'));
    await shot("quick-memory");
    await press(page.locator('[data-order="3"]'));
    await page.getByText("Не той порядок").waitFor();
    await page.getByText("Натиснуто 0 з 5").waitFor();
    await press(page.locator('[data-order="3"]'));
    const solve = () => right().click();
    await go2("Логіка", solve);
    for (let i = 0; i < 5; i++) await solve();
    await button("Зрозуміло").click();
    await page.locator('[data-op="minus"]').waitFor();
    await shot("quick-logic");
    for (let i = 0; i < 5; i++) await solve();
    await go2("Швидкість мислення", () => press(right()));
    for (let i = 0; i < 20; i++) await press(right());
    await shot("quick-speed");
    await page.getByRole("heading", { name: "Твій профіль" }).waitFor({ timeout: 12_000 });
    await page.getByText("ряд із 4").waitFor();
    await page.waitForTimeout(200);
    await shot("quick-profile", { fullPage: true });
    await go("/brain");
    await page.waitForTimeout(300);
    await shot("brain-quick", { fullPage: true });
  }
  if (scenario === "session") {
    await go("/brain/session");
    // Які саме чотири вправи — залежить від дня, тому тиснемо все підряд: кожна колись закінчиться.
    await page.evaluate(() => {
      let turn = 0;
      const number = (b) => Number(b.textContent) || 0;
      const id = setInterval(() => {
        if (document.body.textContent.includes("На сьогодні все")) return clearInterval(id);
        const buttons = [...document.querySelectorAll("button:not([disabled])")];
        // По одній за раз, як людина: інакше вправа отримає кілька торкань в одному кадрі.
        buttons.sort((x, y) => number(x) - number(y))[turn++ % buttons.length]?.click();
      }, 160);
    });
    await page.getByText("На сьогодні все").waitFor({ timeout: 45_000 });
    await page.waitForTimeout(300);
    await shot("session-done");
    await go("/");
    await page.getByText("Мозок, сесію зроблено").waitFor();
    await page.waitForTimeout(300);
    await shot("home-trained");
  }

  if (scenario === "check") {
    await go("/brain/check");
    await button("Почати перевірку").waitFor();
    await shot("check-intro");
    await button("Почати перевірку").click();
    await page.waitForTimeout(200);
    await shot("check-rules");
    await button("Почати").click();
    for (let i = 0; i < 41; i++) {
      const lit = page.locator("[data-lit]");
      await lit.waitFor();
      if (i === 6) await shot("check-reaction");
      // Відлік починається з кадру, у якому коло намальоване.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
      await lit.dispatchEvent("pointerdown", { button: 0 });
    }
    await button("Почати").click();
    for (let i = 0; i < 8; i++) {
      if (i === 0) {
        await page.waitForTimeout(400);
        await shot("check-tracking");
      }
      await page.getByText(/Знайди їх/).waitFor({ timeout: 12_000 });
      await tapAll("[data-target]");
      await button("Далі").click();
    }
    await button("Почати").click();
    for (let i = 0; i < 32; i++) {
      if (i === 0) {
        await page.waitForTimeout(900);
        await shot("check-change");
      }
      const field = page.locator("[data-changed]");
      await field.waitFor();
      const changed = (await field.getAttribute("data-changed")) === "true";
      await button(changed ? "Інша" : "Та сама").dispatchEvent("pointerdown", { button: 0 });
    }
    await button("Почати").click();
    for (let round = 0; round < 2; round++)
      for (let i = 0; i < 15; i++) {
        const label = i % 2 ? "АБВГДЕЖ"[(i - 1) / 2] : String(i / 2 + 1);
        if (round === 0 && i === 7) await shot("check-trails");
        await button(label).dispatchEvent("pointerdown", { button: 0 });
      }
    await button("Почати").click();
    await page.waitForTimeout(500);
    await shot("check-rotation");
    for (let i = 0; i < 20; i++) {
      await button("Відбиток").dispatchEvent("pointerdown", { button: 0 });
      await page.waitForTimeout(100);
    }
    await page.getByRole("heading", { name: "Матриця фігур" }).waitFor({ timeout: 100_000 });
    await button("Почати").click();
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(60);
      if (i === 9) await shot("check-figures");
      await page.locator("button[data-target]").click();
    }
    await page.getByText(/Це пробна перевірка/).waitFor();
    await page.waitForTimeout(300);
    await shot("check-results", { fullPage: true });
    await page.getByText("12 з 12").waitFor();
  }
  await context.close();
}
await browser.close();
if (errors) {
  console.error(`${errors} помилок у консолі`);
  process.exit(1);
}
