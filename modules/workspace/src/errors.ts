/**
 * Типізована помилка модуля: `invalid` — погані дані, `not_found` — немає запису,
 * `conflict` — стан не дозволяє, `duplicate` — назва вже зайнята (проєкти: без регістру, серед
 * не видалених), `unsupported_repeat` — правило повтору поза підтримуваною підмножиною RRULE,
 * `template_overlap` — день тижня вже належить іншому шаблону дня, `forbidden` — агенту не можна
 * (використання застосунків, W8j).
 */
export type WorkspaceErrorCode =
  | "invalid"
  | "not_found"
  | "conflict"
  | "duplicate"
  | "unsupported_repeat"
  | "template_overlap"
  | "forbidden";

export class WorkspaceError extends Error {
  constructor(
    readonly code: WorkspaceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "WorkspaceError";
  }
}
