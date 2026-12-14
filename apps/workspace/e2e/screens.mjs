// Скріншоти Workspace у трьох в'юпортах + сценарій швидкого додавання + збір помилок консолі.
// Потрібен запущений preview: `pnpm --filter @study/workspace build && pnpm --filter @study/workspace preview`
// Запуск (з кореня репозиторію): BASE_URL=http://localhost:4450 OUT=artifacts/workspace node apps/workspace/e2e/screens.mjs
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4450";
const OUT = process.env.OUT ?? "artifacts/workspace";
const viewports = [
  { name: "compact", width: 390, height: 844, touch: true },
  { name: "landscape", width: 844, height: 390, touch: true },
  { name: "expanded", width: 1440, height: 900, touch: false },
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const files = [];

function watch(page, tag) {
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[${tag}] ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[${tag}] ${e.message}`));
}

async function ready(page) {
  await page.waitForSelector("h1", { timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
}

async function shot(page, name) {
  const file = `${OUT}/${name}.png`;
  await page.screenshot({ path: file });
  files.push(file);
}

async function openProject(page, name) {
  await page.goto(`${BASE_URL}/#/projects`);
  await ready(page);
  await page.locator("main a", { hasText: name }).first().click();
  await page.waitForSelector(`h1:has-text("${name}")`);
  await page.waitForTimeout(300);
}

for (const vp of viewports) {
  for (const lang of ["uk", "en"]) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
    });
    const page = await context.newPage();
    const suffix = `${vp.name}${lang === "en" ? ".en" : ""}`;
    watch(page, suffix);
    await page.goto(`${BASE_URL}/?lang=${lang}#/`);
    await ready(page);
    await shot(page, `today.${suffix}`);
    if (lang === "uk" && vp.name === "compact") {
      await page.mouse.wheel(0, 700);
      await page.waitForTimeout(300);
      await shot(page, `today-scrolled.${suffix}`);
    }
    await openProject(page, "Minecraft Rust");
    await shot(page, `project.${suffix}`);
    if (lang === "uk") {
      await page.goto(`${BASE_URL}/#/projects`);
      await ready(page);
      await shot(page, `projects.${suffix}`);

      // Задача: шторка з «Сьогодні».
      await page.goto(`${BASE_URL}/#/`);
      await ready(page);
      await page
        .getByRole("button", { name: /Генерація чанків шумом Перліна/ })
        .first()
        .click();
      await page.waitForSelector('[role="dialog"] textarea');
      await page.waitForTimeout(600);
      await shot(page, `task-sheet.${suffix}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);

      // Швидке додавання з фразою (без збереження).
      await page.getByRole("button", { name: "Нова задача" }).first().click();
      await page
        .getByLabel("Задача природною мовою")
        .fill("завтра о 20 чанки перліном #minecraft-rust !1 нагадай за 30 хв");
      await page.waitForTimeout(600);
      await shot(page, `quick-add.${suffix}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);

      for (const tab of ["review", "notes", "agent"]) {
        await page.goto(`${BASE_URL}/#/${tab}`);
        await ready(page);
        await shot(page, `${tab}.${suffix}`);
      }
      await page.goto(`${BASE_URL}/#/review`);
      await ready(page);
      await page.getByRole("radio", { name: "Місяць" }).click();
      await page.waitForTimeout(400);
      await shot(page, `review-month.${suffix}`);
    }
    await context.close();
  }
}

// Доступність шторок: початковий фокус, Esc закриває, фокус повертається на кнопку, що відкрила.
const a11y = [];
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  watch(page, "a11y");
  const ok = (cond, what) => a11y.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const active = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      return {
        label: el?.getAttribute("aria-label") ?? el?.textContent?.trim().slice(0, 40) ?? "",
        inDialog: Boolean(el?.closest('[role="dialog"]')),
      };
    });
  await page.goto(`${BASE_URL}/#/`);
  await ready(page);
  const opener = page.getByRole("button", { name: /Генерація чанків шумом Перліна/ }).first();
  await opener.focus();
  await opener.press("Enter");
  await page.waitForSelector('[role="dialog"] textarea');
  await page.waitForTimeout(600);
  let a = await active();
  ok(
    a.inDialog && a.label === "Назва задачі",
    `task sheet: initial focus on the title (${a.label})`,
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  ok((await page.locator('[role="dialog"]').count()) === 0, "task sheet: Esc closes");
  a = await active();
  ok(/Генерація чанків/.test(a.label), `task sheet: focus returns to the row (${a.label})`);

  const fab = page.getByRole("button", { name: "Нова задача" });
  await fab.focus();
  await fab.press("Enter");
  await page.waitForTimeout(600);
  a = await active();
  ok(
    a.inDialog && a.label === "Задача природною мовою",
    `quick add: initial focus on the input (${a.label})`,
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  ok((await page.locator('[role="dialog"]').count()) === 0, "quick add: Esc closes");
  a = await active();
  ok(a.label === "Нова задача", `quick add: focus returns to the FAB (${a.label})`);
  const unlabeled = await page.evaluate(
    () =>
      [...document.querySelectorAll("button")].filter(
        (b) => !b.textContent?.trim() && !b.getAttribute("aria-label"),
      ).length,
  );
  ok(unlabeled === 0, `every icon-only button has a label (${unlabeled} without)`);
  await context.close();
}

// Сценарій: швидке додавання → задача в проєкті з P1, дзвінком і «Завтра · 20:00» → виконати → reload.
const flow = [];
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  watch(page, "flow");
  const title = "чанки перліном";
  await page.goto(`${BASE_URL}/#/`);
  await ready(page);
  await page.getByRole("button", { name: "Нова задача" }).click();
  await page
    .getByLabel("Задача природною мовою")
    .fill("завтра о 20 чанки перліном #minecraft-rust !1 нагадай за 30 хв");
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Додати задачу" }).click();
  await page.waitForTimeout(800);
  await openProject(page, "Minecraft Rust");
  const row = page.locator("li", { has: page.getByRole("button", { name: new RegExp(title) }) });
  const text = await row.textContent();
  const ok = (cond, what) => flow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  ok(text.includes("P1"), "row shows P1");
  ok(text.includes("Завтра · 20:00"), "row shows «Завтра · 20:00»");
  ok((await row.getByRole("img", { name: "Є нагадування" }).count()) === 1, "row shows the bell");
  await shot(page, "flow-added.compact");
  await row.getByRole("checkbox").click();
  await page.waitForTimeout(800);
  await page.reload();
  await ready(page);
  await page.getByRole("button", { name: /^Готово/ }).click();
  await page.waitForTimeout(300);
  const doneRow = page.locator("li", {
    has: page.getByRole("button", { name: new RegExp(title) }),
  });
  ok((await doneRow.count()) === 1, "after reload the task is in «Готово»");
  ok(
    (await doneRow.getByRole("checkbox").getAttribute("aria-checked")) === "true",
    "after reload the task is checked",
  );
  await shot(page, "flow-done-after-reload.compact");
  await context.close();
}

// Таймер: старт 25 хв із задачі → міні-панель і шторка таймера в 3 в'юпортах; пауза /
// продовження; reload лишає таймер (він з бази); заміна активного з підтвердженням;
// стоп із нотаткою → запис у «Журналі» проєкту.
const timerFlow = [];
{
  const ok = (cond, what) => timerFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const task = "Генерація чанків шумом Перліна";
  const mini = (page) => page.locator('section[aria-label="Активний таймер"]');
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
    });
    const page = await context.newPage();
    watch(page, `timer.${vp.name}`);
    await page.goto(`${BASE_URL}/#/`);
    await ready(page);
    await page
      .getByRole("button", { name: `Таймер для задачі: ${task}` })
      .first()
      .click();
    await page.waitForSelector('[role="dialog"] [role="radiogroup"]');
    await page.waitForTimeout(600);
    await shot(page, `timer-start.${vp.name}`);
    ok(
      (await page.getByRole("radio", { name: "25 хв" }).getAttribute("aria-checked")) === "true",
      `${vp.name}: 25 min is the default mode`,
    );
    ok(
      (await page.locator('[role="dialog"]').textContent()).includes("Minecraft Rust"),
      `${vp.name}: the task's project is preselected`,
    );
    await page.getByRole("button", { name: "Почати" }).click();
    await mini(page).waitFor({ timeout: 5000 });
    await page.waitForTimeout(1500);
    ok((await mini(page).textContent()).includes(task), `${vp.name}: mini bar shows the task`);
    await shot(page, `timer-mini.${vp.name}`);
    if (vp.name === "compact") {
      // FAB не налазить на міні-панель.
      const fab = await page.getByRole("button", { name: "Нова задача" }).boundingBox();
      const bar = await mini(page).boundingBox();
      ok(fab && bar && fab.y + fab.height <= bar.y, "compact: the FAB sits above the mini bar");
    }
    await page
      .getByRole("button", { name: /Відкрити таймер/ })
      .first()
      .click();
    await page.waitForSelector('[role="dialog"] [role="timer"]');
    await page.waitForTimeout(700);
    await shot(page, `timer-sheet.${vp.name}`);

    if (vp.name === "compact") {
      const dialog = page.locator('[role="dialog"]');
      await dialog.getByRole("button", { name: "Пауза" }).click();
      await dialog.getByRole("button", { name: "Продовжити" }).waitFor({ timeout: 3000 });
      const a = await dialog.locator('[role="timer"]').textContent();
      await page.waitForTimeout(2100);
      const b = await dialog.locator('[role="timer"]').textContent();
      ok(a === b, `paused clock does not tick (${a} → ${b})`);
      await shot(page, "timer-paused.compact");
      await dialog.getByRole("button", { name: "Продовжити" }).click();
      await dialog.getByRole("button", { name: "Пауза" }).waitFor({ timeout: 3000 });
      await page.waitForTimeout(2100);
      const c = await dialog.locator('[role="timer"]').textContent();
      ok(c !== b, `resumed clock ticks (${b} → ${c})`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);

      await page.reload();
      await ready(page);
      await mini(page).waitFor({ timeout: 5000 });
      ok(
        (await mini(page).textContent()).includes(task),
        "after reload the timer is still running",
      );

      // Другий старт питає підтвердження.
      await openProject(page, "Minecraft Rust");
      await page.getByRole("button", { name: "Запустити таймер" }).click();
      await page.waitForSelector('[role="dialog"] [role="radiogroup"]');
      await page.waitForTimeout(500);
      await page.getByRole("radio", { name: "Секундомір" }).click();
      await page.getByRole("button", { name: "Почати" }).click();
      ok(
        (await page.getByText("Зупинити поточний і почати новий?").count()) === 1,
        "starting a second timer asks to confirm",
      );
      await shot(page, "timer-replace.compact");
      await page.getByRole("button", { name: "Скасувати" }).click();
      await page.waitForTimeout(500);

      await page
        .getByRole("button", { name: /Відкрити таймер/ })
        .first()
        .click();
      await page.waitForSelector('[role="dialog"] [role="timer"]');
      await page.getByLabel("Нотатка до запису").fill("Октави працюють");
      await page.getByRole("button", { name: "Стоп і записати" }).click();
      await page.waitForTimeout(900);
      ok((await mini(page).count()) === 0, "stop removes the mini bar");
      await page.getByRole("tab", { name: "Журнал" }).click();
      await page.waitForTimeout(500);
      const log = await page.locator("main").textContent();
      ok(log.includes("Октави працюють"), "the stopped entry with its note is in the project log");
      await shot(page, "project-log.compact");
      await page.getByRole("button", { name: "Додати запис" }).click();
      await page.waitForTimeout(300);
      await shot(page, "project-log-add.compact");
    }
    await context.close();
  }

  // Журнал проєкту на landscape і ПК (з демо-записами).
  for (const vp of viewports.filter((v) => v.name !== "compact")) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
    });
    const page = await context.newPage();
    watch(page, `log.${vp.name}`);
    await openProject(page, "Minecraft Rust");
    await page.getByRole("tab", { name: "Журнал" }).click();
    await page.waitForTimeout(500);
    await shot(page, `project-log.${vp.name}`);
    await context.close();
  }

  // Кінець помодоро: годинник браузера прокручується на 28 хв → тост і «понад план».
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    watch(page, "timer.overrun");
    await page.clock.install();
    await page.goto(`${BASE_URL}/#/`);
    await ready(page);
    await page
      .getByRole("button", { name: `Таймер для задачі: ${task}` })
      .first()
      .click();
    await page.waitForSelector('[role="dialog"] [role="radiogroup"]');
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "Почати" }).click();
    await mini(page).waitFor({ timeout: 5000 });
    await page.clock.fastForward("28:12");
    await page.waitForTimeout(300);
    ok(
      (await page.getByText(`Час вийшов: ${task}`).count()) === 1,
      "pomodoro end shows a toast while visible",
    );
    await shot(page, "timer-done-toast.compact");
    await page
      .getByRole("button", { name: /Відкрити таймер/ })
      .first()
      .click();
    await page.waitForSelector('[role="dialog"] [role="timer"]');
    await page.waitForTimeout(700);
    ok(
      (await page.getByText(/^\+03:1\d понад план$/).count()) === 1,
      "overrun line «+03:12 понад план»",
    );
    await shot(page, "timer-overrun.compact");
    await context.close();
  }
}

await browser.close();
for (const f of files) console.log(f);
for (const f of [...a11y, ...flow, ...timerFlow]) console.log(f);
if (errors.length) {
  console.error(`${errors.length} console error(s):\n${errors.join("\n")}`);
}
if (errors.length || [...a11y, ...flow, ...timerFlow].some((f) => f.startsWith("FAIL"))) {
  process.exit(1);
}
console.log("no console errors");
