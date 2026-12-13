import { ClipboardText, File as FileIcon, NotePencil, Paperclip, X } from "@phosphor-icons/react";
import { Chip } from "@study/ui";
import type { CaptureInput, CreateResult, Project } from "@study/vault";
import { type FormEvent, useState } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import type { PickedFiles } from "../../platform";
import { Row, SwitchRow } from "../../shared/list";
import { formatBytes } from "../settings/backupView";
import {
  attachOutcome,
  buildInput,
  type CaptureErrorKey,
  canSave,
  type Draft,
  errorMessage,
  fromPicked,
  hasLink,
  mergePaste,
  topicChips,
} from "./captureModel";

const ERROR_KEYS: Record<CaptureErrorKey, MessageKey> = {
  clipboardEmpty: "capture.clipboardEmpty",
  someFilesUnreadable: "capture.unreadable",
};

/** Одна форма «Зберегти в архів» для шторки з FAB і для Share. Зберігає через `Vault.createItem`. */
export function CaptureForm({
  initial = { text: "", files: [] },
  autofocus = false,
  projects,
  create,
  onSaved,
  pickFiles,
}: {
  initial?: Draft;
  autofocus?: boolean;
  /** Теми архіву для чипів; порожньо — чипів немає. */
  projects: Project[];
  /** `Vault.createItem`; `null`, поки архів не відкрито. */
  create: ((input: CaptureInput) => Promise<CreateResult>) | null;
  onSaved(result: CreateResult): void;
  /** Діалог файлів хоста; `null` — кнопки немає. */
  pickFiles?: (() => Promise<PickedFiles>) | null;
}) {
  const { t, locale } = useI18n();
  const [text, setText] = useState(initial.text);
  const [files, setFiles] = useState(initial.files);
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [skipVideo, setSkipVideo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const link = hasLink(text);
  const enabled = create !== null && canSave(text, files.length, saving);

  const paste = async () => {
    const clip = await navigator.clipboard?.readText().catch(() => null);
    const r = mergePaste(text, clip);
    setText(r.text);
    setError(r.error ? t(ERROR_KEYS[r.error]) : null);
  };

  const attach = async () => {
    if (!pickFiles) return;
    try {
      const { files: picked, skipped } = await pickFiles();
      const outcome = attachOutcome(picked.length + skipped, picked.length);
      if (!outcome) return;
      setFiles((f) => [...f, ...picked.map(fromPicked)]);
      setError(outcome.error ? t(ERROR_KEYS[outcome.error]) : null);
    } catch (e) {
      console.error(e);
      setError(t("capture.unreadable"));
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!create || !enabled) return;
    setSaving(true);
    setError(null);
    try {
      const r = await create(buildInput({ text, files, note, projectId, skipVideo }));
      onSaved(r);
    } catch (err) {
      console.error(err);
      setError(t("capture.notSaved", { error: errorMessage(err) }));
    } finally {
      setSaving(false);
    }
  };

  const chips = topicChips(projects, projectId);

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <textarea
        // biome-ignore lint/a11y/noAutofocus: the FAB sheet opens to type right away
        autoFocus={autofocus}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("capture.hint")}
        aria-label={t("capture.hint")}
        rows={4}
        className="t-body max-h-48 w-full resize-none rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline"
      />
      <div className="-mx-4 flex flex-col">
        <Row icon={ClipboardText} title={t("capture.paste")} onClick={paste} chevron={false} />
        {pickFiles && (
          <Row icon={Paperclip} title={t("capture.attach")} onClick={attach} chevron={false} />
        )}
        {files.map((f) => (
          <Row
            key={f.path}
            icon={FileIcon}
            title={<span className="block truncate">{f.name}</span>}
            subtitle={formatBytes(f.size, locale)}
            trailing={
              <button
                type="button"
                aria-label={t("capture.remove", { name: f.name })}
                onClick={() => setFiles((all) => all.filter((x) => x.path !== f.path))}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-high"
              >
                <X size={20} aria-hidden />
              </button>
            }
          />
        ))}
        {showNote ? (
          <div className="px-page py-1">
            <input
              // biome-ignore lint/a11y/noAutofocus: opened by the user's tap on "Add a note"
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("capture.noteHint")}
              aria-label={t("capture.noteHint")}
              className="t-body w-full rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline"
            />
          </div>
        ) : (
          <Row
            icon={NotePencil}
            title={t("capture.note")}
            onClick={() => setShowNote(true)}
            chevron={false}
          />
        )}
        {link && (
          <SwitchRow
            title={t("capture.skipVideo")}
            subtitle={t("capture.skipVideoHint")}
            checked={skipVideo}
            onChange={setSkipVideo}
          />
        )}
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <Chip
              key={c.id ?? "auto"}
              label={c.label ?? t("capture.autoTopic")}
              selected={c.selected}
              onClick={() => setProjectId(c.id)}
            />
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="t-preview text-error">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={!enabled}
        className="t-label min-h-12 rounded-full bg-primary text-on-primary transition-state hover:opacity-90 disabled:opacity-40"
      >
        {saving ? t("capture.saving") : t("capture.save")}
      </button>
    </form>
  );
}
