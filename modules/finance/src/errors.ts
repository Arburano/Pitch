/** Типізована помилка модуля: `invalid` — погані дані, `not_found` — немає запису, `conflict` — стан не дозволяє. */
export class FinanceError extends Error {
  constructor(
    readonly code: "invalid" | "not_found" | "conflict",
    message: string,
  ) {
    super(message);
    this.name = "FinanceError";
  }
}
