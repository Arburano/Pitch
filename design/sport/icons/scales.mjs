// Електронні ваги рівно згори: скло, чотири електроди й табло. tile(...) повертає HTML квадрата 1024×1024.
import { digits } from "./digits.mjs";

const GLASS = {
  white: { top: "#ffffff", low: "#dfe2e5", edge: "#ffffff", shade: "#b9bec4", ink: "#17191c", metal: ["#f6f7f8", "#a9afb6"] },
  dark: { top: "#3b4046", low: "#1b1d20", edge: "#6b7077", shade: "#08090a", ink: "#ff6410", metal: ["#d9dde1", "#6d7379"] },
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
export function tile({ glass, window: win = false, image, pads, r = 104, num = [768, 146, 236, 42], ink, text = "61.50" }) {
  const g = GLASS[glass];
  const [y, w, h, t] = num;
  const color = ink ?? (win ? "#ff6410" : g.ink);
  const lit = color === "#ff6410" && (win || glass === "dark") ? 14 : 0;
  return `<div style="position:relative;width:1024px;height:1024px;overflow:hidden;background:radial-gradient(90% 80% at 35% 12%,${g.top},${g.low})">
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
