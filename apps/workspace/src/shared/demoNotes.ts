import type { MemoryFs } from "@study/vault";

/**
 * Демо-сховище нотаток браузерної версії (макет «Нотатки»): звичайні `.md` з YAML front matter,
 * дати — відносно «зараз». Пишеться лише в порожнє сховище (перший запуск).
 */
interface DemoNote {
  path: string;
  /** Днів тому й час (місцевий). */
  ago: number;
  at: string;
  tags: string[];
  pinned?: boolean;
  body: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

function localDay(now: Date, ago: number): Date {
  const d = new Date(now);
  d.setDate(d.getDate() - ago);
  return d;
}

function isoAt(now: Date, ago: number, at: string): string {
  const d = localDay(now, ago);
  const [h, m] = at.split(":").map(Number);
  d.setHours(h ?? 12, m ?? 0, 0, 0);
  // Не в майбутньому: «сьогодні о 11:42» уранці стає «щойно».
  return new Date(Math.min(d.getTime(), now.getTime() - 60_000)).toISOString();
}

const dayName = (now: Date, ago: number) => {
  const d = localDay(now, ago);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function notes(now: Date): DemoNote[] {
  return [
    {
      path: "Minecraft Rust/Архітектура.md",
      ago: 1,
      at: "21:10",
      tags: ["minecraft-rust", "архітектура"],
      pinned: true,
      body: `Воксельний рушій на Rust: сервер авторитарний, клієнт лише малює. Світ ділиться на чанки 16×16×256, формат — [[Формат чанків]].

## Модулі

- \`world\` — генерація й збереження чанків
- \`net\` — handshake, пакети, тік 20 Гц
- \`render\` — меші, освітлення

\`\`\`rust
pub trait ChunkGenerator {
    fn generate(&self, pos: ChunkPos, seed: u64) -> Chunk;
}
\`\`\`

## Тік-цикл

| Система | Частота | Потік |
| --- | --- | --- |
| Фізика | 20 Гц | сервер |
| Генерація чанків | за потребою | пул |
| Рендер | 60 FPS | клієнт |

> Клієнт ніколи не змінює світ сам — лише надсилає наміри.
`,
    },
    {
      path: "Minecraft Rust/Формат чанків.md",
      ago: 0,
      at: "11:42",
      tags: ["minecraft-rust", "формат", "світ"],
      pinned: true,
      body: `Чанк — колонка **16×16×256** блоків. Зберігаємо чанки у region-файлах по 32×32; загальна схема — в [[Архітектура]], ідеї на потім — у [[Ідеї]].

## Структура

- позиція \`pos\` — два \`i32\`
- блоки — \`u16\` на кожен
- [x] описати заголовок region-файлу
- [ ] додати біоми

\`\`\`rust
// 16 × 16 × 256 блоків
pub struct Chunk {
    pub pos: ChunkPos,
    pub blocks: [u16; 65536],
    pub light: Vec<u8>,
}
\`\`\`

## Розмір на диску

| Поле | Тип | Байт |
| --- | --- | --- |
| \`pos\` | i32 × 2 | 8 |
| \`blocks\` | u16 × 65536 | 131 072 |
| \`light\` | u8 × 32768 | 32 768 |

Стиснення — RLE по стовпцях, див. [[Архітектура]]. #minecraft-rust
`,
    },
    {
      path: "Minecraft Rust/Ідеї.md",
      ago: 4,
      at: "22:05",
      tags: ["minecraft-rust", "ідеї"],
      body: `Біоми через шум температури й вологості; водоспади; нічні події.

- генерація чанків у фоновому пулі потоків
- стиснення бачу за [[Формат чанків]], але з LZ4
- [[Шум Перліна]] — розписати октави окремою нотаткою
`,
    },
    {
      path: "Minecraft Rust/Світ/Біоми.md",
      ago: 6,
      at: "20:30",
      tags: ["minecraft-rust", "світ"],
      body: "Пустеля, ліс, тундра. Межі біомів згладжуються на 8 блоків.\n",
    },
    {
      path: "Minecraft Rust/Світ/Печери.md",
      ago: 7,
      at: "19:15",
      tags: ["minecraft-rust", "світ"],
      body: "3D-шум поверх висоти; поріг 0.55. Див. [[Ідеї]].\n",
    },
    {
      path: "Minecraft Rust/Сервер/Протокол.md",
      ago: 5,
      at: "18:40",
      tags: ["minecraft-rust", "мережа"],
      body: `Handshake: версія, нік, seed світу. Далі — пакети чанків ([[Формат чанків]]).

1. клієнт → \`Hello { version }\`
2. сервер → \`Welcome { seed, spawn }\`
3. сервер → чанки навколо спавну
`,
    },
    {
      path: "Minecraft Rust/Бенчмарки/Рендер чанків.md",
      ago: 3,
      at: "23:00",
      tags: ["minecraft-rust", "бенчмарк"],
      body: "Greedy meshing: 4.1 мс → 1.3 мс на чанк. Без нього — 60 FPS лише до 8 чанків.\n",
    },
    {
      path: "Ремонт/Матеріали.md",
      ago: 2,
      at: "13:20",
      tags: ["ремонт"],
      body: `- [x] шпаклівка
- [x] ґрунтовка
- [ ] ламінат 18 м²
- [ ] плінтус 16 м
`,
    },
    {
      path: "Ремонт/Ламінат.md",
      ago: 3,
      at: "10:00",
      tags: ["ремонт"],
      body: "Клас 33, 8 мм, фаска з чотирьох боків. Підкладка — 3 мм. Порівняти в [[Матеріали]].\n",
    },
    {
      path: "Ремонт/Кошторис.md",
      ago: 9,
      at: "17:45",
      tags: ["ремонт", "гроші"],
      body: "| Що | Сума |\n| --- | --- |\n| Ламінат | 7 200 |\n| Фарба | 2 100 |\n| Робота | 9 000 |\n",
    },
    {
      path: "Навчання/Неправильні дієслова.md",
      ago: 5,
      at: "08:30",
      tags: ["англійська"],
      body: "**go — went — gone**, **take — took — taken**. Повторювати по 10 хвилин щодня.\n",
    },
    {
      path: "Навчання/Rust — володіння.md",
      ago: 12,
      at: "21:00",
      tags: ["rust", "навчання"],
      body: "Кожне значення має одного власника. Позичання: багато `&T` або один `&mut T`.\n",
    },
    {
      path: "Огляди/Тиждень 7–13 грудня.md",
      ago: 0,
      at: "09:00",
      tags: ["огляд", "тиждень"],
      body: `Виконано **21 із 27** задач — на 4 більше, ніж минулого тижня. Основний час пішов на **«Minecraft Rust»**: закрито чанки Перліна, лишився handshake. Деталі — [[Формат чанків]].

## Фокус по проєктах

- Minecraft Rust — 9.5 г
- Ремонт кімнати — 6 г
- Англійська B2 — 3.5 г

Записав [[Формат чанків]] і handshake. Що далі — у [[Ідеї]].
`,
    },
    {
      path: "Огляди/Тиждень 30 листопада – 6 грудня.md",
      ago: 7,
      at: "18:00",
      tags: ["огляд", "тиждень"],
      body: "Виконано **17 із 24** задач. Почали [[Архітектура]] і ремонт.\n",
    },
    {
      path: `Щоденник/${dayName(now, 2)}.md`,
      ago: 2,
      at: "23:10",
      tags: ["щоденник"],
      body: "Ввечері довго возився з чанками: шви між регіонами. Завтра — [[Формат чанків]].\n",
    },
    {
      path: `Щоденник/${dayName(now, 1)}.md`,
      ago: 1,
      at: "22:40",
      tags: ["щоденник"],
      body: "Закінчив шпаклівку. Тренування — ноги.\n",
    },
    {
      path: "Вхідні/Ідеї.md",
      ago: 1,
      at: "08:15",
      tags: ["ідеї"],
      body: "Подкаст про ремонт своїми руками; кавоварка на роботу.\n",
    },
    {
      path: "Вхідні/Стаття про ECS.md",
      ago: 3,
      at: "12:00",
      tags: ["rust"],
      body: "[Specs і Bevy ECS](https://bevyengine.org/learn/) — порівняння архетипів і sparse set.\n",
    },
  ];
}

function serialize(n: DemoNote, now: Date): string {
  const ts = isoAt(now, n.ago, n.at);
  const lines = [
    "---",
    `created: ${ts}`,
    `updated: ${ts}`,
    `tags: [${n.tags.join(", ")}]`,
    ...(n.pinned ? ["pinned: true"] : []),
    "---",
    "",
  ];
  return `${lines.join("\n")}${n.body}`;
}

/** Записати демо-сховище в `root` (теки створюються разом із файлами). */
export async function seedDemoVault(fs: MemoryFs, root: string, now = new Date()): Promise<void> {
  for (const n of notes(now)) await fs.seed(`${root}/${n.path}`, serialize(n, now));
  for (const empty of ["Minecraft Rust/Сервер", "Навчання"]) await fs.mkdir(`${root}/${empty}`);
}

/** Назва нотатки з шляху: `A/B/Назва.md` → `Назва`. */
export function noteTitleOf(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.md$/i, "");
}
