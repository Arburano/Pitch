/**
 * Чи пише агент сам (ранковий фокус, нічна пам'ять) — на цьому пристрої. Зберігається в
 * localStorage; типово увімкнено.
 */
const KEY = "workspace.agent.routines";
const listeners = new Set<() => void>();
const read = () => globalThis.localStorage?.getItem(KEY) !== "off";

export const agentRoutines = {
  enabled: (): boolean => read(),
  set(on: boolean): void {
    globalThis.localStorage?.setItem(KEY, on ? "on" : "off");
    for (const l of listeners) l();
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

/** Нічна пам'ять — з третьої ночі; ранковий фокус — з 8:00 до полудня. */
export function routinesDue(hour: number): { memory: boolean; morning: boolean } {
  return { memory: hour >= 3, morning: hour >= 8 && hour < 12 };
}
