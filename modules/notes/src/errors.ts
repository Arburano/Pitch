/**
 * Типізована помилка модуля: `invalid` — погані дані або шлях, `not_found` — немає нотатки/теки,
 * `conflict` — стан не дозволяє (тека не порожня, файл змінився з іншого пристрою, тека з такою
 * назвою в іншому регістрі вже є), `frontmatter_invalid` — front matter нотатки не розбирається,
 * тож теги/закріплення змінити не можна, `hidden_entries` — у теці є приховані файли.
 */
export class NotesError extends Error {
  constructor(
    readonly code: "invalid" | "not_found" | "conflict" | "frontmatter_invalid" | "hidden_entries",
    message: string,
  ) {
    super(message);
    this.name = "NotesError";
  }
}
