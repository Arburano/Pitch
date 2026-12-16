// Generates design/sport/index.html (static mockups). Run: node design/sport/build.mjs
// No dependencies; raw colours live only in sport.css / tokens.css.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// ── icons (drawn for this mockup) ──
const P = {
  dumbbell: "M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11",
  plan: "M9 3.5h6v3H9zM7 5H5.5A1.5 1.5 0 0 0 4 6.5v13A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 18.5 5H17M8 11.5h8M8 15.5h5",
  chart: "M5 20v-8M12 20V5M19 20v-5",
  book: "M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14.5H7.5A2.5 2.5 0 0 0 5 20zM5 20a1 1 0 0 0 1 1h13M9 7.5h6",
  gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  play: "M8 5.5v13l10.5-6.5z",
  timer: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M10 2.5h4",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 5.5H5v1.5a3 3 0 0 0 3 3M16 5.5h3V7a3 3 0 0 1-3 3M12 13v4M8.5 20.5h7M10 17h4",
  chev: "M9.5 6l6 6-6 6",
  back: "M15 5.5L8.5 12l6.5 6.5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  flame: "M12 3c.8 3.4 5 5.4 5 10a5 5 0 0 1-10 0c0-2.4 1.4-3.9 2.4-4.9.3 1.5 1 2.4 2 2.9.6-2.8-.4-5.2.6-8z",
  copy: "M9 9h10v11H9zM5.5 15V4H15",
  download: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
  paste: "M9 3.5h6v3H9zM7 5H5.5A1.5 1.5 0 0 0 4 6.5v13A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 18.5 5H17M12 10v7M9 14l3 3 3-3",
  warn: "M12 4l9 16H3zM12 10v4.5M12 17.5v.01",
  scale: "M5 4h14l-1.2 16H6.2zM9 9.5a3 3 0 0 1 6 0M12 9.5l1.6-2",
  camera: "M4 8h3.5l2-3h5l2 3H20v11H4zM12 16.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  ruler: "M3.5 16.5l13-13 4 4-13 13zM7.5 12.5l2 2M10.5 9.5l2 2M13.5 6.5l2 2",
  spark: "M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6z",
  up: "M4 17l6-6 4 4 6-7M15 8h5v5",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  swap: "M7 7.5h12l-3.5-3.5M17 16.5H5l3.5 3.5",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  cal: "M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4",
  skip: "M6 6l8 6-8 6zM18 6v12",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  off: "M3 3l18 18M8.5 6.2A6 6 0 0 1 17.6 10 4 4 0 0 1 19.8 17M16 18H7a4.5 4.5 0 0 1-1.6-8.7",
  filter: "M4 6h16M7 12h10M10 18h4",
  x: "M6 6l12 12M18 6L6 18",
  layers: "M12 4l9 5-9 5-9-5zM3 14l9 5 9-5",
  bolt: "M13 3L5 14h6l-1 7 8-11h-6z",
  note: "M6 3.5h8.5L19 8v12.5H6zM14 3.5V8h5M9 13h7M9 16.5h5",
  body: "M12 6.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 9l6 1.5L18 9M12 10.5V15M9 21l3-6 3 6",
  sync: "M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4",
  file: "M6 3.5h8.5L19 8v12.5H6zM14 3.5V8h5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  photo: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5h.01",
};
const FILLED = new Set(["play"]);
const ic = (n, s = 22, w = 1.6) =>
  FILLED.has(n)
    ? `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><path d="${P[n]}"/></svg>`
    : `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${n === "more" || n === "grip" ? 3 : w}" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n]}"/></svg>`;

// ── phone chrome ──
const sb = `<div class="sb"><span>9:41</span><span class="ic"><svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="7" rx="1"/><rect x="10" y="2.5" width="3" height="9.5" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg><svg width="26" height="12" viewBox="0 0 26 12"><rect x="0.5" y="0.5" width="22" height="11" rx="3.5" fill="none" stroke="currentColor" opacity=".5"/><rect x="2" y="2" width="16" height="8" rx="2" fill="currentColor"/><rect x="23.5" y="4" width="1.5" height="4" rx=".75" fill="currentColor" opacity=".5"/></svg></span></div>`;
const TABS = [
  ["Тренування", "dumbbell"],
  ["План", "plan"],
  ["Аналітика", "chart"],
  ["Вправи", "book"],
];
const tb = (on) =>
  `<div class="tb">${TABS.map(([l, i], k) => `<div class="${k === on ? "on" : ""}"><span class="pill">${ic(i, 22)}</span>${l}</div>`).join("")}</div>`;
const hd = (title, { sub = "", back = false, acts = [], sm = false } = {}) =>
  `<div class="hd">${back ? `<span class="ib back">${ic("back", 24)}</span>` : ""}<div class="ttl"><h1 class="${sm ? "sm" : ""}">${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ""}</div>${acts.map((a) => `<span class="ib">${ic(a, 22)}</span>`).join("")}</div>`;

const phones = [];
const phone = (n, cap, inner, { tab = -1, cls = "", fade = true } = {}) => {
  phones.push(
    `<div class="cell"><h3><b>${n}</b>${cap}</h3><div class="phone ${cls}" data-app="sport" data-name="${n}">${sb}${inner.replace("%BD%", `<div class="bd${fade ? "" : " nofade"}">`)}</div>${tab >= 0 ? tb(tab) : ""}<div class="home-ind"></div></div></div>`,
  );
};

// ── charts ──
let gid = 0;
const lineChart = ({ w = 318, h = 130, data, min, max, labels = [], prs = [], dashed, fill = true, yTicks = [] }) => {
  const id = `g${gid++}`;
  const pl = 30;
  const pb = 20;
  const iw = w - pl - 6;
  const ih = h - pb - 8;
  const x = (i) => pl + (i * iw) / (data.length - 1);
  const y = (v) => 8 + ih - ((v - min) / (max - min)) * ih;
  const path = (arr) => arr.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const grid = yTicks
    .map((t) => `<line x1="${pl}" x2="${w - 6}" y1="${y(t)}" y2="${y(t)}" stroke="var(--c-outline-variant)" stroke-dasharray="2 4"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end" font-size="10" fill="var(--c-on-surface-muted)">${t}</text>`)
    .join("");
  const lab = labels.map(([i, t]) => `<text x="${x(i)}" y="${h - 4}" text-anchor="${i === data.length - 1 ? "end" : i === 0 ? "start" : "middle"}" font-size="10" fill="var(--c-on-surface-muted)">${t}</text>`).join("");
  const area = fill ? `<path d="${path(data)}L${x(data.length - 1)} ${8 + ih}L${pl} ${8 + ih}Z" fill="url(#${id})"/>` : "";
  const dash = dashed ? `<path d="${path(dashed)}" fill="none" stroke="var(--c-on-surface-muted)" stroke-width="1.5" stroke-dasharray="4 4"/>` : "";
  const dots = prs.map((i) => `<circle cx="${x(i)}" cy="${y(data[i])}" r="4.5" fill="var(--c-accent)" stroke="var(--c-surface)" stroke-width="2"/>`).join("");
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--c-accent)" stop-opacity=".38"/><stop offset="1" stop-color="var(--c-accent)" stop-opacity="0"/></linearGradient></defs>${grid}${area}${dash}<path d="${path(data)}" fill="none" stroke="var(--c-accent)" stroke-width="2" stroke-linejoin="round"/>${dots}${lab}</svg>`;
};
const bars = ({ w = 318, h = 110, data, max, labels = [], hi = [], target }) => {
  const id = `g${gid++}`;
  const n = data.length;
  const gap = 6;
  const bw = (w - gap * (n - 1)) / n;
  const ih = h - 20;
  const t = target ? `<line x1="0" x2="${w}" y1="${ih - (target / max) * ih}" y2="${ih - (target / max) * ih}" stroke="var(--c-on-surface-muted)" stroke-dasharray="3 4"/>` : "";
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--c-accent)"/><stop offset="1" stop-color="var(--c-accent)" stop-opacity=".35"/></linearGradient></defs>${data
    .map((v, i) => {
      const bh = Math.max(3, (v / max) * ih);
      const on = hi.includes(i);
      return `<rect x="${i * (bw + gap)}" y="${ih - bh}" width="${bw}" height="${bh}" rx="4" fill="${on ? `url(#${id})` : "var(--c-surface-highest)"}"/>`;
    })
    .join("")}${t}${labels.map(([i, s]) => `<text x="${i * (bw + gap) + bw / 2}" y="${h - 4}" text-anchor="middle" font-size="10" fill="var(--c-on-surface-muted)">${s}</text>`).join("")}</svg>`;
};
// consistency heatmap: weeks × 7 days, level 0..4
const heat = (weeks, cell = 12, gap = 3, seed = 7) => {
  let s = seed;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const plan = [1, 0, 1, 0, 1, 1, 0]; // Пн Ср Пт Сб
  let out = "";
  for (let wk = 0; wk < weeks; wk++) {
    for (let d = 0; d < 7; d++) {
      let lv = 0;
      const last = wk === weeks - 1;
      if (last && d > 0) lv = -1;
      else if (plan[d] && rnd() > (wk < 4 ? 0.45 : 0.12)) lv = 1 + Math.floor(rnd() * 3.99);
      else if (!plan[d] && rnd() > 0.93) lv = 1;
      if (last && d === 0) lv = 4;
      const fill = lv < 0 ? "none" : `var(--c-heat-${lv})`;
      const st = lv < 0 ? ` stroke="var(--c-outline-variant)"` : "";
      out += `<rect x="${22 + wk * (cell + gap)}" y="${d * (cell + gap)}" width="${cell}" height="${cell}" rx="3" fill="${fill}"${st}/>`;
    }
  }
  const dl = ["Пн", "", "Ср", "", "Пт", "", "Нд"]
    .map((t, d) => (t ? `<text x="0" y="${d * (cell + gap) + cell - 2}" font-size="10" fill="var(--c-on-surface-muted)">${t}</text>` : ""))
    .join("");
  const W = 22 + weeks * (cell + gap);
  return `<svg width="${W}" height="${7 * (cell + gap)}" viewBox="0 0 ${W} ${7 * (cell + gap)}">${dl}${out}</svg>`;
};
const heatLegend = `<div class="hm-leg">менше <i style="background:var(--c-heat-0)"></i><i style="background:var(--c-heat-1)"></i><i style="background:var(--c-heat-2)"></i><i style="background:var(--c-heat-3)"></i><i style="background:var(--c-heat-4)"></i> більше</div>`;

// ── muscle map (drawn from scratch, front/back; mirrored halves) ──
const SIL = `<ellipse cx="70" cy="24" rx="14" ry="17"/><rect x="63" y="38" width="14" height="12" rx="4"/>`;
const SIL_HALF = `<path d="M70 47C56 47 44 49 37 55C33 60 33 70 35 80L41 120C43 134 47 142 50 150L70 153Z"/><path d="M37 55C29 57 25 66 24 76L21 104C21 110 29 112 31 106L38 80Z"/><path d="M21 105C17 118 15 130 15 142C15 148 21 150 23 144L31 109Z"/><ellipse cx="17" cy="154" rx="5" ry="8"/><path d="M50 147C44 170 44 196 47 214C47 232 45 256 47 276L60 276C62 256 64 232 64 214C66 196 68 172 70 153Z"/><ellipse cx="53" cy="282" rx="8" ry="5"/>`;
const FRONT = {
  traps: ["M63 46C58 50 50 52 43 54C51 56 59 55 64 52Z", 1],
  delts: ["M37 55C30 57 27 64 27 73C31 70 36 68 41 66C42 61 41 57 37 55Z", 1],
  chest: ["M68 57C58 55 47 57 43 63C41 71 44 81 52 83C60 84 66 81 68 77Z", 1],
  biceps: ["M30 74C27 80 26 90 27 98C30 100 33 98 34 94C35 86 35 79 33 74Z", 1],
  forearms: ["M22 106C19 116 17 128 17 138C19 141 22 140 23 136C26 126 28 116 29 108Z", 1],
  abs: [
    "M61 88h8v11h-8zM71 88h8v11h-8zM61 101h8v11h-8zM71 101h8v11h-8zM61 114h8v11h-8zM71 114h8v11h-8zM62 127h7v14h-7zM71 127h7v14h-7z",
    0,
  ],
  obliques: ["M58 90C52 92 48 100 48 112C50 124 54 134 58 138Z", 1],
  quads: ["M52 156C46 172 46 192 50 208C54 212 60 212 62 206C64 190 66 172 66 158Z", 1],
  adductors: ["M66 160C64 172 63 184 64 194C66 190 69 178 69 162Z", 1],
  calves: ["M49 224C46 234 47 248 50 258C53 258 55 252 55 244C56 236 55 228 53 222Z", 1],
};
const BACK = {
  traps: ["M70 44L58 50C52 52 46 54 42 56C52 60 62 68 70 94C78 68 88 60 98 56C94 54 88 52 82 50Z", 0],
  delts: ["M37 55C30 57 27 64 27 73C31 70 36 68 41 66C42 61 41 57 37 55Z", 1],
  triceps: ["M29 74C26 82 25 92 27 100C30 101 33 99 34 94C35 86 35 79 33 74Z", 1],
  forearms: ["M22 106C19 116 17 128 17 138C19 141 22 140 23 136C26 126 28 116 29 108Z", 1],
  lats: ["M43 68C41 86 45 104 55 118C59 112 61 102 63 94C58 82 51 74 43 68Z", 1],
  lowback: ["M61 100h7v34h-7zM72 100h7v34h-7z", 0],
  glutes: ["M47 146C46 160 52 170 62 170C68 170 69 162 69 152C66 146 56 142 47 146Z", 1],
  hamstrings: ["M50 176C46 190 48 204 52 214C56 216 60 214 62 210C64 198 66 186 66 176Z", 1],
  calves: ["M48 222C44 232 45 248 50 258C54 258 56 250 56 242C57 234 55 226 53 220Z", 1],
};
let mid = 0;
const muscleMap = (view, lv, w = 150, crop = null) => {
  const id = `rec${mid++}`;
  const set = view === "front" ? FRONT : BACK;
  const fill = (k) => {
    const v = lv[k] ?? 0;
    return v === "r" ? `url(#${id})` : `var(--c-heat-${v})`;
  };
  let half = "";
  let center = "";
  for (const [k, [d, mirror]] of Object.entries(set)) {
    const p = `<path d="${d}" fill="${fill(k)}"/>`;
    if (mirror) half += p;
    else center += p;
  }
  const vb = crop ?? [0, 0, 140, 300];
  const h = (w * vb[3]) / vb[2];
  return `<svg width="${w}" height="${h.toFixed(0)}" viewBox="${vb.join(" ")}"><defs><pattern id="${id}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--c-heat-1)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--c-accent)" stroke-width="2"/></pattern></defs><g fill="var(--c-surface-high)">${SIL}${SIL_HALF}<g transform="translate(140 0) scale(-1 1)">${SIL_HALF}</g></g>${half}<g transform="translate(140 0) scale(-1 1)">${half}</g>${center}</svg>`;
};
const HEAT_NOW = { chest: 4, delts: 3, triceps: 3, biceps: 2, forearms: 1, abs: 1, obliques: 0, quads: "r", adductors: 1, hamstrings: "r", glutes: "r", calves: 0, lats: 3, traps: 2, lowback: 1 };

// ── set rows ──
const setRow = (no, prev, kg, reps, rir, st = "", noCls = "") =>
  `<div class="r ${st}"><span class="no ${noCls}">${no}</span><span class="prev">${prev}</span><span class="f">${kg}</span><span class="f">${reps}</span><span class="f">${rir}</span><span class="ok">${ic("check", 18, 2.4)}</span></div>`;
const setHead = `<div class="h"><span>#</span><span>Минулого</span><span>кг</span><span>Повт</span><span>RIR</span><span></span></div>`;

// ════════════════════ PHONE SCREENS ════════════════════

// 1 Тренування
phone(
  "1",
  "Тренування · сьогодні (hero плану)",
  `${hd("Тренування", { sub: "Понеділок, 15 грудня", acts: ["spark", "gear"] })}%BD%
<div class="hero" style="padding-top:18px"><div class="k">Сьогодні · тиждень 3 з 6</div><div class="big">Верх A</div><div class="meta">6 вправ · ≈ 62 хв · груди, спина, плечі</div>
<div class="ex"><div><span>Жим штанги лежачи</span><span class="num">4 × 6–8 · 80 кг</span></div><div><span>Тяга штанги в нахилі</span><span class="num">4 × 8–10 · 70 кг</span></div><div><span>Жим штанги стоячи</span><span class="num">3 × 6–8 · 47,5 кг</span></div><div><span>Тяга верхнього блока</span><span class="num">3 × 10–12 · 60 кг</span></div><div><span>Суперсет: махи + згинання</span><span class="num">3 × 12–15</span></div></div>
<div class="cta"><span class="btn wht">${ic("play", 18)}Почати тренування</span><span class="btn dk">${ic("swap", 20)}</span></div></div>
<div class="sec" style="margin-top:6px">Цей тиждень<a>План</a></div>
<div class="card"><div class="wk">
<div class="d today"><span class="c">15</span><b>Пн</b></div><div class="d rest"><span class="c">16</span><b>Вт</b></div><div class="d"><span class="c">17</span><b>Ср</b></div><div class="d rest"><span class="c">18</span><b>Чт</b></div><div class="d"><span class="c">19</span><b>Пт</b></div><div class="d"><span class="c">20</span><b>Сб</b></div><div class="d rest"><span class="c">21</span><b>Нд</b></div></div></div>
<div class="li" style="margin-top:6px"><span class="thumb">${ic("dumbbell")}</span><div class="tx"><div class="t">Останнє: Низ B</div><div class="s">Сб, 13 груд · 58 хв · 1 рекорд</div></div><span class="chev">${ic("chev", 18)}</span></div>`,
  { tab: 0, cls: "hero-bg" },
);

// 1б
phone(
  "1б",
  "Тренування · прокручено: тиждень, підсумок, історія",
  `${hd("Тренування", { sub: "Понеділок, 15 грудня", acts: ["spark", "gear"] })}%BD%
<div class="sec">Минулий тиждень<em>8–14 груд</em></div>
<div class="card"><div class="wk">
<div class="d done"><span class="c">8</span><b>Пн</b></div><div class="d rest"><span class="c">9</span><b>Вт</b></div><div class="d done"><span class="c">10</span><b>Ср</b></div><div class="d rest"><span class="c">11</span><b>Чт</b></div><div class="d miss"><span class="c">12</span><b>Пт</b></div><div class="d done"><span class="c">13</span><b>Сб</b></div><div class="d rest"><span class="c">14</span><b>Нд</b></div></div></div>
<div class="tiles t3" style="margin-top:10px"><div class="tile"><div class="l">Тренувань</div><div class="v num">3<small>/4</small></div></div><div class="tile"><div class="l">Обсяг</div><div class="v num">21,4<small>т</small></div></div><div class="tile"><div class="l">Рекорди</div><div class="v num acc-t">2</div></div></div>
<div class="sec">Історія<a>Усі</a></div>
<div class="li"><span class="thumb">${ic("dumbbell")}</span><div class="tx"><div class="t">Низ B</div><div class="s">Сб, 13 груд · 58 хв · 18 підходів</div></div><div class="r"><b class="num">6,8 т</b><span class="acc-t">${"1 рекорд"}</span></div></div>
<div class="li"><span class="thumb">${ic("dumbbell")}</span><div class="tx"><div class="t">Верх B</div><div class="s">Ср, 10 груд · 64 хв · 20 підходів</div></div><div class="r"><b class="num">7,1 т</b><span class="acc-t">1 рекорд</span></div></div>
<div class="li"><span class="thumb">${ic("dumbbell")}</span><div class="tx"><div class="t">Верх A</div><div class="s">Пн, 8 груд · 61 хв · 19 підходів</div></div><div class="r"><b class="num">7,5 т</b></div></div>
<div class="li"><span class="thumb">${ic("x")}</span><div class="tx"><div class="t">Низ A · пропущено</div><div class="s">Пт, 12 груд · перенести або пропустити</div></div><div class="r"><span class="btn sm line">Перенести</span></div></div>`,
  { tab: 0 },
);

// 2 Минуле тренування
phone(
  "2",
  "Минуле тренування · деталі",
  `${hd("Низ B", { sub: "Сб, 13 груд · 17:40–18:38", back: true, acts: ["edit", "more"], sm: true })}%BD%
<div class="tiles t3" style="margin-top:8px"><div class="tile"><div class="l">Час</div><div class="v num">58<small>хв</small></div></div><div class="tile"><div class="l">Обсяг</div><div class="v num">6,8<small>т</small></div></div><div class="tile"><div class="l">RPE</div><div class="v num">8</div></div></div>
<div class="toast"><span class="ic">${ic("trophy", 18, 2)}</span><div><b>Рекорд:</b> присід 100 кг × 6 — e1RM <b class="num">120 кг</b> (+2,5)</div></div>
<div class="sec">Присідання зі штангою<em>4 підходи</em></div>
<div class="sets"><div class="h"><span>#</span><span></span><span>кг</span><span>Повт</span><span>RIR</span><span></span></div>${setRow("Р", "", "60", "5", "—", "dn", "w")}${setRow("1", "", "100", "6", "2", "dn")}${setRow("2", "", "100", "6", "1", "dn")}${setRow("3", "", "100", "5", "1", "dn")}</div>
<div class="sec">Румунська тяга<em>3 підходи</em></div>
<div class="sets">${setRow("1", "", "80", "10", "2", "dn")}${setRow("2", "", "80", "10", "2", "dn")}${setRow("3", "", "80", "9", "1", "dn")}</div>
<div class="sec">Нотатка</div><div class="inp" style="color:var(--c-on-surface-variant)">Коліно ок. Наступного разу — ширша постановка.</div>`,
);

// 3 Сесія · підхід
phone(
  "3",
  "Сесія · поточний підхід (ваги з минулого разу)",
  `${hd("Верх A", { sub: "24:13 · вправа 1 з 6", back: true, acts: ["timer", "more"], sm: true })}<div class="prog"><i class="cur"></i><i></i><i></i><i></i><i></i></div>%BD%
<div class="exh"><div class="n">Жим штанги лежачи</div><div class="p num">4 × 6–8 · RIR 2 · відпочинок 2:30</div></div>
<div class="rule">${ic("up", 18)}<div><b>Подвійна прогресія.</b> Минулого разу 80 × 8, 8, 7, 7. Коли всі 4 підходи по 8 — наступного разу <b>82,5 кг</b>.</div></div>
<div class="sets">${setHead}${setRow("Р", "40 × 10", "40", "10", "—", "dn", "w")}${setRow("Р", "60 × 5", "60", "5", "—", "dn", "w")}${setRow("1", "80 × 8", "80", "8", "2", "dn")}${setRow("2", "80 × 8", "80", "8", "1", "dn")}${setRow("3", "80 × 7", "80", "8", "2", "cur")}${setRow("4", "80 × 7", "80", "8", "2", "todo")}</div>
<div class="pad-ctl"><div class="plate-line" style="padding:0 4px 12px">${ic("dumbbell", 16)}80 кг = гриф 20 + на бік 25 · 5<span style="margin-left:auto" class="acc-t">Диски</span></div><div class="steps"><div class="step"><span>${ic("minus")}</span><div><b>80</b><small>кг · крок 2,5</small></div><span>${ic("plus")}</span></div><div class="step"><span>${ic("minus")}</span><div><b>8</b><small>повторів</small></div><span>${ic("plus")}</span></div></div>
<div class="rir"><span class="lb">RIR</span><span>0</span><span>1</span><span class="on">2</span><span>3</span><span>4+</span></div>
<span class="btn pri">${ic("check", 20, 2.2)}Підхід виконано</span></div>`,
  { fade: false },
);

// 4 Відпочинок
phone(
  "4",
  "Сесія · таймер відпочинку + рекорд",
  `${hd("Верх A", { sub: "26:40 · вправа 1 з 6", back: true, acts: ["more"], sm: true })}<div class="prog"><i class="cur"></i><i></i><i></i><i></i><i></i></div>%BD%
<div class="toast"><span class="ic">${ic("trophy", 18, 2)}</span><div><b>Новий рекорд</b> у жимі: 80 × 8 @ RIR 1 — e1RM <b class="num">104 кг</b> (+2,7)</div></div>
<div class="timer"><svg width="250" height="250" viewBox="0 0 250 250"><circle cx="125" cy="125" r="112" fill="none" stroke="var(--c-surface-high)" stroke-width="10"/><circle cx="125" cy="125" r="112" fill="none" stroke="var(--c-accent)" stroke-width="10" stroke-linecap="round" stroke-dasharray="703.7" stroke-dashoffset="225" transform="rotate(-90 125 125)"/></svg><div class="in"><div><b>1:42</b><span>відпочинок · 2:30</span></div></div></div>
<div class="tctl"><span class="btn">−15 с</span><span class="btn">+15 с</span><span class="btn">${ic("skip", 18)}Далі</span></div>
<div class="nextc"><div class="l">Наступний підхід</div><div class="t">Підхід 4 · 80 кг × 8</div><div class="s">Жим штанги лежачи · ціль RIR 2</div></div>
<div class="nextc" style="margin-top:10px"><div class="l">Потім</div><div class="t" style="font-size:16px">Тяга штанги в нахилі</div><div class="s num">4 × 8–10 · 70 кг · минулого разу 70 × 10, 10, 9, 9</div></div>
<div style="text-align:center;font-size:12px;color:var(--c-on-surface-muted);margin-top:14px">Сповіщення й вібрація наприкінці — навіть із вимкненим екраном</div>`,
  { fade: false },
);

// 5 Суперсет + дроп-сет
phone(
  "5",
  "Сесія · суперсет і дроп-сет",
  `${hd("Верх A", { sub: "51:05 · вправа 5 з 6", back: true, acts: ["timer", "more"], sm: true })}<div class="prog"><i class="dn"></i><i class="dn"></i><i class="dn"></i><i class="dn"></i><i class="cur"></i></div>%BD%
<div class="ss"><div class="lab">Суперсет A · 3 кола · відпочинок 1:30</div>
<div class="exr"><div class="nm">A1 · Махи в сторони<span class="num">12–15 · RIR 1</span></div><div class="sets">${setRow("1", "10 × 15", "10", "15", "1", "dn")}${setRow("2", "10 × 14", "10", "13", "1", "cur")}</div></div>
<div class="exr"><div class="nm">A2 · Згинання зі штангою<span class="num">10–12 · RIR 1</span></div><div class="sets">${setRow("1", "30 × 12", "30", "12", "1", "dn")}${setRow("2", "30 × 11", "30", "12", "1", "todo")}</div></div></div>
<div class="sec">Розгинання на блоці<em>дроп-сет в останньому</em></div>
<div class="sets" style="margin-top:0">${setRow("3", "35 × 12", "35", "12", "1", "todo")}${setRow("↓", "", "25", "—", "0", "todo", "dr")}${setRow("↓", "", "15", "—", "0", "todo", "dr")}</div>
<div class="chips wrap" style="margin-top:14px"><span class="chip">${ic("plus", 16)}Підхід</span><span class="chip">${ic("bolt", 16)}Дроп-сет</span><span class="chip">${ic("swap", 16)}Замінити</span><span class="chip">${ic("note", 16)}Нотатка</span></div>`,
);

// 6 Диски
phone(
  "6",
  "Сесія · калькулятор дисків (шторка)",
  `${hd("Верх A", { sub: "24:13 · вправа 1 з 6", back: true, acts: ["timer", "more"], sm: true })}%BD%
<div class="exh"><div class="n">Жим штанги лежачи</div></div><div class="sets">${setHead}${setRow("1", "80 × 8", "80", "8", "2", "dn")}${setRow("2", "80 × 8", "80", "8", "1", "dn")}</div>
<div class="scrim"></div><div class="sheet"><div class="grab"></div><h2>Диски для 82,5 кг</h2><div class="sub">Гриф 20 кг · на кожен бік 31,25 кг</div>
<div class="bar-viz"><svg width="330" height="110" viewBox="0 0 330 110"><rect x="0" y="50" width="330" height="10" rx="3" fill="var(--c-surface-bright)"/><rect x="150" y="40" width="30" height="30" rx="4" fill="var(--c-surface-highest)"/>
<rect x="106" y="8" width="18" height="94" rx="4" fill="var(--c-on-surface)"/><rect x="126" y="22" width="10" height="66" rx="3" fill="var(--c-on-surface-variant)"/><rect x="138" y="34" width="7" height="42" rx="2" fill="var(--c-on-surface-muted)"/>
<rect x="206" y="8" width="18" height="94" rx="4" fill="var(--c-on-surface)"/><rect x="194" y="22" width="10" height="66" rx="3" fill="var(--c-on-surface-variant)"/><rect x="185" y="34" width="7" height="42" rx="2" fill="var(--c-on-surface-muted)"/></svg></div>
<div style="display:flex;justify-content:center;gap:18px;font-size:15px;font-weight:600" class="num"><span>25</span><span class="var">5</span><span class="muted">1,25</span></div>
<div class="fl" style="padding-left:0">Є в залі · торкніться, щоб вимкнути</div>
<div class="plates"><span class="on">25</span><span>20</span><span>15</span><span>10</span><span class="on">5</span><span>2,5</span><span class="on">1,25</span><span class="off">0,5</span></div>
<div class="row2" style="padding:0;margin-top:18px"><span class="btn">Гриф 20 кг</span><span class="btn pri">Поставити 82,5</span></div></div>`,
  { fade: false },
);

// 7 Завершення
phone(
  "7",
  "Сесія · завершення і підсумок",
  `${hd("", { back: true, acts: ["more"] })}%BD%
<div class="sum-h"><div class="ring">${ic("check", 34, 2.4)}</div><h2>Верх A завершено</h2><p>Пн, 15 груд · 63 хв · тиждень 3 з 6</p></div>
<div class="tiles t3" style="margin-top:18px"><div class="tile"><div class="l">Підходів</div><div class="v num">21</div></div><div class="tile"><div class="l">Обсяг</div><div class="v num">7,9<small>т</small></div><div class="d acc-t">+5 %</div></div><div class="tile"><div class="l">Рекорди</div><div class="v num acc-t">2</div></div></div>
<div class="sec">Рекорди</div>
<div class="prow"><span class="thumb acc">${ic("trophy", 20)}</span><div class="tx"><div class="t">Жим штанги лежачи</div><div class="s">e1RM · 80 × 8 @ RIR 1</div></div><div class="v"><b>104 кг</b><span>+2,7</span></div></div>
<div class="prow"><span class="thumb acc">${ic("trophy", 20)}</span><div class="tx"><div class="t">Тяга верхнього блока</div><div class="s">Повтори з 60 кг</div></div><div class="v"><b>13</b><span>+1</span></div></div>
<div class="sec">Як пройшло? · RPE сесії</div>
<div class="rpe"><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span>7</span><span class="on">8</span><span>9</span><span>10</span></div>
<div class="fl">Нотатка</div><div class="inp"><span class="ph">Самопочуття, сон, що змінити…</span></div>
<div class="row2" style="margin-top:16px"><span class="btn">Продовжити</span><span class="btn pri">Зберегти</span></div>`,
);

// 8 План
phone(
  "8",
  "План · активний (тижні, дні, прогресія)",
  `${hd("План", { acts: ["spark", "more"] })}%BD%
<div class="plan-h"><div class="k"><span>Активний · з Gemini</span><span>з 1 груд</span></div><div class="n">Верх/Низ · гіпертрофія</div><div class="m">4 дні на тиждень · 6 тижнів · подвійна прогресія</div>
<div class="weeks"><span class="dn">1</span><span class="dn">2</span><span class="cur">3</span><span>4</span><span>5</span><span class="dl">6 · D</span></div></div>
<div class="sec">Дні<em>тиждень 3</em></div>
<div class="dayc today"><div class="top"><b>Верх A</b><span>Пн · сьогодні</span></div><div class="ls"><div><span>Жим штанги лежачи</span><span>4 × 6–8</span></div><div><span>Тяга штанги в нахилі</span><span>4 × 8–10</span></div><div><span>+ 4 вправи</span><span>≈ 62 хв</span></div></div></div>
<div class="dayc"><div class="top"><b>Низ A</b><span>Ср</span></div><div class="ls"><div><span>Присідання зі штангою</span><span>4 × 5–7</span></div><div><span>Румунська тяга</span><span>3 × 8–10</span></div><div><span>+ 3 вправи</span><span>≈ 55 хв</span></div></div></div>
<div class="dayc"><div class="top"><b>Верх B</b><span>Пт</span></div><div class="ls"><div><span>Жим гантелей на похилій</span><span>4 × 8–10</span></div><div><span>Підтягування</span><span>4 × 6–10</span></div><div><span>+ 4 вправи</span><span>≈ 60 хв</span></div></div></div>
<div class="dayc"><div class="top"><b>Низ B</b><span>Сб</span></div><div class="ls"><div><span>Жим ногами</span><span>4 × 10–12</span></div><div><span>Ягодичний міст</span><span>3 × 8–12</span></div></div></div>
<div class="sec">Інші плани<a>Новий план</a></div>`,
  { tab: 1 },
);

// 9 День плану
phone(
  "9",
  "План · редагування дня (суперсети, RIR, відпочинок)",
  `${hd("Верх A", { sub: "Понеділок · 6 вправ · ≈ 62 хв", back: true, acts: ["more"], sm: true })}%BD%
<div class="pi"><span class="grip">${ic("grip", 18)}</span><div class="tx"><div class="t">Жим штанги лежачи</div><div class="s">груди · трицепс · плечі</div><div class="pr"><span class="badge">4 × 6–8</span><span class="badge">RIR 2</span><span class="badge">2:30</span><span class="badge">2 розминкові</span><span class="badge acc">подвійна +2,5</span></div></div></div>
<div class="hair"></div>
<div class="pi"><span class="grip">${ic("grip", 18)}</span><div class="tx"><div class="t">Тяга штанги в нахилі</div><div class="s">середина спини · найширші</div><div class="pr"><span class="badge">4 × 8–10</span><span class="badge">RIR 2</span><span class="badge">2:00</span><span class="badge acc">подвійна +2,5</span></div></div></div>
<div class="hair"></div>
<div class="pi"><span class="grip">${ic("grip", 18)}</span><div class="tx"><div class="t">Жим штанги стоячи</div><div class="s">плечі · трицепс</div><div class="pr"><span class="badge">3 × 6–8</span><span class="badge">RIR 2</span><span class="badge">2:00</span><span class="badge acc">лінійна +1,25</span></div></div></div>
<div class="grp-l">Суперсет A</div><div class="grp">
<div class="pi"><span class="grip">${ic("grip", 18)}</span><div class="tx"><div class="t">Махи гантелями в сторони</div><div class="pr"><span class="badge">3 × 12–15</span><span class="badge">RIR 1</span><span class="badge out">без відпочинку</span></div></div></div>
<div class="pi"><span class="grip">${ic("grip", 18)}</span><div class="tx"><div class="t">Згинання зі штангою</div><div class="pr"><span class="badge">3 × 10–12</span><span class="badge">RIR 1</span><span class="badge">1:30</span></div></div></div></div>
<div class="pi"><span class="grip">${ic("grip", 18)}</span><div class="tx"><div class="t">Розгинання на блоці</div><div class="pr"><span class="badge">3 × 10–12</span><span class="badge">RIR 1</span><span class="badge">1:30</span><span class="badge">дроп-сет</span></div></div></div>
<div class="row2" style="margin-top:12px"><span class="btn">${ic("plus", 18)}Вправа</span><span class="btn">${ic("layers", 18)}Суперсет</span></div>`,
  { tab: 1 },
);

// 10 Новий план
phone(
  "10",
  "План · новий: стартові плани і «Шаблон для ШІ»",
  `${hd("Новий план", { back: true })}%BD%
<div class="ai-card"><div class="ag" style="background:color-mix(in srgb,var(--c-bg) 45%,transparent);color:var(--c-on-hero)">${ic("spark", 16)}</div><div class="t">Шаблон для ШІ</div><div class="s">План під вас пише будь-яка модель — ChatGPT, Gemini, Claude. Без ключів і без інтеграцій.</div>
<ol><li>Заповніть ціль, дні й обладнання</li><li>Скопіюйте або завантажте шаблон</li><li>Вставте відповідь ШІ сюди — ми перевіримо</li></ol>
<span class="btn wht" style="width:100%">Створити шаблон</span></div>
<div class="row2" style="margin-top:10px"><span class="btn">${ic("paste", 18)}Вставити відповідь</span><span class="btn">${ic("file", 18)}Файл .json</span></div>
<div class="sec">Стартові плани</div>
<div class="starter"><div><b>Full Body</b><span>3 дні · усе тіло щоразу</span><em>новачок · лінійна</em></div><div><b>Верх / Низ</b><span>4 дні · верх і низ по черзі</span><em>середній · подвійна</em></div><div><b>Push / Pull / Legs</b><span>3 або 6 днів · жими, тяги, ноги</span><em>середній · подвійна</em></div><div><b>5 × 5</b><span>3 дні · A/B, база зі штангою</span><em>сила · лінійна</em></div></div>
<div class="sec">Або</div><div class="li"><span class="thumb">${ic("edit")}</span><div class="tx"><div class="t">Порожній план</div><div class="s">Скласти дні й вправи вручну</div></div><span class="chev">${ic("chev", 18)}</span></div>`,
  { tab: 1 },
);

// 11 Шаблон · контекст
phone(
  "11",
  "Шаблон для ШІ · крок 1: ваш контекст",
  `${hd("Шаблон для ШІ", { sub: "Крок 1 з 3 · контекст", back: true, sm: true })}%BD%
<div class="fl">Ціль</div><div class="opts"><span class="chip">Сила</span><span class="chip on">Мʼязова маса</span><span class="chip">Загальна форма</span><span class="chip">Витривалість</span></div>
<div class="fl">Днів на тиждень · тривалість</div>
<div class="stepper-row"><span>Днів</span><div class="ctl"><span>${ic("minus", 18)}</span><b>4</b><span>${ic("plus", 18)}</span></div></div>
<div class="stepper-row" style="margin-top:8px"><span>Хвилин на тренування</span><div class="ctl"><span>${ic("minus", 18)}</span><b>60</b><span>${ic("plus", 18)}</span></div></div>
<div class="fl">Обладнання</div><div class="opts"><span class="chip on">Штанга</span><span class="chip on">Гантелі</span><span class="chip on">Блоки</span><span class="chip on">Тренажери</span><span class="chip">Гирі</span><span class="chip">Резинки</span><span class="chip on">Турнік</span></div>
<div class="fl">Обмеження й травми</div><div class="inp">Ліве плече — без жиму за голову</div>
<div class="fl">Що додати в шаблон</div>
<div class="set" style="padding-top:4px;padding-bottom:4px"><div class="tx"><div class="t">Найкращі результати за 8 тижнів</div><div class="s">e1RM 12 вправ · з історії</div></div><span class="sw on"></span></div>
<div class="set" style="padding-top:4px;padding-bottom:4px"><div class="tx"><div class="t">Відставання мʼязів</div><div class="s">підходи на тиждень по групах</div></div><span class="sw on"></span></div>`,
  { fade: true },
);

// 12 Шаблон · готово
phone(
  "12",
  "Шаблон для ШІ · крок 2: скопіювати або завантажити",
  `${hd("Шаблон для ШІ", { sub: "Крок 2 з 3 · надішліть у будь-який ШІ", back: true, sm: true })}%BD%
<div class="doc"><span class="h"># Склади мені план тренувань</span>

Ти — тренер із силових тренувань. Склади
план за моїм контекстом і поверни
<span class="h">ЛИШЕ JSON</span> в одному блоці коду.

<span class="h">## Мій контекст</span>
- Ціль: <span class="v">мʼязова маса</span>
- Днів на тиждень: <span class="v">4</span> · до <span class="v">60</span> хв
- Обладнання: <span class="v">штанга, гантелі, блоки,</span>
  <span class="v">тренажери, турнік</span>
- Обмеження: <span class="v">ліве плече — без жиму</span>
  <span class="v">за голову</span>
- Найкраще (e1RM): <span class="v">жим лежачи 101 кг,</span>
  <span class="v">присід 120 кг, тяга 140 кг</span>…

<span class="h">## Формат відповіді</span>
{ "format": "lifeos.sport-plan",
  "version": 1, …</div>
<div class="lock">${ic("lock", 14)}Без імені, ваги тіла й фото — лише те, що вище</div>
<div class="row2" style="margin-top:14px"><span class="btn">${ic("download", 18)}Завантажити .md</span><span class="btn pri">${ic("copy", 18)}Скопіювати</span></div>
<div style="padding:12px 20px 0"><span class="btn line full">${ic("spark", 18)}Попросити Агента Workspace</span></div>
<div style="padding:12px 20px 0;font-size:13px;line-height:19px;color:var(--c-on-surface-muted)">Далі: вставте відповідь ШІ в «Імпорт». Підійде весь текст відповіді — блок JSON ми знайдемо самі.</div>`,
);

// 13 Імпорт · вставити + помилки
phone(
  "13",
  "Імпорт · вставлена відповідь з помилками перевірки",
  `${hd("Імпорт плану", { sub: "Крок 3 з 3 · перевірка", back: true, sm: true })}%BD%
<div class="doc" style="max-height:236px"><span class="ln">17</span>{ "exercise": "Barbell Bench Press",
<span class="ln">18</span>  "sets": 4, "reps": <span class="e">"6-8"</span>,
<span class="ln">19</span>  "rir": 2, "restSec": 150 },
<span class="ln">20</span>{ "exercise": "Cable Fly",
<span class="ln">21</span>  "sets": 3,
<span class="ln">22</span>  "reps": { "min": 12, "max": <span class="e">10</span> },
<span class="ln">23</span>  "rir": 1 },
<span class="ln">…</span>
<span class="ln">88</span>"weeks": [ … <span class="e">7 записів</span> ]</div>
<div class="errs"><div class="t">${ic("warn", 18, 2)}3 помилки — план не збережено</div><ul>
<li><code>days[0].exercises[0].reps</code> — рядок «6-8». Потрібно число або { "min": 6, "max": 8 }. <span class="acc-t">Виправити автоматично</span></li>
<li><code>days[0].exercises[1].reps</code> — min 12 більший за max 10.</li>
<li><code>weeks</code> — 7 записів, а <code>lengthWeeks</code> = 6.</li></ul></div>
<div class="oks"><div>${ic("check", 16, 2.2)}JSON знайдено в блоці коду · формат v1</div><div>${ic("check", 16, 2.2)}4 дні · 22 вправи</div></div>
<div class="row2" style="margin-top:14px"><span class="btn">${ic("copy", 18)}Помилки для ШІ</span><span class="btn pri">Перевірити</span></div>`,
);

// 14 Імпорт · перегляд
phone(
  "14",
  "Імпорт · перегляд плану і зіставлення вправ",
  `${hd("Перегляд плану", { sub: "Перевірено · 2 вправи треба зіставити", back: true, sm: true })}%BD%
<div class="plan-h"><div class="k"><span>Новий · чернетка</span><span>v1</span></div><div class="n">Upper/Lower Hypertrophy</div><div class="m">4 дні · 6 тижнів · подвійна прогресія · розвантаження — тиждень 6</div>
<div class="weeks"><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span class="dl">6 · D</span></div></div>
<div class="sec">Вправи<em>22 · 20 знайдено</em></div>
<div class="map-row warn"><div class="a"><b>Cable Fly</b><span>Upper A · 3 × 12–15 · не знайдено</span></div><span class="btn sm line">Зіставити</span></div>
<div class="map-row warn"><div class="a"><b>Smith Machine Shrug</b><span>Upper B · 3 × 10–12 · не знайдено</span></div><span class="btn sm line">Зіставити</span></div>
<div class="map-row"><div class="a"><b>Barbell Bench Press → Жим штанги лежачи</b><span>схожа назва · 92 %</span></div><span class="chev">${ic("chev", 18)}</span></div>
<div class="map-row"><div class="a"><b>Romanian Deadlift</b><span>точний збіг</span></div><span class="chev">${ic("check", 18)}</span></div>
<div class="sec">Дні</div>
<div class="dayc"><div class="top"><b>Upper A · Верх A</b><span>Пн · 6 вправ</span></div><div class="ls"><div><span>Жим штанги лежачи</span><span>4 × 6–8 · RIR 2</span></div><div><span>Тяга штанги в нахилі</span><span>4 × 8–10 · RIR 2</span></div></div></div>
<div style="position:absolute;left:0;right:0;bottom:0;padding:14px 20px 30px;background:var(--c-bg);z-index:3;display:flex;gap:10px"><span class="btn" style="flex:1">Зберегти чернетку</span><span class="btn pri" style="flex:1.3">Зробити активним</span></div>`,
  { fade: false },
);

// 15 Зіставлення
phone(
  "15",
  "Імпорт · зіставити невідому вправу (шторка)",
  `${hd("Перегляд плану", { sub: "Перевірено · 2 вправи треба зіставити", back: true, sm: true })}%BD%
<div class="map-row warn" style="margin-top:12px"><div class="a"><b>Cable Fly</b><span>Upper A</span></div></div>
<div class="scrim"></div><div class="sheet"><div class="grab"></div><h2>«Cable Fly»</h2><div class="sub">Немає в бібліотеці. Оберіть схожу або створіть свою — назву збережемо як синонім, наступний імпорт зіставить сам.</div>
<div class="search" style="margin:14px 0 4px">${ic("search", 18)}cable fly</div>
<div class="cand"><span class="radio on"></span><div class="tx"><div class="t">Схрещення в кросовері</div><div class="s">Cable Crossover · груди · блоки</div></div><span class="sc">81 %</span></div>
<div class="cand"><span class="radio"></span><div class="tx"><div class="t">Зведення в тренажері</div><div class="s">Butterfly · груди · тренажер</div></div><span class="sc">64 %</span></div>
<div class="cand"><span class="radio"></span><div class="tx"><div class="t">Зведення гантелей лежачи</div><div class="s">Dumbbell Flyes · груди · гантелі</div></div><span class="sc">58 %</span></div>
<div class="cand" style="border:0"><span class="radio"></span><div class="tx"><div class="t">Створити «Cable Fly»</div><div class="s">Своя вправа · мʼязи: груди (вказати)</div></div><span>${ic("plus", 18)}</span></div>
<div class="set" style="padding:6px 0"><div class="tx"><div class="t" style="font-size:15px">Запамʼятати як синонім</div></div><span class="sw on"></span></div>
<span class="btn pri full" style="margin-top:8px">Обрати</span></div>`,
  { fade: false },
);

// 16 Аналітика · Огляд
const anSeg = (on) =>
  `<div class="seg">${["Огляд", "Вправи", "Мʼязи", "Тіло"].map((t, i) => `<div class="${i === on ? "on" : ""}">${t}</div>`).join("")}</div>`;
phone(
  "16",
  "Аналітика · Огляд (регулярність, сила, обсяг)",
  `${hd("Аналітика", { acts: ["spark", "cal"] })}${anSeg(0)}<div class="chips" style="margin-top:10px"><span class="chip sm">4 тижні</span><span class="chip sm on">12 тижнів</span><span class="chip sm">Рік</span><span class="chip sm">Усе</span></div>%BD%
<div class="tiles t3" style="margin-top:12px"><div class="tile"><div class="l">Серія</div><div class="v num">9<small>тиж</small></div></div><div class="tile"><div class="l">Виконано</div><div class="v num">87<small>%</small></div></div><div class="tile"><div class="l">Рекорди</div><div class="v num acc-t">14</div></div></div>
<div class="chart-card" style="margin-top:10px"><div class="top"><b>Регулярність</b><span>20 тижнів</span></div><div style="margin-top:10px">${heat(20, 11, 3)}</div>${heatLegend}</div>
<div class="chart-card"><div class="top"><b>Сила · сума e1RM</b><span>жим, присід, тяга</span></div><div class="bigv num">365 <small>кг</small></div><div class="dl">▲ 22 кг за 12 тижнів</div>${lineChart({ w: 318, h: 110, data: [343, 344, 346, 345, 349, 351, 350, 354, 357, 358, 362, 365], min: 335, max: 370, labels: [[0, "вер"], [4, "жов"], [8, "лис"], [11, "гру"]], prs: [11], yTicks: [340, 355, 370] })}</div>
<div class="chart-card"><div class="top"><b>Обсяг на тиждень</b><span>тонни</span></div>${bars({ w: 318, h: 90, data: [18, 19, 17, 20, 21, 12, 20, 22, 21, 23, 21, 8], max: 25, hi: [11], labels: [[0, "1"], [5, "D"], [11, "цей"]] })}</div>`,
  { tab: 2 },
);

// 17 Аналітика · вправа
phone(
  "17",
  "Аналітика · Вправи: e1RM, найкращий підхід, повтори",
  `${hd("Аналітика", { acts: ["spark", "cal"] })}${anSeg(1)}%BD%
<div class="li" style="margin-top:6px"><span class="thumb acc">${ic("dumbbell")}</span><div class="tx"><div class="t">Жим штанги лежачи</div><div class="s">36 тренувань · з 2 червня</div></div><span class="chev">${ic("chev", 18)}</span></div>
<div class="chips"><span class="chip sm on">e1RM</span><span class="chip sm">Найкращий підхід</span><span class="chip sm">Обсяг</span><span class="chip sm">Повтори</span></div>
<div class="chart-card" style="margin-top:10px"><div class="top"><b>Розрахунковий 1ПМ</b><span>Еплі + RIR</span></div><div class="bigv num">104 <small>кг</small></div><div class="dl">▲ 13 кг за 6 місяців · ● рекорди</div>${lineChart({ w: 318, h: 140, data: [91, 92, 92, 94, 93, 95, 96, 96, 97, 98, 97, 99, 100, 101, 100, 101, 102, 104], min: 88, max: 106, labels: [[0, "чер"], [6, "сер"], [12, "жов"], [17, "гру"]], prs: [3, 5, 9, 13, 17], yTicks: [90, 98, 106] })}</div>
<div class="tiles" style="margin-top:10px"><div class="tile"><div class="l">Найкращий підхід</div><div class="v num" style="font-size:22px">80 × 8</div><div class="d">RIR 1 · сьогодні</div></div><div class="tile"><div class="l">Максимальна вага</div><div class="v num" style="font-size:22px">90 × 3</div><div class="d">15 жовт</div></div></div>
<div class="sec">Рекорди за повторами</div>
<div class="chart-card" style="padding:6px 16px">${[["1", "95 кг", "12 вер"], ["3", "90 кг", "15 жовт"], ["5", "85 кг", "3 груд"], ["8", "80 кг", "сьогодні"], ["10", "72,5 кг", "21 лист"]].map(([r, w, d], i) => `<div style="display:flex;justify-content:space-between;padding:8px 0;font-size:14px${i ? ";border-top:1px solid var(--c-outline-variant)" : ""}"><span class="var">${r} повт</span><b class="num">${w}</b><span class="${d === "сьогодні" ? "acc-t" : "muted"}">${d}</span></div>`).join("")}</div>`,
  { tab: 2 },
);

// 18 Аналітика · Мʼязи
const mb = (n, v, pct, low = false) =>
  `<div class="mb ${low ? "low" : ""}"><span class="nm">${n}</span><span class="bar"><i style="width:${Math.min(pct, 100)}%"></i><s style="left:50%;width:50%"></s></span><b>${v}</b></div>`;
phone(
  "18",
  "Аналітика · Мʼязи: карта навантаження і підходи на тиждень",
  `${hd("Аналітика", { acts: ["spark", "cal"] })}${anSeg(2)}<div class="chips" style="margin-top:10px"><span class="chip sm on">Цей тиждень</span><span class="chip sm">Відновлення</span><span class="chip sm">4 тижні</span></div>%BD%
<div class="card" style="margin-top:10px;padding:6px 0 10px"><div class="maps"><div>${muscleMap("front", HEAT_NOW, 160)}<div class="cap">Спереду</div></div><div>${muscleMap("back", HEAT_NOW, 160)}<div class="cap">Ззаду</div></div></div>
<div class="hm-leg" style="justify-content:center;flex-wrap:wrap;padding:0 12px"><i style="background:var(--c-heat-0)"></i>не було <i style="background:var(--c-heat-2);margin-left:8px"></i>частково <i style="background:var(--c-heat-4);margin-left:8px"></i>ціль <svg width="11" height="11" style="margin-left:8px"><defs><pattern id="lg1" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="var(--c-heat-1)"/><line x1="0" y1="0" x2="0" y2="4" stroke="var(--c-accent)" stroke-width="1.6"/></pattern></defs><rect width="11" height="11" rx="3" fill="url(#lg1)"/></svg>відновлюється</div></div>
<div class="sec">Підходи на тиждень<em>ціль 10–20</em></div>
<div style="padding:0 20px">${mb("Груди", "16", 80)}${mb("Спина", "18", 90)}${mb("Плечі", "12", 60)}${mb("Квадрицепс", "11", 55)}${mb("Біцепс стегна", "7", 35)}${mb("Литки", "0", 0, true)}</div>`,
  { tab: 2 },
);

// 19 Аналітика · Тіло
phone(
  "19",
  "Аналітика · Тіло: вага проти цілі й обміри",
  `${hd("Аналітика", { acts: ["spark", "cal"] })}${anSeg(3)}%BD%
<div class="chart-card" style="margin-top:12px"><div class="top"><b>Вага тіла</b><span>ціль 80 кг до березня</span></div><div class="bigv num">77,4 <small>кг · середнє 7 днів</small></div><div class="dl">▲ 1,6 кг за 8 тижнів · 0,2 кг/тиж</div>${lineChart({ w: 318, h: 120, data: [75.8, 75.9, 76.1, 76.0, 76.3, 76.5, 76.4, 76.8, 76.9, 77.0, 77.2, 77.4], dashed: [75.8, 76.2, 76.6, 77.0, 77.4, 77.8, 78.2, 78.6, 79.0, 79.4, 79.7, 80], min: 75, max: 80.5, labels: [[0, "жов"], [5, "лис"], [11, "гру"]], fill: true, yTicks: [76, 78, 80] })}<div class="hm-leg" style="justify-content:flex-start"><i style="background:var(--c-accent)"></i>вага <svg width="18" height="4" style="margin-left:10px"><line x1="0" y1="2" x2="18" y2="2" stroke="var(--c-on-surface-muted)" stroke-width="1.5" stroke-dasharray="4 3"/></svg>шлях до цілі</div></div>
<div class="sec">Обміри<a>+ Обмір</a></div>
<div class="prow"><span class="thumb">${ic("ruler", 20)}</span><div class="tx"><div class="t">Біцепс (правий)</div><div class="s">1 груд</div></div><div class="v"><b class="num">37,5 см</b><span>+1,0 за 3 міс</span></div></div>
<div class="prow"><span class="thumb">${ic("ruler", 20)}</span><div class="tx"><div class="t">Груди</div><div class="s">1 груд</div></div><div class="v"><b class="num">104 см</b><span>+2,5</span></div></div>
<div class="prow"><span class="thumb">${ic("ruler", 20)}</span><div class="tx"><div class="t">Талія</div><div class="s">1 груд</div></div><div class="v"><b class="num">82 см</b><span style="color:var(--c-on-surface-muted)">+0,5</span></div></div>`,
  { tab: 2 },
);

// 19б фото
phone(
  "19б",
  "Аналітика · Тіло прокручено: фото прогресу (локально)",
  `${hd("Аналітика", { acts: ["spark", "cal"] })}${anSeg(3)}%BD%
<div class="prow" style="margin-top:6px"><span class="thumb">${ic("ruler", 20)}</span><div class="tx"><div class="t">Стегно</div><div class="s">1 груд</div></div><div class="v"><b class="num">58 см</b><span>+1,5</span></div></div>
<div class="sec">Фото прогресу<a>Порівняти</a></div>
<div class="photos"><div class="photo">${ic("body", 30)}<span>1 груд · спереду</span></div><div class="photo">${ic("body", 30)}<span>1 груд · збоку</span></div><div class="photo add">${ic("camera", 26)}<span>Додати</span></div><div class="photo">${ic("body", 30)}<span>1 лист · спереду</span></div><div class="photo">${ic("body", 30)}<span>1 лист · збоку</span></div><div class="photo">${ic("body", 30)}<span>1 жовт · спереду</span></div></div>
<div class="lock">${ic("lock", 14)}Фото лише на цьому пристрої · не синхронізуються й не йдуть у ШІ</div>
<div class="sec">Нагадування</div>
<div class="set"><div class="tx"><div class="t">Зважування</div><div class="s">щоранку, 8:00</div></div><span class="sw on"></span></div>
<div class="set"><div class="tx"><div class="t">Обміри й фото</div><div class="s">1-го числа місяця</div></div><span class="sw on"></span></div>`,
  { tab: 2 },
);

// 20 Рекорди
phone(
  "20",
  "Аналітика · Рекорди (усі вправи)",
  `${hd("Рекорди", { sub: "14 за 12 тижнів", back: true, acts: ["filter"], sm: true })}<div class="chips" style="margin-top:4px"><span class="chip sm on">Усі</span><span class="chip sm">e1RM</span><span class="chip sm">Вага</span><span class="chip sm">Повтори</span><span class="chip sm">Обсяг</span></div>%BD%
<div class="az">ГРУДЕНЬ</div>
<div class="prow"><span class="thumb acc">${ic("trophy", 20)}</span><div class="tx"><div class="t">Жим штанги лежачи</div><div class="s">e1RM · 80 × 8 @ RIR 1 · 15 груд</div></div><div class="v"><b>104 кг</b><span>+2,7</span></div></div>
<div class="prow"><span class="thumb acc">${ic("trophy", 20)}</span><div class="tx"><div class="t">Тяга верхнього блока</div><div class="s">повтори з 60 кг · 15 груд</div></div><div class="v"><b>13</b><span>+1</span></div></div>
<div class="prow"><span class="thumb acc">${ic("trophy", 20)}</span><div class="tx"><div class="t">Присідання зі штангою</div><div class="s">e1RM · 100 × 6 @ RIR 2 · 13 груд</div></div><div class="v"><b>120 кг</b><span>+2,5</span></div></div>
<div class="prow"><span class="thumb acc">${ic("trophy", 20)}</span><div class="tx"><div class="t">Жим гантелей на похилій</div><div class="s">вага · 32 × 9 · 10 груд</div></div><div class="v"><b>32 кг</b><span>+2</span></div></div>
<div class="az">ЛИСТОПАД</div>
<div class="prow"><span class="thumb">${ic("trophy", 20)}</span><div class="tx"><div class="t">Станова тяга</div><div class="s">e1RM · 120 × 5 @ RIR 2 · 26 лист</div></div><div class="v"><b>140 кг</b><span>+5</span></div></div>
<div class="prow"><span class="thumb">${ic("trophy", 20)}</span><div class="tx"><div class="t">Підтягування</div><div class="s">повтори з вагою тіла · 21 лист</div></div><div class="v"><b>11</b><span>+2</span></div></div>
<div class="prow"><span class="thumb">${ic("trophy", 20)}</span><div class="tx"><div class="t">Жим ногами</div><div class="s">обсяг за тренування · 18 лист</div></div><div class="v"><b>7,2 т</b><span>+0,6</span></div></div>`,
  { tab: 2 },
);

// 21 Вправи
const mini = (lv) => `<span class="mini-map">${muscleMap(lv.quads || lv.glutes ? "front" : "front", lv, 40, lv.quads ? [30, 140, 80, 80] : [20, 40, 100, 100])}</span>`;
phone(
  "21",
  "Вправи · бібліотека (пошук, фільтри)",
  `${hd("Вправи", { sub: "887 · відкрита база + 3 свої", acts: ["plus"] })}<div class="search">${ic("search", 20)}Пошук українською або англійською</div><div class="chips" style="margin-top:10px"><span class="chip sm on">Усі</span><span class="chip sm">Груди</span><span class="chip sm">Спина</span><span class="chip sm">Ноги</span><span class="chip sm">Плечі</span><span class="chip sm">${ic("filter", 14)}Обладнання</span></div>%BD%
<div class="az">НЕЩОДАВНІ</div>
<div class="li">${mini({ chest: 4, delts: 2 })}<div class="tx"><div class="t">Жим штанги лежачи</div><div class="s">Barbell Bench Press · штанга · груди</div></div><div class="r"><b class="num">104</b><span class="muted" style="font-size:12px">e1RM</span></div></div>
<div class="li">${mini({ quads: 4, glutes: 2 })}<div class="tx"><div class="t">Присідання зі штангою</div><div class="s">Barbell Squat · штанга · квадрицепс</div></div><div class="r"><b class="num">120</b><span class="muted" style="font-size:12px">e1RM</span></div></div>
<div class="az">А–Я</div>
<div class="li">${mini({ abs: 4 })}<div class="tx"><div class="t">Велосипед</div><div class="s">Air Bike · вага тіла · прес</div></div><span class="chev">${ic("chev", 18)}</span></div>
<div class="li">${mini({ delts: 4 })}<div class="tx"><div class="t">Махи гантелями в сторони</div><div class="s">Side Lateral Raise · гантелі · плечі</div></div><span class="chev">${ic("chev", 18)}</span></div>
<div class="li">${mini({ chest: 4 })}<div class="tx"><div class="t">Cable Fly <span class="badge" style="margin-left:4px">своя</span></div><div class="s">блоки · груди</div></div><span class="chev">${ic("chev", 18)}</span></div>
<div class="li">${mini({ quads: 4 })}<div class="tx"><div class="t">Жим ногами</div><div class="s">Leg Press · тренажер · квадрицепс</div></div><span class="chev">${ic("chev", 18)}</span></div>`,
  { tab: 3 },
);

// 22 Вправа · картка
phone(
  "22",
  "Вправа · картка (мʼязи, техніка, історія)",
  `${hd("Жим штанги лежачи", { sub: "Barbell Bench Press - Medium Grip", back: true, acts: ["more"], sm: true })}%BD%
<div class="card" style="margin-top:8px;padding:8px 0 4px"><div class="maps"><div>${muscleMap("front", { chest: 4, delts: 2, triceps: 2 }, 120)}</div><div>${muscleMap("back", { triceps: 2, delts: 2 }, 120)}</div></div>
<div class="hm-leg" style="justify-content:center;padding-bottom:6px"><i style="background:var(--c-heat-4)"></i>основні <i style="background:var(--c-heat-2);margin-left:8px"></i>допоміжні</div></div>
<div class="kv" style="margin-top:14px"><div><span>Обладнання</span><b>Штанга, лава</b></div><div><span>Тип</span><b>Базова · жим</b></div><div><span>Крок ваги</span><b>2,5 кг</b></div><div><span>Рекорд e1RM</span><b class="acc-t">104 кг</b></div></div>
<div class="sec">Техніка</div>
<div class="steps-t"><ol><li>Лопатки зведені, стопи впираються в підлогу.</li><li>Опускайте гриф до низу грудей, лікті ~45°.</li><li>Вижимайте вгору й трохи назад до прямих рук.</li></ol></div>
<div class="sec">Останні<a>Аналітика</a></div>
<div class="li" style="min-height:48px"><div class="tx"><div class="t" style="font-size:15px">15 груд · Верх A</div></div><div class="r num">80 × 8 8 8 7</div></div>
<div class="li" style="min-height:48px"><div class="tx"><div class="t" style="font-size:15px">8 груд · Верх A</div></div><div class="r num">80 × 8 8 7 7</div></div>`,
);

// 23 Налаштування
phone(
  "23",
  "Налаштування (одиниці, диски, відпочинок, формула)",
  `${hd("Налаштування", { back: true, sm: true })}%BD%
<div class="sec">Тренування</div>
<div class="set"><div class="tx"><div class="t">Одиниці</div></div><div class="seg" style="margin:0;width:132px;height:36px"><div class="on">кг</div><div>lb</div></div></div>
<div class="set"><div class="tx"><div class="t">Гриф і диски</div><div class="s">20 кг · 25 20 15 10 5 2,5 1,25</div></div><span class="chev muted">${ic("chev", 18)}</span></div>
<div class="set"><div class="tx"><div class="t">Відпочинок за замовчуванням</div><div class="s">базові 2:30 · ізоляція 1:30</div></div><span class="chev muted">${ic("chev", 18)}</span></div>
<div class="set"><div class="tx"><div class="t">Зусилля</div><div class="s">RIR (запас повторів) або RPE</div></div><div class="seg" style="margin:0;width:132px;height:36px"><div class="on">RIR</div><div>RPE</div></div></div>
<div class="set"><div class="tx"><div class="t">Формула 1ПМ</div><div class="s">Еплі з поправкою на RIR</div></div><span class="v">Еплі</span></div>
<div class="set"><div class="tx"><div class="t">Розминка автоматично</div><div class="s">40 % · 60 % · 80 % робочої ваги</div></div><span class="sw on"></span></div>
<div class="set"><div class="tx"><div class="t">Звук і вібрація таймера</div></div><span class="sw on"></span></div>
<div class="sec">Цілі</div>
<div class="set"><div class="tx"><div class="t">Вага тіла</div><div class="s">80 кг до 1 березня</div></div><span class="chev muted">${ic("chev", 18)}</span></div>
<div class="set"><div class="tx"><div class="t">Підходів на мʼяз за тиждень</div><div class="s">10–20</div></div><span class="chev muted">${ic("chev", 18)}</span></div>`,
);
phone(
  "23б",
  "Налаштування прокручено: дані, бібліотека, синхронізація",
  `${hd("Налаштування", { back: true, sm: true })}%BD%
<div class="sec">Дані</div>
<div class="set"><span class="thumb">${ic("sync", 20)}</span><div class="tx"><div class="t">Синхронізація</div><div class="s">щогодини · востаннє 9:12</div></div><span class="v">Увімк.</span></div>
<div class="set"><span class="thumb">${ic("download", 20)}</span><div class="tx"><div class="t">Експорт</div><div class="s">JSON (повний) або CSV підходів</div></div><span class="chev muted">${ic("chev", 18)}</span></div>
<div class="set"><span class="thumb">${ic("paste", 20)}</span><div class="tx"><div class="t">Імпорт</div><div class="s">резервна копія Sport або план .json</div></div><span class="chev muted">${ic("chev", 18)}</span></div>
<div class="set"><span class="thumb">${ic("file", 20)}</span><div class="tx"><div class="t">Шаблон для ШІ</div><div class="s">завантажити порожній шаблон .md</div></div><span class="chev muted">${ic("chev", 18)}</span></div>
<div class="sec">Бібліотека вправ</div>
<div class="set"><span class="thumb">${ic("book", 20)}</span><div class="tx"><div class="t">free-exercise-db</div><div class="s">887 вправи · суспільне надбання (Unlicense) · без фото</div></div></div>
<div class="set"><span class="thumb">${ic("edit", 20)}</span><div class="tx"><div class="t">Свої вправи й синоніми</div><div class="s">3 вправи · 5 синонімів</div></div><span class="chev muted">${ic("chev", 18)}</span></div>
<div class="sec">Небезпечна зона</div>
<div class="set"><div class="tx"><div class="t err-t">Видалити всі тренування</div><div class="s">кошик 30 днів</div></div></div>`,
);

// ════════════════════ LANDSCAPE ════════════════════
const land = `<div class="cell"><h3><b>L1</b>Сесія · телефон горизонтально 844×390 (рейка, дві колонки)</h3><div class="land" data-app="sport" data-name="L1">
<div class="rail">${TABS.map(([, i], k) => `<div class="${k === 0 ? "on" : ""}">${ic(i)}</div>`).join("")}</div>
<div style="padding:18px 8px 0 20px;overflow:hidden"><div style="font-size:13px" class="var">Верх A · 24:13 · вправа 1 з 6</div><div style="font-size:22px;font-weight:600;letter-spacing:-.4px;margin-top:4px">Жим штанги лежачи</div><div class="var num" style="font-size:13px;margin-top:2px">4 × 6–8 · RIR 2 · 2:30</div>
<div class="sets" style="margin:10px 0 0">${setRow("1", "80 × 8", "80", "8", "2", "dn")}${setRow("2", "80 × 8", "80", "8", "1", "dn")}${setRow("3", "80 × 7", "80", "8", "2", "cur")}${setRow("4", "80 × 7", "80", "8", "2", "todo")}</div></div>
<div style="padding:18px 20px 0 12px"><div class="steps"><div class="step"><span>${ic("minus")}</span><div><b>80</b><small>кг</small></div><span>${ic("plus")}</span></div><div class="step"><span>${ic("minus")}</span><div><b>8</b><small>повт</small></div><span>${ic("plus")}</span></div></div>
<div class="rir"><span class="lb">RIR</span><span>0</span><span>1</span><span class="on">2</span><span>3</span><span>4+</span></div><div class="plate-line" style="padding:10px 0 0">${ic("dumbbell", 16)}гриф 20 + на бік 25 · 5</div><span class="btn pri" style="width:100%;height:52px;border-radius:26px;margin-top:14px">${ic("check", 20, 2.2)}Підхід виконано</span></div></div></div>`;

// ════════════════════ DESKTOP ════════════════════
const nav = (on) =>
  `<div class="nav"><div class="brand"><i>${ic("dumbbell", 18, 2)}</i>Sport</div>${TABS.map(([l, i], k) => `<div class="it ${k === on ? "on" : ""}">${ic(i)}${l}</div>`).join("")}<div class="grp-t">Активний план</div><div class="mini"><span>Верх/Низ · гіпертрофія</span></div><div class="mini"><span class="muted">тиждень 3 з 6</span></div><div class="it" style="margin-top:auto">${ic("gear")}Налаштування</div><div class="foot">Синхронізація 9:12<br>Бібліотека: free-exercise-db</div></div>`;
const desks = [];
const desk = (n, cap, cls, inner) =>
  desks.push(`<div class="cell"><h3><b>${n}</b>${cap}</h3><div class="desk ${cls}" data-app="sport" data-name="${n}">${inner}</div></div>`);

desk(
  "D1",
  "Тренування · ПК 1440×900",
  "t3",
  `${nav(0)}<div class="main"><div class="mh"><h1>Тренування</h1><span>Понеділок, 15 грудня</span><span class="sp"></span><span class="btn sm line">${ic("spark", 16)}Тренер</span></div>
<div class="dg" style="grid-template-columns:1.25fr 1fr">
<div class="pnl hero-p" style="min-height:360px"><div style="font-size:13px;letter-spacing:.6px;text-transform:uppercase;opacity:.85">Сьогодні · тиждень 3 з 6</div><div style="font:var(--t-sp-hero);letter-spacing:var(--tracking-sp-hero);margin-top:8px">Верх A</div><div style="opacity:.9;margin-top:6px">6 вправ · ≈ 62 хв · груди, спина, плечі</div>
<div style="display:grid;grid-template-columns:1fr auto;gap:10px 24px;margin-top:22px;font-size:15px" class="num"><span>Жим штанги лежачи</span><span style="opacity:.85">4 × 6–8 · 80 кг</span><span>Тяга штанги в нахилі</span><span style="opacity:.85">4 × 8–10 · 70 кг</span><span>Жим штанги стоячи</span><span style="opacity:.85">3 × 6–8 · 47,5 кг</span><span>Тяга верхнього блока</span><span style="opacity:.85">3 × 10–12 · 60 кг</span><span>Суперсет: махи + згинання</span><span style="opacity:.85">3 × 12–15</span><span>Розгинання на блоці</span><span style="opacity:.85">3 × 10–12 · 35 кг</span></div>
<div style="display:flex;gap:10px;margin-top:26px"><span class="btn wht" style="height:50px;padding:0 26px">${ic("play", 18)}Почати тренування <span class="kbd" style="margin-left:6px">S</span></span><span class="btn" style="height:50px;width:50px;padding:0;background:color-mix(in srgb,var(--c-bg) 55%,transparent);color:var(--c-on-hero)">${ic("swap", 18)}</span></div></div>
<div class="dg"><div class="pnl"><h3>Цей тиждень<span>1 з 4</span></h3><div class="wk" style="padding:14px 0 0"><div class="d today"><span class="c">15</span><b>Пн</b></div><div class="d rest"><span class="c">16</span><b>Вт</b></div><div class="d"><span class="c">17</span><b>Ср</b></div><div class="d rest"><span class="c">18</span><b>Чт</b></div><div class="d"><span class="c">19</span><b>Пт</b></div><div class="d"><span class="c">20</span><b>Сб</b></div><div class="d rest"><span class="c">21</span><b>Нд</b></div></div></div>
<div class="pnl"><h3>Регулярність<span>20 тижнів</span></h3><div style="margin-top:12px">${heat(20, 14, 4)}</div>${heatLegend}</div></div></div>
<div class="dg" style="grid-template-columns:repeat(4,1fr);margin-top:16px"><div class="tile"><div class="l">Тренувань за місяць</div><div class="v num">11<small>/12</small></div></div><div class="tile"><div class="l">Обсяг за тиждень</div><div class="v num">21,4<small>т</small></div><div class="d acc-t">+4 %</div></div><div class="tile"><div class="l">Рекорди · 12 тиж</div><div class="v num acc-t">14</div></div><div class="tile"><div class="l">Вага тіла</div><div class="v num">77,4<small>кг</small></div><div class="d">ціль 80</div></div></div></div>
<div class="aside"><div class="ah">Історія</div>${[["Низ B", "Сб, 13 груд · 58 хв", "6,8 т", true], ["Верх B", "Ср, 10 груд · 64 хв", "7,1 т", true], ["Верх A", "Пн, 8 груд · 61 хв", "7,5 т", false], ["Низ B", "Сб, 6 груд · 55 хв", "6,5 т", false], ["Низ A", "Пт, 5 груд · 57 хв", "6,9 т", true], ["Верх B", "Ср, 3 груд · 62 хв", "7,0 т", false], ["Верх A", "Пн, 1 груд · 60 хв", "7,3 т", false]].map(([t, s, v, pr]) => `<div class="li"><span class="thumb">${ic("dumbbell")}</span><div class="tx"><div class="t">${t}</div><div class="s">${s}</div></div><div class="r"><b class="num">${v}</b>${pr ? '<span class="acc-t">рекорд</span>' : ""}</div></div>`).join("")}</div>`,
);

desk(
  "D2",
  "Сесія · ПК (вправи зліва, підходи, таймер справа)",
  "t3",
  `${nav(0)}<div class="main"><div class="mh"><h1>Верх A</h1><span>24:13 · вправа 1 з 6</span><span class="sp"></span><span class="btn sm line">Завершити</span></div>
<div class="dg" style="grid-template-columns:280px 1fr">
<div class="pnl" style="padding:14px 8px">${[["Жим штанги лежачи", "2 з 4", "cur"], ["Тяга штанги в нахилі", "4 × 8–10", ""], ["Жим штанги стоячи", "3 × 6–8", ""], ["Тяга верхнього блока", "3 × 10–12", ""], ["A1 Махи в сторони", "3 × 12–15", ""], ["A2 Згинання зі штангою", "3 × 10–12", ""], ["Розгинання на блоці", "3 × 10–12", ""]].map(([t, s, c]) => `<div class="li" style="min-height:52px;padding:8px 12px;border-radius:12px;${c ? "background:var(--c-surface-high)" : ""}"><div class="tx"><div class="t" style="font-size:15px">${t}</div><div class="s">${s}</div></div></div>`).join("")}<div style="padding:10px 12px"><span class="btn sm">${ic("plus", 16)}Вправа</span></div></div>
<div class="pnl"><div style="font-size:24px;font-weight:600;letter-spacing:-.5px">Жим штанги лежачи</div><div class="var num" style="margin-top:4px">4 × 6–8 · RIR 2 · відпочинок 2:30 · подвійна прогресія</div>
<div class="sets">${setHead}${setRow("Р", "40 × 10", "40", "10", "—", "dn", "w")}${setRow("Р", "60 × 5", "60", "5", "—", "dn", "w")}${setRow("1", "80 × 8", "80", "8", "2", "dn")}${setRow("2", "80 × 8", "80", "8", "1", "dn")}${setRow("3", "80 × 7", "80", "8", "2", "cur")}${setRow("4", "80 × 7", "80", "8", "2", "todo")}</div>
<div class="steps" style="margin-top:18px"><div class="step"><span>${ic("minus")}</span><div><b>80</b><small>кг</small></div><span>${ic("plus")}</span></div><div class="step"><span>${ic("minus")}</span><div><b>8</b><small>повторів</small></div><span>${ic("plus")}</span></div><div class="step"><span>${ic("minus")}</span><div><b>2</b><small>RIR</small></div><span>${ic("plus")}</span></div></div>
<div style="display:flex;align-items:center;gap:12px;margin-top:16px"><span class="btn pri" style="height:50px;padding:0 28px">${ic("check", 20, 2.2)}Підхід виконано <span class="kbd" style="margin-left:6px;box-shadow:inset 0 0 0 1px var(--c-on-accent);color:var(--c-on-accent)">Enter</span></span><span class="var" style="font-size:13px">↑↓ вага · ←→ повтори · R — RIR</span></div></div></div></div>
<div class="aside"><div class="ah">Відпочинок</div><div class="timer" style="margin-top:4px"><svg width="220" height="220" viewBox="0 0 250 250"><circle cx="125" cy="125" r="112" fill="none" stroke="var(--c-surface-high)" stroke-width="10"/><circle cx="125" cy="125" r="112" fill="none" stroke="var(--c-accent)" stroke-width="10" stroke-linecap="round" stroke-dasharray="703.7" stroke-dashoffset="225" transform="rotate(-90 125 125)"/></svg><div class="in"><div><b style="font-size:52px">1:42</b><span>з 2:30</span></div></div></div><div class="tctl"><span class="btn sm">−15 с</span><span class="btn sm">+15 с</span><span class="btn sm">Далі</span></div>
<div class="toast" style="margin:20px 22px 0"><span class="ic">${ic("trophy", 18, 2)}</span><div><b>Рекорд</b> e1RM 104 кг (+2,7)</div></div>
<div class="ah" style="margin-top:22px">Диски · 80 кг</div><div style="padding:0 22px" class="var">Гриф 20 + на бік 25 · 5</div><div class="ah" style="margin-top:22px">Нотатка до вправи</div><div style="padding:0 22px;font-size:14px;line-height:20px" class="var">Лопатки зведені, пауза на грудях у робочих.</div></div>`,
);

desk(
  "D3",
  "Аналітика · ПК (вправа + мʼязи + тіло)",
  "",
  `${nav(2)}<div class="main"><div class="mh"><h1>Аналітика</h1><span class="sp"></span><div class="seg" style="margin:0;width:420px">${["Огляд", "Вправи", "Мʼязи", "Тіло"].map((t, i) => `<div class="${i === 1 ? "on" : ""}">${t}</div>`).join("")}</div><div class="chips" style="padding:0"><span class="chip sm">4 тиж</span><span class="chip sm on">12 тиж</span><span class="chip sm">Рік</span></div></div>
<div class="dg" style="grid-template-columns:1.6fr 1fr">
<div class="pnl"><h3>Жим штанги лежачи · розрахунковий 1ПМ<span>Еплі + RIR · ● рекорди</span></h3><div style="display:flex;gap:40px;margin-top:10px"><div><div class="bigv num" style="font-size:34px;font-weight:600;letter-spacing:-.8px">104 <small class="var" style="font-size:16px">кг</small></div><div class="acc-t" style="font-size:13px">▲ 13 кг за 6 міс</div></div><div><div class="muted" style="font-size:12px">НАЙКРАЩИЙ ПІДХІД</div><div style="font-size:20px;font-weight:600;margin-top:4px" class="num">80 × 8 @ 1</div></div><div><div class="muted" style="font-size:12px">ОБСЯГ · ТИЖДЕНЬ</div><div style="font-size:20px;font-weight:600;margin-top:4px" class="num">2,6 т</div></div></div>
<div style="margin-top:8px">${lineChart({ w: 630, h: 250, data: [91, 92, 92, 94, 93, 95, 96, 96, 97, 98, 97, 99, 100, 101, 100, 101, 102, 104], min: 88, max: 106, labels: [[0, "червень"], [4, "липень"], [8, "серпень"], [11, "вересень"], [14, "жовтень"], [17, "грудень"]], prs: [3, 5, 9, 13, 17], yTicks: [90, 95, 100, 105] })}</div></div>
<div class="pnl"><h3>Мʼязи · цей тиждень<span>ціль 10–20 підходів</span></h3><div class="maps" style="padding:8px 0 0">${muscleMap("front", HEAT_NOW, 170)}${muscleMap("back", HEAT_NOW, 170)}</div></div>
<div class="pnl"><h3>Повтори за вагою<span>жим лежачи</span></h3>${bars({ w: 630, h: 150, data: [6, 7, 7, 8, 7, 8, 8, 9, 8, 8, 9, 10], max: 12, hi: [3, 7, 11], labels: [[0, "вер"], [4, "жов"], [8, "лис"], [11, "гру"]] })}</div>
<div class="pnl"><h3>Підходи на тиждень</h3><div style="margin-top:6px">${mb("Груди", "16", 80)}${mb("Спина", "18", 90)}${mb("Плечі", "12", 60)}${mb("Квадрицепс", "11", 55)}${mb("Біцепс стегна", "7", 35)}${mb("Литки", "0", 0, true)}</div></div></div></div>`,
);

desk(
  "D4",
  "Імпорт плану від ШІ · ПК (відповідь зліва, перевірка й перегляд справа)",
  "",
  `${nav(1)}<div class="main"><div class="mh"><h1>Імпорт плану</h1><span>Крок 3 з 3 · відповідь ШІ</span><span class="sp"></span><span class="btn sm">${ic("download", 16)}Шаблон .md</span><span class="btn sm">${ic("copy", 16)}Скопіювати шаблон</span></div>
<div class="dg" style="grid-template-columns:1fr 1fr;height:760px">
<div class="pnl" style="display:flex;flex-direction:column"><h3>Відповідь ШІ<span>вставлено · 4,1 КБ</span></h3><div class="doc" style="margin:12px 0 0;flex:1">Ось план під вашу ціль. Я врахував плече.

\`\`\`json
{
  "format": "lifeos.sport-plan",
  "version": 1,
  "name": "Upper/Lower Hypertrophy",
  "goal": "hypertrophy",
  "units": "kg",
  "lengthWeeks": 6,
  "daysPerWeek": 4,
  "progression": { "type": "double", "increment": 2.5 },
  "weeks": [
    { "week": 1 }, { "week": 2 }, { "week": 3 },
    { "week": 4 }, { "week": 5 },
    { "week": 6, "deload": true, "setsFactor": 0.5 }
  ],
  "days": [
    { "key": "upper-a", "name": "Upper A",
      "nameUk": "Верх A", "weekday": 1,
      "exercises": [
        { "exercise": "Barbell Bench Press - Medium Grip",
          "sets": 4, "reps": { "min": 6, "max": 8 },
          "rir": 2, "restSec": 150, "warmupSets": 2 },
        { "exercise": "Cable Fly", "sets": 3,
          "reps": { "min": 12, "max": 15 }, "rir": 1 },
        …</div></div>
<div class="dg" style="align-content:start"><div class="pnl"><h3>Перевірка<span>формат v1</span></h3><div class="oks" style="margin:10px 0 0"><div>${ic("check", 16, 2.2)}JSON знайдено в блоці коду</div><div>${ic("check", 16, 2.2)}Схема: 0 помилок · 1 попередження: у 3 вправах немає restSec — візьмемо з налаштувань</div><div>${ic("check", 16, 2.2)}4 дні · 22 вправи · 6 тижнів</div><div style="color:var(--c-on-surface)">${ic("warn", 16, 2)}2 вправи треба зіставити</div></div></div>
<div class="pnl"><h3>Зіставлення вправ<span>20 з 22</span></h3>${[["Cable Fly", "→ Схрещення в кросовері (81 %)", true], ["Smith Machine Shrug", "→ створити свою", true], ["Barbell Bench Press - Medium Grip", "→ Жим штанги лежачи · точно", false]].map(([a, b, w]) => `<div class="map-row ${w ? "warn" : ""}" style="margin:8px 0 0"><div class="a"><b>${a}</b><span>${b}</span></div>${w ? '<span class="btn sm line">Змінити</span>' : ic("check", 18)}</div>`).join("")}</div>
<div class="pnl"><h3>Тижні й дні</h3><div class="weeks" style="margin-top:12px">${[1, 2, 3, 4, 5].map((w) => `<span style="background:var(--c-surface-high);color:var(--c-on-surface)">${w}</span>`).join("")}<span style="background:transparent;box-shadow:inset 0 0 0 1px var(--c-surface-bright);color:var(--c-on-surface-variant)">6 · D</span></div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px">${[["Верх A · Пн", "6 вправ · ≈ 62 хв"], ["Низ A · Ср", "5 вправ · ≈ 55 хв"], ["Верх B · Пт", "6 вправ · ≈ 60 хв"], ["Низ B · Сб", "5 вправ · ≈ 52 хв"]].map(([a, b]) => `<div style="background:var(--c-surface-high);border-radius:14px;padding:12px 14px"><div style="font-weight:600">${a}</div><div class="muted" style="font-size:13px;margin-top:2px">${b}</div></div>`).join("")}</div></div>
<div style="display:flex;gap:10px;justify-content:flex-end"><span class="btn">Зберегти чернетку</span><span class="btn pri" style="padding:0 26px">Зробити активним</span></div></div></div></div>`,
);

// ════════════════════ PAGE ════════════════════
const html = `<!doctype html><html lang="uk" data-app="sport"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LifeOS Sport — дизайн v1</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Onest:wght@400;500;600;700&family=PT+Mono:wght@400&display=swap" rel="stylesheet"><link rel="stylesheet" href="../../packages/ui/src/styles/tokens.css"><link rel="stylesheet" href="sport.css"></head><body>
<div class="gal-head"><h1>Sport</h1><p>Дизайн v1 додатка LifeOS для силових тренувань: <b>Тренування</b> (сьогоднішнє заняття з активного плану, керована сесія з вагами з минулого разу, таймер, рекорди, історія) · <b>План</b> (активний план, стартові плани, <b>Шаблон</b> для ШІ та імпорт відповіді) · <b>Аналітика</b> (ріст вправ, мʼязи, тіло, регулярність, рекорди) · <b>Вправи</b> (відкрита бібліотека + свої). Налаштування — шестерня в шапці.</p>
<div class="rules"><div><b>Навігація</b>4 вкладки: Тренування · План · Аналітика · Вправи. Сесія — повноекранна, без нижньої панелі; таймер і диски — шторки. Налаштування — з шапки.</div><div><b>Колір</b>Монохром. Помаранчевий — основна дія, активний стан, рекорди, зростання, тепло мʼязів (кроки прозорості акценту). Червоний — лише помилки перевірки й пропущене.</div><div><b>Шаблон для ШІ</b>Markdown-промпт із вашим контекстом і строгим JSON-форматом (docs/sport/plan-template.md). Працює в будь-якому чаті без інструментів; відповідь вставляється назад і перевіряється схемою.</div><div><b>Дані</b>SQLite з синк-колонками (sp_*), підходи — лише додаються. Бібліотека — free-exercise-db (Unlicense), без фото. Фото прогресу — лише на пристрої.</div></div>
<div class="legend"><span><i style="background:var(--c-heat-0)"></i>не тренувалось</span><span><i style="background:var(--c-heat-1)"></i>&lt;25 %</span><span><i style="background:var(--c-heat-2)"></i>25–50 %</span><span><i style="background:var(--c-heat-3)"></i>50–100 %</span><span><i style="background:var(--c-heat-4)"></i>ціль тижня</span><span><i style="background:var(--c-accent-cyan)"></i>Finance</span><span><i style="background:var(--c-accent-green)"></i>Workspace</span><span><i style="background:var(--c-accent-blue)"></i>Archive</span><span><i style="background:var(--c-accent-purple)"></i>Study</span></div></div>
<div class="gal-title">Телефон · 390×844</div><div class="grid">
${phones.join("\n")}
</div>
<div class="gal-title">Телефон горизонтально · 844×390</div><div class="desk-list" style="align-items:flex-start">${land}</div>
<div class="gal-title">ПК · 1440×900</div><div class="desk-list">
${desks.join("\n")}
</div></body></html>
`;
writeFileSync(join(here, "index.html"), html);
console.log(`index.html: ${phones.length} phone, ${desks.length} desktop`);
