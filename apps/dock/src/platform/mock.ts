import { type Content, DIMS, type FileRef, kindOf, packVector } from "@study/search";
import { indexedDbStore } from "./store";
import type { DockPhone, DockPlatform, Root } from "./types";

/** Демо-бібліотека в браузері: намальовані знімки й «вектори» зі слів опису замість моделі. */
const NOW = Date.UTC(2026, 11, 30, 12);
const DAY = 86_400_000;
const MB = 1024 * 1024;

interface Demo {
  path: string;
  size: number;
  age: number;
  /** Про що файл — з цього рахуються демо-вектори. */
  about: string;
  scene?: number;
  text?: string;
  /** Спільний ключ у копій. */
  phash?: string;
  sha?: string;
  width?: number;
  /** Секунди між кадрами однієї серії. */
  burst?: number;
}

const photo = (n: number, over: Partial<Demo> = {}): Demo => ({
  path: `Фото/Карпати/IMG_20251214_11${30 + n}.jpg`,
  size: (3 + (n % 3)) * MB,
  age: 40 + n,
  about: "собака пес на снігу біля річки гори зима",
  scene: n,
  width: 4000,
  ...over,
});

const DEMO: Demo[] = [
  ...[0, 1, 2, 3, 4, 5].map((n) => photo(n)),
  photo(2, {
    path: "Downloads/IMG-WA0031.jpg",
    size: 210 * 1024,
    width: 1280,
    phash: "c2c2c2c2c2c2c2c2",
  }),
  photo(2, {
    path: "Downloads/IMG-WA0032.jpg",
    size: 90 * 1024,
    width: 640,
    phash: "c2c2c2c2c2c2c2c2",
  }),
  photo(2, { phash: "c2c2c2c2c2c2c2c2" }),
  photo(7, { path: "Фото/Море/sea_01.jpg", about: "море пляж захід сонця літо", burst: 0 }),
  photo(7, { path: "Фото/Море/sea_02.jpg", about: "море пляж захід сонця літо", burst: 20 }),
  photo(9, {
    path: "Фото/Screenshot_2025-11-02.png",
    about: "знімок екрана налаштування",
    age: 60,
  }),
  photo(11, {
    path: "Відео/похід.mp4",
    size: 900 * MB,
    about: "собака біжить по снігу річка відео",
  }),
  photo(13, { path: "Відео/кіт.mov", size: 40 * MB, about: "кіт грається вдома" }),
  {
    path: "Звуки/Запис 14.12.m4a",
    size: 4 * MB,
    age: 16,
    about: "розповідь про собаку на снігу біля річки",
  },
  { path: "Звуки/лекція.mp3", size: 60 * MB, age: 90, about: "лекція з фізики про електрику" },
  {
    path: "Документи/Карпати 2025.md",
    size: 4200,
    age: 14,
    about: "щоденник пес сніг річка",
    text: "Пес Бублик уперше побачив сніг і побіг уздовж річки.",
  },
  {
    path: "Документи/похід.pdf",
    size: 2 * MB,
    age: 20,
    about: "маршрут похід собака річка",
    text: "Маршрут уздовж ріки Прут, з собакою. Взяти повідець і воду.",
    sha: "p",
  },
  {
    path: "Downloads/похід (1).pdf",
    size: 2 * MB,
    age: 10,
    about: "маршрут похід собака річка",
    text: "Маршрут уздовж ріки Прут, з собакою. Взяти повідець і воду.",
    sha: "p",
  },
  { path: "Документи/бюджет.xlsx", size: 40_000, age: 5, about: "таблиця витрат і доходів" },
  { path: "Документи/karpaty-photos.zip", size: 300 * MB, age: 8, about: "архів фото карпати" },
  { path: "Downloads/setup-old.exe", size: 120 * MB, age: 200, about: "інсталятор програми" },
  { path: "Файли/проєкт.blend", size: 22 * MB, age: 3, about: "3d модель тіла" },
];

/** Мішок слів у вектор: спільні слова (за першими 4 літерами) дають схожість. */
function wordsVector(text: string): Int8Array {
  const v = new Array<number>(DIMS).fill(0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []) {
    let h = 7;
    for (const c of word.slice(0, 4)) h = (h * 31 + c.charCodeAt(0)) % 100_003;
    v[h % DIMS] = (v[h % DIMS] ?? 0) + 1;
  }
  return packVector(v);
}

function scene(k: number): string {
  const skies = [
    ["#27476e", "#c9d7ea"],
    ["#4a3560", "#f0b27a"],
    ["#1c3b4a", "#9fd3c7"],
    ["#32415c", "#e9ecf5"],
    ["#5a3b33", "#f3c98b"],
  ];
  const [top, bottom] = skies[k % skies.length] as string[];
  const x = 60 + ((k * 47) % 190);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="320" height="220" fill="url(#g)"/><circle cx="${270 - ((k * 61) % 200)}" cy="50" r="16" fill="#fff" opacity=".75"/><path d="M0 130 L${70 + k * 9} 70 L170 135 L250 ${80 + k * 5} L320 130 V220 H0Z" fill="#5d7190" opacity=".75"/><path d="M0 145 Q90 120 170 150 T320 140 V220 H0Z" fill="#e8eef6"/><g fill="#3a2a20" transform="translate(${x} 138)"><ellipse cx="22" cy="26" rx="22" ry="12"/><circle cx="46" cy="14" r="10"/><path d="M40 6l3-12 7 9zM2 22l-10-12 4 17zM8 34h5v18H8zM20 36h5v17h-5zM32 34h5v18h-5z"/></g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

let sharing = { search: true, fragments: false };

/** Один файл «з іншого пристрою», щоб показати спільну теку. */
function demoPeer(device: string): string {
  const vector = wordsVector("гори сніг пес");
  const record = {
    path: "Відпустка/Говерла на світанку.jpg",
    kind: "photo",
    model: "demo",
    size: 2_400_000,
    modified: NOW - 40 * DAY,
    vectors: [btoa(String.fromCharCode(...new Uint8Array(vector.buffer)))],
  };
  return `${JSON.stringify({ v: 1, device })}\n${JSON.stringify(record)}`;
}

/** Демо телефона: `?phone` у браузері. */
function mockPhone(roots: () => Root[]): DockPhone {
  let granted = false;
  return {
    granted: () => granted,
    request: () => {
      granted = true;
      globalThis.document?.dispatchEvent(new Event("visibilitychange"));
    },
    folderChoices: async () =>
      ["DCIM", "Download", "Documents"]
        .map((name) => ({ path: `/demo/${name}`, name }))
        .filter((c) => !roots().some((r) => r.path === c.path)),
    bin: async () => ({ count: 0, bytes: 0 }),
    restore: async () => 0,
    empty: async () => {},
  };
}

export function createMockPlatform(): DockPlatform {
  const onPhone = new URLSearchParams(globalThis.location?.search).has("phone");
  const gone = new Set<string>();
  let synced: string | null = null;
  let roots: Root[] = [{ path: "/demo", name: "Демо-бібліотека" }];
  const byPath = new Map(DEMO.map((d) => [`/demo/${d.path}`, d]));
  const ref = (path: string, d: Demo): FileRef => ({
    path,
    size: d.size,
    modified: NOW - d.age * DAY + (d.burst ?? 0) * 1000,
  });

  return {
    mock: true,
    // Окрема база на кожне відкриття: демо завжди починається з чистого стану.
    store: indexedDbStore(`ai-dock-demo-${Date.now()}`),
    embedder: {
      model: "demo",
      async read(file): Promise<Content> {
        const d = byPath.get(file.path);
        if (!d) throw new Error("missing");
        const kind = kindOf(file.path);
        return {
          vectors: [wordsVector(d.about)],
          ...(d.text ? { snippets: [d.text] } : {}),
          ...(d.sha ? { sha256: d.sha } : {}),
          ...(d.width ? { width: d.width, height: (d.width * 3) / 4 } : {}),
          ...(kind === "photo"
            ? { phash: d.phash ?? phashFor(file.path), taken: file.modified }
            : {}),
        };
      },
      query: async (text) => wordsVector(text),
      onDownload: () => () => {},
    },
    roots: async () => roots,
    addFolder: async (path) => {
      if (path) roots = [...roots, { path, name: path.split("/").pop() ?? path }];
      return roots;
    },
    sync: {
      folder: async () => synced,
      pick: async (path) => {
        synced = path ?? "/demo/Sync";
      },
      off: async () => {
        synced = null;
      },
      write: async () => {},
      read: async () => (synced ? [demoPeer(onPhone ? "computer" : "phone")] : []),
    },
    phone: onPhone ? mockPhone(() => roots) : null,
    removeFolder: async (path) => {
      roots = roots.filter((r) => r.path !== path);
      return roots;
    },
    scan: async () => ({
      files: roots.length
        ? [...byPath].filter(([p]) => !gone.has(p)).map(([p, d]) => ref(p, d))
        : [],
      offline: [],
    }),
    url: (path) => {
      const d = byPath.get(path);
      return d?.scene === undefined ? "" : scene(d.scene);
    },
    hash: async (path) => byPath.get(path)?.sha ?? path,
    trash: async (files) => {
      for (const f of files) gone.add(f.path);
      return [];
    },
    reveal: onPhone ? null : async () => {},
    agent: onPhone
      ? null
      : {
          sharing: async () => sharing,
          setSharing: async (value) => {
            sharing = value;
          },
          serve: () => () => {},
        },
    autostart: null,
  };
}

/** Різні знімки — далекі відбитки (усі 16 символів різні). */
function phashFor(path: string): string {
  let h = 2166136261;
  let out = "";
  for (let i = 0; i < 16; i++) {
    for (const c of `${i}${path}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    out += ((h >>> 7) & 15).toString(16);
  }
  return out;
}
