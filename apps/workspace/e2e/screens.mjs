// Скріншоти Workspace у трьох в'юпортах + сценарії (швидке додавання, таймер, нотатки, агент) + збір помилок консолі.
// Агент відповідає демо-моделлю (ScriptedChatLlm без ключа) — справжніх викликів Gemini немає.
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

// ONLY=models,agent — лише ці частини (screens, a11y, quick, timer, notes, agent, projects, models, mirror, dayplan, evening, notify, dayreport, focus).
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const want = (name) => ONLY.length === 0 || ONLY.includes(name);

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

/** Надіслати повідомлення агенту з поля вводу вкладки або панелі (Enter). */
async function sendToAgent(page, text, opts = {}) {
  if (!opts.here && !page.url().includes("#/agent")) {
    await page.goto(`${BASE_URL}/#/agent`);
    await ready(page);
  }
  const input = page.getByLabel("Повідомлення агенту").last();
  await input.fill(text);
  await input.press("Enter");
}

async function openProject(page, name) {
  await page.goto(`${BASE_URL}/#/projects`);
  await ready(page);
  await page.locator("main a", { hasText: name }).first().click();
  await page.waitForSelector(`h1:has-text("${name}")`);
  await page.waitForTimeout(300);
}

if (want("screens"))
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

        for (const tab of ["review", "agent"]) {
          await page.goto(`${BASE_URL}/#/${tab}`);
          await ready(page);
          await shot(page, `${tab}.${suffix}`);
        }
        // Агент: пропозиція в чаті, екран «Пропозиції».
        await sendToAgent(page, "створи 3 задачі для чанків у Minecraft Rust");
        await page.getByRole("button", { name: "Підтвердити" }).first().waitFor({ timeout: 8000 });
        await page.waitForTimeout(300);
        await shot(page, `agent-proposal.${suffix}`);
        await page.goto(`${BASE_URL}/#/agent/proposals`);
        await ready(page);
        await shot(page, `proposals.${suffix}`);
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
if (want("a11y")) {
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
  ok(a.label === "Нова задача", `quick add: focus returns to «+» (${a.label})`);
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
if (want("quick")) {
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
  await page.getByRole("radio", { name: /^Готово/ }).click();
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

/** Таймер задачі: на ПК — кнопка в рядку, на дотик — у шторці задачі. */
async function startTimer(page, task, touch) {
  if (!touch) {
    await page
      .getByRole("button", { name: `Таймер для задачі: ${task}` })
      .first()
      .click();
    return;
  }
  await page.locator("main li button:not([role])", { hasText: task }).first().click();
  await page.waitForSelector('[role="dialog"]');
  await page.waitForTimeout(500);
  await page.locator('[role="dialog"]').getByRole("button", { name: "Таймер" }).click();
}

// Таймер: старт 25 хв із задачі → міні-панель і шторка таймера в 3 в'юпортах; пауза /
// продовження; reload лишає таймер (він з бази); заміна активного з підтвердженням;
// стоп із нотаткою → запис у «Журналі» проєкту.
const timerFlow = [];
if (want("timer")) {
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
    await startTimer(page, task, vp.touch);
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
      // Панель таймера — над меню з Іскрою, порада Іскри на цей час зникає.
      const bar = await mini(page).boundingBox();
      const spark = await page.locator('nav [data-spark="nav"]').boundingBox();
      ok(bar && spark && bar.y + bar.height <= spark.y, "compact: the timer bar clears Iskra");
      ok(
        (await page.getByRole("region", { name: "Іскра каже" }).count()) === 0,
        "compact: Iskra is silent while the timer runs",
      );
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
    await startTimer(page, task, true);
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

// Нотатки: усі екрани в 3 в'юпортах (домівка, папка, пошук, нотатка, редактор, шторки, кошик,
// вкладка проєкту, зв'язки задачі).
if (want("notes")) {
  const note = (p) => `${BASE_URL}/#/notes/note/${encodeURIComponent(p)}`;
  const FORMAT = "Minecraft Rust/Формат чанків.md";
  for (const vp of viewports) {
    for (const lang of ["uk", "en"]) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        isMobile: vp.touch,
      });
      const page = await context.newPage();
      const suffix = `${vp.name}${lang === "en" ? ".en" : ""}`;
      watch(page, `notes.${suffix}`);
      const go = async (hash, name) => {
        await page.goto(`${BASE_URL}/?lang=${lang}#/${hash}`);
        await ready(page);
        await page.waitForTimeout(500);
        await shot(page, `${name}.${suffix}`);
      };
      await go("notes", "notes-home");
      if (lang === "en") {
        await go(`notes/note/${encodeURIComponent(FORMAT)}`, "notes-note");
        await context.close();
        continue;
      }
      await go(`notes/folder/${encodeURIComponent("Minecraft Rust")}`, "notes-folder");
      await go("notes/search", "notes-search");
      await page.goto(`${BASE_URL}/#/notes/search?q=${encodeURIComponent("чанк")}`);
      await ready(page);
      await page.waitForTimeout(700);
      await shot(page, `notes-search-results.${suffix}`);
      await go(`notes/note/${encodeURIComponent(FORMAT)}`, "notes-note");
      if (vp.name === "compact") {
        await page.mouse.wheel(0, 1400);
        await page.waitForTimeout(400);
        await shot(page, `notes-note-scrolled.${suffix}`);
      }
      // Неоднозначне посилання (дві «Ідеї») і шторка вибору.
      await go(
        `notes/note/${encodeURIComponent("Огляди/Тиждень 7–13 грудня.md")}`,
        "notes-review-note",
      );
      await page.locator('[data-wikilink="Ідеї"][data-state="ambiguous"]').first().click();
      await page.waitForSelector('[role="dialog"]');
      await page.waitForTimeout(600);
      await shot(page, `notes-ambiguous.${suffix}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      await go(`notes/edit/${encodeURIComponent(FORMAT)}`, "notes-editor");
      await page.waitForSelector(".cm-content");
      await page.waitForTimeout(300);
      await shot(page, `notes-editor.${suffix}`);
      // Меню «⋯» і шторки.
      await page.goto(note(FORMAT));
      await ready(page);
      await page.getByRole("button", { name: "Ще" }).last().click();
      await page.waitForTimeout(200);
      await shot(page, `notes-menu.${suffix}`);
      await page.getByRole("menuitem", { name: "Перемістити" }).click();
      await page.waitForSelector('[role="dialog"]');
      await page.waitForTimeout(600);
      await shot(page, `notes-move.${suffix}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      await page.getByRole("button", { name: "Ще" }).last().click();
      await page.getByRole("menuitem", { name: "Перейменувати" }).click();
      await page.waitForSelector('[role="dialog"] input');
      await page.waitForTimeout(600);
      await shot(page, `notes-rename.${suffix}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      await go(`notes/folder/${encodeURIComponent("Minecraft Rust")}`, "notes-folder");
      await page.getByRole("button", { name: "Нова нотатка" }).first().click();
      await page.waitForSelector('[role="dialog"] input');
      await page.waitForTimeout(600);
      await shot(page, `notes-new.${suffix}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      await go("notes/trash", "notes-trash");
      await openProject(page, "Minecraft Rust");
      await page.getByRole("tab", { name: /^Нотатки/ }).click();
      await page.waitForTimeout(600);
      await shot(page, `project-notes.${suffix}`);
      await openProject(page, "Особистий сайт");
      await page.getByRole("tab", { name: /^Нотатки/ }).click();
      await page.waitForTimeout(400);
      await shot(page, `project-notes-nofolder.${suffix}`);
      if (vp.name === "compact") {
        // Задача з пов'язаними нотатками (шторка) і вибір нотатки.
        await page.goto(`${BASE_URL}/#/`);
        await ready(page);
        await page
          .getByRole("button", { name: /Генерація чанків шумом Перліна/ })
          .first()
          .click();
        await page.waitForSelector('[role="dialog"] textarea');
        await page.waitForTimeout(500);
        await page.getByRole("button", { name: "Привʼязати нотатку" }).scrollIntoViewIfNeeded();
        await page.getByRole("button", { name: "Привʼязати нотатку" }).click();
        await page.waitForTimeout(500);
        await shot(page, `task-links.${suffix}`);
      }
      await context.close();
    }
  }
}

// Сценарій нотаток (compact): створити в «Minecraft Rust» з [[Формат чанків]] і #тегом →
// автозбереження → reload зберігає → пошук із підсвіткою → перейменування оновлює посилання →
// переміщення → видалення з «Скасувати». Плюс фокус шторки нової нотатки.
const notesFlow = [];
if (want("notes")) {
  const ok = (cond, what) => notesFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  watch(page, "notes.flow");
  const title = "Біоми й шум";
  const active = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      return {
        label: el?.getAttribute("aria-label") ?? el?.id ?? "",
        inDialog: Boolean(el?.closest('[role="dialog"]')),
      };
    });
  await page.goto(`${BASE_URL}/#/notes/folder/${encodeURIComponent("Minecraft Rust")}`);
  await ready(page);
  const fab = page.getByRole("button", { name: "Нова нотатка" }).last();
  await fab.focus();
  await fab.press("Enter");
  await page.waitForSelector('[role="dialog"] input');
  await page.waitForTimeout(600);
  let a = await active();
  ok(a.inDialog && a.label === "new-note-title", `new note sheet: focus on the title (${a.label})`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(700);
  a = await active();
  ok(a.label === "Нова нотатка", `new note sheet: Esc returns focus to «+» (${a.label})`);
  await fab.click();
  await page.waitForSelector('[role="dialog"] input');
  ok(
    (await page.locator("#new-note-folder").inputValue()) === "Minecraft Rust",
    "new note goes to the open folder",
  );
  await page.locator("#new-note-title").fill(title);
  await page.getByRole("button", { name: "Створити й писати" }).click();
  await page.waitForSelector(".cm-content");
  await page.waitForTimeout(500);
  ok(page.url().includes("/notes/edit/"), "creating opens the editor");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Шум для біомів, формат — [[Формат чанків", { delay: 5 });
  await page.keyboard.press("Escape"); // закрити підказку [[
  await page.keyboard.press("End");
  await page.keyboard.type(" #perlin-noise", { delay: 5 });
  await page.getByText("збережено").first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(400);
  const typed = await page.locator(".cm-content").textContent();
  ok(typed.includes("[[Формат чанків]]"), `editor text has the link (${typed})`);
  await shot(page, "notes-flow-typed.compact");
  await page.reload();
  await ready(page);
  await page.waitForSelector(".cm-content");
  const reloaded = await page.locator(".cm-content").textContent();
  ok(
    reloaded.includes("[[Формат чанків]]") && reloaded.includes("#perlin-noise"),
    "after reload the note text persists",
  );
  await page.getByRole("button", { name: "Готово" }).click();
  await page.waitForTimeout(500);
  ok(
    (await page.locator('[data-wikilink="Формат чанків"][data-state="ok"]').count()) === 1,
    "reading view renders the [[link]]",
  );
  ok(
    (await page.getByRole("button", { name: "Шукати за тегом #perlin-noise" }).count()) >= 1,
    "reading view renders the #tag",
  );
  await shot(page, "notes-flow-view.compact");

  await page.goto(`${BASE_URL}/#/notes/search`);
  await ready(page);
  await page.getByLabel("Пошук у нотатках").fill("біомів");
  await page.waitForTimeout(700);
  const hit = page.locator("main li", { hasText: title });
  ok((await hit.count()) === 1, "search finds the new note");
  ok((await hit.locator("mark").first().textContent()) === "біомів", "search highlights the match");
  await shot(page, "notes-flow-search.compact");

  // Перейменувати «Формат чанків» → посилання в новій нотатці оновлюється.
  await page.goto(
    `${BASE_URL}/#/notes/note/${encodeURIComponent("Minecraft Rust/Формат чанків.md")}`,
  );
  await ready(page);
  await page.getByRole("button", { name: "Ще" }).first().click();
  await page.getByRole("menuitem", { name: "Перейменувати" }).click();
  await page.waitForSelector("#rename-note");
  await page.locator("#rename-note").fill("Формат чанку");
  await page.getByRole("button", { name: "Перейменувати" }).last().click();
  await page.waitForTimeout(900);
  ok(page.url().includes(encodeURIComponent("Формат чанку")), "rename updates the route");
  await page.goto(`${BASE_URL}/#/notes/note/${encodeURIComponent(`Minecraft Rust/${title}.md`)}`);
  await ready(page);
  await page.waitForTimeout(400);
  ok(
    (await page.locator('[data-wikilink="Формат чанку"][data-state="ok"]').count()) === 1,
    "rename rewrites [[Формат чанків]] → [[Формат чанку]]",
  );

  // Задача з посиланням на перейменовану нотатку (ws.task.relink) і далі її відкриває.
  await page.goto(`${BASE_URL}/#/`);
  await ready(page);
  await page
    .getByRole("button", { name: /Генерація чанків шумом Перліна/ })
    .first()
    .click();
  await page.waitForSelector('[role="dialog"] textarea');
  await page.waitForTimeout(500);
  const dialog = page.locator('[role="dialog"]');
  ok(
    (await dialog.getByText("Нотатка недоступна").count()) === 0,
    "relinked task: no «Нотатка недоступна»",
  );
  await dialog.getByRole("button", { name: "Відкрити нотатку «Формат чанку»" }).click();
  await page.waitForTimeout(800);
  ok(
    decodeURIComponent(page.url()).includes("Minecraft Rust/Формат чанку.md") &&
      (await page.locator("h1", { hasText: "Формат чанку" }).count()) >= 1,
    "relinked task opens the renamed note",
  );
  await page.goto(`${BASE_URL}/#/notes/note/${encodeURIComponent(`Minecraft Rust/${title}.md`)}`);
  await ready(page);
  await page.waitForTimeout(400);

  // Перемістити в «Світ».
  await page.getByRole("button", { name: "Ще" }).first().click();
  await page.getByRole("menuitem", { name: "Перемістити" }).click();
  await page.waitForSelector('[role="dialog"]');
  await page.waitForTimeout(500);
  await page.locator('[role="dialog"]').getByRole("button", { name: /^Світ/ }).click();
  await shot(page, "notes-flow-move.compact");
  await page.getByRole("button", { name: "Перемістити сюди" }).click();
  await page.waitForTimeout(900);
  ok(
    decodeURIComponent(page.url()).includes(`Minecraft Rust/Світ/${title}.md`),
    "move changes the note's folder",
  );

  // Видалити → «Скасувати» повертає нотатку.
  await page.getByRole("button", { name: "Ще" }).first().click();
  await page.getByRole("menuitem", { name: "Видалити (у кошик)" }).click();
  await page.getByText(`«${title}» у кошику`).waitFor({ timeout: 3000 });
  await shot(page, "notes-flow-deleted.compact");
  ok(page.url().includes("/notes/folder/"), "delete leaves the note for its folder");
  await page.getByRole("button", { name: "Скасувати" }).click();
  await page.waitForTimeout(900);
  await page.goto(`${BASE_URL}/#/notes/folder/${encodeURIComponent("Minecraft Rust/Світ")}`);
  await ready(page);
  await page.waitForTimeout(400);
  ok((await page.locator("main", { hasText: title }).count()) === 1, "undo restores the note");
  const unlabeled = await page.evaluate(
    () =>
      [...document.querySelectorAll("button")].filter(
        (b) => !b.textContent?.trim() && !b.getAttribute("aria-label"),
      ).length,
  );
  ok(unlabeled === 0, `notes: every icon-only button has a label (${unlabeled} without)`);
  await context.close();
}

// ПК: набрати текст і одразу перейменувати з «⋯» у режимі редагування — текст не губиться.
if (want("notes")) {
  const ok = (cond, what) => notesFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  watch(page, "notes.rename-while-editing");
  await page.goto(`${BASE_URL}/#/notes/edit/${encodeURIComponent("Minecraft Rust/Ідеї.md")}`);
  await ready(page);
  await page.waitForSelector(".cm-content");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Швидкий рядок перед перейменуванням", { delay: 2 });
  await page.getByRole("button", { name: "Ще" }).last().click();
  await page.getByRole("menuitem", { name: "Перейменувати" }).click();
  await page.waitForSelector("#rename-note");
  await page.locator("#rename-note").fill("Ідеї світу");
  await page.getByRole("button", { name: "Перейменувати" }).last().click();
  await page.waitForTimeout(1200);
  ok(
    decodeURIComponent(page.url()).includes("/notes/edit/Minecraft Rust/Ідеї світу.md"),
    "desktop: rename while editing keeps the editor on the new path",
  );
  await page.waitForTimeout(600);
  await page.reload();
  await ready(page);
  await page.waitForSelector(".cm-content");
  ok(
    (await page.locator(".cm-content").textContent()).includes(
      "Швидкий рядок перед перейменуванням",
    ),
    "desktop: text typed right before rename is in the renamed note",
  );
  await shot(page, "notes-rename-while-editing.expanded");
  await context.close();
}

// Агент (W5b) з демо-моделлю: пропозиція → Підтвердити / Відхилити / Змінити, швидкі нотатка й задача,
// «Спланувати день», помилка квоти, огляд, налаштування ключа, ПК-панель.
const agentFlow = [];
if (want("agent")) {
  const ok = (cond, what) => agentFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  watch(page, "agent");
  const card = () => page.locator('section[aria-label^="Пропозиція"]').last();
  const projectRows = async (title) => {
    await openProject(page, "Minecraft Rust");
    // Рядок задачі (назва на початку імені); кнопка таймера «Таймер для «…»» не рахується.
    return page.getByRole("button", { name: new RegExp(`^${title}`) }).count();
  };
  const T1 = "Генерація висот чанка шумом Перліна";
  const T2 = "Збереження чанків у region-файли";
  const T3 = "Підвантаження чанків навколо гравця";
  ok((await projectRows(T1)) === 0, "no agent tasks before the proposal");

  await page.goto(`${BASE_URL}/#/agent`);
  await ready(page);
  const active = await page.evaluate(() => document.activeElement?.tagName ?? "");
  ok(active !== "TEXTAREA", `phone: the agent input is not autofocused (${active})`);
  await sendToAgent(page, "створи 3 задачі для чанків у Minecraft Rust");
  await page.getByText("Думаю над відповіддю…").waitFor({ timeout: 3000 });
  await shot(page, "agent-flow-typing.compact");
  await card().waitFor({ timeout: 8000 });
  ok((await card().getByText("Задачі · 3").count()) === 1, "proposal card lists 3 tasks");
  ok(
    (await card()
      .getByRole("button", { name: /^Змінити «/ })
      .count()) === 3,
    "every task of a group has its own «Змінити»",
  );
  const looked = page.getByRole("button", { expanded: false, name: /^(Переглянув|Знайшов)/ });
  if ((await looked.count()) > 0) {
    await looked.first().click();
    ok(
      (await page
        .getByRole("button", { expanded: true, name: /^(Переглянув|Знайшов)/ })
        .count()) === 1,
      "what the agent looked at unfolds from one line",
    );
  }
  await card()
    .getByRole("button", { name: `Змінити «${T2}»` })
    .click();
  await page.getByLabel("Назва задачі").waitFor();
  ok(
    (await page.getByLabel("Назва задачі").inputValue()) === T2,
    "the pencil opens exactly that task",
  );
  await page.waitForTimeout(500);
  await shot(page, "agent-flow-edit-one.compact");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  const threadUrl = page.url();
  ok(decodeURIComponent(threadUrl).includes("#/agent/t/"), "new thread opens in the URL");
  ok((await projectRows(T1)) === 0, "nothing changes before «Підтвердити»");
  await page.goto(threadUrl);
  await ready(page);
  await card().waitFor();
  await card().getByRole("button", { name: "Підтвердити" }).click();
  await page.getByText("Застосовано: 3").waitFor({ timeout: 4000 });
  await shot(page, "agent-flow-applied.compact");
  ok((await card().getByText("Підтверджено").count()) === 3, "card shows every item confirmed");
  ok(
    (await projectRows(T1)) === 1 &&
      (await page.getByRole("button", { name: new RegExp(`^${T3}`) }).count()) === 1,
    "«Підтвердити» adds the 3 tasks to Minecraft Rust",
  );
  await page
    .getByRole("button", { name: new RegExp(T2) })
    .first()
    .click();
  await page.waitForSelector('[role="dialog"] textarea');
  ok(
    (await page.locator('[role="dialog"]').getByText("Додав агент").count()) === 1,
    "the confirmed task has source agent",
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);

  // Відхилити: нічого не додається.
  await page.goto(`${BASE_URL}/#/agent`);
  await ready(page);
  await page.getByRole("button", { name: "Нова розмова" }).click();
  await sendToAgent(page, "створи 2 задачі для чанків у Minecraft Rust");
  await card().waitFor({ timeout: 8000 });
  await card().getByRole("button", { name: "Відхилити" }).click();
  await page.getByText("Відхилено: 2").waitFor({ timeout: 4000 });
  ok((await card().getByText("Відхилено").count()) === 2, "«Відхилити» marks both rejected");
  ok((await projectRows(T1)) === 1, "«Відхилити» adds no tasks");

  // Змінити: шторка задачі з полями пропозиції → «Зберегти» застосовує змінену.
  await page.goto(`${BASE_URL}/#/agent`);
  await ready(page);
  await page.getByRole("button", { name: "Нова розмова" }).click();
  await sendToAgent(page, "створи 1 задачу для чанків у Minecraft Rust");
  await card().waitFor({ timeout: 8000 });
  await card().getByRole("button", { name: "Змінити" }).click();
  const title = page.getByLabel("Назва задачі");
  await title.waitFor();
  ok((await title.inputValue()) === T1, "«Змінити» opens the task sheet prefilled");
  await page.waitForTimeout(400);
  await shot(page, "agent-flow-edit.compact");
  await title.fill("Чанки 32×32 замість 16×16");
  await page.getByRole("button", { name: "Зберегти", exact: true }).click();
  await page.waitForTimeout(800);
  ok(
    (await card().getByText("Підтверджено зі змінами").count()) === 1,
    "edited proposal is applied",
  );
  ok((await projectRows("Чанки 32×32")) === 1, "the edited task is in the project");

  // Швидко: «Як нотатку» (Вхідні) і «Як задачу» — без моделі.
  await page.goto(`${BASE_URL}/#/agent`);
  await ready(page);
  const input = page.getByLabel("Повідомлення агенту");
  await input.fill("Ідея: кешувати меші чанків");
  await page.getByRole("button", { name: "Як нотатку", exact: true }).click();
  await page.getByText(/Нотатку «.*» створено/).waitFor({ timeout: 4000 });
  ok((await input.inputValue()) === "", "«Як нотатку» clears the input");
  await page.goto(`${BASE_URL}/#/notes/folder/${encodeURIComponent("Вхідні")}`);
  await ready(page);
  await page.waitForTimeout(400);
  ok(
    (await page.getByText("Ідея кешувати меші чанків").count()) >= 1,
    "«Як нотатку» creates a note in Вхідні",
  );
  await page.goto(`${BASE_URL}/#/agent`);
  await ready(page);
  await page.getByLabel("Повідомлення агенту").fill("купити термопасту завтра");
  await page.getByRole("button", { name: "Як задачу", exact: true }).click();
  await page.getByText("Задачу «купити термопасту» додано").waitFor({ timeout: 4000 });
  ok(true, "«Як задачу» adds a task via ws.task.quick");

  // Enter — надіслати, Shift+Enter — новий рядок.
  const box = page.getByLabel("Повідомлення агенту");
  await box.fill("");
  await box.type("рядок 1");
  await box.press("Shift+Enter");
  await box.type("рядок 2");
  ok((await box.inputValue()) === "рядок 1\nрядок 2", "Shift+Enter inserts a new line");
  await box.fill("");

  // Квота: відповідь-помилка з часом і «Повторити».
  await page.getByRole("button", { name: "Нова розмова" }).click();
  await sendToAgent(page, "перевір ліміт");
  const alert = page.locator('[role="alert"]', { hasText: "Ліміт безкоштовної моделі" });
  await alert.waitFor({ timeout: 8000 });
  ok((await alert.getByText(/о \d\d:\d\d/).count()) === 1, "quota error shows the retry time");
  ok(
    (await alert.getByRole("button", { name: "Повторити" }).count()) === 1,
    "quota error has «Повторити»",
  );
  await shot(page, "agent-flow-quota.compact");

  // «Спланувати день» з брифінгу → розмова «План дня».
  await page.goto(`${BASE_URL}/#/`);
  await ready(page);
  await page.getByRole("button", { name: "Спланувати день" }).click();
  await page.waitForURL(/#\/agent\/t\//, { timeout: 5000 });
  await page
    .getByText(/План на сьогодні|На сьогодні/)
    .first()
    .waitFor({ timeout: 8000 });
  ok(
    (await page.getByRole("heading", { name: "Агент" }).count()) >= 1,
    "«Спланувати день» opens the agent",
  );
  ok(
    (await page.getByText("Сплануй мій день", { exact: false }).count()) >= 1,
    "plan request is sent",
  );
  await page.getByRole("button", { name: "Розмови", exact: true }).click();
  await page.waitForTimeout(500);
  ok(
    (await page.locator('[role="dialog"]').getByText("План дня").count()) === 1,
    "thread list has «План дня»",
  );
  await shot(page, "agent-flow-threads.compact");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  // Огляд: текст агента в картці → «Зберегти як нотатку».
  await page.goto(`${BASE_URL}/#/review`);
  await ready(page);
  await page.getByRole("button", { name: "Попросити огляд" }).click();
  await page.getByText(/Огляд за тиждень/).waitFor({ timeout: 8000 });
  await page.getByRole("button", { name: "Зберегти як нотатку" }).click();
  await page.getByText("Огляд збережено в «Огляди»").waitFor({ timeout: 4000 });
  await shot(page, "agent-flow-review.compact");
  ok(true, "review text is generated and saved as a note");

  // Налаштування: ключ лише в пам'яті (не в localStorage / URL).
  await page.goto(`${BASE_URL}/#/`);
  await ready(page);
  await page.getByRole("button", { name: "Налаштування агента" }).click();
  await page.getByLabel("Ключ Gemini API").fill("AIzaTEST-not-a-real-key");
  await page.getByRole("button", { name: "Використати ключ" }).click();
  await page.getByText("Ключ задано — до закриття вкладки").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "agent-flow-settings.compact");
  const leaked = await page.evaluate(async () => {
    const ls = JSON.stringify({ ...localStorage });
    return ls.includes("AIzaTEST") || location.href.includes("AIzaTEST");
  });
  ok(!leaked, "the key is not in localStorage or the URL");
  await page.getByRole("button", { name: "Забути ключ" }).click();
  await page.getByText("Ключа немає — відповідає демо-модель").waitFor();
  await page.keyboard.press("Escape");
  await context.close();
}

// ПК: панель агента праворуч, автофокус поля, відповідь з чипами нотаток → нотатка.
if (want("agent")) {
  const ok = (cond, what) => agentFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  watch(page, "agent.desktop");
  await page.goto(`${BASE_URL}/#/`);
  await ready(page);
  const dock = page.locator('aside[aria-label="Агент"]');
  ok(
    (await dock.getByLabel("Повідомлення агенту").count()) === 1,
    "desktop: agent docked on Сьогодні",
  );
  await sendToAgent(page, "Що я записав про чанки?", { here: true });
  await dock
    .getByText(/Знайшов \d+ нотат/)
    .first()
    .waitFor({ timeout: 8000 });
  await page.waitForTimeout(300);
  await shot(page, "agent-dock.expanded");
  await dock.getByRole("button", { name: "Згорнути панель агента" }).click();
  await page.waitForTimeout(300);
  ok(
    (await dock.getByLabel("Повідомлення агенту").count()) === 0,
    "desktop: the panel collapses to the strip",
  );
  await shot(page, "agent-dock-collapsed.expanded");
  await dock.getByRole("button", { name: "Розгорнути панель агента" }).first().click();
  await page.waitForTimeout(300);
  await dock.getByRole("button", { name: "Формат чанків" }).first().click();
  await page.waitForTimeout(800);
  ok(
    decodeURIComponent(page.url()).includes("Формат чанків.md"),
    "desktop: a note chip in the activity row opens the note",
  );
  ok(
    (await dock.getByLabel("Повідомлення агенту").count()) === 1,
    "desktop: the panel stays open on Нотатки",
  );
  await page.goto(`${BASE_URL}/#/agent`);
  await ready(page);
  await page.waitForTimeout(300);
  const tag = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
  ok(tag === "Повідомлення агенту", `desktop: the agent input is autofocused (${tag})`);
  await shot(page, "agent-tab.expanded");
  const unlabeled = await page.evaluate(
    () =>
      [...document.querySelectorAll("button")].filter(
        (b) => !b.textContent?.trim() && !b.getAttribute("aria-label"),
      ).length,
  );
  ok(unlabeled === 0, `agent: every icon-only button has a label (${unlabeled} without)`);
  await context.close();
}

// Проєкти (compact + expanded): створити «Minecraft Rust 2» з текою нотаток → у списку й рейці;
// задача з підзадачами (n/m у рядку); дошка: «Згодом» → «Зараз» (меню на дотик, перетягування
// мишею); ручний порядок (↑↓ і ручка); перейменування з текою (посилання задачі на нотатку
// живе); видалення з «Перенести у Вхідні» → «Скасувати». Знімки в 3 в'юпортах.
const projectsFlow = [];
if (want("projects")) {
  const ok = (cond, what) => projectsFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const name = "Minecraft Rust 2";
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  watch(page, "projects.flow");
  const dialog = page.locator('[role="dialog"]');
  const closeSheet = async () => {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
  };
  const quickAdd = async (text) => {
    await page.getByRole("button", { name: "Нова задача" }).click();
    await page.getByLabel("Задача природною мовою").fill(text);
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Додати задачу" }).click();
    await page.waitForTimeout(700);
  };

  // 1. Новий проєкт з «+».
  await page.goto(`${BASE_URL}/#/projects`);
  await ready(page);
  await page.getByRole("button", { name: "Новий проєкт" }).click();
  await page.waitForSelector('[role="dialog"] input');
  await page.waitForTimeout(500);
  await shot(page, "project-new.compact");
  ok(
    await dialog.getByRole("checkbox", { name: /Створити теку нотаток/ }).isChecked(),
    "new project: «Створити теку нотаток» is on by default",
  );
  await dialog.getByLabel("Назва").fill("minecraft rust");
  await dialog.getByRole("button", { name: "Створити" }).click();
  await page.waitForTimeout(500);
  ok(
    (await dialog.getByText("Проєкт «minecraft rust» уже існує").count()) === 1,
    "duplicate name (case-insensitive) is refused",
  );
  await dialog.getByLabel("Назва").fill(name);
  await dialog.getByLabel("Мета").fill("Друга спроба: мережа й рендер");
  await dialog.getByRole("radio", { name: "Ракета" }).click();
  await dialog.getByRole("button", { name: "Створити" }).click();
  await page.waitForSelector(`h1:has-text("${name}")`);
  await page.waitForTimeout(500);
  ok(true, "creating opens the new project");
  await page.getByRole("tab", { name: /Нотатки/ }).click();
  await page.waitForTimeout(500);
  ok(
    (await page.getByText(`Папка «${name}»`).count()) === 1,
    "the notes folder was created and linked",
  );
  await page.getByRole("tab", { name: "Задачі" }).click();
  await page.goto(`${BASE_URL}/#/projects`);
  await ready(page);
  ok((await page.locator("main a", { hasText: name }).count()) === 1, "new project is in the list");
  await page.getByRole("button", { name: "Знайти проєкт" }).click();
  await page.getByLabel("Пошук проєктів").fill("друга спроба");
  await page.waitForTimeout(300);
  ok((await page.locator("main li a").count()) === 1, "search by goal finds only the new project");
  await page.getByRole("button", { name: "Закрити пошук" }).click();

  // 2. Задача з підзадачами.
  await page.locator("main a", { hasText: name }).click();
  await page.waitForSelector(`h1:has-text("${name}")`);
  await quickAdd("Чанки другої версії !3");
  await quickAdd("Друга задача !3");
  await page
    .getByRole("button", { name: /Чанки другої версії/ })
    .first()
    .click();
  await page.waitForSelector('[role="dialog"] textarea');
  await page.waitForTimeout(400);
  for (const sub of ["Шум", "Біоми"]) {
    await dialog.getByLabel("Нова підзадача").fill(sub);
    await dialog.getByLabel("Нова підзадача").press("Enter");
    await page.waitForTimeout(500);
  }
  ok(
    (await dialog.getByRole("button", { name: /Відкрити підзадачу/ }).count()) === 2,
    "task sheet lists two subtasks",
  );
  await dialog.getByRole("checkbox", { name: /Шум/ }).click();
  await page.waitForTimeout(500);
  ok(
    (await dialog.getByText("Підзадачі · 1/2").count()) === 1,
    "toggling a subtask updates «Підзадачі · 1/2»",
  );
  await shot(page, "task-subtasks.compact");
  await closeSheet();
  const parentRow = page.locator("main li", {
    has: page.getByRole("button", { name: /Чанки другої версії/ }),
  });
  ok((await parentRow.textContent()).includes("1/2"), "list row shows subtasks 1/2");
  ok(
    (await page.getByRole("button", { name: /^Біоми/ }).count()) === 0,
    "subtasks are not separate rows in the project list",
  );

  // 3. Дошка: «Згодом» → «Зараз» через меню (дотик).
  await page.getByRole("radio", { name: "Дошка" }).click();
  await page.waitForTimeout(400);
  const later = page.locator('[data-col="later"]');
  ok(
    (await later.getByText("Чанки другої версії").count()) === 1,
    "board: the task starts in «Згодом»",
  );
  await page.getByRole("button", { name: "Перемістити «Чанки другої версії» в…" }).click();
  await page.getByRole("menuitem", { name: "Зараз" }).click();
  await page.waitForTimeout(700);
  ok(
    (await page.locator('[data-col="now"]').getByText("Чанки другої версії").count()) === 1,
    "board: moved to «Зараз» (status doing)",
  );
  await shot(page, "project-board.compact");

  // 4. Ручний порядок кнопками ↑↓.
  await page.getByRole("radio", { name: "Список" }).click();
  await page.locator("select:has(option[value=manual])").selectOption("manual");
  await page.waitForTimeout(300);
  const titles = () =>
    page
      .locator("main li[data-id]")
      .evaluateAll((els) => els.map((e) => e.querySelector(".t-task")?.textContent ?? ""));
  const before = await titles();
  ok(before[0] === "Чанки другої версії", `manual: initial order (${before.join(", ")})`);
  await page.getByRole("button", { name: "Вище: Друга задача" }).click();
  await page.waitForTimeout(600);
  await page.reload();
  await ready(page);
  await page.locator("select:has(option[value=manual])").selectOption("manual");
  await page.waitForTimeout(300);
  const after = await titles();
  ok(
    after[0] === "Друга задача" && after[1] === "Чанки другої версії",
    `manual: «Вище» persists after reload (${after.join(", ")})`,
  );
  await shot(page, "project-manual.compact");

  // 5. Нотатка в теці проєкту, прив'язана до задачі.
  await page.getByRole("tab", { name: /Нотатки/ }).click();
  await page.getByRole("button", { name: "Нова нотатка" }).first().click();
  await page.waitForSelector("#new-note-title");
  await page.locator("#new-note-title").fill("План");
  await page.getByRole("button", { name: "Створити й писати" }).click();
  await page.waitForSelector(".cm-content");
  await page.waitForTimeout(400);
  await page.goBack();
  await page.waitForSelector(`h1:has-text("${name}")`);
  await page.getByRole("tab", { name: "Задачі" }).click();
  await page
    .getByRole("button", { name: /Друга задача/ })
    .first()
    .click();
  await page.waitForSelector('[role="dialog"] textarea');
  await dialog.getByRole("button", { name: /Привʼязати нотатку/ }).click();
  await dialog.getByLabel("Знайти нотатку").fill("План");
  await page.waitForTimeout(600);
  await dialog.getByRole("button", { name: /План/ }).first().click();
  await dialog.getByRole("button", { name: "Зберегти" }).click();
  await page.waitForTimeout(700);

  // 6. Перейменувати проєкт разом із текою.
  const renamed = "Minecraft Rust Next";
  await page.getByRole("button", { name: "Дії з проєктом" }).click();
  await page.getByRole("menuitem", { name: "Редагувати" }).click();
  await page.waitForSelector('[role="dialog"] input');
  await dialog.getByLabel("Назва").fill(renamed);
  await page.waitForTimeout(200);
  ok(
    await dialog.getByRole("checkbox", { name: /Перейменувати й теку нотаток/ }).isChecked(),
    "rename offers to rename the notes folder (on)",
  );
  await shot(page, "project-edit.compact");
  await dialog.getByRole("button", { name: "Зберегти" }).click();
  await page.waitForSelector(`h1:has-text("${renamed}")`);
  await page.waitForTimeout(500);
  await page.getByRole("tab", { name: /Нотатки/ }).click();
  await page.waitForTimeout(400);
  ok((await page.getByText(`Папка «${renamed}»`).count()) === 1, "the notes folder was renamed");
  await page.getByRole("tab", { name: "Задачі" }).click();
  await page
    .getByRole("button", { name: /Друга задача/ })
    .first()
    .click();
  await page.waitForSelector('[role="dialog"] textarea');
  await page.waitForTimeout(400);
  ok(
    (await dialog.getByText("Нотатка недоступна").count()) === 0 &&
      (await dialog.getByText(`${renamed}/План.md`).count()) === 1,
    "task link follows the renamed folder",
  );
  await closeSheet();

  // 7. Видалити з перенесенням у Вхідні → «Скасувати».
  await page.getByRole("button", { name: "Дії з проєктом" }).click();
  await page.getByRole("menuitem", { name: "Видалити" }).click();
  await page.waitForSelector('[role="dialog"] input[type="radio"]');
  await page.waitForTimeout(400);
  ok(
    (await dialog.getByText(`Тека нотаток «${renamed}» лишиться`).count()) === 1,
    "delete says the notes folder is kept",
  );
  await shot(page, "project-delete.compact");
  await dialog.getByRole("radio", { name: "Перенести у Вхідні" }).check();
  await dialog.getByRole("button", { name: "Видалити проєкт" }).click();
  await page.waitForTimeout(900);
  ok(page.url().endsWith("#/projects"), "after delete the list opens");
  ok((await page.locator("main a", { hasText: renamed }).count()) === 0, "deleted: not listed");
  const inbox = await page.evaluate(() => location.hash);
  ok(inbox === "#/projects", "route is the projects list");
  await page.getByRole("button", { name: "Скасувати" }).click();
  await page.waitForTimeout(900);
  ok(
    (await page.locator("main a", { hasText: renamed }).count()) === 1,
    "undo restores the project",
  );
  await page.locator("main a", { hasText: renamed }).click();
  await page.waitForSelector(`h1:has-text("${renamed}")`);
  await page.waitForTimeout(400);
  ok(
    (await page.getByRole("button", { name: /^Друга задача/ }).count()) === 1 &&
      (await page.getByRole("button", { name: /^Чанки другої версії/ }).count()) === 1,
    "undo brings the tasks back into the project",
  );
  await context.close();
}

// Проєкти на ПК: «+ Проєкт» у рейці, перетягування на дошці й ручне перетягування рядка.
if (want("projects")) {
  const ok = (cond, what) => projectsFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  watch(page, "projects.desk");
  await openProject(page, "Minecraft Rust");
  await page.getByRole("radio", { name: "Дошка" }).click();
  await page.waitForTimeout(500);
  const card = page.locator('[data-col="later"] li', { hasText: "Greedy meshing" }).first();
  const target = await page.locator('[data-col="now"]').boundingBox();
  const box = await card.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + 40, { steps: 4 });
  await page.mouse.move(target.x + target.width / 2, target.y + 60, { steps: 8 });
  await page.waitForTimeout(150);
  await shot(page, "project-board-drag.expanded");
  await page.mouse.up();
  await page.waitForTimeout(800);
  ok(
    (await page.locator('[data-col="now"]').getByText("Greedy meshing").count()) === 1,
    "desktop: drag a card «Згодом» → «Зараз»",
  );
  ok((await page.locator('[role="dialog"]').count()) === 0, "desktop: drop does not open the task");
  await shot(page, "project-board.expanded");
  await page.getByRole("radio", { name: "Список" }).click();
  await page.locator("select:has(option[value=manual])").selectOption("manual");
  await page.waitForTimeout(400);
  const rows = page.locator("main li[data-id]");
  const first = await rows.nth(0).locator(".t-task").textContent();
  const handle = rows.nth(0).locator("[data-drag]");
  const h = await handle.boundingBox();
  const third = await rows.nth(2).boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2, h.y + 30, { steps: 4 });
  await page.mouse.move(h.x + h.width / 2, third.y + third.height - 4, { steps: 8 });
  await shot(page, "project-manual-drag.expanded");
  await page.mouse.up();
  await page.waitForTimeout(800);
  const order = await rows.evaluateAll((els) =>
    els.map((e) => e.querySelector(".t-task")?.textContent ?? ""),
  );
  ok(order[2] === first, `desktop: drag a row by its handle to 3rd place (${order.slice(0, 3)})`);
  await page.goto(`${BASE_URL}/#/projects`);
  await ready(page);
  await page.locator("aside").getByRole("button", { name: "Новий проєкт" }).click();
  await page.waitForSelector('[role="dialog"] input');
  await page.locator('[role="dialog"]').getByLabel("Назва").fill("Minecraft Rust 2");
  await page.locator('[role="dialog"]').getByRole("button", { name: "Створити" }).click();
  await page.waitForSelector('h1:has-text("Minecraft Rust 2")');
  await page.waitForTimeout(500);
  ok(
    (await page.locator("aside a", { hasText: "Minecraft Rust 2" }).count()) === 1,
    "desktop: the new project appears in the rail",
  );
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`${BASE_URL}/#/projects`);
    await ready(page);
    await shot(page, `projects-list.${vp.name}`);
  }
  await context.close();
}

// Ті самі екрани в landscape (дотик): дошка, шторка нового проєкту.
if (want("projects")) {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  watch(page, "projects.landscape");
  await openProject(page, "Minecraft Rust");
  await page.getByRole("radio", { name: "Дошка" }).click();
  await page.waitForTimeout(500);
  await shot(page, "project-board.landscape");
  await page.goto(`${BASE_URL}/#/projects`);
  await ready(page);
  await page.getByRole("button", { name: "Новий проєкт" }).click();
  await page.waitForSelector('[role="dialog"] input');
  await page.waitForTimeout(500);
  await shot(page, "project-new.landscape");
  await context.close();
}

// Модель агента (W8a): екран «Модель агента» в налаштуваннях, чип моделі в шапці розмови,
// шторка «Модель розмови» і «Перемкнути на …» після вичерпаної квоти (демо-модель). 3 в'юпорти.
const modelsFlow = [];
if (want("models")) {
  const ok = (cond, what) => modelsFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  for (const vp of viewports) {
    for (const lang of vp.name === "compact" ? ["uk", "en"] : ["uk"]) {
      const en = lang === "en";
      const L = en
        ? { settings: "Agent settings", models: "Agent model", lite: /Gemini Flash-Lite/ }
        : { settings: "Налаштування агента", models: "Модель агента", lite: /Gemini Flash-Lite/ };
      const suffix = `${vp.name}${en ? ".en" : ""}`;
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        isMobile: vp.touch,
      });
      const page = await context.newPage();
      watch(page, `models.${suffix}`);
      await page.goto(`${BASE_URL}/?lang=${lang}#/`);
      await ready(page);
      await page.getByRole("button", { name: L.settings }).first().click();
      await page.getByRole("button", { name: new RegExp(`^${L.models}`) }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("radio").first().waitFor();
      await page.waitForTimeout(500);
      await shot(page, `models.${suffix}`);
      if (en) {
        await context.close();
        continue;
      }
      ok(
        (await dialog.getByText("gemini-flash-lite-latest").count()) >= 1,
        `${vp.name}: built-in list shows Flash-Lite`,
      );
      ok(
        (await dialog.getByText("llama-3.3-70b-versatile").count()) === 1,
        `${vp.name}: Groq model is listed`,
      );
      ok((await dialog.getByText(/pro\b/i).count()) === 0, `${vp.name}: no Pro models`);
      // Вибір Flash-Lite як моделі чату.
      await dialog
        .getByRole("radio", { name: /^Gemini Flash-Lite/ })
        .first()
        .check({ force: true });
      await dialog.getByText("Збережено", { exact: true }).first().waitFor({ timeout: 4000 });
      ok(
        await dialog
          .getByRole("radio", { name: /^Gemini Flash-Lite/ })
          .first()
          .isChecked(),
        `${vp.name}: Flash-Lite is the chat model`,
      );
      // Оновлення без ключа — пояснення, а не помилка.
      await dialog.getByRole("button", { name: "Оновити" }).click();
      await dialog.getByText("Потрібен ключ Gemini, щоб прочитати список з API.").waitFor();
      ok(true, `${vp.name}: refresh without a key explains why`);
      if (vp.name === "compact") {
        await dialog.getByRole("button", { name: /^Ранковий план/ }).click();
        await page.waitForTimeout(300);
        await dialog.getByText("Ключі · лише до закриття вкладки").scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await shot(page, `models-scrolled.${suffix}`);
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);

      // Чип моделі в шапці розмови → «Модель розмови» → Gemini Flash лише для цієї розмови.
      await sendToAgent(page, vp.name === "expanded" ? "привіт" : "привіт", {
        here: vp.name === "expanded",
      });
      const scope = vp.name === "expanded" ? page.locator('aside[aria-label="Агент"]') : page;
      await scope
        .getByText(/демо-агент|demo agent/i)
        .first()
        .waitFor({ timeout: 8000 });
      const chip = scope.getByRole("button", { name: /^Модель розмови/ }).first();
      await chip.click();
      await dialog.getByRole("radio").first().waitFor();
      await page.waitForTimeout(500);
      await shot(page, `thread-model.${suffix}`);
      await dialog
        .getByRole("radio", { name: /^Gemini Flash\s*gemini-flash-latest/ })
        .click({ force: true });
      await page.getByText("Розмова тепер на Gemini Flash").first().waitFor({ timeout: 4000 });
      ok(true, `${vp.name}: thread pinned to Gemini Flash`);
      await page.waitForTimeout(400);

      // Квота → «Перемкнути на Gemini Flash-Lite» у картці помилки.
      await sendToAgent(page, "перевір ліміт", { here: true });
      const sw = scope.getByRole("button", { name: /^Перемкнути на Gemini Flash-Lite/ });
      await sw.waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      await shot(page, `agent-quota-switch.${suffix}`);
      await sw.click();
      await page.getByText("Розмова тепер на Gemini Flash-Lite").first().waitFor({ timeout: 4000 });
      ok(true, `${vp.name}: «Switch to» pins the thread to Flash-Lite and retries`);
      await context.close();
    }
  }
}

// ---------- Задачі.md: налаштування й тост конфлікту (W8c2) ----------
const mirrorFlow = [];
if (want("mirror")) {
  const ok = (cond, what) => mirrorFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const TASK = "Оплатити інтернет";
  const FILE = "Вхідні/Задачі.md";
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
    });
    const page = await context.newPage();
    watch(page, `mirror.${vp.name}`);
    const openSettings = async () => {
      await page.getByRole("button", { name: "Налаштування агента" }).first().click();
      const section = page.getByRole("region", { name: "Задачі як markdown" });
      await section.waitFor();
      return section;
    };
    await page.goto(`${BASE_URL}/#/`);
    await ready(page);
    // Старт: експорт усіх файлів дзеркала.
    await page.waitForTimeout(1500);
    let section = await openSettings();
    await section.scrollIntoViewIfNeeded();
    await section.getByText(/Остання синхронізація/).waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    await shot(page, `mirror-settings.${vp.name}`);
    ok(
      await section
        .getByRole("checkbox", { name: "Зберігати задачі у файли Задачі.md" })
        .isChecked(),
      `${vp.name}: mirror is on by default`,
    );
    await section.getByRole("button", { name: "Експортувати зараз" }).click();
    await section.getByText(/Записано файлів: \d+, без змін: \d+/).waitFor({ timeout: 8000 });
    ok(true, `${vp.name}: «Export now» reports written/unchanged files`);
    await section.getByRole("button", { name: "Перезаписати файли з застосунку" }).click();
    await section.getByRole("alertdialog").waitFor();
    if (vp.name === "compact") await shot(page, `mirror-rebuild-confirm.${vp.name}`);
    await section.getByRole("button", { name: "Скасувати" }).click();

    // Конфлікт: дзеркало вимкнено → задачу закрито в застосунку → у файлі позначено [/] → увімкнено.
    await section.getByRole("checkbox", { name: "Зберігати задачі у файли Задачі.md" }).uncheck();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    await page
      .getByRole("checkbox", { name: `Позначити виконаною: ${TASK}` })
      .first()
      .click();
    await page.waitForTimeout(800);
    await page.goto(`${BASE_URL}/#/notes/edit/${encodeURIComponent(FILE)}`);
    await page.waitForSelector(".cm-content");
    const line = page.locator(".cm-line", { hasText: TASK }).first();
    // Лівий край першого візуального рядка (довгий рядок переноситься, Home веде до переносу).
    await line.click({ position: { x: 1, y: 6 } });
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Delete");
    await page.keyboard.type("/");
    await page.waitForTimeout(1500);
    ok(
      ((await line.textContent()) ?? "").startsWith("- [/]"),
      `${vp.name}: the task line in ${FILE} is edited`,
    );
    await page.goto(`${BASE_URL}/#/`);
    await ready(page);
    section = await openSettings();
    await section.getByRole("checkbox", { name: "Зберігати задачі у файли Задачі.md" }).check();
    const toast = page.getByText(/^Конфлікт у Задачі\.md/).first();
    await toast.waitFor({ timeout: 8000 });
    ok(true, `${vp.name}: conflict toast after turning the mirror back on`);
    await section.getByText("Останні конфлікти").waitFor({ timeout: 4000 });
    await section.getByText("Останні конфлікти").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    if (vp.name === "compact") await shot(page, `mirror-conflicts-list.${vp.name}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    await toast.waitFor();
    await shot(page, `mirror-conflict.${vp.name}`);
    // Новіша зміна — файл: задача знову відкрита («в роботі»).
    ok(
      (await page.getByRole("checkbox", { name: `Позначити виконаною: ${TASK}` }).count()) > 0,
      `${vp.name}: the newer file change wins (task reopened)`,
    );
    await context.close();
  }
}

// План дня (W8e) і питання агента (W8b UI): закріплений годинник — понеділок 17:42 у Києві
// (будні, спортзал), як у макетах 25–29 і D5. WS_NOW — інший момент.
const dayFlow = [];
if (want("dayplan")) {
  const ok = (cond, what) => dayFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const NOW = new Date(process.env.WS_NOW ?? "2026-12-21T17:42:00+02:00");
  const TASK = "Генерація чанків шумом Перліна";
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
      timezoneId: "Europe/Kyiv",
      locale: "uk-UA",
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(NOW);
    watch(page, `dayplan.${vp.name}`);
    const dialog = () => page.locator('[role="dialog"]').last();
    const overflowCount = async () => {
      const text =
        (await page
          .getByRole("heading", { name: /^Не вміщається/ })
          .first()
          .textContent()) ?? "";
      return Number(/(\d+)/.exec(text)?.[1] ?? 0);
    };

    await page.goto(`${BASE_URL}/#/plan`);
    await ready(page);
    await page
      .getByRole("heading", { name: /^Не вміщається/ })
      .first()
      .waitFor({ timeout: 10_000 });
    await page.waitForTimeout(300);
    await shot(page, `day-plan.${vp.name}`);
    ok((await page.getByText("17:42").count()) > 0, `${vp.name}: the «now» line shows 17:42`);
    ok(
      (await page.getByRole("button", { name: new RegExp(`^${TASK}`) }).count()) > 0,
      `${vp.name}: the P1 task with a time is in the timeline`,
    );

    // Меню задачі (§22).
    await page
      .getByRole("button", { name: new RegExp(`^${TASK}`) })
      .first()
      .click();
    await dialog()
      .getByRole("button", { name: /^Почати зараз/ })
      .waitFor();
    await page.waitForTimeout(500);
    await shot(page, `day-plan-menu.${vp.name}`);
    ok(
      (await dialog().getByText("термін сьогодні").count()) > 0,
      `${vp.name}: the menu says «термін сьогодні»`,
    );
    if (vp.name === "compact") {
      await dialog()
        .getByRole("button", { name: /^На завтра/ })
        .click();
      await page.getByText(`На завтра: ${TASK}`).waitFor({ timeout: 4000 });
      ok(
        (await page.getByRole("button", { name: new RegExp(`^${TASK}`) }).count()) === 0,
        "«На завтра» removes only this task from today's plan",
      );
      await page.getByRole("button", { name: "Скасувати", exact: true }).click();
      await page
        .getByRole("button", { name: new RegExp(`^${TASK}`) })
        .first()
        .waitFor({ timeout: 4000 });
      ok(true, "«Скасувати» in the toast brings the task back");
      // Оцінка часу змінює тривалість у плані.
      await page
        .getByRole("button", { name: new RegExp(`^${TASK}`) })
        .first()
        .click();
      await dialog().getByRole("button", { name: "90 хв" }).click();
      await page.getByText("Оцінка: 90 хв").waitFor({ timeout: 4000 });
      ok(
        // План перераховується після тосту.
        await page
          .getByRole("button", { name: new RegExp(`^${TASK}.*~1 год 30 хв`) })
          .first()
          .waitFor({ timeout: 4000 })
          .then(
            () => true,
            () => false,
          ),
        "the estimate of 90 min is used by the plan",
      );
    } else {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }

    // Шаблон дня (§20) і шторка / панель блоку.
    await page.goto(`${BASE_URL}/#/plan/template`);
    await ready(page);
    await page.getByRole("radio", { name: "Будні" }).waitFor();
    await page.waitForTimeout(300);
    await shot(page, `day-template.${vp.name}`);
    ok(
      (await page.getByRole("radio", { name: "Будні" }).getAttribute("aria-checked")) === "true",
      `${vp.name}: Monday opens the «Будні» template`,
    );
    await page
      .getByRole("button", { name: /^Фокус/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Зберегти" }).waitFor();
    await page.waitForTimeout(500);
    await shot(page, `day-block-sheet.${vp.name}`);
    // Перетин: кінець фокусу 19:00 заходить на спортзал 18:45 (пн) — «Зберегти» неактивне.
    await page.getByLabel("Кінець").fill("19:00");
    await page.getByText("Блоки перетинаються").first().waitFor({ timeout: 3000 });
    ok(
      await page.getByRole("button", { name: "Зберегти" }).isDisabled(),
      `${vp.name}: overlapping blocks cannot be saved`,
    );
    if (vp.name !== "expanded") {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }

    // «Вибрати…» → питання планувальника в розмові «План дня» (§23).
    await page.goto(`${BASE_URL}/#/plan`);
    await ready(page);
    const before = await overflowCount();
    await page.getByRole("button", { name: "Вибрати…" }).first().click();
    const card = page.locator('form[aria-label^="Питання"]').last();
    await card.waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    await shot(page, `agent-question.${vp.name}`);
    ok((await card.getByText("вибір одразу змінить план").count()) === 1, `${vp.name}: card hint`);
    if (vp.name === "compact") {
      await card.getByRole("button", { name: "Обрати" }).click();
      await card.getByText(/Обрано:/).waitFor({ timeout: 5000 });
      await shot(page, `agent-question-answered.${vp.name}`);
      await page.goto(`${BASE_URL}/#/plan`);
      await ready(page);
      await page.waitForTimeout(400);
      const after = await overflowCount();
      ok(
        after === before - 1,
        `the chosen option moved one task to tomorrow (${before} → ${after})`,
      );

      // Питання від (демо-)моделі: «посунь …» → картка з варіантами → вибір → агент продовжує.
      await page.goto(`${BASE_URL}/#/agent`);
      await ready(page);
      await sendToAgent(page, "не встигаю — посунь наступну задачу");
      const asked = page.locator('form[aria-label^="Питання: Як посунути"]').last();
      await asked.waitFor({ timeout: 8000 });
      ok((await asked.getByRole("radio").count()) === 3, "the model's question has 3 options");
      await asked.getByRole("button", { name: "Обрати" }).click();
      await page.getByText(/^Готово — план оновлено/).waitFor({ timeout: 8000 });
      ok(true, "after the answer the agent continues");
      await shot(page, `agent-question-continue.${vp.name}`);
    }
    await context.close();
  }
}

// Синхронізація (GAS): форма, невірний ключ, успіх; конектор — у пам'яті сторінки.
const syncFlow = [];
if (want("sync")) {
  const ok = (cond, what) => syncFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
      timezoneId: "Europe/Kyiv",
      locale: "uk-UA",
    });
    const page = await context.newPage();
    watch(page, `sync.${vp.name}`);
    await page.goto(`${BASE_URL}/#/`);
    await ready(page);
    await page.getByRole("button", { name: "Налаштування агента" }).first().click();
    const box = page.getByRole("region", { name: "Синхронізація" });
    await box.getByText("Синхронізацію не налаштовано").waitFor({ timeout: 5000 });
    await box.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot(page, `sync-form.${vp.name}`);
    const url = box.getByRole("textbox", { name: /Адреса конектора/ });
    const key = box.getByLabel("Ключ API");
    await url.fill("https://example.com/exec");
    await key.fill("nope");
    await box.getByRole("button", { name: "Зберегти й синхронізувати" }).click();
    ok(
      (await box.getByText(/Потрібна адреса/).count()) > 0,
      `${vp.name}: a bad address is refused`,
    );
    await url.fill("https://script.google.com/macros/s/demo/exec");
    await box.getByRole("button", { name: "Зберегти й синхронізувати" }).click();
    await box.getByText("Не синхронізовано: невірний ключ API").waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    await shot(page, `sync-error.${vp.name}`);
    await box.getByRole("button", { name: "Змінити" }).click();
    await key.fill("demo-key");
    await box.getByRole("button", { name: "Зберегти й синхронізувати" }).click();
    await box.getByText("Синхронізовано: щойно").waitFor({ timeout: 8000 });
    const done = await box.getByText(/^Відправлено: \d+, отримано: 0$/).textContent();
    ok(Number(/\d+/.exec(done)[0]) > 20, `${vp.name}: everything is sent (${done})`);
    ok((await box.getByText(/Чекають/).count()) === 0, `${vp.name}: the queue is empty`);
    await page.waitForTimeout(300);
    await shot(page, `sync-done.${vp.name}`);
    await context.close();
  }
}

// Тренування з Sport: рядок у «З інших додатків» і блок у плані дня (план демо — пн/ср/пт).
if (want("sport")) {
  const ok = (cond, what) => syncFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
      timezoneId: "Europe/Kyiv",
      locale: "uk-UA",
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-12-21T07:30:00+02:00"));
    watch(page, `sport.${vp.name}`);
    await page.goto(`${BASE_URL}/#/`);
    await ready(page);
    const line = page.getByText("Сьогодні · Верх А · 18:45–20:00");
    await line.waitFor({ timeout: 5000 });
    await line.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot(page, `sport-signal.${vp.name}`);
    await page.getByRole("link", { name: "План дня", exact: true }).click();
    const block = page.getByRole("region", { name: "Верх А" });
    await block.waitFor({ timeout: 5000 });
    ok(/18:45–20:00/.test(await block.textContent()), `${vp.name}: the workout is in the day plan`);
    await block.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot(page, `sport-plan.${vp.name}`);
    await page.clock.setFixedTime(new Date("2026-12-22T07:30:00+02:00"));
    await page.goto(`${BASE_URL}/#/`);
    await page.reload();
    await ready(page);
    await page.getByText("Сьогодні відпочинок").waitFor({ timeout: 5000 });
    ok(true, `${vp.name}: a rest day in Sport`);
    await context.close();
  }
}

// Finance, Study і Archive у «Сьогодні»: списання, витрати місяця, навчання, збережене (демо, ніби із синхронізації).
if (want("finance")) {
  const ok = (cond, what) => syncFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
      timezoneId: "Europe/Kyiv",
      locale: "uk-UA",
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-12-21T07:30:00+02:00"));
    watch(page, `finance.${vp.name}`);
    await page.goto(`${BASE_URL}/#/`);
    await ready(page);
    const charge = page.getByText(/^Завтра · Музика · 189\s₴ · ще 1$/);
    await charge.waitFor({ timeout: 5000 });
    await charge.scrollIntoViewIfNeeded();
    ok(true, `${vp.name}: the nearest charge`);
    ok(
      await page.getByText(/^Витрачено 12\s450\s₴ з 30\s000\s₴$/).isVisible(),
      `${vp.name}: spending against the budget`,
    );
    await page.waitForTimeout(300);
    ok(
      (await page.getByText("Сьогодні 18 хв · серія 3 дн.").isVisible()) &&
        (await page.getByText("Продовжити: Present Perfect in 12 minutes").isVisible()),
      `${vp.name}: study time, the streak and the video to continue`,
    );
    ok(
      (await page.getByText("Збережено сьогодні 2 · за 7 днів 5").isVisible()) &&
        (await page.getByText("Останнє: Growth-маркетинг: як утримати користувачів").isVisible()),
      `${vp.name}: what Archive saved and the latest item`,
    );
    await shot(page, `finance-signal.${vp.name}`);
    await page.goto(`${BASE_URL}/?archive=none#/`);
    await ready(page);
    await page.getByText(/^немає даних: Archive не встановлено/).waitFor({ timeout: 5000 });
    ok(true, `${vp.name}: no Archive on this device`);
    await context.close();
  }
}

// «Огляд»: плитки інших додатків, минулий тиждень, «Що далі» → задача, «Спланувати тиждень».
if (want("review")) {
  const ok = (cond, what) => syncFlow.push(`${cond ? "PASS" : "FAIL"} review ${what}`);
  await Promise.all(
    viewports.map(async (vp) => {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        isMobile: vp.touch,
        timezoneId: "Europe/Kyiv",
        locale: "uk-UA",
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date("2026-12-22T19:30:00+02:00"));
      watch(page, `review.${vp.name}`);
      await page.goto(`${BASE_URL}/#/review`);
      await ready(page);
      const tile = (name) =>
        page
          .locator("li")
          .filter({ has: page.getByText(name, { exact: true }) })
          .last();
      const has = async (name, text) => {
        await tile(name).getByText(text).waitFor({ timeout: 5000 });
        ok(true, `${vp.name}: ${name} ${text}`);
      };
      await has("Finance", /^12\s450\s₴$/);
      await has("Sport", "тренувань");
      await has("Study", "43 хв");
      await has("Archive", /^3$/);
      await page.getByRole("button", { name: "Попросити огляд" }).click();
      const add = page.getByRole("button", { name: "Додати задачу: Перенести незавершене" });
      await add.waitFor({ timeout: 8000 });
      ok((await page.getByText("Що далі:").count()) === 0, `${vp.name}: steps are not repeated`);
      await add.click();
      await page.getByText("Додано", { exact: true }).waitFor({ timeout: 4000 });
      await page.waitForTimeout(400);
      await shot(page, `review-next.${vp.name}`);
      await page.getByText("З інших додатків").scrollIntoViewIfNeeded();
      await shot(page, `review-apps.${vp.name}`);
      await page.goto(`${BASE_URL}/#/`);
      await page.getByText("Перенести незавершене", { exact: true }).first().waitFor();
      await page.goto(`${BASE_URL}/#/review`);
      await page.getByText("Додано", { exact: true }).waitFor({ timeout: 5000 });
      ok(true, `${vp.name}: the task is in the list and the review is kept`);
      await page.getByRole("button", { name: "Попередній період" }).click();
      await page.getByText("14–20 груд").first().waitFor({ timeout: 4000 });
      await has("Study", "40 хв");
      ok(
        (await page.getByText("Додано", { exact: true }).count()) === 0,
        `${vp.name}: another week has its own review`,
      );
      await page.getByRole("button", { name: "Наступний період" }).click();
      await page.getByText("21–27 груд").first().waitFor({ timeout: 4000 });
      ok(
        await page.getByRole("button", { name: "Наступний період" }).isDisabled(),
        `${vp.name}: no future periods`,
      );
      await page.getByRole("button", { name: "Спланувати тиждень" }).click();
      await page.getByText(/На цей тиждень лишилося задач/).waitFor({ timeout: 8000 });
      ok(true, `${vp.name}: the agent plans the week`);
      await shot(page, `review-plan-week.${vp.name}`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      ok(!wide, `${vp.name}: no sideways scroll`);
      // Нова вкладка — згори, «Назад» — там, де були.
      const top = () => page.evaluate(() => Math.round(scrollY));
      await page.goto(`${BASE_URL}/#/`);
      await page.getByText("З інших додатків").scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const was = await top();
      await page.evaluate(() => {
        location.hash = "#/review";
      });
      await page.getByRole("button", { name: "Попередній період" }).waitFor();
      await page.waitForTimeout(300);
      // На ПК «Сьогодні» вміщається без прокрутки.
      const scrolls = vp.name !== "expanded";
      ok(was > 0 === scrolls && (await top()) === 0, `${vp.name}: a new tab opens at the top`);
      await page.goBack();
      await page.getByText("З інших додатків").waitFor();
      await page.waitForTimeout(300);
      const back = await top();
      ok(back > 0 === scrolls, `${vp.name}: back keeps the position (${was} → ${back})`);
      await context.close();
    }),
  );
}

// Сповіщення по одній задачі (W8f): що застосунок шле в плагін і як застосовує дії зі шторки.
// Фейк платформи (`window.__notify` лише з ?notify=debug) записує виклики замість Android.
const notifyFlow = [];
if (want("notify")) {
  const ok = (cond, what) => notifyFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const NOW = new Date(process.env.WS_NOW ?? "2026-12-21T07:30:00+02:00");
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.touch,
      timezoneId: "Europe/Kyiv",
      locale: "uk-UA",
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(NOW);
    watch(page, `notify.${vp.name}`);
    await page.goto(`${BASE_URL}/?notify=debug#/`);
    await ready(page);
    const sent = (method) =>
      page.evaluate((m) => window.__notify.calls.filter((c) => c.method === m), method);
    const last = async (method) => (await sent(method)).at(-1)?.args;
    const waitSent = (method, n) =>
      page.waitForFunction(
        ([m, k]) => window.__notify.calls.filter((c) => c.method === m).length > k,
        [method, n],
        { timeout: 8000 },
      );
    await waitSent("schedule", 0);

    if (vp.name === "compact") {
      const [day, visible] = await last("schedule");
      ok(visible === true, "the schedule says the app is on screen");
      ok(day.tasks && day.slots.length > 0, `tasks are scheduled (${day.slots.length})`);
      ok(
        day.slots.every((s) => /^≈?\d\d:\d\d$/.test(s.time)),
        "every slot of the template has a time, «≈» or exact",
      );
      ok(day.mornings.length === 4, `morning plans for 4 days (${day.mornings.length})`);
      ok(
        /^План на день: \d+ задач/.test(day.mornings[0].title) &&
          /^Перша — /.test(day.mornings[0].text),
        `morning text: ${day.mornings[0].title}. ${day.mornings[0].text}`,
      );

      const [a, b] = [...new Set(day.slots.map((s) => s.taskId))];
      // «Виконано» зі шторки: задачі більше немає в розкладі.
      let n = (await sent("schedule")).length;
      await page.evaluate((id) => window.__notify.push("task.complete", { taskId: id }), a);
      await waitSent("schedule", n);
      await page.waitForTimeout(600);
      ok(
        !(await last("schedule"))[0].slots.some((s) => s.taskId === a),
        "«Done» in the shade removes the task from the schedule",
      );
      // «Почати»: таймер на задачі, «Стоп» із тієї ж шторки влучає в нього.
      n = (await sent("timer")).length;
      const line = await page.evaluate(
        (id) => window.__notify.push("task.start", { taskId: id, minutes: 25 }),
        b,
      );
      await waitSent("timer", n);
      await page.waitForFunction(
        (id) => window.__notify.calls.findLast((c) => c.method === "timer")?.args[0]?.taskId === id,
        b,
        { timeout: 8000 },
      );
      ok(true, "«Start» in the shade starts a timer on the task");
      await page.evaluate(
        (id) => window.__notify.push("timer.stop", { entryId: `shade:${id}` }),
        line,
      );
      await page.waitForFunction(
        () => window.__notify.calls.findLast((c) => c.method === "timer")?.args[0] === null,
        null,
        { timeout: 8000 },
      );
      ok(true, "«Stop» with the temporary id stops the same timer");
      // «Гаразд»: план прийнято, ранкового сповіщення цього дня більше немає.
      n = (await sent("schedule")).length;
      await page.evaluate(() => window.__notify.push("plan.accept", { date: "2026-12-21" }));
      await waitSent("schedule", n);
      await page.waitForTimeout(600);
      ok(
        !(await last("schedule"))[0].mornings.some((m) => m.date === "2026-12-21"),
        "«OK» accepts the plan of the day",
      );
      await page.evaluate(() => window.__notify.push("open", { target: "plan" }));
      await page.waitForFunction(() => location.hash === "#/plan", null, { timeout: 4000 });
      ok(true, "«Open» shows the day plan");
      await page.evaluate((id) => window.__notify.push("open", { target: "task", id }), b);
      await page.waitForSelector('[role="dialog"] textarea', { timeout: 4000 });
      ok(true, "a tap on the task notification opens the task");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }

    // «Чим я зайнятий»: картка на «Плані дня», шторка вибору, стан іде в плагін.
    await page.goto(`${BASE_URL}/?notify=debug#/plan`);
    await ready(page);
    const card = page.getByRole("region", { name: "Зараз" });
    await card.getByRole("button", { name: "Чим я зайнятий" }).click();
    const sheet = page.getByRole("dialog", { name: "Чим я зайнятий" });
    await sheet.getByRole("radio", { name: /Працюю над/ }).click();
    await sheet.getByRole("textbox", { name: "Над чим працюю" }).fill("Звіт для клієнта");
    await page.waitForTimeout(400);
    await shot(page, `checkin-sheet.${vp.name}`);
    await sheet.getByRole("button", { name: "Почати" }).click();
    await card.getByText("Звіт для клієнта · до 08:30").waitFor({ timeout: 5000 });
    await sheet.waitFor({ state: "detached", timeout: 5000 });
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot(page, `checkin-card.${vp.name}`);
    const state = async () => (await last("checkin"))?.[0];
    ok(
      (await state())?.kind === "working" && (await state()).text === "Звіт для клієнта",
      `${vp.name}: the state reaches the plugin`,
    );
    await card.getByRole("button", { name: "Завершити" }).click();
    await card.getByRole("button", { name: "Чим я зайнятий" }).waitFor({ timeout: 5000 });
    ok((await state()).until === NOW.getTime(), `${vp.name}: «End» ends it now`);
    // Зі шторки: «Відпочиваю 30 хв» і «Завершити».
    await page.evaluate(() => window.__notify.push("checkin.add", { kind: "rest", minutes: 30 }));
    // Рядок черги має час справжнього годинника сторінки — закріплений.
    await card.getByText("Відпочиваю до 08:00").waitFor({ timeout: 5000 });
    ok(true, `${vp.name}: a rest pressed in the shade is shown on the plan`);
    await page.evaluate(() => window.__notify.push("checkin.clear", {}));
    await card.getByRole("button", { name: "Чим я зайнятий" }).waitFor({ timeout: 5000 });
    ok(true, `${vp.name}: «End» in the shade ends it`);

    // Налаштування → «Сповіщення».
    await page.goto(`${BASE_URL}/?notify=debug#/`);
    await ready(page);
    await page.getByRole("button", { name: "Налаштування агента" }).first().click();
    const toggle = page.getByRole("checkbox", { name: "Поточна задача" });
    await toggle.waitFor({ timeout: 5000 });
    await toggle.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot(page, `settings-notify.${vp.name}`);
    await page.getByRole("checkbox", { name: "«Чим я зайнятий» у шторці" }).click();
    await page.waitForFunction(
      () => window.__notify.calls.findLast((c) => c.method === "checkin")?.args[1] === true,
      null,
      { timeout: 5000 },
    );
    ok(true, `${vp.name}: the shade buttons are turned on in settings`);
    const nudges = page.getByRole("checkbox", { name: "Підказка, якщо не почато" });
    const n = (await sent("schedule")).length;
    await toggle.click();
    await waitSent("schedule", n);
    ok(await nudges.isDisabled(), `${vp.name}: nudges are off without the current task`);
    ok((await last("schedule"))[0]?.tasks === false, `${vp.name}: the toggle reaches the plugin`);
    await page.getByRole("checkbox", { name: "Ранковий план" }).click();
    await page.getByRole("checkbox", { name: "Нагадувати скласти план на завтра" }).click();
    await page.waitForFunction(
      () => window.__notify.calls.findLast((c) => c.method === "schedule")?.args[0] === null,
      null,
      { timeout: 5000 },
    );
    ok(true, `${vp.name}: with everything off the schedule is removed`);
    await context.close();
  }
}

// Звіт дня (W8j): годинник — понеділок 22:50 у Києві; сеанси застосунків вигадані (platform/mockUsage.ts).
// `?usage=denied|unsupported|error` — стани доступу. Другий прохід — ніч переходу на зимовий час.
const reportFlow = [];
if (want("dayreport")) {
  const ok = (cond, what) => reportFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const NOW = new Date(process.env.WS_NOW ?? "2026-12-21T22:50:00+02:00");
  for (const vp of viewports) {
    const open = async (hash, { query = "", now = NOW, lang = "uk" } = {}) => {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        isMobile: vp.touch,
        timezoneId: "Europe/Kyiv",
        locale: "uk-UA",
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(now);
      watch(page, `dayreport.${vp.name}${query}`);
      await page.goto(`${BASE_URL}/?lang=${lang}${query}#/${hash}`);
      await ready(page);
      await page.waitForTimeout(700);
      return { context, page };
    };
    const full = async (page, name) => {
      const file = `${OUT}/${name}.png`;
      await page.screenshot({ path: file, fullPage: true });
      files.push(file);
    };
    const noOverflow = async (page, what) =>
      ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        `${vp.name}: no horizontal overflow (${what})`,
      );
    const hours = (page) => page.getByRole("region", { name: "День за годинами" });
    const dialog = (page) => page.locator('[role="dialog"]').last();

    {
      const { context, page } = await open("review");
      await page.getByRole("link", { name: "Звіт дня", exact: true }).click();
      await hours(page).waitFor({ timeout: 8000 });
      await page.waitForTimeout(500);
      ok(page.url().endsWith("#/review/day"), `${vp.name}: the switch opens the day report`);
      await shot(page, `day-report.${vp.name}`);
      await full(page, `day-report-full.${vp.name}`);
      await noOverflow(page, "today");
      const text = await hours(page).textContent();
      ok(/YouTube/.test(text) && /Генерація чанків/.test(text), `${vp.name}: tasks and apps`);
      ok(/немає даних/.test(text), `${vp.name}: gaps say so`);
      ok(/виконано/.test(text), `${vp.name}: completed tasks are marked`);

      await page.getByRole("button", { name: "09:00 — точні сеанси" }).click();
      await dialog(page).waitFor();
      await page.waitForTimeout(600);
      ok(
        /09:00.09:50/.test(await dialog(page).textContent()),
        `${vp.name}: the hour shows exact sessions`,
      );
      await shot(page, `day-report-hour.${vp.name}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(600);

      const tile = page
        .getByRole("region", { name: "Підсумки дня" })
        .getByText(/за день/)
        .last();
      const before = await tile.textContent();
      await hours(page)
        .getByRole("button", { name: /YouTube/ })
        .first()
        .click();
      await dialog(page).waitFor();
      await page.waitForTimeout(600);
      await shot(page, `day-report-app.${vp.name}`);
      await dialog(page).getByRole("radio", { name: "робочий" }).click();
      await page.waitForTimeout(500);
      ok(
        (await dialog(page)
          .getByRole("radio", { name: "робочий" })
          .getAttribute("aria-checked")) === "true",
        `${vp.name}: the category is saved`,
      );
      await page.keyboard.press("Escape");
      await page.waitForTimeout(600);
      ok((await tile.textContent()) !== before, `${vp.name}: distraction is recounted`);

      await page.getByRole("button", { name: "Попередній день" }).click();
      await page.waitForTimeout(600);
      ok(page.url().endsWith("#/review/day/2026-12-20"), `${vp.name}: previous day`);
      await full(page, `day-report-prev-full.${vp.name}`);
      await page.goto(`${BASE_URL}/?lang=uk#/review/day/2026-11-02`);
      await ready(page);
      await page.waitForTimeout(500);
      await shot(page, `day-report-empty.${vp.name}`);
      ok(
        (await page.getByText("За цей день немає даних").count()) === 1,
        `${vp.name}: an old day is empty, not zero`,
      );
      await context.close();
    }
    {
      const { context, page } = await open("review/day", { query: "&usage=denied" });
      const allow = page.getByRole("button", { name: "Відкрити налаштування Android" });
      await allow.waitFor({ timeout: 8000 });
      await shot(page, `day-report-access.${vp.name}`);
      await noOverflow(page, "no access");
      await allow.click();
      await hours(page).getByText("YouTube").first().waitFor({ timeout: 8000 });
      ok((await allow.count()) === 0, `${vp.name}: after access the apps appear by themselves`);
      await context.close();
    }
    {
      const { context, page } = await open("review/day", { query: "&usage=unsupported" });
      await page.getByText(/збирається лише на Android/).waitFor({ timeout: 8000 });
      await shot(page, `day-report-pc.${vp.name}`);
      await context.close();
    }
    {
      const { context, page } = await open("review/day", { query: "&usage=error" });
      await page.getByText("Не вдалося оновити використання застосунків").waitFor();
      await shot(page, `day-report-error.${vp.name}`);
      await page.evaluate(() => {
        window.__usage.mode = "granted";
      });
      await page.getByRole("button", { name: "Повторити" }).click();
      await hours(page).getByText("YouTube").first().waitFor({ timeout: 8000 });
      ok(true, `${vp.name}: retry imports after an error`);
      await context.close();
    }
    {
      const { context, page } = await open("review/day/2026-10-25", {
        now: new Date("2026-10-26T12:00:00+02:00"),
      });
      await hours(page).getByText("вдруге").waitFor({ timeout: 8000 });
      ok(
        (await page.getByRole("button", { name: "03:00 — точні сеанси" }).count()) === 2,
        `${vp.name}: 03:00 is shown twice on the clock change day`,
      );
      await full(page, `day-report-dst-full.${vp.name}`);
      await context.close();
    }
    {
      const { context, page } = await open("review/day", { lang: "en" });
      await shot(page, `day-report.${vp.name}.en`);
      await noOverflow(page, "en");
      await context.close();
    }
    {
      const { context, page } = await open("");
      await page.getByRole("button", { name: "Налаштування агента" }).first().click();
      const toggle = page.getByRole("checkbox", {
        name: "Показувати агенту використання застосунків",
      });
      await toggle.waitFor({ timeout: 8000 });
      ok(!(await toggle.isChecked()), `${vp.name}: the agent does not see app usage by default`);
      await toggle.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await shot(page, `settings-usage.${vp.name}`);
      await page
        .getByRole("combobox", { name: /Категорія застосунку Chrome/ })
        .selectOption("work");
      await page.getByRole("combobox", { name: "Зберігати історію" }).selectOption("30");
      await page
        .getByRole("combobox", { name: /Категорія застосунку Chrome/ })
        .scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await shot(page, `settings-usage-categories.${vp.name}`);
      ok(
        (await page.getByRole("combobox", { name: "Зберігати історію" }).inputValue()) === "30",
        `${vp.name}: retention is saved`,
      );
      await context.close();
    }
  }
}

// План поверх застосунків (W8k): налаштування, дозволи, список, знак на «Плані дня», натискання
// «Закрити» у «Звіті дня». `?focus=` — стан плагіна (`platform/mockFocus.ts`). Саме вікно —
// Kotlin, тут його немає.
const focusFlow = [];
if (want("focus")) {
  const ok = (cond, what) => focusFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  const NOW = new Date(process.env.WS_NOW ?? "2026-12-21T18:10:00+02:00");
  const YT = "com.google.android.youtube";
  for (const vp of viewports) {
    const open = async (hash, query = "", lang = "uk") => {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        isMobile: vp.touch,
        timezoneId: "Europe/Kyiv",
        locale: "uk-UA",
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(NOW);
      watch(page, `focus.${vp.name}${query}`);
      await page.goto(`${BASE_URL}/?lang=${lang}${query}#/${hash}`);
      await ready(page);
      await page.waitForTimeout(700);
      return { context, page };
    };
    const section = (page, name = "План поверх застосунків") =>
      page.locator('[role="dialog"] section', { has: page.getByRole("heading", { name }) }).last();
    const settings = async (page, lang = "uk") => {
      await page
        .getByRole("button", { name: lang === "en" ? /^Agent settings/ : "Налаштування агента" })
        .first()
        .click();
      const s = section(page, lang === "en" ? "Plan over apps" : "План поверх застосунків");
      await s.waitFor({ timeout: 8000 });
      return s;
    };
    const look = async (page, target, name) => {
      await target.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.waitForTimeout(500);
      await shot(page, name);
    };
    /** Кнопки й поля не вилазять за внутрішній край картки. */
    const fits = (s) =>
      s.evaluate((el) => {
        const card = el.querySelector(":scope > div");
        const edge = card.getBoundingClientRect().right - 15;
        return [...card.querySelectorAll("*")].every(
          (x) => x.getBoundingClientRect().right <= edge,
        );
      });
    /** Як після повернення з системних налаштувань. */
    const back = (page) =>
      page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    {
      const { context, page } = await open("", "&focus=off");
      const s = await settings(page);
      const mode = (name) => s.getByRole("radio", { name });
      ok(await mode("Вимкнено").isChecked(), `${vp.name}: it is off by default`);
      ok((await s.getByRole("checkbox").count()) === 0, `${vp.name}: off — no list, no guide`);
      await look(page, s, `focus-off.${vp.name}`);

      await mode("Показувати план").click();
      const confirm = s.getByRole("button", { name: /^Підтвердити список/ });
      await confirm.waitFor();
      ok(
        await s.getByText(/Бракує дозволу/).isVisible(),
        `${vp.name}: says that permissions are missing`,
      );
      await look(page, s, `focus-guide.${vp.name}`);
      ok(await fits(s), `${vp.name}: everything fits inside the card`);
      await look(page, s.getByText("Застосунки", { exact: true }), `focus-apps.${vp.name}`);
      ok(
        (await s.getByRole("checkbox", { name: /YouTube/ }).isChecked()) &&
          !(await s.getByRole("checkbox", { name: /Acode/ }).isChecked()),
        `${vp.name}: distracting apps are suggested`,
      );
      ok(
        (await page.evaluate(() => window.__focus.config.apps.length)) === 0,
        `${vp.name}: nothing is watched before the confirmation`,
      );

      const search = s.getByRole("searchbox", { name: "Пошук застосунку" });
      await search.fill("нал");
      ok(
        await s.getByText("Немає застосунку «нал»").isVisible(),
        `${vp.name}: system settings cannot be chosen`,
      );
      await search.fill("chr");
      await s.getByRole("checkbox", { name: /Chrome/ }).check();
      ok(
        await s.getByText(/для всього браузера/).isVisible(),
        `${vp.name}: a browser is chosen as a whole`,
      );
      await search.fill("");
      await confirm.click();
      await s.getByText("Список збережено").waitFor();
      const sent = await page.evaluate(() => window.__focus.config);
      ok(
        sent.mode === "plan" &&
          sent.apps.includes(YT) &&
          sent.apps.includes("com.android.chrome") &&
          sent.labels.close === "Закрити",
        `${vp.name}: the confirmed list and texts go to the service`,
      );
      await look(page, s.getByText("Список збережено"), `focus-apps-saved.${vp.name}`);

      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        location.hash = "#/plan";
      });
      const warning = page.getByText("План поверх застосунків не працює: бракує дозволу");
      await warning.waitFor({ timeout: 8000 });
      await page.waitForTimeout(500);
      await shot(page, `focus-plan-off.${vp.name}`);
      await page.getByRole("button", { name: "Налаштувати", exact: true }).click();
      const again = section(page);
      const allow = again.getByRole("button", { name: "Дозволити", exact: true });
      ok((await allow.count()) === 2, `${vp.name}: asks for two permissions`);
      await allow.first().click();
      await page.waitForFunction(() => window.__focus.allowed.usage);
      ok(
        await again.getByText(/Бракує дозволу/).isVisible(),
        `${vp.name}: usage access alone is not enough`,
      );
      await page.waitForTimeout(300);
      await allow.click();
      await again.getByText("Працює: зараз іде задача").waitFor();
      await look(page, again, `focus-on.${vp.name}`);
      await page.keyboard.press("Escape");
      const sign = page.getByText(/План поверх застосунків: до \d\d:\d\d/);
      await sign.waitFor({ timeout: 8000 });
      ok((await warning.count()) === 0, `${vp.name}: the warning goes away by itself`);
      await page.waitForTimeout(500);
      await shot(page, `focus-plan.${vp.name}`);

      await page.evaluate(() => {
        window.__focus.allowed.overlay = false;
      });
      await back(page);
      await warning.waitFor({ timeout: 8000 });
      ok(true, `${vp.name}: a permission taken back is noticed on return`);
      await page.evaluate(() => {
        window.__focus.allowed.overlay = true;
        window.__focus.mode = "stuck";
      });
      await back(page);
      await warning.waitFor({ state: "detached" });
      await page.clock.setFixedTime(new Date(NOW.getTime() + 5_000));
      await back(page);
      await page
        .getByText("План поверх застосунків не працює: Android не дав запустити стеження")
        .waitFor();
      ok(true, `${vp.name}: a service that did not start is noticed`);

      await page.evaluate(() => {
        window.__focus.mode = "on";
        location.hash = "#/review/day";
      });
      const card = page.getByRole("region", { name: "План поверх застосунків" });
      await card.waitFor({ timeout: 8000 });
      ok(
        /Показано: 6 · натиснуто «Закрити»: 3/.test(await card.textContent()) &&
          (await card.getByText("10:42").isVisible()) &&
          (await card.getByText("17:20").isVisible()),
        `${vp.name}: the day report tells when «Close» was pressed and how many times`,
      );
      const mark = page.getByText("План закрито: 10:42, 10:55");
      ok((await mark.count()) === 1, `${vp.name}: the hour shows the presses too`);
      await mark.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await shot(page, `focus-hours.${vp.name}`);
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await shot(page, `focus-report.${vp.name}`);
      ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        `${vp.name}: no horizontal overflow`,
      );
      await context.close();
    }
    {
      const { context, page } = await open("", "&focus=unsupported");
      const s = await settings(page);
      await s.getByText(/працює лише на Android/).waitFor();
      ok((await s.getByRole("radio").count()) === 0, `${vp.name}: a PC only gets an explanation`);
      await look(page, s, `focus-pc.${vp.name}`);
      await context.close();
    }
    {
      const { context, page } = await open("", "&focus=error");
      const s = await settings(page);
      await s.getByRole("radio", { name: "Нагадувати" }).click();
      const failed = s.getByText(/Не вдалося прочитати список застосунків/);
      await failed.waitFor();
      await look(page, s, `focus-error.${vp.name}`);
      await page.evaluate(() => {
        window.__focus.mode = "on";
      });
      await s.getByRole("button", { name: "Повторити" }).click();
      await s.getByRole("checkbox", { name: /YouTube/ }).waitFor();
      ok(true, `${vp.name}: retry reads the list after an error`);
      await context.close();
    }
    {
      const { context, page } = await open("", "&focus=off", "en");
      const s = await settings(page, "en");
      await s.getByRole("radio", { name: "Show the plan", exact: true }).click();
      await s.getByRole("button", { name: /^Confirm the list/ }).waitFor();
      await look(page, s, `focus-guide.${vp.name}.en`);
      ok(await fits(s), `${vp.name}: everything fits inside the card (en)`);
      await context.close();
    }
  }
}

// Вечірній план: о 21:30 Іскра сама пише в розмову, картка складає завтра; тап по сповіщенню.
const eveningFlow = [];
if (want("evening")) {
  const ok = (cond, what) => eveningFlow.push(`${cond ? "PASS" : "FAIL"} ${what}`);
  await Promise.all(
    viewports.map(async (vp) => {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        isMobile: vp.touch,
        timezoneId: "Europe/Kyiv",
        locale: "uk-UA",
        ...(process.env.DPR ? { deviceScaleFactor: Number(process.env.DPR) } : {}),
      });
      const page = await context.newPage();
      watch(page, `evening.${vp.name}`);
      const say = (cond, what) => ok(cond, `${vp.name}: ${what}`);
      const toast = page.getByRole("button", { name: "Відкрити", exact: true });
      const card = page.locator('section[aria-label^="План на 22"]');
      await page.clock.setFixedTime(new Date("2026-12-21T20:00:00+02:00"));
      await page.goto(`${BASE_URL}/?notify=debug#/`);
      await ready(page);
      await page.waitForTimeout(1500);
      say((await toast.count()) === 0, "silent before 21:30");
      await page.waitForFunction(() =>
        window.__notify.calls.some((c) => c.method === "schedule" && c.args[0]?.evenings?.length),
      );
      const evenings = await page.evaluate(
        () => window.__notify.calls.findLast((c) => c.method === "schedule").args[0].evenings,
      );
      say(
        evenings[0].at === Date.parse("2026-12-21T21:30:00+02:00") && evenings.length === 4,
        `the phone gets evenings for ${evenings.length} days`,
      );

      await page.clock.setFixedTime(new Date("2026-12-21T21:31:00+02:00"));
      if (vp.name === "compact") {
        // Тап по системному сповіщенню.
        await page.evaluate(() =>
          window.__notify.push("open", { target: "evening", id: "2026-12-21" }),
        );
      } else {
        await page.reload();
        await ready(page);
        await toast.waitFor({ timeout: 8000 });
        await shot(page, `evening-toast.${vp.name}`);
        await toast.click();
      }
      await card.waitFor({ timeout: 8000 });
      await page.waitForTimeout(700);
      say(
        (await page.getByText(/^Час скласти план на завтра\. /).count()) === 1,
        "one message from the agent",
      );
      // Довга картка не ховає повідомлення: розмова відкривається з нього.
      const top = (await page.getByText(/^Час скласти план на завтра\. /).boundingBox())?.y ?? -1;
      say(top >= 40 && top < vp.height / 2, `the message is on screen (${Math.round(top)}px)`);
      say(
        (await card.getByRole("button", { name: /^Нотаток у «Вхідних»: / }).count()) === 1,
        "inbox notes",
      );
      await shot(page, `evening-card.${vp.name}`);
      await card.scrollIntoViewIfNeeded();
      const boxes = card.getByRole("checkbox");
      const before = await boxes.count();
      const checked = await card.getByRole("checkbox", { checked: true }).count();
      say(before > checked && checked > 0, `picked ${checked} of ${before}`);
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      say(wide, "no sideways scroll");
      const off = card.getByRole("checkbox", { checked: false }).first();
      const added = await off.getAttribute("aria-label");
      await off.click();
      await card.getByRole("button", { name: "Скласти план" }).click();
      await card.getByRole("button", { name: "Змінити" }).waitFor({ timeout: 8000 });
      await page.waitForTimeout(900);
      const day = (await card.locator("h3").boundingBox())?.y ?? -1;
      say(day >= 40 && day < vp.height, `the plan is read from its start (${Math.round(day)}px)`);
      const title = /«(.+)» на /.exec(added)?.[1] ?? "?";
      say((await card.getByText(title).count()) > 0, `«${title}» is in the plan of tomorrow`);
      say((await page.getByText(/^План на 22 груд складено/).count()) >= 1, "the event line");
      await shot(page, `evening-plan.${vp.name}`);
      // Повернення в застосунок того самого вечора — без другого повідомлення й тоста.
      await page.goto(`${BASE_URL}/?notify=debug#/`);
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.waitForTimeout(2500);
      say((await toast.count()) === 0, "no second toast the same evening");
      await page.goto(`${BASE_URL}/?notify=debug#/agent`);
      await card.waitFor({ timeout: 8000 });
      say(
        (await page.getByText(/^Час скласти план на завтра\. /).count()) === 1,
        "no second message the same evening",
      );
      const seen = await page.evaluate(
        () => window.__notify.calls.findLast((c) => c.method === "schedule")?.args[0].eveningSeen,
      );
      say(seen === "2026-12-21", "the shade knows it was opened");
      await context.close();
    }),
  );
}

await browser.close();
for (const f of files) console.log(f);
const flows = [
  a11y,
  flow,
  timerFlow,
  notesFlow,
  agentFlow,
  projectsFlow,
  modelsFlow,
  mirrorFlow,
  dayFlow,
  eveningFlow,
  syncFlow,
  notifyFlow,
  reportFlow,
  focusFlow,
].flat();
for (const f of flows) console.log(f);
if (errors.length) {
  console.error(`${errors.length} console error(s):\n${errors.join("\n")}`);
}
if (errors.length || flows.some((f) => f.startsWith("FAIL"))) process.exit(1);
console.log("no console errors");
