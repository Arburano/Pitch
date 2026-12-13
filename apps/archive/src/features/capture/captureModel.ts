import type { CaptureInput, CreateResult, Project } from "@study/vault";
import type { PickedFile, SharePayload } from "../../platform";

/** Файл у формі: шлях для `Vault.createItem` і розмір для підпису. */
export interface DraftFile {
  path: string;
  name: string;
  mime?: string;
  size: number;
}

export interface Draft {
  text: string;
  files: DraftFile[];
}

export interface FormState extends Draft {
  note: string;
  /** `null` — «Тема автоматично». */
  projectId: string | null;
  skipVideo: boolean;
}

export type CaptureErrorKey = "clipboardEmpty" | "someFilesUnreadable";

export const hasLink = (text: string): boolean => /https?:\/\//i.test(text);

export const canSave = (text: string, fileCount: number, saving: boolean): boolean =>
  !saving && (text.trim() !== "" || fileCount > 0);

/** Вставка з буфера: порожній буфер — помилка, інакше дописується з нового рядка. */
export function mergePaste(
  current: string,
  clipboard: string | null | undefined,
): { text: string; error: CaptureErrorKey | null } {
  const value = clipboard?.trim() ?? "";
  if (value === "") return { text: current, error: "clipboardEmpty" };
  const base = current.trim();
  return { text: base === "" ? value : `${base}\n${value}`, error: null };
}

/** Після вибору файлів: `null` — нічого не змінюємо; інакше нова помилка (або її відсутність). */
export function attachOutcome(
  picked: number,
  added: number,
): { error: CaptureErrorKey | null } | null {
  if (picked === 0) return null;
  return { error: added < picked ? "someFilesUnreadable" : null };
}

/** `CaptureInput` зі стану форми. `note`, `projectId`, `skipVideo` пропускаються, коли порожні. */
export function buildInput(s: FormState): CaptureInput {
  const note = s.note.trim() === "" ? undefined : s.note;
  return {
    text: s.text,
    files: s.files.map((f) => ({
      path: f.path,
      name: f.name,
      ...(f.mime ? { mime: f.mime } : {}),
    })),
    ...(note === undefined ? {} : { note }),
    ...(s.projectId === null ? {} : { projectId: s.projectId }),
    ...(s.skipVideo && hasLink(s.text) ? { skipVideo: true } : {}),
  };
}

/** Чернетка Share-оболонки: `text`, інакше `subject`, інакше порожньо; розмір невідомий → 0. */
export function draftFromShare(p: SharePayload): Draft {
  return {
    text: p.text ?? p.subject ?? "",
    files: p.files.map((f) => ({
      path: f.path,
      name: f.name,
      ...(f.mime ? { mime: f.mime } : {}),
      size: f.size ?? 0,
    })),
  };
}

export const fromPicked = (f: PickedFile): DraftFile => ({ ...f });

export type SaveNotice = { kind: "saved" | "duplicate"; id: string };

export const saveNotice = (r: CreateResult): SaveNotice => ({
  kind: r.type === "duplicate" ? "duplicate" : "saved",
  id: r.item.id,
});

/** Чипи теми: порожньо, якщо тем немає; «авто» вибране, коли `projectId` не збігається з жодною. */
export function topicChips(
  projects: Pick<Project, "id" | "name">[],
  projectId: string | null,
): { id: string | null; label: string | null; selected: boolean }[] {
  if (projects.length === 0) return [];
  return [
    { id: null, label: null, selected: projectId === null },
    ...projects.map((p) => ({ id: p.id, label: p.name, selected: p.id === projectId })),
  ];
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
