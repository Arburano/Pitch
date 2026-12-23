// Макет Study v2. Збірка: node design/study/v2/build.mjs → index.html (один файл, працює без мережі).
import { readFileSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url);
const b64 = (f) => readFileSync(new URL(`fonts/${f}`, here)).toString("base64");
const codes = JSON.parse(readFileSync(new URL("fonts/codes.json", here), "utf8"));
const face = (n, f, w, r) =>
  `@font-face{font-family:${n};font-weight:${w};src:url(data:font/woff2;base64,${b64(f)}) format("woff2")${r ? `;unicode-range:${r}` : ""}}`;
const CY = "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116";
const fonts = [
  face("On", "onest-latin-wght-normal.woff2", "100 900"),
  face("On", "onest-cyrillic-wght-normal.woff2", "100 900", CY),
  face("Li", "literata-latin-wght-normal.woff2", "200 900"),
  face("Li", "literata-cyrillic-wght-normal.woff2", "200 900", CY),
  face("Ic", "icons.woff2", "100 700"),
].join("");

const i = (n, f = "") => {
  if (!codes[n]) throw new Error(`icon ${n}`);
  return `<i class="i ${f}" aria-hidden="true">&#${codes[n]};</i>`;
};
const ib = (n, l, c = "") => `<button class="ib ${c}" aria-label="${l}">${i(n)}</button>`;
const mk = (c, t) => `<mark class="${c}">${t}</mark>`;
const TABS = [["today", "Сьогодні"], ["menu_book", "Бібліотека"], ["style", "Повторення"], ["neurology", "Тренування"], ["insights", "Прогрес"]];
const nav = (on) => `<nav class="nav">${TABS.map(([ic, t], k) => `<button class="${k === on ? "on" : ""}">${i(ic, k === on ? "f" : "")}<span>${t}</span></button>`).join("")}</nav>`;
const side = (on) => `<nav class="side"><div class="t">Study</div>${TABS.map(([ic, t], k) => `<button class="${k === on ? "on" : ""}">${i(ic, k === on ? "f" : "")}${t}</button>`).join("")}<span style="flex:1"></span><button>${i("settings")}Налаштування</button></nav>`;
const hd = (t, a = "") => `<header class="hd"><h2>${t}</h2>${a}</header>`;
const sub = (t, a = "", d = "") => `<header class="hd sub" style="padding-left:8px">${ib("arrow_back", "Назад")}<div class="sp"><h2>${t}</h2>${d ? `<div class="sm mu">${d}</div>` : ""}</div>${a}</header>`;
const fig = (cap, body, cls = "ph", id = "") => `<figure ${id ? `id="${id}"` : ""}><figcaption>${cap}</figcaption><div class="${cls}">${body}</div></figure>`;
const track = (v) => `<div class="track"><i style="width:${v}%"></i></div>`;

// ── текст розділу (написаний для макета) ──
const P1 = `Перечитувати приємно: рядки знайомі, і здається, що ми їх знаємо. Але ${mk("term", "впізнавання")} і ${mk("term", "відтворення")} працюють по-різному.`;
const P2 = `${mk("idea", "Пам'ять міцнішає тоді, коли доводиться згадувати, а не тоді, коли відповідь уже перед очима.")}<span class="pin">${i("edit_note")}</span> Зусилля тут не перешкода, а сама робота.`;
const P3 = `Тому після розділу варто закрити книгу й переказати його своїми словами. Те, чого не вдалося згадати, і є справжнім списком на повторення.`;
const P4 = `Другий прийом стосується часу. ${mk("fact", "Ті самі пів години, розбиті на кілька днів, дають більше, ніж пів години поспіль.")}`;

const todayRows = `
<button class="todo"><span class="ring" style="--v:40">${i("menu_book")}</span><span class="sp"><h3>Читання</h3><span class="sm mu num">8 з 20 хвилин</span></span>${i("chevron_right", "dim")}</button>
<button class="todo"><span class="ring" style="--v:0">${i("style")}</span><span class="sp"><h3>Повторення</h3><span class="sm mu num">14 карток, приблизно 6 хвилин</span></span>${i("chevron_right", "dim")}</button>
<button class="todo"><span class="ring" style="--v:25">${i("neurology")}</span><span class="sp"><h3>Тренування</h3><span class="sm mu num">1 з 4 вправ, ще 6 хвилин</span></span>${i("chevron_right", "dim")}</button>`;
const week = `<div class="wk">${[["Пн", 80], ["Вт", 100], ["Ср", 45], ["Чт", 0], ["Пт", 0], ["Сб", 0], ["Нд", 0]].map(([d, v]) => `<div><b style="--v:${v}"></b>${d}</div>`).join("")}</div>`;

const home = `${hd("Сьогодні", ib("search", "Пошук") + ib("settings", "Налаштування"))}
<div class="scr"><div class="hero"><div class="rd">${mk("idea", "Пам'ять міцнішає тоді, коли доводиться згадувати, а не тоді, коли відповідь уже перед очима.")} <span class="next">Зусилля тут не перешкода, а сама робота. Тому після розділу варто закрити книгу й переказати його своїми словами.</span></div><div class="fade"></div></div>
<div class="row" style="padding:14px 0 18px"><div class="sp"><h3>Пам'ять і навчання</h3><span class="sm mu num">Розділ 4, ще 11 хвилин</span></div><button class="btn p">${i("play_arrow", "f")}Читати далі</button></div>
<div style="padding:6px 0 8px">${todayRows}</div>
<div class="note row" style="margin:4px 0 18px">${i("event", "mu")}<span class="sp sm">Перевірка здібностей через 3 дні. Займе 12 хвилин.</span></div>
${week}</div>${nav(0)}`;

const cov = (t, a, bg, fg = "#fff") => `<div class="cov" style="background:${bg};color:${fg}">${t}<small>${a}</small></div>`;
const book = (t, a, bg, l, v, fg) => `<button>${cov(t, a, bg, fg)}<div class="lbl num"><span>${l}</span><span class="dim">${v ? `${v}%` : "Нова"}</span></div>${track(v)}</button>`;
const BOOKS = [
  ["Пам'ять і навчання", "Психологія", "#4a2f8f", "EPUB", 41],
  ["The Time Machine", "H. G. Wells", "#c9a24a", "EPUB", 18, "#1d1503"],
  ["Закон Ома: конспект", "Електроніка", "#155e63", "DOCX", 72],
  ["ATmega328P Datasheet", "Електроніка", "#d9d5e3", "PDF", 6, "#1a1624"],
  ["Тіні забутих предків", "М. Коцюбинський", "#7c2f3c", "FB2", 0],
  ["How batteries work", "Електроніка, англійською", "#26343d", "Відео", 35],
];
const chips = (xs) => `<div class="chips">${xs.map((x, k) => `<button class="chip ${k ? "" : "on"}">${x}</button>`).join("")}</div>`;
const lib = `${hd("Бібліотека", ib("search", "Пошук") + ib("add", "Додати книгу чи документ", "on"))}
<div class="scr">${chips(["Усе", "Книги", "Документи", "Відео", "Курси"])}<div class="grid">${BOOKS.map((b) => book(...b)).join("")}</div></div>${nav(1)}`;

const popup = (st) => `<div class="pop" style="${st}"><div class="c"><button class="idea on"><span class="dot"></span>Думка</button><button class="fact"><span class="dot"></span>Факт</button><button class="term"><span class="dot"></span>Термін</button><button class="ask"><span class="dot"></span>Питання</button></div><div class="a"><button>${i("edit_note")}Нотатка</button><button>${i("style")}Картка</button><button>${i("lightbulb")}Пояснити</button><button>${i("translate")}Переклад</button></div></div>`;
const reader = `${sub("Згадувати, а не перечитувати", ib("text_fields", "Вигляд тексту") + ib("toc", "Зміст"))}
<div class="scr" style="padding:4px 24px 0;position:relative"><div class="rd"><p>${P1}</p><p>${P2}</p><p>Тому після розділу варто <span class="sel">закрити книгу й переказати його своїми словами.</span> Те, чого не вдалося згадати, і є справжнім списком на повторення.</p><p>${P4}</p></div>${popup("left:16px;right:16px;top:402px")}</div>
<div class="foot num"><span>41%</span><div class="sp">${track(41).replace("margin-top", "x")}</div><span>11 хв до кінця розділу</span></div>`;

const heat = (read, hs) => `<div class="heat"><u style="width:${read}%"></u>${hs.map(([c, a, w]) => `<i class="${c}" style="left:${a}%;width:${w}%"></i>`).join("")}</div>`;
const CH = [
  ["1. Чому ми забуваємо", 100, [["idea", 8, 3], ["fact", 22, 5], ["idea", 60, 4], ["term", 74, 2]], "18 хв"],
  ["2. Увага коштує дорого", 100, [["fact", 30, 4], ["ask", 52, 6]], "22 хв"],
  ["3. Крива забування", 100, [["term", 5, 2], ["fact", 12, 7], ["fact", 40, 5], ["idea", 66, 4], ["idea", 81, 6]], "25 хв"],
];
const chapter = ([t, r, h, m]) => `<button class="chp"><div class="row"><h3 class="sp" style="font-weight:500">${t}</h3><span class="sm dim num">${m}</span></div>${heat(r, h)}</button>`;
const toc = `${sub("Пам'ять і навчання", ib("search", "Шукати в книзі") + ib("more_horiz", "Ще"))}
<div class="scr">${chips(["Зміст", "Цитати 23", "Нотатки 9", "Розбір"])}${CH.map(chapter).join("")}
<div class="note" style="margin:8px -4px;padding:14px 18px 18px"><div class="row"><h3 class="sp">4. Згадувати, а не перечитувати</h3><span class="sm mu num">19 хв</span></div>${heat(41, [["term", 6, 2], ["term", 11, 2], ["idea", 20, 7], ["fact", 38, 5]])}
<div class="nt">${i("edit_note")}<span>Спробувати на розділі про транзистори: спершу переказ, потім перевірка за схемою.</span></div>
<div class="row" style="margin-top:14px;gap:8px"><button class="btn p sp">Читати далі</button><button class="btn sp" style="background:var(--s3)">Переказати</button></div></div>
${chapter(["5. Інтервали", 0, [], "21 хв"])}${chapter(["6. Перемішування тем", 0, [], "17 хв"])}</div>${nav(1)}`;

const q = (c, t, n, w) => `<div style="padding:15px 0"><div class="rd" style="font-size:17.5px;line-height:1.5">${mk(c, t)}</div>${n ? `<div class="nt">${i("edit_note")}<span>${n}</span></div>` : ""}<div class="sm dim" style="margin-top:8px">${w}</div></div>`;
const quotes = `${sub("Пам'ять і навчання", ib("search", "Шукати в цитатах") + ib("ios_share", "Експорт у Markdown"))}
<div class="scr"><div class="chips" style="padding-bottom:6px">${[["idea", "Думки", 9], ["fact", "Факти", 7], ["term", "Терміни", 5], ["ask", "Питання", 2]].map(([c, t, n], k) => `<button class="chip ${c} ${k === 0 ? "" : ""}" style="padding:0 12px"><span class="dot"></span>${t}<span class="dim num">${n}</span></button>`).join("")}</div>
${q("idea", "Пам'ять міцнішає тоді, коли доводиться згадувати, а не тоді, коли відповідь уже перед очима.", "Саме тому картки працюють краще за підкреслення.", "Розділ 4. У повтореннях з 21 грудня")}
${q("fact", "Ті самі пів години, розбиті на кілька днів, дають більше, ніж пів години поспіль.", "", "Розділ 4")}
${q("ask", "Чи можна навчитися помічати, що увага вже пішла?", "Тиждень записувати, коли відволікаюсь, і знайти закономірність.", "Розділ 2")}
${q("term", "Крива забування", "Як швидко зникає вивчене без повторення.", "Розділ 3. У повтореннях з 18 грудня")}</div>${nav(1)}`;

const thesis = (t, w) => `<button class="li" style="width:100%"><span class="sp" style="font-size:15.5px;line-height:1.45">${t}<span class="sm" style="display:block;color:var(--act);margin-top:3px">${w}</span></span>${i("chevron_right", "dim")}</button>`;
const analysis = `${sub("Розбір розділу", ib("replay", "Скласти знову"), "4. Згадувати, а не перечитувати")}
<div class="scr"><h3 style="padding-top:6px">Про що розділ</h3>
${thesis("Відчуття «я це знаю» після перечитування оманливе.", "Абзац 1")}${thesis("Спроба згадати закріплює сильніше, ніж повторний перегляд.", "Абзаци 2 і 3")}${thesis("Короткі підходи в різні дні кращі за один довгий.", "Абзац 4")}
<h3 style="padding-top:12px">Де автор непереконливий</h3>
<p style="padding:8px 0 14px;font-size:15.5px" class="mu">Каже, що інтервали корисні завжди, але всі приклади в розділі про заучування слів. Для навичок доказів тут немає.</p>
<h3>Терміни</h3><div class="row" style="flex-wrap:wrap;gap:8px;padding:10px 0 16px"><span class="chip term"><span class="dot"></span>Впізнавання</span><span class="chip term"><span class="dot"></span>Відтворення</span><button class="chip" style="color:var(--act)">${i("add")}Додати в картки</button></div>
<div style="margin-top:auto"><button class="btn p w">Перевірити себе: 5 питань</button><p class="sm dim" style="padding:12px 0 16px">Склав Gemini з тексту цього розділу. Решта книги нікуди не надсилалась.</p></div></div>`;

const recallRow = (ok, t, x) => `<div class="li"><span class="ib" style="width:28px;height:28px;border-radius:9px;background:${ok ? "rgb(var(--m-idea)/.45)" : "var(--s2)"};color:${ok ? "#fff" : "var(--mu)"}">${i(ok ? "check" : "close").replace('class="i', 'style="font-size:18px" class="i')}</span><span class="sp" style="font-size:15.5px">${t}${x ? `<span class="sm" style="display:block;color:var(--act);margin-top:3px">${x}</span>` : ""}</span></div>`;
const recall = `${sub("Переказ розділу", "", "Книга закрита, текст не видно")}
<div class="scr"><div class="note" style="font-size:16px;line-height:1.55">Перечитування дає лише відчуття, що знаєш. Краще закрити книгу й згадати самому. Чого не згадав, те й повторювати.<div class="row" style="padding-top:12px"><span class="sm dim num sp">21 слово, 1 хв 40 с</span>${ib("mic", "Диктувати", "on")}</div></div>
<h3 style="padding:22px 0 4px">Згадано 2 з 4 думок</h3>
${recallRow(1, "Відчуття знання після перечитування оманливе")}${recallRow(1, "Згадування закріплює сильніше")}${recallRow(0, "Чим впізнавання відрізняється від відтворення", "Прочитати абзац 1")}${recallRow(0, "Чому варто розбивати час на кілька днів", "Прочитати абзац 4")}
<div style="margin-top:auto;padding-bottom:22px"><button class="btn p w">Додати пропущене в повторення</button></div></div>`;

const review = `${hd("Повторення", `<span class="mu num">5 з 14</span>${ib("more_horiz", "Ще")}`)}
<div class="scr"><div class="track" style="margin:0 0 34px"><i style="width:35%"></i></div>
<div class="rd" style="font-size:25px;line-height:1.4">Коли пам'ять міцнішає: коли перечитуєш чи коли згадуєш?</div>
<div style="height:1px;background:var(--s3);margin:28px 0"></div>
<div class="rd" style="font-size:20px">${mk("idea", "Коли доводиться згадувати")}, а не коли відповідь уже перед очима.</div>
<div class="nt" style="margin-top:18px">${i("edit_note")}<span>Саме тому картки працюють краще за підкреслення.</span></div>
<button class="row sm" style="color:var(--act);min-height:44px;margin-top:10px">Пам'ять і навчання, розділ 4${i("chevron_right")}</button>
<div style="margin-top:auto;padding-bottom:18px"><div class="rate num"><button>Знову<small>10 хв</small></button><button>Важко<small>2 дні</small></button><button class="g">Добре<small>5 днів</small></button><button>Легко<small>12 днів</small></button></div></div></div>${nav(2)}`;

// ── скорочитання ──
const PTS = [[176, 88], [184, 92], [190, 84], [205, 88], [212, 80], [224, 84], [232, 76], [262, 62], [240, 82], [251, 80], [290, 55]];
const chart = () => {
  const X = (v) => 34 + ((v - 150) / 170) * 300, Y = (v) => 150 - ((v - 40) / 60) * 134;
  return `<svg viewBox="0 0 346 186" width="100%" role="img" aria-label="Швидкість і розуміння в останніх 12 спробах"><rect x="34" y="${Y(100)}" width="306" height="${Y(75) - Y(100)}" rx="6" fill="#1c1630"/><text x="332" y="32" text-anchor="end" fill="#c0a4ff" font-size="12">Розуміння від 75%</text>${[50, 75, 100].map((v) => `<text x="0" y="${Y(v) + 4}" fill="#777089" font-size="11.5">${v}%</text>`).join("")}${[180, 220, 260, 300].map((v) => `<text x="${X(v)}" y="180" text-anchor="middle" fill="#777089" font-size="11.5">${v}</text>`).join("")}${PTS.map(([a, c]) => `<circle cx="${X(a)}" cy="${Y(c)}" r="4.5" fill="${c >= 75 ? "#7a5bc4" : "#4a4458"}"/>`).join("")}<circle cx="${X(256)}" cy="${Y(83)}" r="7.5" fill="#fff" stroke="#9b6bff" stroke-width="4"/></svg>`;
};
const ex = (ic, t, d) => `<button class="ex">${i(ic)}<span class="sp"><h3>${t}</h3><span class="sm mu">${d}</span></span>${i("chevron_right", "dim").replace('class="i', 'style="width:auto;height:auto;background:none" class="i')}</button>`;
const speed = `${sub("Скорочитання", ib("text_fields", "Вигляд тексту"))}
<div class="scr"><div class="row num" style="align-items:flex-end;gap:14px;padding:4px 0 6px"><span class="big">256</span><span style="padding-bottom:5px">слів за хвилину<br><span class="mu">розуміння 83%</span></span></div>
<p class="sm mu" style="padding:6px 0 12px">Рахується лише швидкість, за якої ти зрозумів щонайменше три чверті тексту. На старті було 182.</p>
${chart()}<div class="sm dim" style="text-align:center;margin-top:-2px">слів за хвилину</div>
<div style="padding-top:12px">${ex("speed", "Ведений рядок", "Маркер веде очі в заданому темпі")}${ex("visibility", "Групи слів", "Охоплювати 2–4 слова одним поглядом")}${ex("target", "Пошук по тексту", "Знайти відповідь, не читаючи все")}${ex("bolt", "Слово за словом", "Для коротких текстів: назад не повернутись")}</div></div>
<div style="padding:8px 18px 20px"><button class="btn p w">Почати на розділі 5</button></div>`;
const PACE = "Уявімо два вечори. Першого ви читаєте розділ двічі поспіль. Другого читаєте один раз, а потім відкладаєте книгу й пишете все, що запам'ятали. Другий вечір важчий і здається менш вдалим, бо видно прогалини. Проте через тиждень у пам'яті лишається більше саме з нього. Прогалини, які ви помітили, підказують, куди повернутися. Без них ми повторюємо те, що й так знаємо.";
const pace = `${sub("Ведений рядок", ib("close", "Завершити"), "Інтервали, розділ 5")}
<div class="scr" style="padding:18px 26px"><div class="rd" id="pace" style="font-size:21px;line-height:1.7">${PACE.split(" ").map((w) => `<span>${w}</span>`).join(" ")}</div>
<div style="margin-top:auto;padding-bottom:12px"><div class="row num"><span class="sp mu">Темп</span><h3><span id="wpm">260</span> слів за хвилину</h3></div><input id="rng" type="range" min="120" max="500" step="10" value="260" aria-label="Темп, слів за хвилину"><button class="btn p w" id="go" style="margin-top:12px">${i("play_arrow", "f")}<span>Почати</span></button><p class="sm dim" style="padding-top:12px;text-align:center">Після тексту буде 4 питання на розуміння</p></div></div>`;

// ── тренування ──
const AB = [["Увага", "Стрілки, Пошук"], ["Робоча пам'ять", "Блоки Корсі, Останні три"], ["Швидкість", "Рахунковий спринт"], ["Логіка", "Матриці, Продовж ряд"], ["Гнучкість", "Зміна правил"]];
const player = `<div class="vid">${ib("arrow_back", "Назад").replace('class="ib ', 'style="position:absolute;left:8px;top:14px;color:#fff" class="ib ')}<svg viewBox="0 0 390 236" width="390" height="236" aria-hidden="true"><g fill="none" stroke="#dfe9ee" stroke-width="5" stroke-linejoin="round"><rect x="128" y="84" width="134" height="72" rx="12"/><path d="M262 104h12v32h-12"/></g><rect x="138" y="94" width="42" height="52" rx="5" fill="#e8b22c"/></svg><div class="track" style="position:absolute;left:18px;right:18px;bottom:12px"><i style="width:35%"></i></div></div>
<div class="scr" style="padding:0"><div class="subt">The voltage <span class="new">drops</span> as the battery <span class="cur">drains</span>.</div><p class="mu" style="text-align:center;padding:0 22px 14px">Напруга падає, коли батарея розряджається.</p>
<div class="row" style="justify-content:center;gap:10px;padding-bottom:18px">${ib("replay", "Повторити репліку", "on")}<button class="btn p" style="width:64px;padding:0" aria-label="Грати">${i("play_arrow", "f")}</button>${ib("mic", "Повторити вголос", "on")}</div>
<div style="background:var(--s1);border-radius:24px 24px 0 0;flex:1;padding:20px 20px;display:flex;flex-direction:column"><div class="row"><span class="rd sp" style="font-size:30px;font-weight:600;line-height:1.2">drain</span>${ib("play_arrow", "Послухати вимову", "on")}</div><span class="mu">дієслово, рівень B2</span>
<p style="padding:14px 0 4px;font-size:17px">розряджатися, витікати</p><p class="mu">Зустрічалось двічі: тут і в «The Time Machine», розділ 3.</p>
<h3 style="padding-top:18px">Картка пам'ятатиме речення</h3><p class="rd" style="font-size:17px;padding-top:6px">The voltage drops as the battery ${mk("term", "drains")}.</p>
<button class="btn p w" style="margin-top:auto">Додати в повторення</button></div></div>`;
const train = `${hd("Тренування", ib("insights", "Мої здібності"))}
<div class="scr"><div class="note" style="padding:18px"><div class="row"><h3 class="sp" style="font-size:20px">На сьогодні</h3><span class="mu num">8 хвилин</span></div>
<div style="padding:10px 0 12px">${[["Зміна правил", "Гнучкість, рівень 4", 1], ["Стрілки", "Увага, рівень 6", 0], ["Останні три", "Робоча пам'ять, рівень 3", 0], ["Ведений рядок", "Скорочитання, 260 слів", 0]].map(([t, d, ok]) => `<div class="row" style="min-height:52px"><span class="ring" style="--v:${ok ? 100 : 0};width:28px;height:28px">${ok ? i("check").replace('class="i', 'style="font-size:16px" class="i') : ""}</span><span class="sp"><b style="font-weight:500">${t}</b><span class="sm mu num" style="display:block">${d}</span></span></div>`).join("").replaceAll('width:28px;height:28px">', 'width:28px;height:28px;--bgc:1">')}</div>
<button class="btn p w">Продовжити</button></div>
<button class="ex" style="margin-top:14px">${i("menu_book")}<span class="sp"><h3>Скорочитання</h3><span class="sm mu num">256 слів за хвилину, розуміння 83%</span></span></button>
<button class="ex">${i("event")}<span class="sp"><h3>Перевірка здібностей</h3><span class="sm mu num">Наступна 26 грудня, 12 хвилин</span></span></button>
<h3 style="padding:18px 0 6px">Усі вправи</h3>
${AB.map(([t, d]) => `<button class="row" style="min-height:50px;width:100%"><span class="sp">${t}<span class="sm dim" style="display:block">${d}</span></span>${i("chevron_right", "dim")}</button>`).join("")}</div>${nav(3)}`;
const flank = `${sub("Стрілки", ib("pause", "Пауза"), "Увага, рівень 6")}
<div class="scr" style="align-items:center;padding-bottom:24px"><div class="track" style="width:100%"><i id="fbar" style="width:0"></i></div><p class="mu" style="padding-top:26px;text-align:center;font-size:17px">Куди дивиться середня стрілка?</p>
<div id="fl" style="margin:auto;font-size:0;display:flex;gap:4px"></div><div id="fmsg" class="mu num" style="min-height:26px;padding-bottom:20px" aria-live="polite"></div>
<div class="row" style="width:100%"><button class="btn sp" data-a="-1" style="height:112px" aria-label="Ліворуч">${i("arrow_back").replace('class="i', 'style="font-size:38px" class="i')}</button><button class="btn sp" data-a="1" style="height:112px" aria-label="Праворуч">${i("arrow_forward").replace('class="i', 'style="font-size:38px" class="i')}</button></div></div>`;
const benchIntro = `${sub("Перевірка здібностей", "", "Третя, попередня була 28 листопада")}
<div class="scr"><p style="font-size:17px;line-height:1.5;padding:6px 0 18px">Шість коротких тестів покажуть, чи змінилось щось, крім навички проходити самі вправи.</p>
${[["Реакція", "1 хв"], ["Назвати колір слова", "2 хв"], ["Числа у зворотному порядку", "2 хв"], ["Фігурні аналогії", "3 хв"], ["Чергування букв і чисел", "2 хв"], ["Читання незнайомого тексту", "2 хв"]].map(([t, m]) => `<div class="row num" style="min-height:46px"><span class="sp">${t}</span><span class="mu">${m}</span></div>`).join("")}
<div class="note" style="margin-top:18px"><h3>Щоб результат був чесним</h3><p class="mu" style="padding-top:6px">Проходь приблизно в той самий час, що й минулого разу (19:40), на тому самому пристрої й не втомленим.</p></div>
<div style="margin-top:auto;padding-bottom:20px"><button class="btn p w">Почати, 12 хвилин</button><button class="btn w" style="background:none;justify-content:center;color:var(--mu)">Нагадати завтра</button></div></div>`;
const lane = (t, v, a, b, n, up) => `<div class="ab"><div class="row"><h3 class="sp">${t}</h3><span class="sm ${up ? "" : "mu"}" ${up ? 'style="color:var(--act);font-weight:600"' : ""}>${v}</span></div><div class="lane"><span class="z" style="left:${a}%;width:${b - a}%"></span><span class="now ${up ? "up" : ""}" style="left:${n}%"></span></div></div>`;
const benchRes = `${sub("Результат перевірки", ib("ios_share", "Поділитись"), "26 грудня")}
<div class="scr"><p style="font:600 25px/1.3 var(--ui);letter-spacing:-.01em;padding:8px 0 6px">Увага стала кращою. Решта в межах звичайних коливань.</p>
<div style="padding:10px 0 6px">${lane("Увага", "Краще", 30, 50, 63, 1)}${lane("Робоча пам'ять", "Без змін", 42, 62, 55)}${lane("Швидкість", "Без змін", 38, 58, 56)}${lane("Логіка", "Без змін", 50, 72, 58)}${lane("Гнучкість", "Без змін", 26, 50, 31)}${lane("Читання з розумінням", "Без змін", 34, 60, 57)}</div>
<div class="row sm mu" style="gap:18px;padding:4px 0 18px"><span class="row" style="gap:7px"><span style="width:26px;height:12px;border-radius:4px;background:var(--s3)"></span>твої звичайні коливання</span><span class="row" style="gap:7px"><span style="width:12px;height:12px;border-radius:4px;background:var(--tx)"></span>сьогодні</span></div>
<div class="note"><h3>Що змінити в тренуваннях</h3><p class="mu" style="padding-top:6px">Гнучкість найближче до нижньої межі. «Зміна правил» буде тричі на тиждень замість одного разу.</p></div>
<div style="margin-top:auto;padding-bottom:20px"><p class="sm dim" style="padding-bottom:14px">Порівняння лише з твоїми попередніми перевірками. Це не медичний тест і не IQ.</p><button class="btn p w">Прийняти новий план</button></div></div>`;

const DAY = [["Чт", 26, 9, 8], ["Пт", 12, 6, 0], ["Сб", 41, 0, 8], ["Нд", 18, 7, 8], ["Пн", 22, 8, 9], ["Вт", 34, 6, 8], ["Ср", 8, 0, 3]];
const progress = `${hd("Прогрес", `<button class="chip on" style="height:44px">Тиждень</button>`)}
<div class="scr"><div class="row num" style="align-items:flex-end;gap:14px"><span class="big">4<span style="font-size:26px;letter-spacing:0"> год </span>1<span style="font-size:26px;letter-spacing:0"> хв</span></span></div><p class="mu" style="padding:8px 0 18px">За останні 7 днів, на 38 хвилин більше, ніж за попередні</p>
<div class="bars">${DAY.map(([d, a, c, e]) => `<div><b style="height:${e * 1.7}px;background:#e8e2f5"></b><b style="height:${c * 1.7}px;background:#6a5a92"></b><b style="height:${a * 1.7}px;background:var(--ac)"></b>${d}</div>`).join("")}</div>
<div class="row sm mu" style="gap:16px;padding:14px 0 20px">${[["var(--ac)", "Читання"], ["#6a5a92", "Повторення"], ["#e8e2f5", "Тренування"]].map(([c, t]) => `<span class="row" style="gap:7px"><span class="dot" style="background:${c}"></span>${t}</span>`).join("")}</div>
<h3>Що тримається в пам'яті</h3>
${[["Психологія", 91, 38], ["Англійська", 84, 126], ["Електроніка", 67, 22]].map(([t, v, n]) => `<div style="padding:11px 0"><div class="row num"><span class="sp">${t}<span class="dim"> ${n} карток</span></span><span>${v}%</span></div>${track(v)}</div>`).join("")}
<div class="note" style="margin-top:12px"><h3>Слабке місце: електроніка</h3><p class="mu" style="padding:6px 0 0">Картки про транзистори забуваються вдвічі частіше. Розділ прочитано один раз, переказу не було.</p><button class="row" style="color:var(--act);min-height:44px;font-weight:500">Переказати розділ</button></div></div>${nav(4)}`;

const land = `<div style="flex:1;display:flex;min-height:0"><div class="rd" style="flex:1;padding:20px 22px 0 30px;font-size:17px;overflow:hidden"><p>${P1}</p><p>${P2}</p></div><div class="rd" style="flex:1;padding:20px 30px 0 22px;font-size:17px;overflow:hidden"><p>${P3}</p><p>${P4}</p></div></div><div class="foot num" style="height:46px"><span>41%</span><div class="sp">${track(41)}</div><span>11 хв до кінця розділу</span>${i("text_fields")}${i("toc")}</div>`;

const margin = (y, c, t, n) => `<div style="position:absolute;top:${y}px;left:0;right:0;font-size:15px;line-height:1.45"><div class="row sm mu ${c}" style="gap:8px;padding-bottom:4px"><span class="dot"></span>${t}</div>${n}</div>`;
const desk = `${side(1)}
<div style="width:292px;padding:26px 20px;flex:none;border-right:1px solid var(--s2)"><h3 style="font-size:19px;padding-bottom:4px">Пам'ять і навчання</h3><div class="sm mu num" style="padding-bottom:14px">23 цитати, 9 нотаток</div>${CH.map(chapter).join("")}<div class="note" style="margin:6px -10px;padding:4px 10px 10px">${chapter(["4. Згадувати, а не перечитувати", 41, [["term", 6, 2], ["term", 11, 2], ["idea", 20, 7], ["fact", 38, 5]], "19 хв"])}</div>${chapter(["5. Інтервали", 0, [], "21 хв"])}${chapter(["6. Перемішування тем", 0, [], "17 хв"])}</div>
<div style="flex:1;display:flex;flex-direction:column;min-width:0"><header class="hd" style="padding:18px 26px"><span class="sp mu">Розділ 4</span>${ib("search", "Пошук")}${ib("text_fields", "Вигляд тексту")}${ib("auto_awesome", "Розбір розділу")}<button class="btn" style="min-height:44px">Переказати</button></header>
<div style="flex:1;display:flex;gap:36px;padding:14px 26px 0 54px;min-height:0;position:relative"><div style="flex:1;max-width:560px"><h2 style="font:600 34px/1.2 var(--rd);padding-bottom:22px">Згадувати, а не перечитувати</h2><div class="rd" style="font-size:19.5px;line-height:1.68"><p>${P1}</p><p>${P2}</p><p>${P3}</p><p>${P4}</p></div></div>
<div style="width:236px;position:relative;flex:none">${margin(64, "term", "Термін", "Впізнати легше, ніж відтворити.")}${margin(182, "idea", "Думка", "Саме тому картки працюють краще за підкреслення.")}${margin(412, "fact", "Факт", `<button style="color:var(--act);min-height:36px">Додати нотатку</button>`)}</div></div>
<div class="foot num" style="padding:0 26px 10px 54px"><span>41%</span><div class="sp">${track(41)}</div><span>11 хвилин до кінця розділу</span></div></div>`;
const deskHome = `${side(0)}<div style="flex:1;display:flex;gap:64px;padding:60px 64px 0;min-width:0"><div style="flex:1.45;min-width:0"><div class="hero"><div class="rd" style="font-size:33px;line-height:1.48">${mk("idea", "Пам'ять міцнішає тоді, коли доводиться згадувати, а не тоді, коли відповідь уже перед очима.")} <span class="next">Зусилля тут не перешкода, а сама робота. Тому після розділу варто закрити книгу й переказати його своїми словами. Те, чого не вдалося згадати, і є справжнім списком на повторення.</span></div><div class="fade" style="height:150px"></div></div>
<div class="row" style="padding:22px 0 44px"><div class="sp"><h3 style="font-size:19px">Пам'ять і навчання</h3><span class="mu num">Розділ 4, ще 11 хвилин</span></div><button class="btn p">${i("play_arrow", "f")}Читати далі</button></div>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:18px">${BOOKS.slice(1, 5).map((b) => book(...b)).join("")}</div></div>
<div style="flex:1;max-width:350px"><h3 style="font-size:20px;padding-bottom:10px">План на сьогодні</h3>${todayRows}<div style="padding:26px 0">${week}</div><div class="note row">${i("event", "mu")}<span class="sp sm">Перевірка здібностей через 3 дні. Займе 12 хвилин.</span></div>
<h3 style="font-size:20px;padding:32px 0 4px">Останні цитати</h3>${q("fact", "Ті самі пів години, розбиті на кілька днів, дають більше.", "", "Пам'ять і навчання")}</div></div>`;

const js = `
const w=[...document.querySelectorAll('#pace span')],rng=document.getElementById('rng'),wpm=document.getElementById('wpm'),go=document.getElementById('go');let k=0,t=0;
const paint=()=>w.forEach((e,j)=>{const on=t&&j>=k&&j<k+3;e.style.background=on?'rgb(155 107 255/.6)':'';e.style.borderRadius='.4em';e.style.boxShadow=on?'0 0 0 .14em rgb(155 107 255/.6)':'';e.style.color=t&&j>=k+3?'#8d86a0':''});
const stop=(done)=>{clearTimeout(t);t=0;go.lastChild.textContent=done?'Ще раз':'Продовжити';paint()};
const step=()=>{paint();t=setTimeout(()=>{k+=3;if(k>=w.length){k=0;stop(1)}else step()},180000/rng.value)};
go.onclick=()=>{if(t)return stop();go.lastChild.textContent='Пауза';t=1;step()};rng.oninput=()=>wpm.textContent=rng.value;
const fl=document.getElementById('fl'),msg=document.getElementById('fmsg'),bar=document.getElementById('fbar');let mid=1,at=0,n=0,ok=0,sum=0;
const arr=(d,m)=>'<svg width="58" height="58" viewBox="0 0 24 24" style="transform:scaleX('+d+')"><path d="M8 4l8 8-8 8" fill="none" stroke="#f4f1fb" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const next=()=>{mid=Math.random()<.5?-1:1;const o=Math.random()<.5?mid:-mid;fl.innerHTML=[o,o,mid,o,o].map(arr).join('');at=performance.now()};
document.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>{const ms=Math.round(performance.now()-at);n++;if(+b.dataset.a===mid){ok++;sum+=ms;msg.textContent=ms+' мс'}else msg.textContent='Ні, дивись лише на середню';bar.style.width=(n%20)*5+'%';if(n%20===0)msg.textContent='Правильно '+ok+' з '+n+', у середньому '+Math.round(sum/Math.max(1,ok))+' мс';next()});next();`;

const html = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Study: новий дизайн</title><style>${fonts}${readFileSync(new URL("study.css", here), "utf8")}</style></head><body><main class="board"><h1>Study: новий дизайн</h1><p>Дані демонстраційні. Живі екрани, які можна натискати: «Ведений рядок» і «Стрілки».</p>
${[["Сьогодні", home, "home"], ["Бібліотека", lib, "lib"], ["Читання й виділення", reader, "reader"], ["Зміст із нотаткою до розділу", toc, "toc"], ["Цитати з нотатками", quotes, "quotes"], ["Розбір розділу", analysis, "analysis"], ["Переказ із пам'яті", recall, "recall"], ["Повторення", review, "review"], ["Відео: слово стає карткою", player, "player"], ["Скорочитання", speed, "speed"], ["Ведений рядок", pace, "pacer"], ["Тренування", train, "train"], ["Вправа «Стрілки»", flank, "flank"], ["Перед перевіркою", benchIntro, "bench"], ["Результат перевірки", benchRes, "result"], ["Прогрес", progress, "progress"]].map(([c, b, id]) => fig(c, b, "ph", id)).join("")}
${fig("Читання, телефон горизонтально", land, "ph land", "land")}${fig("Читання на ПК: нотатки на полях", desk, "pc", "desk")}${fig("Сьогодні на ПК", deskHome, "pc", "desk-home")}</main><script>${js}</script></body></html>`;
writeFileSync(new URL("index.html", here), html.replace(/(?<=[а-яіїєґ])'(?=[яюєї])/gi, "’"));
console.log(`${Math.round(html.length / 1024)} КБ`);
