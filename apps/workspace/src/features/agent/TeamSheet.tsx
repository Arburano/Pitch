import { cn, Icon, Sheet } from "@study/ui";
import { AGENT_COLORS, type AgentColor, type AgentProfile } from "@study/workspace-module";
import { type FormEvent, useId, useState } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { errorMessage, useWorkspace } from "../../shared/data";
import { AgentAvatar } from "../../shared/Spark";
import { useTeam } from "../../shared/team";
import { ActionButton } from "../../shared/ui";
import { FileList } from "./FileList";

type Draft = Pick<AgentProfile, "name" | "role" | "instructions"> & {
  id: string | null;
  color: AgentColor;
};

/** Готові заготовки, щоб не починати з порожнього поля. */
const PRESETS = [
  { key: "coach", color: "red" },
  { key: "teacher", color: "yellow" },
  { key: "planner", color: "green" },
] as const;

/** «Команда і файли»: агенти (створити, змінити, поговорити) та файли, з якими вони працюють. */
export function TeamSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<Draft | null>(null);
  const close = () => {
    setDraft(null);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && close()}
      title={draft ? t(draft.id ? "team.edit" : "team.add") : t("team.title")}
      closeLabel={t("common.close")}
    >
      {open &&
        (draft ? (
          <Editor draft={draft} onChange={setDraft} onDone={() => setDraft(null)} />
        ) : (
          <Body onEdit={setDraft} onClose={close} />
        ))}
    </Sheet>
  );
}

function Body({ onEdit, onClose }: { onEdit(d: Draft): void; onClose(): void }) {
  const { t } = useI18n();
  const agent = useAgentUi();
  const team = useTeam();
  const talk = (id: string | null) => {
    onClose();
    agent.setAgentId(id);
    agent.open(null);
  };
  const row = (a: { id: string | null; name: string; role: string; color: string }) => (
    <li key={a.id ?? "main"} className="flex items-center gap-1 rounded-2xl bg-surface">
      <button
        type="button"
        onClick={() => talk(a.id)}
        aria-label={t("team.talk", { name: a.name })}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 text-left transition-state hover:bg-surface-high"
      >
        <AgentAvatar color={a.color} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="t-body truncate">{a.name}</span>
          <span className="t-meta truncate text-on-surface-muted">{a.role}</span>
        </span>
      </button>
      {a.id && (
        <button
          type="button"
          aria-label={t("team.editName", { name: a.name })}
          onClick={() => onEdit({ ...(team.find((x) => x.id === a.id) as AgentProfile) } as Draft)}
          className="mr-1 flex size-11 shrink-0 items-center justify-center rounded-full text-on-surface-muted hover:bg-surface-high"
        >
          <Icon name="edit" size={20} />
        </button>
      )}
    </li>
  );
  return (
    <div className="flex flex-col gap-5 px-1 pb-6">
      <section className="flex flex-col gap-2">
        <h3 className="t-section text-on-surface">{t("team.team")}</h3>
        <ul className="flex flex-col gap-1.5">
          {row({ id: null, name: t("team.main"), role: t("team.mainRole"), color: "blue" })}
          {team.map(row)}
        </ul>
        <ActionButton
          tone="secondary"
          icon="add"
          onClick={() =>
            onEdit({ id: null, name: "", role: "", instructions: "", color: "violet" })
          }
        >
          {t("team.add")}
        </ActionButton>
        <p className="t-meta text-on-surface-muted">{t("team.note")}</p>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="t-section text-on-surface">{t("agentFiles.title")}</h3>
        <FileList onClose={onClose} />
        <p className="t-meta text-on-surface-muted">{t("agentFiles.note")}</p>
      </section>
    </div>
  );
}

function Editor({
  draft,
  onChange,
  onDone,
}: {
  draft: Draft;
  onChange(d: Draft): void;
  onDone(): void;
}) {
  const { t } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const ids = useId();
  const [error, setError] = useState<string | null>(null);
  const run = async (id: string, input: unknown) => {
    setError(null);
    try {
      await mutate(id, input);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const { id, name, role, instructions, color } = draft;
    const body = { name, role, instructions, color };
    void run(id ? "ws.agent.update" : "ws.agent.add", id ? { id, ...body } : body);
  };
  const field = "t-body rounded-xl bg-surface px-4 outline-none placeholder:text-on-surface-muted";
  return (
    <form onSubmit={save} className="flex flex-col gap-3 px-1 pb-6">
      <div className="flex justify-center">
        <AgentAvatar color={draft.color} size={72} />
      </div>
      <div className="flex flex-wrap justify-center gap-1">
        {AGENT_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={t(`team.color.${c}` as MessageKey)}
            aria-pressed={draft.color === c}
            onClick={() => onChange({ ...draft, color: c })}
            className={cn(
              "flex size-11 items-center justify-center rounded-full",
              draft.color === c && "bg-surface-highest",
            )}
          >
            <AgentAvatar color={c} size={26} />
          </button>
        ))}
      </div>
      {!draft.id && (
        <div className="flex flex-wrap justify-center gap-2">
          {PRESETS.map((p) => (
            <ActionButton
              key={p.key}
              tone="outline"
              onClick={() =>
                onChange({
                  id: null,
                  color: p.color,
                  name: t(`team.preset.${p.key}.name`),
                  role: t(`team.preset.${p.key}.role`),
                  instructions: t(`team.preset.${p.key}.text`),
                })
              }
            >
              {t(`team.preset.${p.key}.name`)}
            </ActionButton>
          ))}
        </div>
      )}
      <label htmlFor={`${ids}-name`} className="t-label">
        {t("team.name")}
      </label>
      <input
        id={`${ids}-name`}
        value={draft.name}
        maxLength={40}
        onChange={(e) => onChange({ ...draft, name: e.target.value })}
        className={cn(field, "h-12")}
      />
      <label htmlFor={`${ids}-role`} className="t-label">
        {t("team.role")}
      </label>
      <input
        id={`${ids}-role`}
        value={draft.role}
        maxLength={120}
        onChange={(e) => onChange({ ...draft, role: e.target.value })}
        className={cn(field, "h-12")}
      />
      <label htmlFor={`${ids}-text`} className="t-label">
        {t("team.instructions")}
      </label>
      <textarea
        id={`${ids}-text`}
        value={draft.instructions}
        maxLength={4000}
        rows={6}
        onChange={(e) => onChange({ ...draft, instructions: e.target.value })}
        className={cn(field, "py-3")}
      />
      {error && <p className="t-meta text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <ActionButton tone="accent" type="submit" disabled={readOnly || !draft.name.trim()}>
          {t("team.save")}
        </ActionButton>
        <ActionButton tone="outline" onClick={onDone}>
          {t("common.back")}
        </ActionButton>
        {draft.id && (
          <ActionButton
            tone="outline"
            icon="delete"
            disabled={readOnly}
            onClick={() => {
              if (agent.agentId === draft.id) agent.setAgentId(null);
              void run("ws.agent.delete", { id: draft.id });
            }}
          >
            {t("team.delete")}
          </ActionButton>
        )}
      </div>
    </form>
  );
}
