// Електронні ваги рівно згори: скло, чотири електроди й табло. tile(...) повертає HTML квадрата 1024×1024.
import { digits } from "./digits.mjs";
import { svg } from "./simple.mjs";

const GLASS = {
  white: { top: "#ffffff", low: "#dfe2e5", edge: "#ffffff", shade: "#b9bec4", ink: "#17191c", metal: ["#f6f7f8", "#a9afb6"] },
  dark: { top: "#3b4046", low: "#1b1d20", edge: "#6b7077", shade: "#08090a", metal: ["#d9dde1", "#6d7379"] },
};

const seg = (text, y, w, h, t, color, glow) =>
  `<g transform="translate(512 ${y})" fill="${color}"${glow ? ` style="filter:drop-shadow(0 0 ${glow}px ${color})"` : ""}>${digits(text, w, h, t)
    .map((p) => `<path d="M${p.map((q) => q.map((v) => v.toFixed(1)).join(" ")).join("L")}Z"/>`)
    .join("")}</g>`;

const electrode = (x, y, r, [hi, lo]) => {
  const stops = Array.from({ length: 13 }, (_, i) => `${i % 2 ? lo : hi} ${i * 30}deg`).join(",");
  return `<div style="position:absolute;left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px;border-radius:50%;background:conic-gradient(from 20deg,${stops});box-shadow:0 0 0 7px ${lo}66,inset 0 4px 8px #0004,inset 0 -3px 6px #fff8"></div>`;
};

/**
 * glass — "white" | "dark"; window — темне віконце табло; image — PNG з інвентарем поверх скла;
 * pads — центри електродів; num — [y, ширина, висота, товщина] цифр.
 */
const glassBg = (g) => `radial-gradient(90% 80% at 35% 12%,${g.top},${g.low})`;

export function tile({ glass, window: win = false, image, pads = [], r = 104, num = [768, 146, 236, 42], ink, text = "61.50", accent = "#ff6410" }) {
  const g = GLASS[glass];
  const [y, w, h, t] = num;
  const color = ink ?? (win || glass === "dark" ? accent : g.ink);
  const lit = color === accent && (win || glass === "dark") ? 14 : 0;
  return `<div style="position:relative;width:1024px;height:1024px;overflow:hidden;background:${glassBg(g)}">
${pads.map(([px, py]) => electrode(px, py, r, g.metal)).join("")}
${image ? `<img src="${image}" style="position:absolute;inset:0;width:1024px;height:1024px">` : ""}
<svg viewBox="0 0 1024 1024" style="position:absolute;inset:0;width:1024px;height:1024px">
${win ? `<rect x="142" y="${y - h / 2 - 52}" width="740" height="${h + 104}" rx="72" fill="#17191c"/><rect x="145" y="${y - h / 2 - 49}" width="734" height="${h + 98}" rx="69" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="5"/>` : ""}
${seg(text, y, w, h, t, color, lit)}</svg></div>`;
}

const CORNERS = [
  [292, 226],
  [732, 226],
  [292, 482],
  [732, 482],
];
/** Варіанти 15–19; g — тека з рендерами gear.ts. */
export const variants = (g) => ({
  white: tile({ glass: "white", pads: CORNERS }),
  window: tile({ glass: "white", window: true, pads: CORNERS.map(([x, y]) => [x, y < 300 ? 206 : 438]), r: 96, num: [754, 136, 208, 38] }),
  dark: tile({ glass: "dark", pads: CORNERS }),
  setwhite: tile({ glass: "white", pads: [], image: `${g}/top.png`, num: [802, 132, 214, 38] }),
  setdark: tile({ glass: "dark", pads: [], image: `${g}/topwhite.png`, num: [802, 132, 214, 38] }),
});


/** Іконки додатків: сцена gear.ts, напис на табло, токен акценту, висота табло. simple — знак із simple.mjs. photo — предмет на прозорому тлі зі study.py: тло [світліше, темніше], зсув угору у %. Назва без цифри — встановлена, з цифрою — запасна. */
export const APPS = {
  sport: { scene: "topwhite", text: "61.50", accent: "orange" },
  finance: { simple: "wallet" },
  workspace: { simple: "spark" },
  app: { photo: "study", bg: ["#1c2236", "#06080f"], up: 3.5 },
  app4: { simple: "cap" },
  archive: { simple: "archive" },
  finance3: { scene: "finance", text: "+1250", accent: "cyan" },
  workspace3: { scene: "workspace", text: "09:30", accent: "green" },
  app3: { scene: "study", text: "C1", accent: "purple" },
  finance2: { scene: "finance2", text: "1250", accent: "cyan", y: 205 },
  workspace2: { scene: "workspace2", text: "25:00", accent: "green" },
  app2: { scene: "study2", text: "C1", accent: "purple" },
  archive3: { scene: "archive", text: "128", accent: "blue" },
  archive2: { scene: "archive2", text: "128", accent: "blue" },
};

const layer = (css, inner = "") => `<div style="position:absolute;inset:0;${css}">${inner}</div>`;
/** Предмети й табло на прозорому тлі. */
const things = ({ scene, text, accent, y = 802 }, g, acc) =>
  `<img src="${g}/${scene}.png" style="position:absolute;inset:0;width:1024px;height:1024px"><svg viewBox="0 0 1024 1024" style="position:absolute;inset:0;width:1024px;height:1024px">${seg(text, y, 132, 214, 38, acc[accent], 14)}</svg>`;

/** Тінь по краю для форми, яку вибирає лаунчер: темніє від кола назовні. r — радіус видимого кола у %. */
const rim = (r) => `background:radial-gradient(circle at 50% 50%,#0000 ${r * 0.84}%,#0005 ${r}%,#0008 ${r * 1.35}%)`;

const photoBg = ([hi, low], r) => `background:radial-gradient(circle at 50% 46%,${hi},${low} ${r}%)`;
const photo = ({ photo: name, up }, g, scale) =>
  `<img src="${g}/${name}.png" style="position:absolute;inset:0;width:1024px;height:1024px;transform:scale(${scale}) translateY(-${up}%)">`;

/** Іконка, як її видно: circle — кругла маска лаунчера, інакше — заокруглений квадрат. */
export const preview = (app, g, acc, circle = false) =>
  APPS[app].photo
    ? `<div style="position:relative;width:1024px;height:1024px;overflow:hidden;${photoBg(APPS[app].bg, 62)}">${photo(APPS[app], g, circle ? 0.9 : 1.02)}${layer(circle ? "" : "border-radius:230px;box-shadow:inset 0 0 0 3px #ffffff1c")}</div>`
    : APPS[app].simple
    ? `<div style="position:relative;width:1024px;height:1024px">${svg(APPS[app].simple)}${layer(circle ? "" : "border-radius:230px;box-shadow:inset 0 0 0 3px #ffffff1c")}</div>`
    : `<div style="position:relative;width:1024px;height:1024px;overflow:hidden;background:${glassBg(GLASS.dark)}">${layer(circle ? rim(50) : "border-radius:230px;box-shadow:inset 0 0 90px 10px #000c,inset 0 3px 4px #ffffff30")}${things(APPS[app], g, acc)}</div>`;

/** Файли для tauri icon: desktop (з тінню довкола), шари адаптивної іконки Android (видно центральні 72 з 108 dp). */
export const layers = (app, g, acc) => ({
  desktop: `<div style="position:absolute;left:62px;top:50px;width:900px;height:900px;border-radius:202px;filter:drop-shadow(0 14px 22px #0009) drop-shadow(0 0 10px #0007)"><div style="position:relative;width:1024px;height:1024px;transform-origin:0 0;transform:scale(${900 / 1024});border-radius:230px;overflow:hidden">${preview(app, g, acc)}</div></div>`,
  bg: APPS[app].photo ? layer(photoBg(APPS[app].bg, 42)) : APPS[app].simple ? layer("", svg(APPS[app].simple, "bg").replace('r="66%"', 'r="42%"')) : layer(`background:radial-gradient(60% 54% at 40% 25%,${GLASS.dark.top},${GLASS.dark.low})`) + layer(rim(100 / 3)),
  fg: APPS[app].photo ? photo(APPS[app], g, 0.62) : layer(`transform:scale(${APPS[app].simple && app !== "workspace" ? 0.72 : 0.64})`, APPS[app].simple ? svg(APPS[app].simple, "art") : things(APPS[app], g, acc)),
});
