// Скріншоти Finance у трьох в'юпортах (uk, частина — en) + сценарії «Налаштувати бюджет»,
// «Підписки» (фільтр дня, редактор, збереження), «Заощадження» (деталі позиції, Поповнити,
// Оновити), «Операції» (ops-flow, transfer-flow), «Аналітика» (analytics-flow), панель підписки
// (subs-details), продаж (sell-flow) і «Налаштування» (помилка синхронізації → Повторити, експорт CSV/JSON, рахунок,
// категорія) + помилки консолі.
// Потрібен запущений preview: `pnpm --filter @study/finance build && pnpm --filter @study/finance preview`
// Запуск (з кореня): BASE_URL=http://localhost:4440 OUT=artifacts/finance node apps/finance/e2e/screens.mjs
// Playwright — з кореня репозиторію або через NODE_PATH.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4440";
const OUT = process.env.OUT ?? "artifacts/finance";
const TALL = process.env.TALL === "1";
// ONLY=savings,savings-flow — лише ці маршрути/сценарії (для швидкої перевірки одного екрана).
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const want = (name) => !ONLY || ONLY.has(name); // повна висота сторінки (для перевірки, не для артефактів)
const viewports = [
  { name: "compact", width: 390, height: 844, touch: true },
  { name: "landscape", width: 844, height: 390, touch: true },
  { name: "expanded", width: 1440, height: 900, touch: false },
];
const routes = [
  ["home", "/"],
  ["operations", "/#/operations"],
  ["operations_income", "/#/operations/income"],
  ["operations_transfer", "/#/operations/transfer"],
  ["structure", "/#/analytics"],
  ["dynamics", "/#/analytics/dynamics"],
  ["summary", "/#/analytics/summary"],
  ["budget", "/#/budget"],
  ["budhist", "/#/budget/history"],
  ["subs", "/#/subs"],
  ["savings", "/#/savings"],
  ["settings", "/#/settings"],
  ["settings_currency", "/#/settings/currency"],
  ["settings_accounts", "/#/settings/accounts"],
  ["settings_categories", "/#/settings/categories"],
  ["settings_notifications", "/#/settings/notifications"],
  ["settings_sync", "/#/settings/sync"],
  ["settings_market", "/#/settings/market"],
  ["settings_export", "/#/settings/export"],
];
const english = new Set([
  "operations",
  "structure",
  "dynamics",
  "summary",
  "budget",
  "budhist",
  "subs",
  "home",
  "savings",
  "settings",
  "settings_sync",
  "settings_notifications",
]);

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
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
  // Дочекатися, поки зникнуть скелетони (дані прочитані).
  await page
    .waitForFunction(() => !document.querySelector("[aria-busy='true'], [aria-busy='']"), null, {
      timeout: 20_000,
    })
    .catch(() => {});
  await page.waitForTimeout(400);
}

async function shot(page, name) {
  const file = `${OUT}/${name}.png`;
  if (TALL) {
    const h = await page.evaluate(() =>
      Math.max(...[...document.querySelectorAll("main, main *")].map((e) => e.scrollHeight)),
    );
    await page.setViewportSize({
      width: page.viewportSize().width,
      height: Math.min(h + 200, 4000),
    });
  }
  await page.screenshot({ path: file });
  console.log(file);
}

for (const vp of viewports) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
  });
  // Перша сторінка засіює демо-базу (6 місяців) — один раз на контекст.
  for (const [name, path] of routes) {
    if (!want(name)) continue;
    for (const lang of english.has(name) ? ["uk", "en"] : ["uk"]) {
      const page = await context.newPage();
      const tag = `${vp.name} ${name} ${lang}`;
      watch(page, tag);
      const url = new URL(path, BASE_URL);
      url.search = `?lang=${lang}`;
      await page.goto(url.toString(), { waitUntil: "networkidle" });
      await ready(page);
      await shot(page, `${name}.${vp.name}${lang === "en" ? ".en" : ""}`);
      await page.close();
    }
  }

  // Сценарій: відкрити «Налаштувати бюджет», змінити ліміт Кафе, зберегти — рядок оновився.
  if (want("budget-flow")) {
    const page = await context.newPage();
    watch(page, `${vp.name} budget-sheet`);
    await page.goto(`${BASE_URL}/?lang=uk#/budget`, { waitUntil: "networkidle" });
    await ready(page);
    await page.getByRole("button", { name: "Налаштувати бюджет" }).click();
    const cafe = page.getByLabel("Кафе", { exact: true });
    await cafe.waitFor();
    await page.waitForTimeout(400);
    await shot(page, `budget-sheet.${vp.name}`);
    const next = vp.name === "compact" ? "6000" : vp.name === "landscape" ? "6500" : "7000";
    await cafe.fill(next);
    await page.getByRole("button", { name: "Зберегти" }).click();
    await page.waitForTimeout(800);
    const text = (await page.locator("main").textContent()) ?? "";
    if (
      !text
        .replace(/\s/g, "")
        .includes(`${Number(next).toLocaleString("uk-UA").replace(/\s/g, "")}₴`)
    ) {
      errors.push(`[${vp.name} budget-sheet] new Кафе limit ${next} is not shown`);
    }
    await page.close();
  }

  // Сценарій: Операції — пошук, фільтр за тегом і весь час, «Назад», деталі/свайп, видалення.
  if (want("ops-flow")) {
    const ops = await context.newPage();
    const tag = `${vp.name} ops`;
    watch(ops, tag);
    await ops.goto(`${BASE_URL}/?lang=uk#/operations`, { waitUntil: "networkidle" });
    await ready(ops);
    await ops.getByPlaceholder(/^Пошук/).fill("кава");
    await ops.waitForFunction(() => location.hash.includes("q="));
    await ready(ops);
    await shot(ops, `ops-search.${vp.name}`);
    const rows = ops.locator("main li button.w-full");
    const texts = await rows.allTextContents();
    if (texts.length === 0 || texts.some((x) => !/кава/i.test(x))) {
      errors.push(`[${tag}] search shows other rows: ${texts.slice(0, 3).join(" | ")}`);
    }
    await ops.getByPlaceholder(/^Пошук/).fill("немає такого");
    await ops.getByText("Нічого не знайдено").waitFor();
    await ops.waitForTimeout(300);
    await shot(ops, `ops-notfound.${vp.name}`);
    await ops.getByRole("button", { name: "Скинути фільтри" }).click();
    await ops.waitForFunction(() => location.hash === "#/operations");
    await ops.getByRole("button", { name: /^Фільтри/ }).click();
    await ops.getByRole("radio", { name: "Увесь час" }).click();
    await ops.getByLabel("Тег", { exact: true }).selectOption("Вихідні");
    await ops.waitForTimeout(400);
    await shot(ops, `ops-filter.${vp.name}`);
    await ops.getByRole("button", { name: "Показати", exact: true }).click();
    await ops.waitForTimeout(700);
    await ready(ops);
    await shot(ops, `ops-filtered.${vp.name}`);
    const tagged = await rows.allTextContents();
    if (tagged.length === 0 || tagged.some((x) => !x.includes("Вихідні"))) {
      errors.push(`[${tag}] tag filter shows other rows`);
    }
    // Фільтр живе в маршруті: перезавантаження його зберігає.
    await ops.reload({ waitUntil: "networkidle" });
    await ready(ops);
    if ((await rows.count()) !== tagged.length) errors.push(`[${tag}] filter lost on reload`);
    const count = async () => rows.count();
    const before = await count();
    if (vp.name === "expanded") {
      await rows.first().click();
      const panel = ops.getByRole("region", { name: "Деталі операції" });
      await panel.getByText("Усього за тегом").waitFor();
      await ops.waitForTimeout(300);
      await shot(ops, `ops-details.${vp.name}`);
      await panel.getByRole("button", { name: "Видалити" }).click();
      await panel.getByRole("button", { name: "Точно видалити" }).click();
    } else {
      const first = rows.first();
      await first.scrollIntoViewIfNeeded();
      const box = await first.boundingBox();
      const cdp = await context.newCDPSession(ops);
      const y = box.y + box.height / 2;
      const touch = (type, x) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x, y }],
        });
      await touch("touchStart", box.x + 250);
      for (let x = 240; x >= 90; x -= 15) await touch("touchMove", box.x + x);
      await touch("touchEnd", 0);
      await ops.getByRole("button", { name: "Видалити" }).waitFor({ timeout: 5000 });
      await ops.waitForTimeout(400);
      await shot(ops, `ops-swipe.${vp.name}`);
      if ((await ops.getByRole("dialog").count()) > 0) errors.push(`[${tag}] swipe opened the row`);
      await ops.getByRole("button", { name: "Видалити" }).click();
      await ops.getByRole("button", { name: "Точно?" }).click();
    }
    await ops.waitForTimeout(900);
    if ((await count()) !== before - 1) errors.push(`[${tag}] the row was not deleted`);
    await ops.close();
  }

  // Сценарій: переказ між валютами (підказка «Отримано» за курсом дня) → вкладка Перекази → тег.
  if (want("transfer-flow")) {
    const tr = await context.newPage();
    const tag = `${vp.name} transfer`;
    watch(tr, tag);
    await tr.goto(`${BASE_URL}/?lang=uk#/operations/transfer`, { waitUntil: "networkidle" });
    await ready(tr);
    await shot(tr, `transfers.${vp.name}`);
    const before = await tr.locator("main li button.w-full").count();
    await tr.getByRole("button", { name: "Переказ", exact: true }).first().click();
    await tr.getByLabel("Сума", { exact: true }).fill("4150");
    const to = tr.getByLabel("На рахунок", { exact: true });
    const broker = await to
      .locator("option", { hasText: "Interactive Brokers" })
      .getAttribute("value");
    await to.selectOption(broker ?? "");
    await tr.getByRole("button", { name: /за курсом дня/ }).click();
    const received = await tr.getByLabel(/^Отримано/).inputValue();
    if (received !== "100") errors.push(`[${tag}] suggested ${received} USD instead of 100`);
    await tr.getByLabel("Тег", { exact: true }).fill("Інвестиції");
    await tr.waitForTimeout(400);
    await shot(tr, `transfer-sheet.${vp.name}`);
    await tr.getByRole("button", { name: "Зберегти" }).click();
    await tr.waitForTimeout(1000);
    await shot(tr, `transfers-after.${vp.name}`);
    if ((await tr.locator("main li button.w-full").count()) !== before + 1) {
      errors.push(`[${tag}] the transfer is not in the list`);
    }
    // Витрата з рахунку в іншій валюті: еквівалент і власний курс.
    await tr.goto(`${BASE_URL}/?lang=uk#/operations`);
    await ready(tr);
    await tr.getByRole("button", { name: "Операція", exact: true }).first().click();
    await tr.getByLabel("Сума", { exact: true }).fill("10");
    await tr.getByLabel("Рахунок", { exact: true }).selectOption(broker ?? "");
    await tr.getByText("≈ 415 ₴ за курсом дня").waitFor({ timeout: 5000 });
    await tr.getByLabel(/^Курс/).fill("42");
    await tr.getByText("≈ 420 ₴ за вашим курсом").waitFor({ timeout: 5000 });
    await tr.waitForTimeout(300);
    await shot(tr, `tx-foreign.${vp.name}`);
    await tr.close();
  }

  // Сценарій: Аналітика — рядок категорії та сектор кільця ведуть в операції; період і рахунок.
  if (want("analytics-flow")) {
    const an = await context.newPage();
    const tag = `${vp.name} analytics`;
    watch(an, tag);
    await an.goto(`${BASE_URL}/?lang=uk#/analytics`, { waitUntil: "networkidle" });
    await ready(an);
    const row = an.locator("main a[href*='category=']", { hasText: "Продукти" }).first();
    const digits = (s) => (s ?? "").replace(/[^\d,₴]/g, "");
    const sum = digits(await row.locator("span.tabular-nums").first().textContent());
    await row.click();
    await an.waitForFunction(() => location.hash.startsWith("#/operations"));
    await ready(an);
    await shot(an, `analytics-drill.${vp.name}`);
    const total = digits(await an.locator("main .t-amount").first().textContent());
    if (total !== sum) errors.push(`[${tag}] category total ${sum} ≠ operations ${total}`);
    await an.goBack();
    await ready(an);
    // Сектор кільця: точка на зовнішньому кільці, трохи за годинниковою стрілкою від верху.
    await an.locator("figure svg").first().scrollIntoViewIfNeeded();
    const ring = await an.locator("figure svg").first().boundingBox();
    await an.mouse.click(ring.x + ring.width / 2 + 12, ring.y + 10);
    await an
      .waitForFunction(() => location.hash.includes("category="), null, { timeout: 5000 })
      .catch(() => errors.push(`[${tag}] a donut sector does not open operations`));
    await an.goto(`${BASE_URL}/?lang=uk#/analytics`);
    await ready(an);
    await an.getByRole("button", { name: /^Фільтри/ }).click();
    await an.getByRole("radio", { name: "Дати" }).click();
    const today = new Date().toLocaleDateString("sv-SE");
    const from = `${new Date(Date.now() - 45 * 86_400_000).toLocaleDateString("sv-SE")}`;
    await an.getByLabel("Від", { exact: true }).fill(from);
    await an.getByLabel("До", { exact: true }).fill(today);
    const cash = await an
      .getByLabel("Рахунок", { exact: true })
      .locator("option", { hasText: "Готівка" })
      .getAttribute("value");
    await an.getByLabel("Рахунок", { exact: true }).selectOption(cash ?? "");
    await an.waitForTimeout(400);
    await shot(an, `analytics-filter.${vp.name}`);
    await an.getByRole("button", { name: "Показати", exact: true }).click();
    await an.waitForTimeout(700);
    await ready(an);
    await shot(an, `analytics-period.${vp.name}`);
    const hash = await an.evaluate(() => location.hash);
    if (!hash.includes(`from=${from}`) || !hash.includes("account=")) {
      errors.push(`[${tag}] the period is not in the route: ${hash}`);
    }
    await an.close();
  }

  // Сценарій: Підписки expanded — панель деталей справа, пауза й відновлення.
  if (want("subs-details") && vp.name === "expanded") {
    const sd = await context.newPage();
    watch(sd, `${vp.name} subs-details`);
    await sd.goto(`${BASE_URL}/?lang=uk#/subs`, { waitUntil: "networkidle" });
    await ready(sd);
    await sd.getByRole("button", { name: /Басейн/ }).click();
    const panel = sd.getByRole("region", { name: "Деталі підписки" });
    await panel.getByText("Історія списань").waitFor();
    await sd.waitForTimeout(500);
    await shot(sd, `subs-details.${vp.name}`);
    await panel.getByRole("button", { name: "Пауза" }).click();
    await panel.getByRole("button", { name: "Відновити" }).click();
    await panel.getByRole("button", { name: "Пауза" }).waitFor();
    await sd.close();
  }

  // Сценарій: продаж частини позиції — кількість зменшилась, вільні кошти зросли на виручку.
  if (want("sell-flow")) {
    const sell = await context.newPage();
    const tag = `${vp.name} sell`;
    watch(sell, tag);
    await sell.goto(`${BASE_URL}/?lang=uk#/savings`, { waitUntil: "networkidle" });
    await ready(sell);
    // Вільні кошти брокера «876 $» (інші сценарії могли їх поповнити).
    const cash = async () => {
      const text = await sell
        .getByRole("button", { name: /^.*Вільні кошти.*Interactive Brokers/ })
        .textContent();
      return Number(/(\d+)\$/.exec((text ?? "").replace(/\s/g, ""))?.[1]);
    };
    const before = await cash();
    await sell.getByRole("button", { name: /^VOO/ }).first().click();
    await sell.getByRole("button", { name: "Продати" }).click();
    await sell.getByLabel("Кількість", { exact: true }).fill("9");
    await sell.getByText(/На рахунку лише/).waitFor();
    await sell.getByLabel("Кількість", { exact: true }).fill("1");
    await sell.getByLabel(/^Ціна/).fill("500");
    await sell.getByText(/запишеться в доходи/).waitFor();
    await sell.waitForTimeout(400);
    await shot(sell, `savings-sell.${vp.name}`);
    await sell.locator("form").getByRole("button", { name: "Продати" }).click();
    await sell.waitForTimeout(1200);
    const main = ((await sell.locator("main").textContent()) ?? "").replace(/\s/g, "");
    const after = await cash();
    if (after !== before + 500) errors.push(`[${tag}] free cash ${before} → ${after}, not +500`);
    if (!main.includes("3шт·Vanguard")) errors.push(`[${tag}] quantity is not 3`);
    await shot(sell, `savings-sold.${vp.name}`);
    await sell.close();
  }

  // Сценарій: Підписки — тап по дню фільтрує список, «+» відкриває редактор, тап по рядку —
  // редагування; зміна суми зберігається й видна в списку.
  if (want("subs-flow")) {
    const subs = await context.newPage();
    watch(subs, `${vp.name} subs-sheet`);
    await subs.goto(`${BASE_URL}/?lang=uk#/subs`, { waitUntil: "networkidle" });
    await ready(subs);
    const marked = subs.locator("button[aria-label*='списань']").first();
    await marked.click();
    await subs.waitForTimeout(300);
    await shot(subs, `subs-day.${vp.name}`);
    if ((await subs.getByText("Усі дні").count()) === 0) {
      errors.push(`[${vp.name} subs] day filter did not apply`);
    }
    await subs.getByText("Усі дні").click();
    await subs.getByRole("button", { name: "Додати підписку" }).first().click();
    await subs.getByLabel("Назва").waitFor();
    await subs.waitForTimeout(500);
    await shot(subs, `subs-new.${vp.name}`);
    await subs.keyboard.press("Escape");
    await subs.waitForTimeout(500);
    await subs.getByRole("button", { name: /Хмара 50 ГБ/ }).click();
    // Expanded: рядок відкриває панель деталей, редактор — з неї.
    if (vp.name === "expanded") {
      await subs
        .getByRole("region", { name: "Деталі підписки" })
        .getByRole("button", { name: "Змінити" })
        .click();
    }
    const amount = subs.getByLabel("Сума", { exact: true });
    await amount.waitFor();
    await subs.waitForTimeout(500);
    await shot(subs, `subs-edit.${vp.name}`);
    await amount.fill("59");
    await subs.getByRole("button", { name: "Зберегти" }).click();
    await subs.waitForTimeout(900);
    const row = (await subs.getByRole("button", { name: /Хмара 50 ГБ/ }).textContent()) ?? "";
    if (!row.replace(/\s/g, "").includes("59₴")) {
      errors.push(`[${vp.name} subs-sheet] new amount 59 ₴ is not shown: ${row}`);
    }
    await subs.close();
  }

  // Сценарій: Заощадження — деталі позиції (графік ціни), Поповнити депозит, Купити, Оновити.
  if (want("savings-flow")) {
    const sav = await context.newPage();
    watch(sav, `${vp.name} savings`);
    await sav.goto(`${BASE_URL}/?lang=uk#/savings`, { waitUntil: "networkidle" });
    await ready(sav);
    await sav.getByRole("button", { name: /^VOO/ }).first().click();
    await sav.getByText("Історія цін").waitFor({ timeout: 10_000 });
    await sav.waitForTimeout(600);
    await shot(sav, `savings-position.${vp.name}`);
    await sav.keyboard.press("Escape");
    await sav.waitForTimeout(500);
    const depositRow = sav.getByRole("button", { name: /Депозит Mono/ });
    const before = ((await depositRow.textContent()) ?? "").replace(/\s/g, "");
    await sav.getByRole("button", { name: "Поповнити", exact: true }).click();
    await sav.getByLabel("На рахунок", { exact: true }).waitFor();
    const toSelect = sav.getByLabel("На рахунок", { exact: true });
    const monoValue = await toSelect
      .locator("option", { hasText: "Депозит Mono" })
      .getAttribute("value");
    await toSelect.selectOption(monoValue ?? "");
    await sav.getByLabel(/^Сума/).fill("5000");
    await sav.waitForTimeout(400);
    await shot(sav, `savings-deposit.${vp.name}`);
    await sav.getByRole("button", { name: "Зберегти" }).click();
    await sav.waitForTimeout(900);
    const after = ((await depositRow.textContent()) ?? "").replace(/\s/g, "");
    if (before === after || !after.includes("155000")) {
      errors.push(`[${vp.name} savings] deposit top-up is not shown: ${before} → ${after}`);
    }
    await sav.getByRole("button", { name: "Купити", exact: true }).click();
    await sav.getByLabel("Тикер").waitFor();
    await sav.waitForTimeout(400);
    await shot(sav, `savings-buy.${vp.name}`);
    await sav.keyboard.press("Escape");
    await sav.waitForTimeout(500);
    await sav.getByRole("button", { name: "Оновити", exact: true }).first().click();
    await sav.getByText("Котирування оновлено").waitFor({ timeout: 10_000 });
    await shot(sav, `savings-refreshed.${vp.name}`);
    await sav.close();
  }
  // Сценарій: Налаштування — синхронізація з хибним ключем (стан помилки на підекрані й у корені),
  // потім демо-ключ (успіх); експорт CSV і JSON (завантаження); шторки рахунку й категорії.
  if (want("settings-flow")) {
    const st = await context.newPage();
    watch(st, `${vp.name} settings`);
    await st.goto(`${BASE_URL}/?lang=uk#/settings/sync`, { waitUntil: "networkidle" });
    await ready(st);
    await st.getByLabel("Адреса (…/exec)").fill("https://script.google.com/macros/s/demo/exec");
    await st.getByLabel("Ключ API").fill("wrong-key");
    // Хибний ключ — очікувана помилка демо-конектора (console.warn, не error).
    await st.getByRole("button", { name: "Зберегти й синхронізувати" }).click();
    await st.getByText("Невірний ключ API").first().waitFor({ timeout: 10_000 });
    await st.waitForTimeout(400);
    await shot(st, `settings-sync-error.${vp.name}`);
    if (vp.name !== "expanded") {
      await st.goto(`${BASE_URL}/?lang=uk#/settings`);
      await ready(st);
    }
    await st.getByText("Остання: помилка").first().waitFor();
    await shot(st, `settings-error.${vp.name}`);
    if ((await st.getByRole("button", { name: "Повторити" }).count()) === 0) {
      errors.push(`[${vp.name} settings] no Retry next to the failed sync`);
    }
    await st.goto(`${BASE_URL}/?lang=uk#/settings/sync`);
    await ready(st);
    await st.getByLabel("Ключ API").fill("demo-key");
    await st.getByRole("button", { name: "Зберегти й синхронізувати" }).click();
    await st
      .getByText(/Остання: (щойно|о )/)
      .first()
      .waitFor({ timeout: 10_000 });
    await shot(st, `settings-sync-ok.${vp.name}`);

    await st.goto(`${BASE_URL}/?lang=uk#/settings/export`);
    await ready(st);
    for (const [row, ext] of [
      ["Операції (CSV)", ".csv"],
      ["Резервна копія (JSON)", ".json"],
    ]) {
      const [download] = await Promise.all([
        st.waitForEvent("download", { timeout: 10_000 }),
        st.getByRole("button", { name: new RegExp(row.replace(/[()]/g, "\\$&")) }).click(),
      ]);
      const name = download.suggestedFilename();
      if (!name.startsWith("finance-") || !name.endsWith(ext)) {
        errors.push(`[${vp.name} export] unexpected file ${name}`);
      }
      if (ext === ".json") {
        const body = await download
          .path()
          .then((p) => (p ? import("node:fs").then((fs) => fs.readFileSync(p, "utf8")) : ""));
        if (body.includes("fin_market_cache") || body.includes("demo-key")) {
          errors.push(`[${vp.name} export] backup contains the market cache or a key`);
        }
      }
    }
    await st.waitForTimeout(300);
    await shot(st, `settings-export-done.${vp.name}`);

    await st.goto(`${BASE_URL}/?lang=uk#/settings/accounts`);
    await ready(st);
    await st
      .getByRole("button", { name: /^Готівка/ })
      .first()
      .click();
    await st.getByLabel("Назва").waitFor();
    await st.waitForTimeout(500);
    await shot(st, `settings-account.${vp.name}`);
    await st.keyboard.press("Escape");
    await st.waitForTimeout(400);
    await st.goto(`${BASE_URL}/?lang=uk#/settings/categories`);
    await ready(st);
    await st.getByRole("button", { name: /^Кафе/ }).first().click();
    await st.getByLabel("Назва").waitFor();
    await st.waitForTimeout(500);
    await shot(st, `settings-category.${vp.name}`);
    await st.close();
  }
  await context.close();
}
await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`${errors.length} error(s)`);
  process.exit(1);
}
console.log("no console errors");
