import { Sheet } from "@study/ui";
import type { Project } from "@study/vault";
import { type FormEvent, useState } from "react";
import { useI18n } from "../i18n";
import { useArchive } from "./data";

/** Шторка нової теми; `onCreated` отримує створену тему (напр. щоб додати її до запису). */
export function NewTopicSheet({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onCreated?(project: Project): void | Promise<void>;
}) {
  const { t } = useI18n();
  const { state, reload } = useArchive();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state.status !== "ready" || name.trim() === "") return;
    const project = await state.vault.createProject(name.trim(), {
      description: description.trim(),
    });
    await onCreated?.(project);
    await reload();
    setName("");
    setDescription("");
    onOpenChange(false);
  };

  const field =
    "t-body w-full rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline";
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("topics.new")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("topics.new.name")}
          aria-label={t("topics.new.name")}
          className={field}
        />
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("topics.new.description")}
          aria-label={t("topics.new.description")}
          rows={3}
          className={`${field} resize-none`}
        />
        <button
          type="submit"
          disabled={name.trim() === ""}
          className="t-label min-h-12 rounded-full bg-primary text-on-primary transition-state hover:opacity-90 disabled:opacity-40"
        >
          {t("topics.new.create")}
        </button>
      </form>
    </Sheet>
  );
}
