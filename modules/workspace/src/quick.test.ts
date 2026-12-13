import { describe, expect, it } from "vitest";
import { parseQuick, type QuickResult } from "./quick";

const PROJECTS = [
  { id: "p-mc", name: "Minecraft Rust" },
  { id: "p-rem", name: "Ремонт квартири" },
  { id: "p-cafe", name: "Café Crème" },
];
// Неділя, 13 груд 2026, 12:00 за Києвом (UTC+2).
const NOW = new Date("2026-12-13T10:00:00Z");
const parse = (text: string, now: Date = NOW): QuickResult =>
  parseQuick(text, { now, timeZone: "Europe/Kyiv", projects: PROJECTS });
const draft = (text: string, now?: Date) => parse(text, now).draft;

describe("parseQuick — full phrase", () => {
  it("parses the reference phrase into a draft and chips", () => {
    const text = "завтра о 20 зробити рендер #minecraft-rust !1 нагадай за 30 хв";
    const r = parse(text);
    expect(r.draft).toEqual({
      title: "зробити рендер",
      projectId: "p-mc",
      dueDate: "2026-12-14",
      dueTime: "20:00",
      priority: 1,
      reminders: [30],
      repeat: null,
    });
    expect(r.unknownProject).toBeNull();
    expect(r.tokens.map((t) => [t.kind, t.text])).toEqual([
      ["date", "завтра"],
      ["time", "о 20"],
      ["project", "#minecraft-rust"],
      ["priority", "!1"],
      ["reminder", "нагадай за 30 хв"],
    ]);
    for (const t of r.tokens) expect(text.slice(t.start, t.end)).toBe(t.text);
  });

  it("keeps plain text as the title, collapsing spaces", () => {
    expect(draft("  Купити   молоко!  ")).toMatchObject({
      title: "Купити молоко!",
      priority: 4,
      dueDate: null,
      dueTime: null,
      projectId: null,
    });
    expect(parse("Купити молоко").tokens).toEqual([]);
  });
});

describe("parseQuick — dates", () => {
  it.each([
    ["сьогодні подзвонити", "2026-12-13"],
    ["today call", "2026-12-13"],
    ["завтра подзвонити", "2026-12-14"],
    ["tomorrow call", "2026-12-14"],
    ["післязавтра подзвонити", "2026-12-15"],
    ["day after tomorrow call", "2026-12-15"],
    ["на завтра подзвонити", "2026-12-14"],
    ["через 3 дні оплатити", "2026-12-16"],
    ["через день оплатити", "2026-12-14"],
    ["через тиждень оплатити", "2026-12-20"],
    ["через 2 тижні оплатити", "2026-12-27"],
    ["in 2 weeks renew passport", "2026-12-27"],
    ["in 5 days ship", "2026-12-18"],
    ["15.12 здати звіт", "2026-12-15"],
    ["01.12 здати звіт", "2027-12-01"],
    ["13.12 здати звіт", "2026-12-13"],
    ["31.01.2027 податки", "2027-01-31"],
    ["5.3.27 податки", "2027-03-05"],
    ["2027-02-14 листівка", "2027-02-14"],
    ["20 грудня бібліотека", "2026-12-20"],
    ["5 січня бібліотека", "2027-01-05"],
    ["Dec 24 gifts", "2026-12-24"],
    ["gifts 24 dec", "2026-12-24"],
  ])("%s → %s", (text, date) => {
    expect(draft(text).dueDate).toBe(date);
  });

  it.each([
    ["у понеділок звіт", "2026-12-14"],
    ["в середу звіт", "2026-12-16"],
    ["до п'ятниці дописати", "2026-12-18"],
    ["до п’ятниці дописати", "2026-12-18"],
    ["пт дописати", "2026-12-18"],
    ["в неділю прибрати", "2026-12-20"],
    ["monday report", "2026-12-14"],
    ["post on friday", "2026-12-18"],
    ["next wed review", "2026-12-16"],
    ["у середу звіт", "2026-12-16"],
    ["цього понеділка лікар", "2026-12-14"],
    ["наступного понеділка лікар", "2026-12-14"],
    ["цієї середи лікар", "2026-12-16"],
    ["наступної п'ятниці лікар", "2026-12-18"],
    ["цієї неділі лікар", "2026-12-13"],
    ["в неділю лікар", "2026-12-20"],
    ["this sunday doctor", "2026-12-13"],
  ])("weekday %s → next occurrence %s", (text, date) => {
    expect(draft(text).dueDate).toBe(date);
  });

  it("keeps the title intact around 'цього/наступного' weekday forms", () => {
    expect(draft("цього понеділка лікар").title).toBe("лікар");
    expect(draft("записатись до лікаря наступної середи").title).toBe("записатись до лікаря");
  });

  it("'20.05' is always a date, never a time", () => {
    expect(draft("о 20.05 дзвінок")).toMatchObject({ dueDate: "2027-05-20", dueTime: null });
    expect(draft("в 20.05 дзвінок")).toMatchObject({ dueDate: "2027-05-20", dueTime: null });
    expect(draft("20.05 о 20:05 дзвінок")).toMatchObject({
      dueDate: "2027-05-20",
      dueTime: "20:05",
      title: "дзвінок",
    });
  });

  it("strips the date words from the title", () => {
    expect(draft("у понеділок звіт").title).toBe("звіт");
    expect(draft("до п'ятниці дописати главу").title).toBe("дописати главу");
    expect(draft("post on friday").title).toBe("post");
  });

  it("does not treat words that only look like weekdays as dates", () => {
    expect(draft("серед друзів знайти фотографа")).toMatchObject({
      title: "серед друзів знайти фотографа",
      dueDate: null,
    });
    expect(draft("Про 5 ідей").dueTime).toBeNull();
  });

  it("rejects impossible dates and leaves them in the title", () => {
    expect(draft("31.02 щось")).toMatchObject({ dueDate: null, title: "31.02 щось" });
    expect(draft("2027-02-30 щось").dueDate).toBeNull();
  });

  it("takes one date only; the rest stays in the title", () => {
    const d = draft("завтра або в понеділок");
    expect(d.dueDate).toBe("2026-12-14");
    expect(d.title).toBe("або в понеділок");
  });
});

describe("parseQuick — time", () => {
  it.each([
    ["завтра о 20 рендер", "20:00"],
    ["завтра о 20:30 рендер", "20:30"],
    ["завтра об 11 рендер", "11:00"],
    ["завтра о 8 вечора рендер", "20:00"],
    ["завтра о 7 ранку рендер", "07:00"],
    ["завтра о 3 дня рендер", "15:00"],
    ["завтра о 11 ночі рендер", "23:00"],
    ["завтра о 2 ночі рендер", "02:00"],
    ["tomorrow at 8pm render", "20:00"],
    ["tomorrow at 8:30 am render", "08:30"],
    ["tomorrow at 12am render", "00:00"],
    ["tomorrow 20:30 render", "20:30"],
    ["tomorrow 7pm render", "19:00"],
    ["завтра в 9:15 рендер", "09:15"],
    ["завтра на 9:00 рендер", "09:00"],
    ["завтра опівдні обід", "12:00"],
  ])("%s → %s", (text, time) => {
    const d = draft(text);
    expect(d.dueTime).toBe(time);
    expect(d.dueDate).toBe("2026-12-14");
  });

  it("time without a date is today if still ahead, otherwise tomorrow", () => {
    expect(draft("о 20 кіно")).toMatchObject({ dueDate: "2026-12-13", dueTime: "20:00" });
    expect(draft("о 9 кіно")).toMatchObject({ dueDate: "2026-12-14", dueTime: "09:00" });
  });

  it("'через N год' sets date and time from now", () => {
    expect(draft("через 2 год перевірити піч")).toMatchObject({
      title: "перевірити піч",
      dueDate: "2026-12-13",
      dueTime: "14:00",
    });
    expect(draft("через 30 хв чай")).toMatchObject({ dueDate: "2026-12-13", dueTime: "12:30" });
    expect(draft("через 13 годин дзвінок")).toMatchObject({
      dueDate: "2026-12-14",
      dueTime: "01:00",
    });
    expect(draft("in an hour call")).toMatchObject({ dueTime: "13:00", title: "call" });
  });

  it("rejects impossible times", () => {
    expect(draft("о 25 щось").dueTime).toBeNull();
    expect(draft("at 13pm x").dueTime).toBeNull();
  });
});

describe("parseQuick — project", () => {
  it("matches by slug, case- and diacritics-insensitive", () => {
    expect(draft("x #MINECRAFT-rust").projectId).toBe("p-mc");
    expect(draft("x #minecraft_rust").projectId).toBe("p-mc");
    expect(draft("фарба #ремонт-квартири").projectId).toBe("p-rem");
    expect(draft("x #cafe-creme").projectId).toBe("p-cafe");
  });

  it("keeps an unknown tag as a hint", () => {
    const r = parse("кіно #нове");
    expect(r.draft.projectId).toBeNull();
    expect(r.unknownProject).toBe("нове");
    expect(r.draft.title).toBe("кіно");
  });

  it("uses the first tag only; C# is not a tag", () => {
    const r = parse("#minecraft-rust #ремонт-квартири x");
    expect(r.draft.projectId).toBe("p-mc");
    expect(r.draft.title).toBe("#ремонт-квартири x");
    expect(parse("learn C# basics").tokens).toEqual([]);
  });
});

describe("parseQuick — priority", () => {
  it.each([
    ["x !1", 1],
    ["x !2", 2],
    ["x !3", 3],
    ["x !4", 4],
    ["x !!!", 1],
    ["x !!", 2],
    ["x !", 3],
    ["!2 x", 2],
  ])("%s → %d", (text, p) => {
    const d = draft(text);
    expect(d.priority).toBe(p);
    expect(d.title).toBe("x");
  });

  it("does not treat p1…p4 as priority", () => {
    expect(draft("p2 чіпси купити")).toMatchObject({ priority: 4, title: "p2 чіпси купити" });
  });

  it("ignores ! glued to a word", () => {
    expect(draft("Купити молоко!")).toMatchObject({ priority: 4, title: "Купити молоко!" });
  });
});

describe("parseQuick — reminders", () => {
  it.each([
    ["завтра x нагадай за 30 хв", [30]],
    ["завтра x нагадай за 1 год", [60]],
    ["завтра x нагадай за годину", [60]],
    ["завтра x нагадай за день", [1440]],
    ["завтра x нагадай мені за 2 дні", [2880]],
    ["завтра x remind 30m", [30]],
    ["завтра x remind me 1h before", [60]],
    ["завтра x remind me a day before", [1440]],
    ["завтра x нагадай за 30 хв нагадай за день", [30, 1440]],
    ["завтра нагадай x", [0]],
  ])("%s → %j", (text, reminders) => {
    const d = draft(text);
    expect(d.reminders).toEqual(reminders);
    expect(d.title).toBe("x");
  });

  it("a reminder without a date means today", () => {
    expect(draft("нагадай за 30 хв полити квіти").dueDate).toBe("2026-12-13");
  });
});

describe("parseQuick — repeat", () => {
  it.each([
    ["щодня пити воду", "FREQ=DAILY"],
    ["every day water", "FREQ=DAILY"],
    ["кожного дня пити воду", "FREQ=DAILY"],
    ["кожні 2 дні пити воду", "FREQ=DAILY;INTERVAL=2"],
    ["every 3 weeks review", "FREQ=WEEKLY;INTERVAL=3"],
    ["щотижня звіт", "FREQ=WEEKLY"],
    ["щомісяця оренда", "FREQ=MONTHLY"],
    ["monthly rent", "FREQ=MONTHLY"],
    ["кожен понеділок спортзал", "FREQ=WEEKLY;BYDAY=MO"],
    ["кожної середи спортзал", "FREQ=WEEKLY;BYDAY=WE"],
    ["кожен понеділок і п'ятницю спортзал", "FREQ=WEEKLY;BYDAY=MO,FR"],
    ["по середах спортзал", "FREQ=WEEKLY;BYDAY=WE"],
    ["щонеділі спортзал", "FREQ=WEEKLY;BYDAY=SU"],
    ["every monday and thursday gym", "FREQ=WEEKLY;BYDAY=MO,TH"],
    ["по буднях пробіжка", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"],
  ])("%s → %s", (text, rule) => {
    expect(draft(text).repeat).toBe(rule);
  });

  it("starts a weekday rule on its nearest day and a plain rule today", () => {
    expect(draft("кожен понеділок спортзал").dueDate).toBe("2026-12-14");
    expect(draft("щонеділі прибирання").dueDate).toBe("2026-12-13");
    expect(draft("щонеділі о 9 прибирання").dueDate).toBe("2026-12-20");
    expect(draft("щотижня звіт").dueDate).toBe("2026-12-13");
    expect(draft("щодня о 8 пити воду")).toMatchObject({
      title: "пити воду",
      dueDate: "2026-12-14",
      dueTime: "08:00",
    });
  });

  it("combines an explicit date with a repeat", () => {
    expect(draft("щомісяця оплатити оренду 31.12")).toMatchObject({
      title: "оплатити оренду",
      dueDate: "2026-12-31",
      repeat: "FREQ=MONTHLY",
    });
  });
});

describe("parseQuick — time zones", () => {
  it("uses the local date of the given zone", () => {
    // 23:30 UTC 13 груд = 01:30 14 груд за Києвом.
    const late = new Date("2026-12-13T23:30:00Z");
    expect(draft("сьогодні x", late).dueDate).toBe("2026-12-14");
    const ny = parseQuick("today x", { now: late, timeZone: "America/New_York" });
    expect(ny.draft.dueDate).toBe("2026-12-13");
  });
});
