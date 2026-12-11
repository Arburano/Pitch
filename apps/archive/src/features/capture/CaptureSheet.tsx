import { ClipboardText } from "@phosphor-icons/react";
import { Sheet } from "@study/ui";
import { type FormEvent, useState } from "react";
import { useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";

/** Лист «Зберегти в архів» (FAB «+»): посилання або текст, нотатка, біла кнопка «Зберегти». */
export function CaptureSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { t } = useI18n();
  const { state, saved } = useArchive();
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const paste = async () => {
    const clip = await navigator.clipboard?.readText().catch(() => "");
    if (clip) setText((v) => (v.trim() === "" ? clip : `${v}\n${clip}`));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state.status !== "ready" || text.trim() === "") return;
    setBusy(true);
    try {
      const r = await state.vault.createItem({ text, ...(note.trim() ? { note } : {}) });
      setText("");
      setNote("");
      setNotice(r.type === "duplicate" ? t("capture.duplicate") : t("capture.saved"));
      if (r.type === "created") {
        onOpenChange(false);
        void saved();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(v) => {
        setNotice(null);
        onOpenChange(v);
      }}
      title={t("capture.title")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("capture.hint")}
          aria-label={t("capture.hint")}
          rows={4}
          className="t-body w-full resize-none rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline"
        />
        <button
          type="button"
          onClick={paste}
          className="t-label flex w-fit items-center gap-2 rounded-full border border-outline-variant px-4 py-2 text-on-surface transition-state hover:bg-surface-high"
        >
          <ClipboardText size={20} aria-hidden />
          {t("capture.paste")}
        </button>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("capture.note")}
          aria-label={t("capture.note")}
          className="t-body w-full rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline"
        />
        {notice && <p className="t-preview text-on-surface-variant">{notice}</p>}
        <button
          type="submit"
          disabled={busy || text.trim() === ""}
          className="t-label min-h-12 rounded-full bg-primary text-on-primary transition-state hover:opacity-90 disabled:opacity-40"
        >
          {t("capture.save")}
        </button>
      </form>
    </Sheet>
  );
}
