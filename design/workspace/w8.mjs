// W8 mockups (proactive agent, day template, agent.ask, model selector, Задачі.md).
// Injects a self-contained section into index.html between <!-- W8:start --> / <!-- W8:end -->.
// Styles live in workspace.css between the W8 markers (tokens only, no raw hex).
// Run: node design/workspace/w8.mjs  then  NODE_PATH=<playwright> node design/workspace/shots.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const indexPath = join(here, "index.html");
let html = readFileSync(indexPath, "utf8");

// ── icons ──
const P = {
  cal: "M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4",
  today: "M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4M9.5 15.5l2 2 3.5-4",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  notes: "M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6zM6 3v18M10 8h5M10 12h5",
  agent: "M12 3.5l7 8.5-7 8.5-7-8.5zM12 9l2.6 3-2.6 3-2.6-3z",
  review: "M5 20V11M12 20V5M19 20v-7",
  back: "M15 6l-6 6 6 6",
  chev: "M9 6l6 6-6 6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5",
  bell: "M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0",
  timer: "M12 9v4l2.5 1.5M9 3h6M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z",
  moon: "M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z",
  next: "M5 12h14M13 6l6 6-6 6",
  up: "M12 19V5M6 11l6-6 6 6",
  x: "M6 6l12 12M18 6L6 18",
  gym: "M6.5 8v8M3.5 10v4M17.5 8v8M20.5 10v4M6.5 12h11",
  meal: "M5 10h12v2a6 6 0 0 1-12 0zM17 11h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5v3M12 3.5v3",
  work: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  car: "M5 16v-5l2-5h10l2 5v5M5 16h14M7.5 16v2M16.5 16v2M5 11h14",
  focus: "M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  sun: "M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M6 18l1.4-1.4M16.6 7.4L18 6M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  file: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4",
  play: "M8 5.5v13l10.5-6.5z",
  pause: "M8 5v14M16 5v14",
  stop: "M6.5 6.5h11v11h-11z",
  q: "M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  send: "M4 12l16-8-6 16-3-7z",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4",
  inbox: "M4 13l2-7h12l2 7v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 13h4l1 2h6l1-2h4",
  wifi: "M3 9a13 13 0 0 1 18 0M6 12.5a8.5 8.5 0 0 1 12 0M9 16a4 4 0 0 1 6 0M12 19.5h.01",
  bt: "M7 7l10 10-5 4V3l5 4L7 17",
  dnd: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM7.5 12h9",
  torch: "M8 3h8l-1 6H9zM9 9h6v12H9zM12 13v2",
  key: "M14.5 9.5a4 4 0 1 0-3.4 4L9 15.6V18H6.5v2.5H4V18l6.6-6.6M15.5 7.5h.01",
  sync: "M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  tg: "M21 4L3 11l6 2 2 6 3-4 5 4z",
  shield: "M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z",
};
const ic = (name, size = 20, sw = 1.5, extra = "") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" ${extra}><path d="${P[name]}"/></svg>`;

// ── phone chrome ──
const sb = (time = "9:41") =>
  `<div class="sb"><span>${time}</span><span class="ic"><svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="7" rx="1"/><rect x="10" y="2" width="3" height="10" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1" opacity=".35"/></svg><svg width="26" height="12" viewBox="0 0 26 12" fill="none"><rect x=".5" y=".5" width="22" height="11" rx="3.5" stroke="currentColor" opacity=".5"/><rect x="2" y="2" width="16" height="8" rx="2" fill="currentColor"/><rect x="24" y="4" width="2" height="4" rx="1" fill="currentColor" opacity=".5"/></svg></span></div>`;
const TABS = [
  ["today", "Сьогодні"],
  ["folder", "Проєкти"],
  ["notes", "Нотатки"],
  ["agent", "Агент"],
  ["review", "Огляд"],
];
const tb = (active) =>
  `<div class="tb">${TABS.map(([i, t], n) => `<div class="${n === active ? "on" : ""}"><span class="pill">${ic(i, 22)}${n === 3 && active !== 3 ? "<u></u>" : ""}</span>${t}</div>`).join("")}</div><div class="home-ind"></div>`;
const hd = (title, sub, right = "", back = true) =>
  `<div class="hd">${back ? `<span class="ib back">${ic("back", 24)}</span>` : ""}<div class="ttl"><h1 class="sm">${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ""}</div>${right}</div>`;
const ib = (name, badge) => `<span class="ib">${ic(name, 24)}${badge ? `<b>${badge}</b>` : ""}</span>`;
const phone = (name, title, body, time) =>
  `<div class="cell"><h3><b>${name}</b>${title}</h3><div class="phone" data-app="workspace" data-name="${name}">${sb(time)}${body}</div></div>`;

// ── timeline pieces ──
const KIND_ICON = { sleep: "moon", work: "work", focus: "focus", gym: "gym", meal: "meal", commute: "car", free: "sun" };
const blk = (kind, time, title, sub = "", tail = "", extra = "") =>
  `<div class="w8-row"><div class="w8-t num">${time}</div><div class="w8-blk ${kind} ${extra}"><span class="bi">${ic(KIND_ICON[kind], 18)}</span><div class="bx"><div class="bt">${title}</div>${sub ? `<div class="bs">${sub}</div>` : ""}</div>${tail}</div></div>`;
const slot = (time, title, meta, pk = "", cls = "") =>
  `<div class="w8-slot ${cls}"><span class="cb"></span><div class="sx"><div class="sl-t">${title}</div><div class="sl-m num">${time}${meta ? ` · ${meta}` : ""}</div></div>${pk ? `<span class="pk ${pk}">${pk.toUpperCase()}</span>` : ""}</div>`;
const focusBlk = (time, title, sub, slots, extra = "") =>
  `<div class="w8-row"><div class="w8-t num">${time}</div><div class="w8-blk focus col ${extra}"><div class="w8-bh"><span class="bi">${ic("focus", 18)}</span><div class="bx"><div class="bt">${title}</div><div class="bs">${sub}</div></div></div>${slots}</div></div>`;

// ── 25 Шаблон дня ──
const s25 = phone(
  "25",
  "Шаблон дня · Будні: блоки, тихі години",
  `${hd("Шаблон дня", "Будні · пн–пт", ib("more"))}<div class="bd">
<div class="seg"><div class="on">Будні</div><div>Вихідні</div><div>+ Шаблон</div></div>
<div class="w8-stats"><div><small>Підйом</small><b class="num">07:00</b></div><div><small>Ранковий план</small><b class="num">07:10</b></div><div><small>Відбій</small><b class="num">23:00</b></div></div>
<div class="w8-tl">
${blk("meal", "07:00", "Ранок · сніданок", "без підказок")}
${blk("commute", "08:00", "Дорога", "08:00–08:30")}
${blk("work", "08:30", "Робота", "08:30–17:30 · обід 13:00–13:45 · лише нагадування з часом")}
${blk("commute", "17:30", "Дорога", "17:30–18:00")}
${blk("focus", "18:00", "Фокус · Англійська B2", "18:00–19:00 · підказки", `<span class="w8-on">${ic("bell", 16)}</span>`)}
${blk("gym", "19:00", "Спортзал · з Sport", "19:00–20:15 · у дні плану «Верх/Низ»", `<span class="w8-src">Sport</span>`)}
${blk("meal", "20:15", "Вечеря", "20:15–20:45")}
${blk("focus", "20:45", "Фокус · Minecraft Rust", "20:45–22:15 · підказки", `<span class="w8-on">${ic("bell", 16)}</span>`)}
${blk("free", "22:15", "Вільний час", "22:15–23:00 · без підказок")}
${blk("sleep", "23:00", "Сон · тихі години", "23:00–07:00 · лише нагадування з часом")}
</div>
<div class="w8-foot"><span>Фокус на день: <b class="num">2 год 30 хв</b></span><span class="btn sm">${ic("plus", 16, 2)}Блок</span></div>
</div>${tb(0)}`,
);

// ── 26 Блок шаблону (шторка) ──
const s26 = phone(
  "26",
  "Блок шаблону · шторка: вид, час, проєкти, підказки",
  `${hd("Шаблон дня", "Будні · пн–пт", ib("more"))}<div class="bd"><div class="w8-tl">
${blk("focus", "18:00", "Фокус · Англійська B2", "18:00–19:00")}
${blk("gym", "19:00", "Спортзал · з Sport", "19:00–20:15")}
</div></div>${tb(0)}<div class="scrim"></div><div class="sheet"><div class="grab"></div>
<div class="sh-title"><div class="tt2">Фокус-блок</div></div>
<div class="fl">Вид</div><div class="opts"><span class="chip on">${ic("focus", 16)}Фокус</span><span class="chip">${ic("work", 16)}Робота</span><span class="chip">${ic("gym", 16)}Спорт</span><span class="chip">${ic("meal", 16)}Їжа</span><span class="chip">${ic("car", 16)}Дорога</span><span class="chip">${ic("sun", 16)}Вільний</span></div>
<div class="fl">Час</div><div class="dtp w8-even"><div class="dtf">${ic("timer", 18)}20:45</div><div class="dtf">${ic("timer", 18)}22:15</div></div>
<div class="fl">Проєкти в блоці</div><div class="opts"><span class="chip acc">${ic("check", 14, 2.2)}Minecraft Rust</span><span class="chip">Особистий сайт</span><span class="chip">Вхідні</span><span class="chip">${ic("plus", 14, 2)}</span></div>
<div class="w8-trow"><div class="tx"><div class="t">Підказувати в цьому блоці</div><div class="s">Початок блоку і через 20 хв, якщо не почато</div></div><span class="tg on"></span></div>
<div class="fl">Застосувати</div><div class="seg"><div class="on">У шаблоні «Будні»</div><div>Лише сьогодні</div></div>
<div class="acts"><span class="btn line">Видалити</span><span class="btn pri">Зберегти</span></div>
</div>`,
);

// ── 27 План дня ──
const s27 = phone(
  "27",
  "План дня · таймлайн, задачі в блоках, «не вміщається»",
  `${hd("План дня", "Понеділок, 21 грудня · Будні", ib("sliders"))}<div class="bd">
<div class="brief"><div class="bh"><span class="ag xs">${ic("agent", 14, 1.7)}</span>Агент · план дня</div><p>Головне — <b>чанки Перліна</b> о 20:45 після тренування. Дві задачі не вміщаються.</p><div class="w8-meta"><span>5 задач</span><span>2 год 30 хв фокусу</span><span>прийнято 07:12</span></div></div>
<div class="w8-ovf up"><div class="oh">Не вміщається <em>2</em></div><div class="or"><span class="tx">Формат атласу текстур</span><span class="w num">~1 год · P4</span></div><div class="or"><span class="tx">Бенчмарк рендеру чанків</span><span class="w num">~45 хв · P3</span></div><div class="oa"><span class="btn sm">На завтра обидві</span><span class="btn sm ghost">Вибрати…</span></div></div>
<div class="w8-tl" style="margin-top:6px">
<div class="w8-now"><span class="num">17:42</span><i></i></div>
${focusBlk("18:00", "Фокус · Англійська B2", "18:00–19:00", slot("18:00–18:25", "Повторення слів — 24 картки", "Study", "") + slot("18:30–18:55", "Урок: Present Perfect", "~25 хв", "p3"))}
${blk("gym", "19:00", "Спортзал · Ноги", "Sport · 19:00–20:15", `<span class="w8-src">Sport</span>`)}
${focusBlk("20:45", "Фокус · Minecraft Rust", "20:45–22:15", slot("20:45–21:45", "Генерація чанків шумом Перліна", "термін сьогодні", "p1") + slot("21:50–22:15", "Region-файли світу · 1/2", "~25 з 50 хв", "p2"))}
</div>
</div><span class="fab">${ic("plus", 24, 2)}</span>${tb(0)}`,
);

// ── 28 Меню задачі в плані ──
const row = (icon, t, s, cls = "") =>
  `<div class="w8-act ${cls}"><span class="ai">${ic(icon, 20)}</span><div class="tx"><div class="t">${t}</div>${s ? `<div class="s">${s}</div>` : ""}</div></div>`;
const s28 = phone(
  "28",
  "Задача в плані · Завтра / Раніше / Не сьогодні / Скасувати",
  `${hd("План дня", "Понеділок, 21 грудня · Будні", ib("sliders"))}<div class="bd"><div class="w8-tl">
${focusBlk("20:45", "Фокус · Minecraft Rust", "20:45–22:15", slot("20:45–21:45", "Генерація чанків шумом Перліна", "термін сьогодні", "p1", "sel"))}
</div></div>${tb(0)}<div class="scrim"></div><div class="sheet"><div class="grab"></div>
<div class="sh-title"><span class="cb sq" style="margin-top:5px"></span><div><div class="tt2">Генерація чанків шумом Перліна</div><div class="w8-sub">20:45–21:45 · Minecraft Rust · P1 · термін сьогодні</div></div></div>
<div class="w8-acts">
${row("play", "Почати зараз", "Таймер 25 хв · план зсунеться", "pri")}
${row("up", "Зробити раніше…", "Обрати час сьогодні: 18:00 · 18:30 · своє")}
${row("next", "На завтра", "План → вт, 22 груд. Термін лишається «сьогодні»")}
${row("x", "Не сьогодні", "Прибрати з плану дня, задача лишається відкритою")}
</div>
<div class="fl">Оцінка часу</div><div class="opts"><span class="chip">15 хв</span><span class="chip">30 хв</span><span class="chip acc">${ic("check", 14, 2.2)}60 хв</span><span class="chip">90 хв</span><span class="chip">Своє</span></div>
<div class="w8-danger">${ic("x", 18)}Скасувати задачу…</div>
</div>`,
);

// ── 29 Розмова «План дня» з agent.ask ──
const askOpt = (label, detail, on = false) =>
  `<div class="w8-op ${on ? "on" : ""}"><span class="rd"></span><div class="tx"><div class="t">${label}</div>${detail ? `<div class="s">${detail}</div>` : ""}</div></div>`;
const s29 = phone(
  "29",
  "Агент · розмова «План дня»: ранкова картка й agent.ask",
  `<div class="hd"><span class="ib back">${ic("back", 24)}</span><div class="ahd" style="flex:1"><span class="ag lg">${ic("agent", 22, 1.7)}</span><div class="ttl"><h1 class="sm">План дня</h1><div class="st2"><span class="on-dot"></span>Gemini Flash · онлайн</div></div></div>${ib("more")}</div><div class="bd col nofade"><div class="msgs">
<div class="dsep">Понеділок, 21 грудня</div>
<div class="prop w8-plan"><div class="ph">${ic("today", 14, 1.8)}План дня · Будні</div><div class="pt">5 задач · 2 год 30 хв фокусу</div>
<div class="pl"><div class="pi"><span class="w num">18:00</span><span class="tx">Повторення слів — 24 картки</span></div><div class="pi"><span class="w num">18:30</span><span class="tx">Урок: Present Perfect</span></div><div class="pi"><span class="w num">20:45</span><span class="tx">Генерація чанків шумом Перліна</span></div></div>
<div class="w8-done">${ic("check", 14, 2.2)}Прийнято зі шторки о 07:12 · на завтра: атлас і бенчмарк</div></div>
<div class="um">я ще в дорозі, о 18 не встигну — посунь англійську</div>
<div class="tools"><div class="tool">${ic("today", 15)}<span>Переглянув план дня і шаблон</span><span class="ok">${ic("check", 14, 2)}</span></div></div>
<div class="am"><span class="ag">${ic("agent", 17, 1.7)}</span><div class="tx"><p>Є три варіанти. Що обираєш?</p></div></div>
<div class="w8-ask"><div class="ph">${ic("q", 14, 1.8)}Питання · до 18:30</div><div class="q">Як посунути англійську?</div>
${askOpt("18:30–19:00, лише слова", "Урок Present Perfect → завтра", true)}
${askOpt("Після вечері, 20:15", "Minecraft Rust стиснеться до 1 год 30 хв")}
${askOpt("Сьогодні без англійської", "Обидві задачі → завтра")}
<div class="w8-other">Інше…</div>
<div class="w8-aa"><span class="btn pri">Обрати</span><span class="w8-hint">вибір одразу змінить план</span></div></div>
</div>
<div class="ctx"><span class="chip">${ic("today", 14)}План дня</span></div><div class="inp"><span class="ph">Змінити план…</span><span class="ib2">${ic("mic", 22)}</span><span class="ib2 send">${ic("send", 20)}</span></div></div>${tb(3)}`,
);

// ── 30 Налаштування → Модель ──
const mdl = (name, id, meta, on = false, warn = "") =>
  `<div class="si w8-mdl"><span class="rd ${on ? "on" : ""}"></span><div class="tx"><div class="t">${name}</div><div class="s"><span class="w8-mono">${id}</span></div><div class="w8-lims">${meta}</div>${warn ? `<div class="s">${warn}</div>` : ""}</div></div>`;
const lim = (s, acc = false) => `<span class="${acc ? "acc" : ""}">${s}</span>`;
const s30 = phone(
  "30",
  "Налаштування · модель агента: список з API, ліміти, фонова",
  `${hd("Модель агента", "Лише безкоштовні моделі")}<div class="bd">
<div class="set-sec" style="padding-top:8px">Модель чату</div><div class="set-grp">
${mdl("Gemini Flash", "gemini-flash-latest", lim("безкоштовно", true) + lim("10/хв") + lim("250/день") + lim("сьогодні 37"), true)}
${mdl("Gemini Flash-Lite", "gemini-flash-lite-latest", lim("безкоштовно", true) + lim("15/хв") + lim("1000/день"), false, "Швидша, простіші відповіді")}
${mdl("Groq · Llama 3.3 70B", "llama-3.3-70b-versatile", lim("безкоштовно", true) + lim("30/хв") + lim("1000/день"), false, "Потрібен ключ Groq · інструменти гірше")}
</div>
<div class="set-sec">Фонова модель</div><div class="set-grp"><div class="si"><div class="tx"><div class="t">Ранковий план, огляди</div><div class="s">Пише текст без вас — краще економна</div></div><span class="val">Flash-Lite<span class="muted">${ic("chev", 18)}</span></span></div></div>
<div class="set-sec">Список моделей</div><div class="set-grp">
<div class="si"><div class="tx"><div class="t">З API Gemini</div><div class="s">Оновлено сьогодні 07:12 · без мережі — вбудований список</div></div><span class="val acc-t">${ic("sync", 18)}Оновити</span></div>
<div class="si"><div class="tx"><div class="t">Експериментальні моделі</div><div class="s">Невідомі ліміти, можуть зникнути</div></div><span class="tg"></span></div></div>
<div class="set-sec">Ключі · системне сховище</div><div class="set-grp">
<div class="si"><div class="tx"><div class="t">Gemini</div><div class="s">Збережено в сховищі ключів Android</div></div><span class="val acc-t">${ic("check", 18, 2.2)}</span></div>
<div class="si"><div class="tx"><div class="t">Groq</div><div class="s">Не задано</div></div><span class="val">Додати<span class="muted">${ic("chev", 18)}</span></span></div></div>
<div class="w8-note">Розмову можна перевести на іншу модель: «⋯ → Модель» у шапці розмови.</div>
</div>${tb(0)}`,
);

// ── 31 Налаштування → Проактивність ──
const si = (t, s, right) =>
  `<div class="si"><div class="tx"><div class="t">${t}</div>${s ? `<div class="s">${s}</div>` : ""}</div>${right}</div>`;
const val = (v) => `<span class="val">${v}<span class="muted">${ic("chev", 18)}</span></span>`;
const hints = `<div class="set-sec">Підказки</div><div class="set-grp">
${si("У фокус-блоках", "«Зараз вільне вікно — почни з …»", '<span class="tg on"></span>')}
${si("У вільний час", "", '<span class="tg"></span>')}
${si("Ліміт", "Не більше на день · пауза між ними", val("4 · 45 хв"))}
${si("Питати «Чим зайнятий?»", "Після двох «Пізніше» в одному блоці", '<span class="tg on"></span>')}
${si("Тихі години", "Лише нагадування з точним часом", val("23:00–07:00"))}</div>`;
const s31 = phone(
  "31",
  "Налаштування · проактивність: ранковий план і підказки",
  `${hd("Проактивність", "План дня, підказки, сигнали")}<div class="bd">
<div class="set-sec" style="padding-top:8px">План дня</div><div class="set-grp">
${si("Ранковий план", "07:10 у будні · 09:10 у вихідні", '<span class="tg on"></span>')}
${si("Шаблон дня", "", val("Будні, Вихідні"))}
${si("Пристрій-сповіщувач", "Щоб план не приходив двічі", val("Цей телефон"))}</div>
${hints}
</div>${tb(0)}`,
);
const s31b = phone(
  "31б",
  "Налаштування · проактивність, прокручено: сигнали, markdown, Telegram",
  `${hd("Проактивність", "План дня, підказки, сигнали")}<div class="bd">
<div class="set-sec" style="padding-top:8px">Сигнали</div><div class="set-grp">
${si("Що враховує агент", "Таймер, тренування в Sport, ваші відповіді «Чим зайнятий?», виконані задачі, шаблон дня. Без геолокації й статистики застосунків", "")}
${si("Системний «Не турбувати»", "Вважати, що ви зайняті", '<span class="tg"></span>')}
${si("Точні сповіщення", "Ранковий план — точно в час", '<span class="val acc-t">' + ic("check", 18, 2.2) + "</span>")}
${si("Оптимізація батареї", "Може затримувати сповіщення на Xiaomi, Samsung", val("Відкрити"))}</div>
<div class="set-sec">Задачі як markdown</div><div class="set-grp">
${si("Дзеркало в сховищі нотаток", "<span class='w8-mono'>Проєкт/Задачі.md</span> · синтаксис Obsidian Tasks · правки з Obsidian підхоплюються", '<span class="tg on"></span>')}
${si("Задачі без проєкту", "<span class='w8-mono'>Вхідні/Задачі.md</span>", "")}</div>
<div class="set-sec">Telegram (необовʼязково)</div><div class="set-grp">
${si("Ранковий план у Telegram", "Ваш бот на Apps Script. Назви задач підуть через Telegram", '<span class="tg"></span>')}</div>
</div>${tb(0)}`,
);

// ── 32 Задачі.md у нотатках ──
const mdTask = (state, title, meta, sub = false) =>
  `<div class="w8-mt ${sub ? "sub" : ""} ${state}"><span class="cb ${state === "x" ? "done" : ""}">${state === "x" ? ic("check", 14, 2.4) : state === "d" ? "<i></i>" : ""}</span><div class="tx"><div class="t">${title}</div>${meta ? `<div class="m">${meta}</div>` : ""}</div></div>`;
const s32 = phone(
  "32",
  "Нотатка «Задачі.md» · дзеркало задач проєкту (Obsidian Tasks)",
  `<div class="hd"><span class="ib back">${ic("back", 24)}</span><div class="ttl"></div>${ib("file")}${ib("more")}</div><div class="bd">
<div class="crumb">Vault${ic("chev", 14)}Minecraft Rust${ic("chev", 14)}<b>Задачі.md</b></div>
<div class="w8-md"><h2>Minecraft Rust — задачі</h2><div class="w8-tagline"><span class="chip sm acc">${ic("sync", 14)}Веде Workspace</span><span class="w8-mono">schemaVersion 1</span></div>
<blockquote>Можна відмічати, змінювати назву, дати й пріоритет, додавати рядки. Не змінюй <code>^ws-…</code> у кінці рядка.</blockquote>
<h3>Відкриті</h3>
${mdTask("", "Генерація чанків шумом Перліна", "⏰ 20:00 · 🔺 · ⏳ 21 груд · 📅 21 груд")}
${mdTask("", "Октави й персистентність", "", true)}
${mdTask("d", "Протокол клієнт–сервер: handshake", "⏫ · 📅 22 груд")}
${mdTask("", "Бенчмарк рендеру чанків", "🔼 · 🔁 every week on Sunday · 📅 27 груд")}
<h3>Готово (30 днів)</h3>
${mdTask("x", "Налаштувати CI для cargo test", "⏫ · ✅ 19 груд")}
<div class="w8-src-md"><div class="lb">Джерело рядка</div><code>- [ ] Генерація чанків шумом Перліна ⏰ 20:00 🔺 ⏳ 2026-12-21 📅 2026-12-21 ^ws-0193a8f2-7c41-7d55-9e3a-2b8d4c1f0a11</code></div>
</div></div>${tb(2)}`,
);

// ── Шторка ──
const appIc = (cls = "") => `<i class="${cls}">${ic("check", 11, 3)}</i>`;
const ntf = ({ app = "Workspace", ch, when, title, text, lines, actions, cls = "", input, cap, appCls = "" }) =>
  `${cap ? `<div class="w8-ncap">${cap}</div>` : ""}<div class="w8-ntf ${cls}"><div class="n-h">${appIc(appCls)}<span>${app}</span>${ch ? `<span>· ${ch}</span>` : ""}<span>· ${when}</span><span class="n-chev">${ic("chev", 14, 2, 'style="transform:rotate(90deg)"')}</span></div><div class="n-t">${title}</div>${text ? `<div class="n-x">${text}</div>` : ""}${lines ? `<div class="n-l">${lines.map((l) => `<div>${l}</div>`).join("")}</div>` : ""}${input ? `<div class="n-ri"><span>${input}</span><span class="n-rs">${ic("send", 18)}</span></div>` : ""}${actions ? `<div class="n-a">${actions.map((a, i) => `<span class="${i === 0 ? "p" : ""}">${a}</span>`).join("")}</div>` : ""}</div>`;
const shadeTop = (time, date) =>
  `<div class="w8-shd"><div class="sh-t"><b class="num">${time}</b><span>${date}</span></div><div class="qs">${["wifi", "bt", "dnd", "torch"].map((n, i) => `<span class="${i < 2 ? "on" : ""}">${ic(n, 20)}</span>`).join("")}</div></div>`;
const shade = (name, title, time, date, body) =>
  `<div class="cell"><h3><b>${name}</b>${title}</h3><div class="phone w8-shade" data-app="workspace" data-name="${name}">${sb(time)}${shadeTop(time, date)}<div class="w8-nl">${body}</div><div class="w8-clear">Очистити все</div><div class="home-ind"></div></div></div>`;

const n1 = shade(
  "N1",
  "Шторка · ранковий план (07:10) + питання «що перенести»",
  "07:12",
  "Понеділок, 21 грудня",
  ntf({
    ch: "План дня",
    when: "07:10",
    title: "План на понеділок · 5 задач",
    text: "Головне — чанки Перліна о 20:45 після тренування. Англійська — о 18:00.",
    lines: [
      "<b class='num'>18:00</b> Повторення слів — 24 картки",
      "<b class='num'>18:30</b> Урок: Present Perfect",
      "<b class='num'>19:00</b> Спортзал · Ноги (Sport)",
      "<b class='num'>20:45</b> Генерація чанків шумом Перліна",
      "<b class='num'>21:50</b> Region-файли світу · 1/2",
      "<span class='mut'>Не вміщається: 2</span>",
    ],
    actions: ["Гаразд", "Змінити", "Пізніше"],
  }) +
    ntf({
      ch: "Питання агента",
      when: "07:10",
      title: "Не вміщається 2 задачі",
      text: "Що перенести на завтра? Атлас текстур (~1 год, P4) чи бенчмарк (~45 хв, P3)?",
      actions: ["Атлас", "Бенчмарк", "Обидві"],
    }) +
    ntf({
      app: "Sport",
      appCls: "sport",
      when: "07:00",
      title: "Сьогодні: Ноги · 19:00",
      text: "6 вправ · ~70 хв",
      cls: "small",
    }),
);
const n2 = shade(
  "N2",
  "Шторка · підказки: початок фокус-блоку, після виконання, таймер",
  "18:02",
  "Понеділок, 21 грудня",
  ntf({
    cap: "18:02 · початок фокус-блоку, стан «невідомо»",
    ch: "Підказки",
    when: "зараз",
    title: "Фокус до 19:00 · Англійська B2",
    text: "Почати з «Повторення слів — 24 картки»? Перший крок: Study → Повторення.",
    actions: ["Почати 25 хв", "Пізніше", "Я зайнятий"],
  }) +
    ntf({
      cap: "після «Почати 25 хв» — сповіщення таймера (W7), підказки мовчать",
      ch: "Таймер",
      when: "18:02",
      title: "Повторення слів — 24 картки · Англійська B2",
      text: "Помодоро · 25 хв · <b class='num'>24:12</b>",
      actions: ["Пауза", "Стоп"],
      cls: "small",
    }) +
    ntf({
      cap: "21:47 · виконано задачу, у блоці є наступна",
      ch: "Підказки",
      when: "21:47",
      title: "Готово! Далі — «Region-файли світу»",
      text: "До кінця блоку 28 хв. Почни з <span class='w8-mono'>region.rs</span>: заголовок файлу.",
      actions: ["Почати", "Завтра", "Пізніше"],
    }),
);
const n3 = shade(
  "N3",
  "Шторка · check-in «Чим зайнятий?» з полем «Працюю над…»",
  "18:52",
  "Понеділок, 21 грудня",
  ntf({
    cap: "після двох «Пізніше» в одному блоці",
    ch: "Check-in",
    when: "18:50",
    title: "Чим зайнятий?",
    text: "Двічі відклав фокус — скажи, і я не заважатиму.",
    actions: ["Працюю над…", "Відпочиваю", "Не турбувати 1 год"],
  }) +
    ntf({
      cap: "«Працюю над…» — поле вводу прямо в шторці",
      ch: "Check-in",
      when: "18:51",
      title: "Чим зайнятий?",
      input: "звіт для клієнта, до 19:30",
    }) +
    ntf({
      cap: "після відповіді",
      ch: "Check-in",
      when: "18:51",
      title: "Зрозумів — не турбую до 19:30",
      text: "Англійську переніс на 20:15. Скасувати — у «План дня».",
      cls: "small",
    }),
);
const n4 = `<div class="cell"><h3><b>N4</b>Заблокований екран · питання агента, і з «Ховати текст»</h3><div class="phone w8-shade w8-lock" data-app="workspace" data-name="N4">${sb("20:41")}<div class="w8-lk"><span>${ic("lock", 18)}</span><b class="num">20:41</b><small>Понеділок, 21 грудня</small></div><div class="w8-nl">${ntf(
  {
    cap: "текст видно",
    ch: "Питання агента",
    when: "20:40",
    title: "Тренування ще триває",
    text: "Чанки Перліна (P1, термін сьогодні) — о 20:45 чи о 21:15? Region-файли тоді на завтра.",
    actions: ["20:45", "21:15", "Завтра"],
  },
)}${ntf({
  cap: "«Ховати текст на заблокованому екрані» увімкнено",
  ch: "Питання агента",
  when: "20:40",
  title: "Агент чекає на ваш вибір",
  text: "Розблокуйте, щоб побачити",
  cls: "small",
})}</div><div class="w8-lkb"><span>${ic("torch", 22)}</span><span>${ic("timer", 22)}</span></div><div class="home-ind"></div></div></div>`;

// ── D5 ПК ──
const railMatch = /<div class="rail">[\s\S]*?<\/div><div class="main">/.exec(html);
if (!railMatch) throw new Error("rail of D1 not found");
const rail = railMatch[0].slice(0, -'<div class="main">'.length);
const H0 = 17;
const PX = 104; // px per hour
const y = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return Math.round((h + m / 60 - H0) * PX);
};
const dblk = (kind, from, to, title, sub = "", inner = "", extra = "") =>
  `<div class="w8-db ${kind} ${extra}" style="top:${y(from)}px;height:${y(to) - y(from) - 3}px"><div class="dbh"><span class="bi">${ic(KIND_ICON[kind], 16)}</span><b>${title}</b><span class="num">${from}–${to}</span>${sub ? `<em>${sub}</em>` : ""}</div>${inner}</div>`;
const dslot = (time, title, pk, meta = "", cls = "") =>
  `<div class="w8-ds ${cls}"><span class="cb"></span><span class="num tm">${time}</span><span class="tt">${title}</span>${meta ? `<em>${meta}</em>` : ""}${pk ? `<span class="pk ${pk}">${pk.toUpperCase()}</span>` : ""}</div>`;
const hours = Array.from({ length: 7 }, (_, i) => i + H0)
  .map((h) => `<div class="w8-hr" style="top:${(h - H0) * PX}px"><span class="num">${String(h).padStart(2, "0")}:00</span></div>`)
  .join("");
const sig = (lvl, t, s, on) =>
  `<div class="w8-sig ${on ? "on" : ""}"><span class="lv num">${lvl}</span><div class="tx"><div class="t">${t}</div><div class="s">${s}</div></div></div>`;
const d5 = `<div class="cell"><h3><b>D5</b>План дня · ПК: таймлайн за шаблоном | не вміщається, сигнали, сповіщення дня · розмова «План дня» з питанням</h3><div class="desk t3" data-app="workspace" data-name="D5">${rail}<div class="main"><div class="top"><h1>План дня<small>21 груд</small></h1><div class="r"><div class="seg w8-dseg"><div>Список</div><div class="on">План дня</div></div><span class="btn">${ic("sliders", 18)}Шаблон дня</span><span class="btn pri">${ic("plus", 18, 2)}Задача</span></div></div>
<div class="dscroll w8-dgrid"><div><div class="w8-dpast"><b class="num">07:00–17:30</b><span>Ранок · дорога · робота</span><em>2 задачі з часом — виконано</em><span class="chev">${ic("chev", 16)}</span></div><div class="w8-dtl">${hours}
${dblk("commute", "17:30", "18:00", "Дорога", "", "", "dim")}
${dblk("focus", "18:00", "19:00", "Фокус · Англійська B2", "підказки", dslot("18:00", "Повторення слів — 24 картки", "", "~25 хв") + dslot("18:30", "Урок: Present Perfect", "p3", "~25 хв"))}
${dblk("gym", "19:00", "20:15", "Спортзал · Ноги", "з Sport · 6 вправ")}
${dblk("meal", "20:15", "20:45", "Вечеря", "", "", "dim")}
${dblk("focus", "20:45", "22:15", "Фокус · Minecraft Rust", "підказки", dslot("20:45", "Генерація чанків шумом Перліна", "p1", "60 хв · термін сьогодні", "sel") + dslot("21:50", "Region-файли світу · 1/2", "p2", "25 з 50 хв"))}
${dblk("free", "22:15", "23:00", "Вільний час")}
<div class="w8-dnow" style="top:${y("17:42")}px"><span class="num">17:42</span></div>
</div></div>
<div class="w8-dside">
<div class="w8-card"><div class="ch">Підсумок</div><div class="w8-kpi"><div><b class="num">5</b><small>задач</small></div><div><b class="num">2:30</b><small>фокус, год</small></div><div><b class="num">0:15</b><small>вільно</small></div></div></div>
<div class="w8-ovf d"><div class="oh">Не вміщається <em>2</em></div><div class="or"><span class="tx">Формат атласу текстур</span><span class="w num">~1 год · P4</span></div><div class="or"><span class="tx">Бенчмарк рендеру чанків</span><span class="w num">~45 хв · P3</span></div><div class="oa"><span class="btn sm">На завтра обидві</span><span class="btn sm ghost">Вибрати…</span></div></div>
<div class="w8-card"><div class="ch">Зараз · стан <b>зайнятий</b></div>
${sig("T1", "Таймер", "не йде", false)}
${sig("T2", "Тренування в Sport", "о 19:00, ще не почато", false)}
${sig("T3", "Check-in", "«в дорозі» до 18:00 · з телефона", true)}
${sig("T6", "Шаблон", "Дорога 17:30–18:00", true)}</div>
<div class="w8-card"><div class="ch">Сповіщення сьогодні <em>1 / 4</em></div>
<div class="w8-ev done"><span class="num">07:10</span>Ранковий план<em>прийнято 07:12</em></div>
<div class="w8-ev"><span class="num">18:02</span>Підказка · англійська<em>заплановано</em></div>
<div class="w8-ev"><span class="num">18:20</span>Якщо не почато<em>умовно</em></div>
<div class="w8-ev"><span class="num">20:47</span>Підказка · Minecraft Rust<em>заплановано</em></div>
<div class="w8-ev mut"><span class="num">23:00</span>Тихі години<em>до 07:00</em></div></div>
</div></div></div>
<div class="agent-col"><div class="ahd"><span class="ag lg">${ic("agent", 22, 1.7)}</span><div class="ttl"><h2>План дня</h2><div class="st2"><span class="on-dot"></span>Gemini Flash · онлайн</div></div>${ic("more", 22)}</div><div class="msgs">
<div class="dsep">Понеділок, 21 грудня</div>
<div class="am"><span class="ag">${ic("agent", 17, 1.7)}</span><div class="tx"><p>Доброго ранку! 5 задач, 2 год 30 хв фокусу. Атлас і бенчмарк ти переніс на завтра зі шторки.</p></div></div>
<div class="um">а якщо тренування затягнеться?</div>
<div class="tools"><div class="tool">${ic("gym", 15)}<span>Перевірив Sport · Ноги, ~70 хв</span><span class="ok">${ic("check", 14, 2)}</span></div></div>
<div class="w8-ask"><div class="ph">${ic("q", 14, 1.8)}Питання · до 20:45</div><div class="q">Якщо о 20:15 тренування ще йде — що робимо з чанками?</div>
${askOpt("Зсунути на 21:15", "Region-файли → завтра", true)}
${askOpt("Лишити 20:45", "Нагадаю після тренування")}
${askOpt("Перенести на завтра", "Термін сьогодні — буде прострочено")}
<div class="w8-aa"><span class="btn pri">Обрати</span><span class="w8-hint">вибір = підтвердження зміни</span></div></div>
</div>
<div class="ctx"><span class="chip">${ic("today", 14)}План дня</span><span class="chip a-sport" style="--ap:var(--c-accent-orange)"><i></i>Sport</span></div>
<div class="inp"><span class="ph">Змінити план…</span><span class="ib2">${ic("mic", 22)}</span><span class="ib2 send">${ic("send", 20)}</span></div></div></div></div>`;

const section = `<!-- W8:start -->
<div class="gal-title">W8 · проактивний агент · телефон 390×844</div><div class="grid">
${[s25, s26, s27, s28, s29, s30, s31, s31b, s32].join("\n")}
</div>
<div class="gal-title">W8 · шторка й заблокований екран Android</div><div class="grid">
${[n1, n2, n3, n4].join("\n")}
</div>
<div class="gal-title">W8 · ПК 1440×900</div><div class="desk-list">
${d5}
</div>
<!-- W8:end -->`;

html = html.replace(/\n?<!-- W8:start -->[\s\S]*<!-- W8:end -->/, "");
html = html.replace("</body>", `\n${section}</body>`);
writeFileSync(indexPath, html);
console.log("w8: injected 14 frames");
