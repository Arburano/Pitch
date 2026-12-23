import { cn, Icon, IconButton } from "@study/ui";
import { type ReactNode, useEffect, useState } from "react";
import { aiErrorKind } from "../../shared/ai/client";
import { ensureAi } from "../../shared/ai/consent";
import { askAbout } from "../../shared/books/ai";
import { patchMark, QUOTE_KINDS, type QuoteKind, removeMark } from "../../shared/books/store";
import { addTextCard, cardOf, type MarkRow, removeCardsOf } from "../../shared/cards/cards";
import { type MessageKey, useT } from "../../shared/i18n";
import { BigButton } from "../../shared/ui/Big";
import { TextButton } from "../../shared/words/WordCard";
import { MARK_BG } from "./BookText";

/** Чотири кольори виділення. Обраний підписаний завжди, решта — на широкому екрані. */
export function KindPicker({
  value,
  onPick,
}: {
  value: QuoteKind | null;
  onPick: (kind: QuoteKind) => void;
}) {
  const t = useT();
  return (
    <div className="flex gap-1.5">
      {QUOTE_KINDS.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === null ? undefined : value === k}
          // Кнопка не забирає виділення тексту.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(k)}
          className={cn(
            "min-h-11 min-w-0 flex-auto rounded-md px-2 t-label-sm font-semibold transition-state",
            value === null || value === k
              ? cn(MARK_BG[k], "text-on-mark")
              : "bg-surface-high text-on-surface-variant",
          )}
        >
          {t(`books.kinds.${k}`)}
        </button>
      ))}
    </div>
  );
}

/** Виділена цитата: вид, нотатка, картка для повторення. */
export function MarkCard({
  mark,
  startEditing,
  ai,
  onChanged,
  onClose,
  className,
}: {
  mark: MarkRow;
  startEditing?: boolean;
  /** Цю книгу можна показувати Gemini. */
  ai: boolean;
  onChanged: () => void | Promise<void>;
  onClose: () => void;
  className?: string;
}) {
  const t = useT();
  const [mode, setMode] = useState<"view" | "note" | "card">(startEditing ? "note" : "view");
  const [note, setNote] = useState(mark.note ?? "");
  const [inCards, setInCards] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  useEffect(() => {
    let alive = true;
    cardOf(mark.id)
      .then((c) => alive && setInCards(c !== null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [mark.id]);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch {
      setError("books.saveFailed");
    }
  };

  return (
    <section className={cn("flex flex-col gap-4 rounded-lg bg-surface p-4", className)}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <KindPicker
            value={mark.kind as QuoteKind}
            onPick={(kind) => void act(() => patchMark(mark.id, { kind }))}
          />
        </div>
        <IconButton icon="close" label={t("common.close")} onClick={onClose} />
      </div>
      {mode === "note" ? (
        <Editor
          label={t("books.note")}
          value={note}
          onChange={setNote}
          onSave={() =>
            void act(async () => {
              await patchMark(mark.id, { note: note.trim() || null });
              setMode("view");
            })
          }
          onCancel={() => {
            setNote(mark.note ?? "");
            setMode("view");
          }}
        />
      ) : mode === "card" ? (
        <CardForm
          mark={mark}
          ai={ai}
          onCancel={() => setMode("view")}
          onSave={(front, back) =>
            void act(async () => {
              await addTextCard({ kind: "mark", refId: mark.id, front, back });
              setInCards(true);
              setMode("view");
            })
          }
        />
      ) : (
        <>
          {mark.note && <p className="whitespace-pre-line t-body-lg">{mark.note}</p>}
          <div className="flex items-center gap-2">
            {inCards ? (
              <button
                type="button"
                onClick={() =>
                  void act(async () => {
                    await removeCardsOf(mark.id);
                    setInCards(false);
                  })
                }
                className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-btn t-label-lg text-accent"
              >
                <Icon name="check" />
                {t("words.inCards")}
              </button>
            ) : (
              <BigButton
                className="min-w-0 flex-[1.8] px-1 whitespace-nowrap"
                onClick={() => setMode("card")}
              >
                {t("books.makeCard")}
              </BigButton>
            )}
            <BigButton tone="quiet" className="min-w-0 flex-1 px-2" onClick={() => setMode("note")}>
              {mark.note ? t("books.editNote") : t("books.addNote")}
            </BigButton>
            <IconButton
              icon="delete"
              label={t("books.removeMark")}
              onClick={() =>
                void act(async () => {
                  await removeMark(mark.id);
                  onClose();
                })
              }
            />
          </div>
        </>
      )}
      {error && (
        <p className="t-body-md text-error" role="alert">
          {t(error)}
        </p>
      )}
    </section>
  );
}

/** Лице й зворот підказуються з виду цитати; обидва можна змінити. */
function CardForm({
  mark,
  ai,
  onSave,
  onCancel,
}: {
  mark: MarkRow;
  ai: boolean;
  onSave: (front: string, back: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const quote = mark.quote ?? "";
  const asks = mark.note?.trim().endsWith("?") || mark.kind === "question";
  const [front, setFront] = useState(mark.kind === "term" ? quote : asks ? (mark.note ?? "") : "");
  const [back, setBack] = useState(mark.kind === "term" ? (mark.note ?? "") : quote);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function suggest() {
    if (!(await ensureAi())) return;
    setAsking(true);
    setError(null);
    try {
      setFront(await askAbout(quote, mark.note));
    } catch (e) {
      setError(`ai.errors.${aiErrorKind(e)}`);
    } finally {
      setAsking(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(front.trim(), back.trim());
      }}
    >
      <Area label={t("books.cardFront")} value={front} onChange={setFront} rows={2} autoFocus />
      {ai && quote && (
        <TextButton className="self-start" disabled={asking} onClick={() => void suggest()}>
          {t(asking ? "books.suggesting" : "books.suggest")}
        </TextButton>
      )}
      {error && (
        <p className="t-body-md text-error" role="alert">
          {t(error)}
        </p>
      )}
      <Area label={t("books.cardBack")} value={back} onChange={setBack} rows={3} />
      <div className="flex items-center gap-4">
        <BigButton type="submit" className="flex-1" disabled={!front.trim() || !back.trim()}>
          {t("books.saveCard")}
        </BigButton>
        <TextButton onClick={onCancel}>{t("books.cancel")}</TextButton>
      </div>
    </form>
  );
}

export function Editor({
  label,
  value,
  onChange,
  onSave,
  onCancel,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <Area label={label} value={value} onChange={onChange} rows={3} autoFocus />
      <div className="flex items-center gap-4">
        <BigButton type="submit" className="flex-1">
          {t("books.save")}
        </BigButton>
        <TextButton onClick={onCancel}>{t("books.cancel")}</TextButton>
      </div>
    </form>
  );
}

function Area({
  label,
  value,
  onChange,
  rows,
  autoFocus,
}: {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  rows: number;
  autoFocus?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="t-body-md text-on-surface-variant">{label}</span>
      <textarea
        // biome-ignore lint/a11y/noAutofocus: поле відкрили кнопкою саме щоб писати
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        className="w-full resize-y rounded-md bg-surface-high p-3 t-body-lg outline-none focus-visible:outline-2 focus-visible:outline-accent"
      />
    </label>
  );
}
