/**
 * Типізована помилка модуля: `invalid` — погані дані, `not_found` — немає запису,
 * `conflict` — стан не дозволяє, `unsupported_repeat` — правило повтору поза підтримуваною
 * підмножиною RRULE.
 */
export type WorkspaceErrorCode = "invalid" | "not_found" | "conflict" | "unsupported_repeat";

export class WorkspaceError extends Error {
  constructor(
    readonly code: WorkspaceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "WorkspaceError";
  }
}
