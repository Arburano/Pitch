import type { VaultFs } from "@study/vault";
import type { AgentLanguage } from "./types";

/**
 * Файли агента — звичайні markdown у теці нотаток `Agent/`, тож власник читає й править їх у
 * «Нотатках». `soul.md` — характер і правила ініціативи, `user.md` — хто власник (обидва пише лише власник),
 * `memory.md` — пам'ять (агент переписує вночі), `tools.md` — що агент уміє, `usage.md` — ліміти моделей,
 * `suggestions.md` — журнал запитів, `interests.md` — на що власник відгукується, `logs/` — журнал дня.
 */
export const AGENT_DIR = "Agent";
export const AGENT_FILES = {
  soul: "soul.md",
  user: "user.md",
  tools: "tools.md",
  memory: "memory.md",
  usage: "usage.md",
  suggestions: "suggestions.md",
  interests: "interests.md",
} as const;
export const logFile = (date: string) => `logs/${date}.md`;

/** Шляхи відносні до `Agent/`. */
export interface AgentFiles {
  read(path: string): Promise<string | null>;
  write(path: string, content: string): Promise<void>;
  /** Дописати рядок (файл створюється з заголовком `title`). */
  append(path: string, line: string, title: string): Promise<void>;
  /** Файли журналу (`logs/…`), новіші першими. */
  logs(): Promise<string[]>;
}

export function vaultAgentFiles(
  fs: VaultFs,
  root: string,
  /** Після запису — щоб «Нотатки» перечитали файл (шлях відносно кореня нотаток). */
  onWrite?: (path: string) => Promise<void>,
): AgentFiles {
  const abs = (path: string) => `${root.replace(/\/+$/, "")}/${AGENT_DIR}/${path}`;
  const read = async (path: string) =>
    (await fs.exists(abs(path))) ? fs.readText(abs(path)) : null;
  const write = async (path: string, content: string) => {
    const full = abs(path);
    await fs.mkdir(full.slice(0, full.lastIndexOf("/")));
    await fs.writeText(full, content);
    await onWrite?.(`${AGENT_DIR}/${path}`);
  };
  return {
    read,
    write,
    async logs() {
      return (await fs.list(abs("logs").replace(/\/$/, "")))
        .filter((e) => e.name.endsWith(".md"))
        .map((e) => `logs/${e.name}`)
        .sort()
        .reverse();
    },
    async append(path, line, title) {
      const prev = await read(path);
      await write(path, `${prev ?? `# ${title}\n\n`}${line}\n`);
    },
  };
}

const SOUL: Record<AgentLanguage, string> = {
  uk: `# Душа агента

Цей файл пишеш лише ти. Агент читає його перед кожною відповіддю.

## Хто я
Іскра — помічник у Pitch. Говорю коротко, прямо й дружньо.

## Ініціатива
- Вранці сам пишу, з чого почати день, і прив'язую це до цілей тижня.
- Якщо ціль тижня стоїть без задач, пропоную перший маленький крок.
- Коли задача переноситься вдруге, питаю, що заважає, і пропоную зменшити її.
- Не читаю мораль і не повторюю те саме двічі на день.
`,
  en: `# Agent soul

Only you write this file. The agent reads it before every reply.

## Who I am
Spark, the assistant in Pitch. Short, direct and friendly.

## Initiative
- In the morning I write what to start with and tie it to this week's goals.
- If a weekly goal has no tasks, I propose a first small step.
- When a task slips a second time, I ask what is in the way and offer to shrink it.
- No lecturing, and nothing repeated twice a day.
`,
};

const USER: Record<AgentLanguage, string> = {
  uk: `# Про мене

Напиши тут те, що агенти мають знати завжди. Цей файл читають, але не змінюють.

- Як мене звати:
- Чим займаюся:
- Коли прокидаюся й лягаю:
- Чого хочу досягти:
`,
  en: `# About me

Write what your agents should always know. They read this file but never change it.

- My name:
- What I do:
- When I wake up and go to bed:
- What I want to achieve:
`,
};

const MEMORY: Record<AgentLanguage, string> = {
  uk: "# Пам'ять агента\n\nПоки порожньо. Агент оновлює цей файл уночі.\n",
  en: "# Agent memory\n\nEmpty for now. The agent updates this file at night.\n",
};

export async function ensureAgentFiles(files: AgentFiles, language: AgentLanguage): Promise<void> {
  if ((await files.read(AGENT_FILES.soul)) === null)
    await files.write(AGENT_FILES.soul, SOUL[language]);
  if ((await files.read(AGENT_FILES.user)) === null)
    await files.write(AGENT_FILES.user, USER[language]);
  if ((await files.read(AGENT_FILES.memory)) === null)
    await files.write(AGENT_FILES.memory, MEMORY[language]);
}
