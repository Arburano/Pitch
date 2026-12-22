// Скріншоти Sport у трьох в'юпортах (uk, частина — en) + повний сценарій сесії: почати
// тренування → записати підхід → таймер відпочинку (+15 с, Далі) → диски → суперсет → завершення
// з RPE → Тренування з оновленою смугою тижня; плюс день плану й минуле тренування. Помилки
// консолі — у кінці (код 1). Плюс план: правка дня (параметри вправи, «+ Вправа») і повний шлях
// Шаблон для ШІ → «брудна» відповідь (fixtures/) → помилки → виправлена → зіставлення → активний.
// Потрібен запущений preview: `pnpm --filter @study/sport build && pnpm --filter @study/sport preview`
// Запуск (з кореня): BASE_URL=http://localhost:4460 OUT=artifacts/sport node apps/sport/e2e/screens.mjs
// Playwright — з кореня репозиторію або через NODE_PATH. ONLY=train,session,plan-empty — частина;
// VP=compact — один в'юпорт (три можна запускати паралельно).
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4460";
const OUT = process.env.OUT ?? "artifacts/sport";
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const want = (name) => !ONLY || ONLY.has(name);
const viewports = [
  { name: "compact", width: 390, height: 844, touch: true },
  { name: "landscape", width: 844, height: 390, touch: true },
  { name: "expanded", width: 1440, height: 900, touch: false },
].filter((v) => !process.env.VP || process.env.VP.split(",").includes(v.name));
// Годинник сторінки закріплений (понеділок, Київ): демо-історія й сценарій сесії не залежать від
// дня запуску. Час далі йде сам (таймер відпочинку). SPORT_NOW — інша мить.
const NOW = new Date(process.env.SPORT_NOW ?? "2026-12-14T10:00:00+02:00");
const BENCH = encodeURIComponent("fedb:Barbell_Bench_Press_-_Medium_Grip");
const routes = [
  ["train", "/"],
  ["plan", "/#/plan"],
  ["analytics", "/#/analytics"],
  ["analytics-exercise", "/#/analytics/exercises"],
  ["analytics-muscles", "/#/analytics/muscles"],
  ["records", "/#/analytics/records"],
  ["exercises", "/#/exercises"],
  ["exercise-card", `/#/exercises/${BENCH}`],
  ["settings", "/#/settings"],
  ["body", "/#/body"],
  ["body-posture", "/#/body/posture"],
  ["body-feet", "/#/body/feet"],
  ["plan-new", "/#/plan/new"],
  ["plan-template", "/#/plan/template"],
  ["plan-template-2", "/#/plan/template/2"],
  ["plan-import-empty", "/#/plan/import"],
  ["plan-starter", "/#/plan/starter/upper-lower"],
];
const fixture = (name) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const english = new Set([
  "train",
  "plan",
  "analytics",
  "analytics-exercise",
  "analytics-muscles",
  "records",
  "exercises",
  "exercise-card",
  "body",
  "plan-new",
  "plan-template-2",
]);
// Прокручені стани телефона (довгі екрани).
const scrolled = new Set([
  "train",
  "analytics",
  "analytics-exercise",
  "analytics-muscles",
  "exercise-card",
  "plan-new",
  "plan-template",
]);

mkdirSync(OUT, { recursive: true });
// Без GPU 3D-фігуру малює програмний WebGL (SwiftShader).
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const errors = [];

function watch(page, tag) {
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[${tag}] ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[${tag}] ${e.message}`));
}

async function ready(page) {
  await page.waitForSelector("h1", { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page
    .waitForFunction(() => !document.querySelector("[aria-busy='true'], [aria-busy='']"), null, {
      timeout: 20_000,
    })
    .catch(() => {});
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  const file = `${OUT}/${name}.png`;
  await page.screenshot({ path: file });
  console.log(file);
}

function check(cond, msg) {
  if (!cond) errors.push(msg);
}

for (const vp of viewports) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
    permissions: ["clipboard-read", "clipboard-write"],
    timezoneId: "Europe/Kyiv",
  });
  await context.clock.install({ time: NOW });
  // Перша сторінка засіює демо-базу (план + 20 тижнів) — один раз на контекст.
  for (const [name, path] of routes) {
    if (!want(name)) continue;
    for (const lang of english.has(name) ? ["uk", "en"] : ["uk"]) {
      const page = await context.newPage();
      watch(page, `${vp.name} ${name} ${lang}`);
      const url = new URL(path, BASE_URL);
      url.search = `?lang=${lang}`;
      await page.goto(url.toString(), { waitUntil: "networkidle" });
      await ready(page);
      await shot(page, `${name}.${vp.name}${lang === "en" ? ".en" : ""}`);
      if (scrolled.has(name) && lang === "uk" && vp.name === "compact") {
        await page.mouse.wheel(0, 700);
        await page.waitForTimeout(300);
        await shot(page, `${name}-scrolled.${vp.name}`);
      }
      await page.close();
    }
  }

  // День плану й минуле тренування.
  if (want("details")) {
    const page = await context.newPage();
    watch(page, `${vp.name} details`);
    await page.goto(`${BASE_URL}/?lang=uk#/plan`, { waitUntil: "networkidle" });
    await ready(page);
    await page
      .getByRole("link", { name: /Верх A/ })
      .first()
      .click();
    await ready(page);
    await shot(page, `plan-day.${vp.name}`);
    await page.goto(`${BASE_URL}/?lang=uk#/`, { waitUntil: "networkidle" });
    await ready(page);
    await page.locator('a[href*="#/workout/"]').filter({ hasNotText: "пропущено" }).first().click();
    await ready(page);
    await shot(page, `workout.${vp.name}`);
    await page.close();
  }

  // Аналітика: вибір вправи → метрика → мʼяз на карті; бібліотека: пошук → своя вправа.
  if (want("analytics-flow")) {
    const page = await context.newPage();
    watch(page, `${vp.name} analytics-flow`);
    await page.goto(`${BASE_URL}/?lang=uk#/analytics/exercises`, { waitUntil: "networkidle" });
    await ready(page);
    await page.getByRole("button", { name: /Обрати вправу/ }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(400);
    await shot(page, `analytics-pick.${vp.name}`);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Присідання/ })
      .first()
      .click();
    await page.waitForURL(/analytics\/exercises\/fedb/);
    await ready(page);
    await page.getByRole("button", { name: "Обсяг", exact: true }).click();
    await page.waitForTimeout(500);
    const title = (await page.locator("main").first().textContent()) ?? "";
    check(/Обсяг за тренування/.test(title), `[${vp.name} analytics-flow] volume metric not shown`);
    await shot(page, `analytics-volume.${vp.name}`);
    await page.getByRole("button", { name: "e1RM", exact: true }).click();

    await page.goto(`${BASE_URL}/?lang=uk#/analytics/muscles`, { waitUntil: "networkidle" });
    await ready(page);
    await page
      .getByRole("button", { name: /^Груди/ })
      .first()
      .click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(400);
    await shot(page, `analytics-muscle-sheet.${vp.name}`);
    await page.getByRole("button", { name: "Закрити" }).click();

    await page.goto(`${BASE_URL}/?lang=uk#/exercises`, { waitUntil: "networkidle" });
    await ready(page);
    await page.getByRole("textbox", { name: /Пошук/ }).fill("жим ногами");
    await page.waitForTimeout(500);
    await shot(page, `exercises-search.${vp.name}`);
    await page.getByRole("textbox", { name: /Пошук/ }).fill("Кабельний кросовер зверху");
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /Створити/ }).click();
    await page.getByRole("dialog").waitFor();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Груди", exact: true })
      .first()
      .click();
    await page.waitForTimeout(300);
    await shot(page, `exercise-form.${vp.name}`);
    await page.getByRole("dialog").getByRole("button", { name: "Зберегти" }).click();
    await page.waitForURL(/#\/exercises\/custom/);
    await ready(page);
    const card = (await page.locator("body").textContent()) ?? "";
    check(
      /Кабельний кросовер зверху/.test(card),
      `[${vp.name} analytics-flow] custom exercise card missing`,
    );
    await shot(page, `exercise-custom.${vp.name}`);
    await page.close();
  }

  // Сценарій сесії: почати → підхід → відпочинок → диски → суперсет → завершити.
  if (want("session")) {
    const page = await context.newPage();
    watch(page, `${vp.name} session`);
    await page.goto(`${BASE_URL}/?lang=uk#/`, { waitUntil: "networkidle" });
    await ready(page);
    // День «Верх A» через «⇄» (розминки, суперсет і дроп-сет — незалежно від дня тижня).
    await page.getByRole("button", { name: "Інший день або вільне тренування" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(400);
    await shot(page, `switch-day.${vp.name}`);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Верх A/ })
      .click();
    await page.waitForURL(/#\/session/);
    await ready(page);
    await page.getByRole("button", { name: "Підхід виконано" }).waitFor();
    await shot(page, `session.${vp.name}`);

    // Розминка не запускає таймер — записуємо, доки не стартує відпочинок.
    let resting = false;
    for (let i = 0; i < 5 && !resting; i++) {
      await page.getByRole("button", { name: "Підхід виконано" }).click();
      await page.waitForTimeout(500);
      resting = await page
        .getByRole("timer")
        .isVisible()
        .catch(() => false);
    }
    check(resting, `[${vp.name} session] rest timer did not start after logging sets`);
    await shot(page, `session-rest.${vp.name}`);
    const before = await page.getByRole("timer").getAttribute("aria-label");
    await page.getByRole("button", { name: "Плюс 15 секунд" }).click();
    await page.waitForTimeout(300);
    const after = await page.getByRole("timer").getAttribute("aria-label");
    check(before !== after, `[${vp.name} session] +15 s did not change the timer`);
    await page.getByRole("button", { name: "Почати зараз" }).click();
    await page.waitForTimeout(400);

    // Диски: шторка на телефоні, блок у правій колонці на ПК.
    if (vp.name === "expanded") {
      await page
        .getByText(/Диски для /)
        .first()
        .waitFor();
    } else {
      await page.getByRole("button", { name: "Диски" }).click();
      await page.getByRole("dialog").waitFor();
      await page.waitForTimeout(500);
      await shot(page, `session-plates.${vp.name}`);
      await page.getByRole("button", { name: "Закрити" }).click();
      await page.waitForTimeout(400);
    }

    // Суперсет: вправа 5 (махи + згинання).
    if (vp.name === "expanded") {
      await page
        .getByRole("button", { name: /Махи гантелями/ })
        .first()
        .click();
    } else {
      await page.getByRole("tab", { name: /Вправа 5/ }).click();
    }
    await page.waitForTimeout(400);
    await shot(page, `session-superset.${vp.name}`);

    await page.goto(`${BASE_URL}/?lang=uk#/session/finish`);
    await ready(page);
    await page.getByRole("radio", { name: "8", exact: true }).click();
    await page.waitForTimeout(400);
    await shot(page, `finish.${vp.name}`);
    await page.getByRole("button", { name: "Зберегти тренування" }).click();
    await page.waitForURL((u) => !u.hash.includes("session"));
    await ready(page);
    const text = (await page.locator("main").first().textContent()) ?? "";
    check(!/Продовжити,/.test(text), `[${vp.name} session] workout is still active after finish`);
    await shot(page, `train-after.${vp.name}`);
    await page.close();
  }

  // Правка дня плану: параметри вправи → зберегти; «+ Вправа» з бібліотеки.
  if (want("plan-edit")) {
    const page = await context.newPage();
    watch(page, `${vp.name} plan-edit`);
    await page.goto(`${BASE_URL}/?lang=uk#/plan`, { waitUntil: "networkidle" });
    await ready(page);
    await page.getByRole("link", { name: /Низ A/ }).first().click();
    await ready(page);
    await page
      .getByRole("button", { name: /^Змінити параметри:/ })
      .first()
      .click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("button", { name: "підходів: більше" }).click();
    await page.getByRole("button", { name: "дроп-сет", exact: true }).click();
    await page.waitForTimeout(400);
    await shot(page, `plan-item-sheet.${vp.name}`);
    await page.getByRole("dialog").getByRole("button", { name: "Зберегти" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Вправа", exact: true }).click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("dialog").getByRole("textbox").fill("гіперекстензія");
    await page.waitForTimeout(700);
    await shot(page, `plan-add-exercise.${vp.name}`);
    await page.getByRole("dialog").getByRole("listitem").first().getByRole("button").click();
    // Після додавання відкривається шторка параметрів нової вправи.
    await page.getByRole("dialog").getByRole("button", { name: "Зберегти" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.waitForTimeout(400);
    await shot(page, `plan-day-edited.${vp.name}`);
    const text = (await page.locator("body").textContent()) ?? "";
    check(/дроп-сет/.test(text), `[${vp.name} plan-edit] technique not saved`);
    await page.close();
  }

  // Тіло: вписати свої дуги → підписи змінились; комплекс → сесія з його вправами й дозуванням.
  if (want("body-flow")) {
    const page = await context.newPage();
    watch(page, `${vp.name} body-flow`);
    await page.goto(`${BASE_URL}/?lang=uk#/body`, { waitUntil: "networkidle" });
    await ready(page);
    await page.getByText(/^Приклад\./).waitFor();
    await page.getByRole("button", { name: "Вписати свої" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.waitFor();
    await sheet.getByRole("button", { name: "Кут: більше" }).click();
    await sheet.getByRole("button", { name: "Додати дугу" }).click();
    await sheet.getByLabel("Від хребця").nth(1).selectOption("T8");
    await sheet.getByText(/Дуги накладаються/).waitFor();
    check(
      await sheet.getByRole("button", { name: "Зберегти" }).isDisabled(),
      `[${vp.name} body-flow] overlapping curves can be saved`,
    );
    await sheet.getByLabel("Від хребця").nth(1).selectOption("T11");
    await page.waitForTimeout(400);
    await shot(page, `body-curves.${vp.name}`);
    await sheet.getByRole("button", { name: "Зберегти" }).click();
    await sheet.waitFor({ state: "detached" });
    await page.getByText("За цифрами твого знімка, вигляд зі спини").waitFor();
    await page.waitForTimeout(600);
    const spine = (await page.locator("main").first().textContent()) ?? "";
    check(/від T5 до T11, управо21°/.test(spine), `[${vp.name} body-flow] curve is not saved`);
    await shot(page, `body-own.${vp.name}`);
    await page.getByRole("button", { name: "Вправи для спини" }).click();
    await page.waitForURL(/#\/body\/posture/);
    await ready(page);
    await page.getByRole("button", { name: /^Почати, 12/ }).click();
    await page.waitForURL(/#\/session/);
    await ready(page);
    await page.getByRole("heading", { name: "Підборіддя назад" }).first().waitFor();
    await page.waitForTimeout(600);
    await shot(page, `body-session.${vp.name}`);
    await page.goto(`${BASE_URL}/?lang=uk#/body/feet`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /^Спершу заверши «Випрямитись»/ }).waitFor();
    await page.close();
  }

  // Порожній план: створити → день → додати й видалити день.
  if (want("plan-empty")) {
    const page = await context.newPage();
    watch(page, `${vp.name} plan-empty`);
    await page.goto(`${BASE_URL}/?lang=uk#/plan/new`, { waitUntil: "networkidle" });
    await ready(page);
    await page.getByRole("button", { name: "Створити порожній" }).click();
    await page.waitForURL(/#\/plan\/p\/[\w-]+\/day\//);
    await ready(page);
    await shot(page, `plan-empty-day.${vp.name}`);
    await page.goto(page.url().replace(/\/day\/.*$/, ""), { waitUntil: "networkidle" });
    await ready(page);
    await page.getByRole("button", { name: "Додати день" }).click();
    await page.waitForURL(/\/day\//);
    await ready(page);
    const planUrl = page.url().replace(/\/day\/.*$/, "");
    await page.goto(planUrl, { waitUntil: "networkidle" });
    await ready(page);
    let body = (await page.locator("main").first().textContent()) ?? "";
    check(/День 2/.test(body), `[${vp.name} plan-empty] new day missing`);
    await shot(page, `plan-empty.${vp.name}`);
    await page
      .getByRole("link", { name: /День 2/ })
      .first()
      .click();
    await ready(page);
    if (vp.name === "expanded") {
      await page.getByRole("button", { name: "Змінити день" }).first().click();
    } else {
      await page.getByRole("button", { name: "Змінити день" }).click();
    }
    await page.getByRole("dialog").waitFor();
    await page.getByRole("button", { name: "Видалити день" }).click();
    await page.getByRole("button", { name: /Так, видалити день/ }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await ready(page);
    body = (await page.locator("main").first().textContent()) ?? "";
    check(!/День 2/.test(body), `[${vp.name} plan-empty] day was not deleted`);
    await page.close();
  }

  // Шаблон для ШІ → вставити «брудну» відповідь → помилки → виправлена → зіставлення → активний.
  if (want("plan-import")) {
    const page = await context.newPage();
    watch(page, `${vp.name} plan-import`);
    await page.goto(`${BASE_URL}/?lang=uk#/plan/new`, { waitUntil: "networkidle" });
    await ready(page);
    await page.getByRole("button", { name: "Створити шаблон" }).click();
    await page.waitForURL(/#\/plan\/template/);
    await ready(page);
    await page.getByRole("button", { name: "Сила", exact: true }).click();
    await page.getByRole("button", { name: "Більше днів" }).click();
    await page
      .getByRole("textbox", { name: "Обмеження й травми" })
      .fill("Ліве плече — без жиму за голову");
    await page.waitForTimeout(800);
    await shot(page, `tpl-step1.${vp.name}`);
    await page.getByRole("button", { name: "Далі", exact: true }).click();
    await page.waitForURL(/#\/plan\/template\/2/);
    await ready(page);
    const md = (await page.locator("pre").first().textContent()) ?? "";
    check(/сила|strength/i.test(md), `[${vp.name} plan-import] goal missing in the template`);
    check(/плече/.test(md), `[${vp.name} plan-import] limitations missing in the template`);
    await page.getByRole("button", { name: "Скопіювати", exact: true }).click();
    await page.waitForTimeout(300);
    await shot(page, `tpl-step2.${vp.name}`);
    await page.getByRole("button", { name: "Імпорт відповіді" }).click();
    await page.waitForURL(/#\/plan\/import/);
    await ready(page);
    await page.getByRole("textbox", { name: "Відповідь ШІ" }).fill(fixture("llm-reply-broken.md"));
    await page.getByText(/Помилок: 1/).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(300);
    await shot(page, `import-errors.${vp.name}`);
    await page.getByRole("button", { name: "Помилки для ШІ" }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    check(/рядок/.test(copied), `[${vp.name} plan-import] errors for AI not copied`);
    await page.getByRole("textbox", { name: "Відповідь ШІ" }).fill(fixture("llm-reply.md"));
    await page.getByText(/JSON знайдено/).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    await shot(page, `import-checked.${vp.name}`);
    if (vp.name === "compact") {
      await page.getByRole("button", { name: "Далі: перегляд" }).click();
      await page.waitForTimeout(300);
    }
    await shot(page, `import-review.${vp.name}`);
    for (let i = 0; i < 8; i++) {
      const map = page.getByRole("button", { name: "Зіставити", exact: true });
      if ((await map.count()) === 0) break;
      await map.first().click();
      await page.getByRole("dialog").waitFor();
      await page.waitForTimeout(400);
      if (i === 0) await shot(page, `import-mapping.${vp.name}`);
      const create = page.getByRole("dialog").getByRole("radio", { name: /^Створити/ });
      if ((await create.getAttribute("aria-checked")) === "true") {
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "сідниці", exact: true })
          .click();
      }
      await page.getByRole("dialog").getByRole("button", { name: "Обрати" }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
    }
    await page.waitForTimeout(300);
    await shot(page, `import-mapped.${vp.name}`);
    await page.getByRole("button", { name: "Зробити активним" }).click();
    await page.waitForURL((u) => u.hash === "#/plan");
    await ready(page);
    const plan = (await page.locator("main").first().textContent()) ?? "";
    check(
      /Верх\/Низ · гіпертрофія/.test(plan),
      `[${vp.name} plan-import] imported plan is not active`,
    );
    check(/Чернетки/.test(plan), `[${vp.name} plan-import] previous plan not listed as draft`);
    await shot(page, `plan-imported.${vp.name}`);
    await page.close();
  }
  await context.close();
}
// Синхронізація: форма → невірний ключ → успіх (конектор — у пам'яті сторінки).
if (want("sync")) {
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
      timezoneId: "Europe/Kyiv",
      locale: "uk-UA",
    });
    const page = await context.newPage();
    watch(page, `${vp.name} sync`);
    await page.goto(`${BASE_URL}/#/settings`);
    await ready(page);
    await page.getByText("Синхронізацію не налаштовано").first().waitFor({ timeout: 10_000 });
    await shot(page, `sync-form.${vp.name}`);
    const main = page.locator("main").first();
    const save = page.getByRole("button", { name: "Зберегти й синхронізувати" });
    await page.getByLabel(/Адреса конектора/).fill("https://script.google.com/macros/s/demo/exec");
    await page.getByLabel("Ключ API").fill("nope");
    await save.click();
    await main.getByText("Не синхронізовано: невірний ключ API").waitFor({ timeout: 10_000 });
    await shot(page, `sync-error.${vp.name}`);
    await main.getByRole("button", { name: "Змінити" }).click();
    await page.getByLabel("Ключ API").fill("demo-key");
    await save.click();
    await main.getByText("Синхронізовано: щойно").waitFor({ timeout: 30_000 });
    const done = (await main.getByText(/^Відправлено: \d+/).textContent()) ?? "";
    check(Number(/\d+/.exec(done)?.[0]) > 100, `[${vp.name} sync] history is not sent: ${done}`);
    check((await main.getByText(/Чекають/).count()) === 0, `[${vp.name} sync] queue is not empty`);
    await page.waitForTimeout(300);
    await shot(page, `sync-done.${vp.name}`);
    await context.close();
  }
}
await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`${errors.length} error(s)`);
  process.exit(1);
}
console.log("no console errors");
