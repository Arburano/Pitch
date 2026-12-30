import type { Connector, ConnectorKind, ConnectorTool } from "@study/agent-module";
import { cn, Icon } from "@study/ui";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { errorMessage, useWorkspace } from "../../shared/data";
import { ActionButton } from "../../shared/ui";

type Draft = {
  id?: string;
  name: string;
  kind: ConnectorKind;
  url: string;
  command: string;
  args: string;
  auto: string[];
  hasToken: boolean;
  token: string;
};

const EMPTY: Draft = {
  name: "",
  kind: "mcp-http",
  url: "",
  command: "",
  args: "",
  auto: [],
  hasToken: false,
  token: "",
};

const toDraft = (c: Connector): Draft => ({ ...c, args: c.args.join("\n"), token: "" });

/** «Конектори»: інші програми через MCP або CLI. Налаштування лишаються на цьому пристрої. */
export function ConnectorsSection() {
  const { t } = useI18n();
  const { connectors: host } = useWorkspace();
  const [list, setList] = useState<Connector[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    host?.list().then(setList, (e) => setError(errorMessage(e)));
  }, [host]);
  useEffect(reload, [reload]);
  if (!host) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="t-section text-on-surface">{t("connectors.title")}</h3>
      {draft ? (
        <Editor
          draft={draft}
          onChange={setDraft}
          onDone={() => {
            setDraft(null);
            reload();
          }}
        />
      ) : (
        <>
          <ul className="flex flex-col gap-1">
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setDraft(toDraft(c))}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface-high px-4 text-left transition-state hover:bg-surface-highest"
                >
                  <Icon name="cable" size={18} className="shrink-0 text-accent" />
                  <span className="t-body min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="t-meta text-on-surface-muted">
                    {t(`connectors.kind.${c.kind}`)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <ActionButton tone="secondary" icon="add" onClick={() => setDraft(EMPTY)}>
            {t("connectors.add")}
          </ActionButton>
        </>
      )}
      {error && <p className="t-meta text-danger">{error}</p>}
      <p className="t-meta text-on-surface-muted">{t("connectors.note")}</p>
    </section>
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
  const { connectors: host } = useWorkspace();
  const ids = useId();
  const [tools, setTools] = useState<ConnectorTool[] | null>(null);
  const [status, setStatus] = useState<{ error?: string; busy?: boolean }>({});
  if (!host) return null;
  const kinds: ConnectorKind[] = host.processes ? ["mcp-http", "mcp-stdio", "cli"] : ["mcp-http"];
  const persist = async (next: Draft) => {
    const { args, token, hasToken: _, ...rest } = next;
    const saved = await host.save(
      {
        ...rest,
        args: args
          .split("\n")
          .map((a) => a.trim())
          .filter(Boolean),
      },
      token ? token : undefined,
    );
    onChange(toDraft(saved));
    return saved;
  };
  const run = async (action: () => Promise<void>) => {
    setStatus({ busy: true });
    try {
      await action();
      setStatus({});
    } catch (e) {
      setStatus({ error: errorMessage(e) });
    }
  };
  const check = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const saved = await persist(draft);
      setTools(await host.tools(saved.id));
    });
  };
  const field = (key: "name" | "url" | "command", label: string, placeholder = "") => (
    <label className="flex flex-col gap-1">
      <span className="t-label">{label}</span>
      <input
        value={draft[key]}
        placeholder={placeholder}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange({ ...draft, [key]: e.target.value })}
        className="t-body h-12 rounded-xl bg-surface px-4 outline-none placeholder:text-on-surface-muted"
      />
    </label>
  );
  return (
    <form onSubmit={check} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={draft.kind === kind}
            onClick={() => onChange({ ...draft, kind })}
            className={cn(
              "t-label min-h-11 rounded-full px-4",
              draft.kind === kind ? "bg-surface-highest" : "bg-surface",
            )}
          >
            {t(`connectors.kind.${kind}`)}
          </button>
        ))}
      </div>
      {field("name", t("connectors.name"))}
      {draft.kind === "mcp-http" ? (
        <>
          {field("url", t("connectors.url"), "https://…/mcp")}
          <label className="flex flex-col gap-1">
            <span className="t-label">{t("connectors.token")}</span>
            <input
              type="password"
              value={draft.token}
              placeholder={draft.hasToken ? t("connectors.tokenSaved") : ""}
              autoComplete="off"
              onChange={(e) => onChange({ ...draft, token: e.target.value })}
              className="t-body h-12 rounded-xl bg-surface px-4 outline-none placeholder:text-on-surface-muted"
            />
          </label>
        </>
      ) : (
        <>
          {field("command", t("connectors.command"), draft.kind === "cli" ? "gh" : "npx")}
          <label htmlFor={`${ids}-args`} className="t-label">
            {t("connectors.args")}
          </label>
          <textarea
            id={`${ids}-args`}
            value={draft.args}
            rows={3}
            spellCheck={false}
            onChange={(e) => onChange({ ...draft, args: e.target.value })}
            className="t-body rounded-xl bg-surface px-4 py-3 outline-none"
          />
        </>
      )}
      {tools && (
        <fieldset className="flex flex-col gap-1">
          <legend className="t-label mb-1">{t("connectors.auto")}</legend>
          {tools.length === 0 && <p className="t-meta">{t("connectors.noTools")}</p>}
          {tools.map((tool) => (
            <label key={tool.name} className="flex min-h-11 items-center gap-3 rounded-xl px-2">
              <input
                type="checkbox"
                className="size-5 accent-accent"
                checked={draft.auto.includes(tool.name)}
                onChange={(e) => {
                  const auto = e.target.checked
                    ? [...draft.auto, tool.name]
                    : draft.auto.filter((n) => n !== tool.name);
                  void run(async () => {
                    await persist({ ...draft, auto });
                  });
                }}
              />
              <span className="flex min-w-0 flex-col">
                <span className="t-body truncate">{tool.name}</span>
                <span className="t-meta truncate text-on-surface-muted">{tool.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {status.error && <p className="t-meta text-danger">{status.error}</p>}
      <div className="flex flex-wrap gap-2">
        <ActionButton tone="accent" type="submit" disabled={status.busy || !draft.name.trim()}>
          {t("connectors.check")}
        </ActionButton>
        <ActionButton tone="outline" onClick={onDone}>
          {t("common.back")}
        </ActionButton>
        {draft.id && (
          <ActionButton
            tone="outline"
            icon="delete"
            onClick={() =>
              void run(async () => {
                await host.remove(draft.id as string);
                onDone();
              })
            }
          >
            {t("team.delete")}
          </ActionButton>
        )}
      </div>
    </form>
  );
}
