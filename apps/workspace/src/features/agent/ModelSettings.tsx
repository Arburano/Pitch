import type { ModelOption, ModelsList, Thread } from "@study/agent-module";
import { cn, Icon, Sheet } from "@study/ui";
import { type FormEvent, type ReactNode, useId, useState, useSyncExternalStore } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { clockOf, updatedOf } from "../../shared/agentFormat";
import { geminiKeyStore, groqKeyStore, type KeyStore } from "../../shared/agentHost";
import { errorMessage, useCommand, useWorkspace } from "../../shared/data";
import { ActionButton } from "../../shared/ui";

/**
 * Вибір моделі агента (W8a, SCREENS §24, макет 30): модель чату, фонова модель, список з API
 * Gemini (кеш 7 днів, без мережі — вбудований), експериментальні, ключі. Плюс чип моделі в
 * шапці розмови й шторка «Модель розмови» (`agent.thread.set-model`). Лише безкоштовні моделі.
 */

const useModels = () => useCommand<ModelsList>("agent.models.list", { refresh: false });

const providerName = (p: string) => (p === "groq" ? "Groq" : "Gemini");

const useHasKey = (store: KeyStore) => useSyncExternalStore(store.subscribe, store.has);

/** Чипи рядка моделі: «безкоштовно», «10/хв», «250/день», «сьогодні 37», «до 17:00». */
function Limits({ m }: { m: ModelOption }) {
  const { t, locale } = useI18n();
  const until = clockOf(m.blockedUntil ?? undefined, locale);
  const chip = (text: string, tone: "accent" | "plain" | "warn" = "plain") => (
    <span
      key={text}
      className={cn(
        "t-caption rounded-md px-1.5 py-0.5 tabular-nums",
        tone === "accent"
          ? "bg-accent-container text-accent"
          : tone === "warn"
            ? "bg-on-surface text-bg"
            : "bg-surface-highest text-on-surface-variant",
      )}
    >
      {text}
    </span>
  );
  return (
    <span className="flex flex-wrap gap-1.5">
      {!m.experimental && chip(t("agent.model.free"), "accent")}
      {chip(t("models.perMinute", { n: m.limit.perMinute }))}
      {chip(t("models.perDay", { n: m.limit.perDay }))}
      {m.usedToday > 0 && chip(t("models.today", { n: m.usedToday }))}
      {until && chip(t("models.until", { time: until }), "warn")}
    </span>
  );
}

function hintOf(m: ModelOption): MessageKey | null {
  if (m.hint === "fast") return "models.hint.fast";
  if (m.hint === "unknown-limits") return "models.hint.unknown";
  if (m.hint === "tools-weaker") return m.needsKey ? "models.hint.toolsNoKey" : "models.hint.tools";
  return null;
}

/** Рядок-радіокнопка моделі. */
function ModelRow({
  m,
  name,
  checked,
  onSelect,
  compact,
}: {
  m: ModelOption;
  /** Ім'я групи радіокнопок. */
  name: string;
  checked: boolean;
  onSelect(): void;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const hint = hintOf(m);
  const keyNote =
    m.needsKey && m.hint !== "tools-weaker"
      ? t("models.needsKey", { provider: providerName(m.provider) })
      : null;
  return (
    <RadioRow name={name} checked={checked} onSelect={onSelect}>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="t-body font-semibold">{m.label}</span>
        <span className="t-caption break-all font-mono text-on-surface-muted">{m.id}</span>
        {!compact && <Limits m={m} />}
        {!compact && (hint || keyNote) && (
          <span className="t-meta text-on-surface-variant">
            {[hint ? t(hint) : null, keyNote].filter(Boolean).join(" · ")}
          </span>
        )}
      </span>
    </RadioRow>
  );
}

/** Рядок з нативною радіокнопкою (доступна клавіатурою стрілками) і власним індикатором. */
function RadioRow({
  name,
  checked,
  onSelect,
  children,
}: {
  name: string;
  checked: boolean;
  onSelect(): void;
  children: ReactNode;
}) {
  return (
    <label className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 transition-state hover:bg-surface-highest has-[:focus-visible]:bg-surface-highest">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={() => {
          if (!checked) onSelect();
        }}
        className="sr-only"
      />
      <Radio on={checked} />
      {children}
    </label>
  );
}

function Radio({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2",
        on ? "border-accent" : "border-on-surface-muted",
      )}
    >
      {on && <span className="size-2.5 rounded-full bg-accent" />}
    </span>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="t-section px-1 text-on-surface">{title}</h3>
      <div
        role="presentation"
        className="flex flex-col divide-y divide-outline-variant overflow-hidden rounded-2xl bg-surface-high"
      >
        {children}
      </div>
    </section>
  );
}

function Switch({
  checked,
  onChange,
  label,
  note,
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  note: string;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-3"
    >
      <span className="flex flex-col gap-0.5">
        <span className="t-body">{label}</span>
        <span className="t-meta text-on-surface-muted">{note}</span>
      </span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 shrink-0 accent-accent"
      />
    </label>
  );
}

/** Екран «Модель агента» всередині шторки налаштувань. */
export function ModelSettings({ onBack }: { onBack(): void }) {
  const { t, locale } = useI18n();
  const { mutate, invoke, refresh } = useWorkspace();
  const q = useModels();
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bgOpen, setBgOpen] = useState(false);
  const ids = useId();
  const device = geminiKeyStore.persistent();

  const save = async (input: Record<string, unknown>) => {
    try {
      await mutate("agent.settings.set", input);
      setStatus(t("models.saved"));
    } catch (e) {
      setStatus(t("models.saveFailed", { message: errorMessage(e) }));
    }
  };
  const reload = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const r = await invoke<ModelsList>("agent.models.list", { refresh: true });
      if (!r.error) setStatus(t("models.refreshDone"));
      else if (r.error.kind === "missing_key" && r.error.provider === "gemini")
        setStatus(t("models.refreshNoKey"));
      else {
        const reasons: Record<string, MessageKey> = {
          network: "models.reason.network",
          invalid_key: "models.reason.invalid_key",
          missing_key: "models.reason.missing_key",
          quota: "models.reason.quota",
        };
        setStatus(
          t("models.refreshFailed", {
            reason: t(reasons[r.error.kind] ?? "models.reason.other"),
            what: t(r.source === "builtin" ? "models.refreshedBuiltin" : "models.refreshedCache"),
          }),
        );
      }
      refresh();
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const back = (
    <button
      type="button"
      onClick={onBack}
      className="t-label -ml-2 inline-flex h-10 items-center gap-1 self-start rounded-full px-2 text-on-surface-variant transition-state hover:bg-surface-high touch:h-11"
    >
      <Icon name="arrow_back" size={20} />
      {t("models.back")}
    </button>
  );

  if (q.status === "loading") {
    return (
      <div className="flex flex-col gap-4 px-1 pb-6" aria-busy>
        {back}
        <div className="h-48 animate-pulse rounded-2xl bg-surface-high" />
        <div className="h-20 animate-pulse rounded-2xl bg-surface-high" />
      </div>
    );
  }
  if (q.status === "error") {
    return (
      <div className="flex flex-col gap-4 px-1 pb-6">
        {back}
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-2xl bg-surface-high p-4"
        >
          <p className="t-title">{t("models.loadError")}</p>
          <p className="t-body break-words text-on-surface-variant">{q.message}</p>
          <ActionButton icon="refresh" onClick={q.retry}>
            {t("common.retry")}
          </ActionButton>
        </div>
      </div>
    );
  }
  const list = q.data;
  const bg = list.models.find((m) => m.ref === list.backgroundModel);
  const updated = updatedOf(list.fetchedAt, locale, new Date());
  const updatedText = updated
    ? t("models.updated", {
        when: updated.today ? t("models.todayAt", { time: updated.text }) : updated.text,
      })
    : t("models.updatedNever");

  return (
    <div className="flex flex-col gap-5 px-1 pb-6">
      {back}
      <p className="t-meta -mt-3 px-1 text-on-surface-muted">{t("models.subtitle")}</p>
      <Group title={t("models.chat")}>
        <div
          role="radiogroup"
          aria-label={t("models.chat")}
          className="flex flex-col divide-y divide-outline-variant"
        >
          {list.models.map((m) => (
            <ModelRow
              key={m.ref}
              m={m}
              name={`${ids}-chat`}
              checked={m.ref === list.chatModel}
              onSelect={() => void save({ chatModel: m.ref })}
            />
          ))}
        </div>
      </Group>

      <Group title={t("models.background")}>
        <button
          type="button"
          aria-expanded={bgOpen}
          onClick={() => setBgOpen((o) => !o)}
          className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-state hover:bg-surface-highest"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="t-body">{t("models.backgroundRow")}</span>
            <span className="t-meta text-on-surface-muted">{t("models.backgroundNote")}</span>
          </span>
          <span className="t-label shrink-0 text-on-surface-variant">
            {bg?.label ?? list.backgroundModel}
          </span>
          <Icon
            name={bgOpen ? "expand_less" : "chevron_right"}
            size={20}
            className="shrink-0 text-on-surface-muted"
          />
        </button>
        {bgOpen && (
          <div
            role="radiogroup"
            aria-label={t("models.background")}
            className="flex flex-col divide-y divide-outline-variant"
          >
            {list.models.map((m) => (
              <ModelRow
                key={m.ref}
                m={m}
                name={`${ids}-bg`}
                compact
                checked={m.ref === list.backgroundModel}
                onSelect={() => void save({ backgroundModel: m.ref })}
              />
            ))}
          </div>
        )}
      </Group>

      <Group title={t("models.list")}>
        <div className="flex min-h-14 items-center gap-3 px-4 py-3">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="t-body">
              {list.source === "builtin" ? t("models.builtin") : t("models.fromApi")}
            </span>
            <span className="t-meta text-on-surface-muted">
              {updatedText} · {t("models.offlineNote")}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void reload()}
            disabled={busy}
            className="t-label inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-accent transition-state hover:bg-surface-highest disabled:opacity-50 touch:h-11"
          >
            <Icon name="sync" size={18} className={busy ? "animate-spin" : undefined} />
            {busy ? t("models.refreshing") : t("models.refresh")}
          </button>
        </div>
        <Switch
          checked={list.experimental}
          onChange={(v) => void save({ experimental: v })}
          label={t("models.experimental")}
          note={t("models.experimentalNote")}
        />
      </Group>

      <Group title={device ? t("models.keys") : t("models.keysTab")}>
        <KeyStatus name="Gemini" store={geminiKeyStore} />
        <GroqKey />
      </Group>

      {status && (
        <p role="status" className="t-meta px-1 text-on-surface-variant">
          {status}
        </p>
      )}
      <p className="t-meta px-1 text-on-surface-muted">{t("models.threadNote")}</p>
    </div>
  );
}

function KeyStatus({ name, store }: { name: string; store: KeyStore }) {
  const { t } = useI18n();
  const has = useHasKey(store);
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-3">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-body">{name}</span>
        <span className="t-meta text-on-surface-muted">
          {has ? t("models.keySaved") : t("models.keyNone")}
        </span>
      </span>
      <Icon
        name={has ? "check" : "key_off"}
        size={20}
        className={has ? "text-accent" : "text-on-surface-muted"}
      />
    </div>
  );
}

/** Ключ Groq: необов'язковий; поле без `name` і автозаповнення, значення ніде не логується. */
function GroqKey() {
  const { t } = useI18n();
  const { refresh } = useWorkspace();
  const ids = useId();
  const has = useHasKey(groqKeyStore);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const device = groqKeyStore.persistent();
  const store = async (key: string | null, done: string) => {
    try {
      await groqKeyStore.save(key);
      setStatus(done);
    } catch (err) {
      console.warn("workspace: could not update the system keychain", errorMessage(err));
      setStatus(t("settings.keyStoreFailed"));
    }
    refresh();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const key = draft;
    setDraft("");
    void store(key, device ? t("settings.keySavedDevice") : t("settings.keySaved"));
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <label htmlFor={`${ids}-groq`} className="t-body">
            Groq
          </label>
          <span className="t-meta text-on-surface-muted">
            {has ? t("models.keySaved") : t("models.keyNone")}
          </span>
        </span>
        <Icon
          name={has ? "check" : "key_off"}
          size={20}
          className={has ? "text-accent" : "text-on-surface-muted"}
        />
      </div>
      <input
        id={`${ids}-groq`}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={t("models.groqKey")}
        aria-describedby={`${ids}-groq-note`}
        className="t-body h-12 rounded-xl bg-bg px-4 outline-none placeholder:text-on-surface-muted focus:ring-accent"
      />
      <div className="flex flex-wrap gap-2">
        <ActionButton tone="accent" type="submit" disabled={!draft.trim()}>
          {t("settings.keySave")}
        </ActionButton>
        {has && (
          <ActionButton tone="outline" onClick={() => void store(null, t("settings.keyForgotten"))}>
            {t("settings.keyClear")}
          </ActionButton>
        )}
      </div>
      {status && (
        <p role="status" className="t-meta text-on-surface-variant">
          {status}
        </p>
      )}
      <p id={`${ids}-groq-note`} className="t-meta text-on-surface-muted">
        {t("models.groqNote")}
      </p>
    </form>
  );
}

/** Модель, якою зараз відповідатиме розмова (перевизначення → глобальна). */
function useThreadModel(threadId: string | null) {
  const list = useModels();
  const thread = useCommand<{ thread: Thread }>(
    "agent.thread.get",
    { id: threadId ?? "" },
    { skip: !threadId },
  );
  const override =
    threadId && thread.status === "ready" ? (thread.data.thread.model ?? null) : null;
  const models = list.status === "ready" ? list.data : null;
  const ref = override ?? models?.chatModel ?? null;
  const model = models?.models.find((m) => m.ref === ref) ?? null;
  return { models, override, model };
}

/**
 * Чип моделі в шапці розмови: «● Gemini Flash» / «Демо-модель» / «Немає ключа Groq». Тап —
 * шторка «Модель розмови» (з розмовою) або налаштування моделей (нова розмова).
 */
export function ModelStatus({
  threadId,
  className,
}: {
  threadId: string | null;
  className?: string;
}) {
  const { t } = useI18n();
  const { agentModels } = useWorkspace();
  const agent = useAgentUi();
  const [open, setOpen] = useState(false);
  const { model, override } = useThreadModel(threadId);
  useHasKey(geminiKeyStore);
  useHasKey(groqKeyStore);
  const provider = model?.provider ?? "gemini";
  const demo = agentModels.usesDemo && provider === "gemini";
  const ready = agentModels.hasKey(provider);
  const name = model?.label ?? "Gemini";
  const label = demo
    ? t("agent.model.demo")
    : ready
      ? `${name} · ${t("agent.model.free")}`
      : t("agent.model.noKeyFor", { provider: providerName(provider) });
  return (
    <>
      <button
        type="button"
        onClick={() => (threadId ? setOpen(true) : agent.openModels())}
        aria-label={t("agent.model.chipLabel", { model: demo ? label : name })}
        className={cn(
          "t-label inline-flex min-h-9 max-w-full items-center justify-center gap-1.5 rounded-full px-2 font-normal text-on-surface-variant transition-state hover:text-on-surface touch:min-h-11",
          className,
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            ready ? "bg-accent" : "bg-surface-bright",
          )}
        />
        <span className="truncate">{label}</span>
        {override && <Icon name="push_pin" size={16} className="shrink-0" />}
        <Icon name="expand_more" size={16} className="shrink-0" />
      </button>
      {threadId && (
        <ThreadModelSheet threadId={threadId} open={open} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/** «Модель розмови»: як у налаштуваннях або інша безкоштовна модель лише для цієї розмови. */
function ThreadModelSheet({
  threadId,
  open,
  onClose,
}: {
  threadId: string;
  open: boolean;
  onClose(): void;
}) {
  const { t } = useI18n();
  const agent = useAgentUi();
  const { mutate } = useWorkspace();
  const { models, override } = useThreadModel(threadId);
  const ids = useId();
  const global = models?.models.find((m) => m.ref === models.chatModel);
  const pick = async (ref: string | null) => {
    try {
      await mutate("agent.thread.set-model", { threadId, model: ref });
      const label = ref ? models?.models.find((m) => m.ref === ref)?.label : global?.label;
      agent.notice(t("agent.model.changed", { model: label ?? ref ?? "" }));
      onClose();
    } catch (e) {
      agent.notice(t("models.saveFailed", { message: errorMessage(e) }));
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("agent.model.threadTitle")}
      closeLabel={t("common.close")}
    >
      {open && (
        <div className="flex flex-col gap-4 px-1 pb-6">
          <p className="t-meta text-on-surface-muted">{t("agent.model.threadNote")}</p>
          <div
            role="radiogroup"
            aria-label={t("agent.model.threadTitle")}
            className="flex flex-col divide-y divide-outline-variant overflow-hidden rounded-2xl bg-surface-high"
          >
            <RadioRow
              name={`${ids}-thread`}
              checked={override === null}
              onSelect={() => void pick(null)}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="t-body font-semibold">{t("agent.model.inherit")}</span>
                <span className="t-meta text-on-surface-muted">
                  {t("agent.model.inheritValue", { model: global?.label ?? "Gemini" })}
                </span>
              </span>
            </RadioRow>
            {models?.models.map((m) => (
              <ModelRow
                key={m.ref}
                m={m}
                name={`${ids}-thread`}
                checked={override === m.ref}
                onSelect={() => void pick(m.ref)}
              />
            ))}
          </div>
          <ActionButton
            tone="outline"
            icon="tune"
            className="self-start"
            onClick={() => {
              onClose();
              agent.openModels();
            }}
          >
            {t("agent.model.allSettings")}
          </ActionButton>
        </div>
      )}
    </Sheet>
  );
}
