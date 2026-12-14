import type { TimerView } from "@study/workspace-module";
import { createContext, useContext } from "react";

export interface TimerTarget {
  taskId?: string;
  projectId?: string;
}

/**
 * Дії тайм-трекера для екранів (реалізує Shell): відкрити шторку старту, повний таймер,
 * пауза / продовження / стоп. `current` — результат `ws.timer.current` (перечитується після
 * кожної мутації); секунди тікають лише в ізольованих компонентах годинника.
 */
export interface TimerActions {
  current: TimerView | null;
  start(target?: TimerTarget): void;
  open(): void;
  pause(): void;
  resume(): void;
  stop(note?: string): Promise<boolean>;
}

export const TimerActionsContext = createContext<TimerActions>({
  current: null,
  start: () => {},
  open: () => {},
  pause: () => {},
  resume: () => {},
  stop: async () => false,
});

export const useTimerActions = () => useContext(TimerActionsContext);
