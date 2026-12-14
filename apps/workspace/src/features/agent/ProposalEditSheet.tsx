import type { ProposalView } from "@study/agent-module";
import type { FolderNode } from "@study/notes-module";
import { Sheet } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { APPLY_EDITED } from "../../shared/agentHost";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { flattenFolders } from "../../shared/notesFormat";
import { ActionButton } from "../../shared/ui";
import { addInputOf, ProposalTaskEditor } from "../task/TaskEditor";

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * «Змінити» пропозицію: редактор цілі (шторка задачі або форма нотатки) з полями з пропозиції.
 * «Зберегти» виконує команду зі зміненим входом як дію користувача й позначає пропозицію
 * застосованою (`agent.proposal.applyEdited`). Закрити без збереження — пропозиція чекає далі.
 */
export function ProposalEditSheet({
  proposal,
  onClose,
}: {
  proposal: ProposalView | null;
  onClose(): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const agent = useAgentUi();
  const apply = async (input: Record<string, unknown>) => {
    if (!proposal) return;
    await mutate(APPLY_EDITED, { id: proposal.id, input });
  };
  const done = (text: string) => {
    onClose();
    agent.notice(text);
  };
  const isNote = proposal?.command === "notes.create";
  return (
    <Sheet
      open={proposal !== null}
      onOpenChange={(o) => !o && onClose()}
      title={t(isNote ? "agent.edit.noteTitle" : "agent.edit.taskTitle")}
      closeLabel={t("common.close")}
    >
      {proposal?.command === "ws.task.add" && (
        <ProposalTaskEditor
          key={proposal.id}
          input={obj(proposal.input)}
          onSubmit={(d) => apply(addInputOf(d))}
          onDone={done}
          onClose={onClose}
        />
      )}
      {proposal && isNote && (
        <NoteDraftForm
          key={proposal.id}
          input={obj(proposal.input)}
          onSubmit={apply}
          onDone={done}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function NoteDraftForm({
  input,
  onSubmit,
  onDone,
  onClose,
}: {
  input: Record<string, unknown>;
  onSubmit(input: Record<string, unknown>): Promise<void>;
  onDone(text: string): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const tree = useCommand<FolderNode>("notes.folder.list", {});
  const [folder, setFolder] = useState(typeof input.folder === "string" ? input.folder : "");
  const [title, setTitle] = useState(typeof input.title === "string" ? input.title : "");
  const [body, setBody] = useState(typeof input.body === "string" ? input.body : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const folders = tree.data ? flattenFolders(tree.data).map((f) => f.node.path) : [];
  if (folder && !folders.includes(folder)) folders.push(folder);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        folder,
        title: title.trim(),
        body,
        ...(Array.isArray(input.tags) ? { tags: input.tags } : {}),
      });
      onDone(t("agent.edit.applied"));
    } catch (err) {
      console.error("workspace: applying the edited proposal failed", err);
      setError(err instanceof ReadOnlyError ? t("readonly.error") : errorMessage(err));
      setBusy(false);
    }
  };

  const field = "t-body w-full rounded-xl bg-bg px-4 outline-none focus:ring-accent";
  const label = "t-caption tracking-wide text-on-surface-muted uppercase";
  return (
    <form onSubmit={save} className="flex flex-col gap-2 px-1 pb-6">
      <label htmlFor={`${ids}-folder`} className={label}>
        {t("agent.edit.folder")}
      </label>
      <select
        id={`${ids}-folder`}
        value={folder}
        onChange={(e) => setFolder(e.target.value)}
        className={`${field} h-12`}
      >
        <option value="" className="bg-surface">
          {t("notes.vault")}
        </option>
        {folders
          .filter((f) => f)
          .map((f) => (
            <option key={f} value={f} className="bg-surface">
              {f}
            </option>
          ))}
      </select>
      <label htmlFor={`${ids}-title`} className={`${label} pt-3`}>
        {t("agent.edit.name")}
      </label>
      <input
        id={`${ids}-title`}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        className={`${field} h-12`}
      />
      <label htmlFor={`${ids}-body`} className={`${label} pt-3`}>
        {t("agent.edit.body")}
      </label>
      <textarea
        id={`${ids}-body`}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={8}
        className={`${field} resize-y py-3`}
      />
      {error && (
        <p role="alert" className="t-body text-danger">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2.5">
        <ActionButton tone="outline" size="lg" className="flex-1" onClick={onClose}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton
          tone="accent"
          size="lg"
          type="submit"
          disabled={busy || !title.trim()}
          className="flex-[1.5]"
        >
          {t("agent.edit.save")}
        </ActionButton>
      </div>
    </form>
  );
}
