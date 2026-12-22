// Прості знаки в стилі «Stack» (Share-Archive, design/app-icon/2-stack.svg) і персонаж агента Workspace.
// Кожен знак — SVG у полі 1024×1024: bg — тло, art — малюнок.
const W = "#fff";
const L = "#a6a6a6";
const M = "#6f6f6f";
const D = "#3a3a3a";
const K = "#141414";
const r = (x, y, w, h, rad, c, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rad}" fill="${c}" ${more}/>`;

export const DARK = `<defs><radialGradient id="bg" cx="50%" cy="30%" r="80%"><stop offset="0" stop-color="#262626"/><stop offset=".55" stop-color="#121212"/><stop offset="1" stop-color="#000"/></radialGradient></defs><rect width="1024" height="1024" fill="url(#bg)"/>`;
/** Світло в центрі, темрява по боках. */
const night = (mid, deep, edge) =>
  `<defs><radialGradient id="bg" cx="50%" cy="48%" r="66%"><stop offset="0" stop-color="${mid}"/><stop offset=".42" stop-color="${deep}"/><stop offset="1" stop-color="${edge}"/></radialGradient></defs><rect width="1024" height="1024" fill="url(#bg)"/>`;
const NAVY = night("#2a4db4", "#122062", "#03061a");

const eyes = (cx, cy, gap, w, h, c = "#0d1540") =>
  [-1, 1].map((s) => `<rect x="${cx + s * gap - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="${w / 2}" fill="${c}"/><circle cx="${cx + s * gap + w * 0.12}" cy="${cy - h * 0.24}" r="${w * 0.2}" fill="#fff"/>`).join("");
const both = (x) => `${x}<g transform="matrix(-1 0 0 1 1024 0)">${x}</g>`;
const soft = (id, blur) => `<filter id="${id}" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="${blur}"/></filter>`;

export const SIMPLE = {
  archive: {
    bg: DARK,
    art: r(352, 290, 320, 300, 40, D) + r(322, 350, 380, 320, 44, M) + r(292, 420, 440, 330, 48, W) + r(352, 500, 220, 28, 14, K) + r(352, 560, 300, 28, 14, L) + r(352, 620, 180, 28, 14, L),
  },

  // Finance
  coin: {
    bg: DARK,
    art: `<circle cx="600" cy="452" r="178" fill="${D}"/><circle cx="548" cy="488" r="190" fill="${M}" stroke="#101010" stroke-width="20"/><circle cx="476" cy="540" r="206" fill="${W}" stroke="#101010" stroke-width="20"/>
<path d="M412 474c16-32 44-46 72-44 40 2 62 28 60 58-4 58-138 52-138 118 0 32 28 52 66 52 32 0 56-14 70-40M388 516h180M388 568h180" fill="none" stroke="${K}" stroke-width="30" stroke-linecap="round"/>`,
  },
  bars: { bg: DARK, art: r(302, 540, 116, 200, 36, M) + r(454, 420, 116, 320, 36, L) + r(606, 284, 116, 456, 36, W) },
  wallet: {
    bg: DARK,
    art: `${r(352, 296, 300, 220, 36, M)}${r(292, 376, 440, 360, 60, W)}${r(574, 492, 200, 128, 64, "#0f0f0f")}${r(592, 510, 164, 92, 46, L)}<circle cx="640" cy="556" r="20" fill="${K}"/>`,
  },
  ring: {
    bg: DARK,
    art: [
      [W, 0, 52],
      [L, 54, 78],
      [M, 80, 98],
    ]
      .map(([c, a, b]) => `<circle cx="512" cy="512" r="176" fill="none" stroke="${c}" stroke-width="92" pathLength="100" stroke-dasharray="${b - a} ${100 - b + a}" stroke-dashoffset="${-a}" transform="rotate(-90 512 512)"/>`)
      .join(""),
  },

  // Study
  book: {
    bg: DARK,
    art: `<path d="M262 372c0-22 16-38 38-38h424c22 0 38 16 38 38v322c0 22-16 38-38 38H300c-22 0-38-16-38-38z" fill="${M}"/>
<path d="M500 372c-56-44-126-56-180-52-14 1-24 12-24 26v300c0 15 12 26 27 25 60-4 122 8 177 50z" fill="${W}"/><path d="M524 372c56-44 126-56 180-52 14 1 24 12 24 26v300c0 15-12 26-27 25-60-4-122 8-177 50z" fill="${L}"/>
<path d="M352 430c30-1 62 5 92 18M352 506c30-1 62 5 92 18" stroke="${K}" stroke-width="26" stroke-linecap="round" fill="none"/>`,
  },
  cap: {
    bg: DARK,
    art: `<path d="M368 520v116c0 44 70 84 144 84s144-40 144-84V520z" fill="${M}"/><path d="M490 318 236 432c-20 9-20 35 0 44l254 114c14 6 30 6 44 0l254-114c20-9 20-35 0-44L534 318c-14-6-30-6-44 0z" fill="${W}" stroke="#101010" stroke-width="18"/><path d="M744 470v150" stroke="${L}" stroke-width="28" stroke-linecap="round"/><circle cx="744" cy="652" r="30" fill="${L}"/>`,
  },
  cards: {
    bg: DARK,
    art: `<g transform="rotate(14 560 520)">${r(436, 312, 280, 372, 48, M)}</g><g transform="rotate(-7 470 530)">${r(306, 326, 324, 420, 52, W, `stroke="#101010" stroke-width="18"`)}<path d="M396 636 468 436l72 200M422 576h92" fill="none" stroke="${K}" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/></g>`,
  },
  lesson: {
    bg: DARK,
    art: `${r(272, 296, 480, 320, 56, W)}<path d="M470 384v144c0 14 15 22 27 15l116-72c11-7 11-23 0-30l-116-72c-12-7-27 1-27 15z" fill="${K}"/>${r(272, 664, 268, 56, 28, L)}${r(568, 664, 184, 56, 28, M)}`,
  },

  // Workspace: персонаж агента
  firefly: {
    bg: NAVY,
    art: `<defs>${soft("b1", 60)}${soft("b2", 16)}<radialGradient id="f1" cx="42%" cy="30%" r="80%"><stop offset="0" stop-color="#fffdf0"/><stop offset=".5" stop-color="#ffeaa0"/><stop offset="1" stop-color="#ffb52e"/></radialGradient><linearGradient id="w1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbe7ff" stop-opacity=".95"/><stop offset="1" stop-color="#7fa2ff" stop-opacity=".35"/></linearGradient></defs>
<circle cx="512" cy="550" r="260" fill="#ffd45e" opacity=".5" filter="url(#b1)"/>
${both(`<ellipse cx="268" cy="470" rx="150" ry="84" transform="rotate(28 268 470)" fill="url(#w1)"/><path d="M448 366C436 300 400 262 352 250" stroke="#ffe9a6" stroke-width="20" stroke-linecap="round" fill="none"/><circle cx="346" cy="248" r="40" fill="#ffd45e" filter="url(#b2)"/><circle cx="346" cy="248" r="27" fill="#fff6cf"/>`)}
<path d="M512 336c126 0 206 92 206 208 0 126-90 214-206 214s-206-88-206-214c0-116 80-208 206-208z" fill="url(#f1)"/>${eyes(512, 536, 82, 56, 108)}`,
  },
  lantern: {
    bg: NAVY,
    art: `<defs>${soft("b3", 62)}${soft("b4", 14)}<radialGradient id="g1" cx="50%" cy="70%" r="75%"><stop offset="0" stop-color="#fffbe0"/><stop offset=".5" stop-color="#ffe07a"/><stop offset="1" stop-color="#ffab1f"/></radialGradient><radialGradient id="h1" cx="42%" cy="22%" r="90%"><stop offset="0" stop-color="#b4c9ff"/><stop offset=".5" stop-color="#6286f0"/><stop offset="1" stop-color="#2d49b8"/></radialGradient><linearGradient id="w2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e6eeff" stop-opacity=".9"/><stop offset="1" stop-color="#7fa2ff" stop-opacity=".3"/></linearGradient></defs>
<ellipse cx="512" cy="690" rx="230" ry="200" fill="#ffcf4d" opacity=".62" filter="url(#b3)"/>
${both(`<path d="M430 560C330 440 214 432 184 494c-28 60 60 156 246 128z" fill="url(#w2)"/>`)}
<path d="M362 560h300c18 150-52 268-150 268S344 710 362 560z" fill="url(#g1)"/>
${both(`<path d="M440 266c-6-46-34-74-72-82" stroke="#7f9ff5" stroke-width="20" stroke-linecap="round" fill="none"/><circle cx="364" cy="183" r="24" fill="#ffe07a"/>`)}
<path d="M512 236c128 0 214 84 214 194 0 116-92 196-214 196s-214-80-214-196c0-110 86-194 214-194z" fill="url(#h1)"/>${eyes(512, 440, 86, 72, 116, "#fff").replace(/<circle[^>]*>/g, "")}${[-1, 1].map((s) => `<rect x="${512 + s * 80 - 19}" y="410" width="38" height="66" rx="19" fill="#0d1540"/>`).join("")}`,
  },
  pixie: {
    bg: night("#3153bf", "#142468", "#03061a"),
    art: `<defs>${soft("b5", 64)}<radialGradient id="p1" cx="44%" cy="42%" r="72%"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#dbe6ff"/><stop offset="1" stop-color="#7d9cff"/></radialGradient><linearGradient id="w3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cfe0ff" stop-opacity=".85"/><stop offset="1" stop-color="#6f93ff" stop-opacity=".25"/></linearGradient></defs>
<circle cx="512" cy="560" r="250" fill="#a9c2ff" opacity=".55" filter="url(#b5)"/>
${both(`<path d="M372 560C250 380 150 372 140 446c-8 66 96 150 232 160z" fill="url(#w3)"/><path d="M380 620c-130-10-196 50-172 98 24 46 130 16 196-46z" fill="url(#w3)"/>`)}
<path d="M596 196c-22 62 8 108 56 164 44 52 70 108 70 176 0 128-92 216-210 216s-210-88-210-212c0-104 62-168 134-226 58-46 106-82 160-118z" fill="url(#p1)" stroke="#dbe6ff" stroke-width="6" stroke-linejoin="round"/>${eyes(512, 556, 80, 54, 104)}`,
  },
  spark: {
    bg: NAVY,
    art: `<defs>${soft("b8", 70)}<radialGradient id="k1" cx="42%" cy="34%" r="78%"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#e3ebff"/><stop offset="1" stop-color="#8ba8ff"/></radialGradient></defs>
<circle cx="512" cy="512" r="280" fill="#9dbaff" opacity=".6" filter="url(#b8)"/>
<path d="M512 206c24 0 40 16 50 44 34 98 114 178 212 212 28 10 44 26 44 50s-16 40-44 50c-98 34-178 114-212 212-10 28-26 44-50 44s-40-16-50-44c-34-98-114-178-212-212-28-10-44-26-44-50s16-40 44-50c98-34 178-114 212-212 10-28 26-44 50-44z" fill="url(#k1)" stroke="url(#k1)" stroke-width="60" stroke-linejoin="round"/>${eyes(512, 512, 74, 54, 104)}`,
  },
  glow: {
    bg: NAVY,
    art: `<defs>${soft("b6", 66)}${soft("b7", 14)}<radialGradient id="s1" cx="42%" cy="32%" r="80%"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#e6edff"/><stop offset="1" stop-color="#86a5ff"/></radialGradient></defs>
<circle cx="512" cy="560" r="270" fill="#8fb0ff" opacity=".6" filter="url(#b6)"/>
${both(`<path d="M452 372c-8-58-36-92-82-108" stroke="#cbd9ff" stroke-width="24" stroke-linecap="round" fill="none"/><circle cx="364" cy="262" r="42" fill="#ffd45e" filter="url(#b7)"/><circle cx="364" cy="262" r="30" fill="#fff0b3"/>`)}
<circle cx="512" cy="560" r="224" fill="url(#s1)"/>${eyes(512, 548, 84, 60, 116)}`,
  },
};

/** id градієнтів робимо унікальними, щоб кілька іконок жили на одній сторінці. */
let uid = 0;
export const svg = (name, part = "all") => {
  const { bg, art } = SIMPLE[name];
  const n = `u${uid++}_`;
  const body = (part === "art" ? "" : bg) + (part === "bg" ? "" : art);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" style="display:block;width:100%;height:100%">${body.replace(/id="/g, `id="${n}`).replace(/url\(#/g, `url(#${n}`)}</svg>`;
};
