import type { QuickStageId } from "@study/core";

export interface StageProps {
  /** Скільки відповідей уже було: від цього залежать завади. */
  answered: number;
  onAnswer: (right: boolean) => void;
}
export const STAGE_ICONS: Record<QuickStageId, string> = {
  attention: "center_focus_strong",
  memory: "neurology",
  logic: "extension",
  speed: "bolt",
};
/** Кожен етап — у своєму кольорі, тож видно, що почалося інше. */
export const STAGE_WORLDS: Record<QuickStageId, "blue" | "red" | "yellow" | "green"> = {
  attention: "blue",
  memory: "red",
  logic: "yellow",
  speed: "green",
};
