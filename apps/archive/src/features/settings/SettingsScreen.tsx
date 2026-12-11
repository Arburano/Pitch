import {
  ArrowSquareOut,
  CaretRight,
  CheckCircle,
  ClipboardText,
  FolderOpen,
  TelegramLogo,
} from "@phosphor-icons/react";
import { cn, Sheet } from "@study/ui";
import {
  type ButtonHTMLAttributes,
  type FormEvent,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { type Locale, type MessageKey, useI18n } from "../../i18n";
import type { ArchivePlatform, SecretKey } from "../../platform";
import { type Activity, useArchive } from "../../shared/data";
import { geminiUsage, isScriptUrl } from "../../shared/processing";
import { ScreenTitle } from "../../shared/ui";

const LOCALES: { id: Locale; label: string }[] = [
  { id: "uk", label: "Українська" },
  { id: "en", label: "English" },
];

interface KeyInfo {
  id: SecretKey;
  name: string;
  purpose: MessageKey;
  url: string;
}

const KEYS: KeyInfo[] = [
  {
    id: "gemini.key",
    name: "Gemini",
    purpose: "settings.keys.gemini",
    url: "https://aistudio.google.com/apikey",
  },
  {
    id: "groq.key",
    name: "Groq",
    purpose: "settings.keys.groq",
    url: "https://console.groq.com/keys",
  },
  {
    id: "keenable.key",
    name: "Keenable",
    purpose: "settings.keys.keenable",
    url: "https://keenable.ai/integrations",
  },
];

const BOT_GUIDE =
  "https://github.com/arburano/pitch/blob/claude/eloquent-ptolemy-s9zgtg/services/tg-inbox/README.md";

export function SettingsScreen() {
  const { t } = useI18n();
  const { state } = useArchive();
  const platform = state.status === "ready" ? state.platform : null;
  const [secrets, setSecrets] = useState<Partial<Record<SecretKey, boolean>>>({});
  const [editing, setEditing] = useState<KeyInfo | "telegram" | null>(null);

  // Лише чи ключ є — самі значення в інтерфейс не читаються.
  const refresh = async (p: ArchivePlatform) => {
    const ids: SecretKey[] = [...KEYS.map((k) => k.id), "telegram.url", "telegram.key"];
    const values = await Promise.all(ids.map((id) => p.secrets.get(id)));
    setSecrets(Object.fromEntries(ids.map((id, i) => [id, Boolean(values[i])])));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: перечитати, коли з'явилась платформа
  useEffect(() => {
    if (platform) void refresh(platform);
  }, [platform]);

  return (
    <>
      <ScreenTitle
        title={t("settings.title")}
        onBack={() => history.back()}
        backLabel={t("common.back")}
      />
      <div className="flex flex-col gap-10 px-page pt-4 pb-32">
        <Language />
        {platform && <Folder platform={platform} mock={state.status === "ready" && state.mock} />}
        <Processing hasGemini={Boolean(secrets["gemini.key"])} />
        <Section title={t("settings.keys")} note={t("settings.keys.note")}>
          {KEYS.map((k) => (
            <Row
              key={k.id}
              title={k.name}
              subtitle={t(k.purpose)}
              status={secrets[k.id] ? t("settings.key.set") : t("settings.key.unset")}
              on={Boolean(secrets[k.id])}
              onClick={() => setEditing(k)}
            />
          ))}
        </Section>
        <Telegram
          configured={Boolean(secrets["telegram.url"] && secrets["telegram.key"])}
          onEdit={() => setEditing("telegram")}
          onGuide={() => platform?.openUrl(BOT_GUIDE)}
        />
      </div>
      {platform && editing && editing !== "telegram" && (
        <KeySheet
          info={editing}
          platform={platform}
          hasValue={Boolean(secrets[editing.id])}
          onClose={() => {
            setEditing(null);
            void refresh(platform);
          }}
        />
      )}
      {platform && editing === "telegram" && (
        <TelegramSheet
          platform={platform}
          onClose={() => {
            setEditing(null);
            void refresh(platform);
          }}
        />
      )}
    </>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="t-headline text-on-surface">{title}</h2>
      {note && <p className="t-preview text-on-surface-variant">{note}</p>}
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

function Row({
  title,
  subtitle,
  status,
  on,
  onClick,
}: {
  title: string;
  subtitle?: string;
  status?: string;
  on?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-16 items-center gap-4 rounded-lg py-3 text-left transition-state hover:bg-surface"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title text-on-surface">{title}</span>
        {subtitle && <span className="t-preview text-on-surface-variant">{subtitle}</span>}
      </span>
      {status && (
        <span
          className={cn(
            "t-meta flex items-center gap-1",
            on ? "text-on-surface" : "text-on-surface-muted",
          )}
        >
          {on && <CheckCircle size={16} weight="fill" aria-hidden />}
          {status}
        </span>
      )}
      <CaretRight size={18} className="text-on-surface-muted" aria-hidden />
    </button>
  );
}

function Pill({
  active,
  children,
  ...rest
}: { active: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "t-label min-h-11 rounded-full px-5 transition-state disabled:opacity-40",
        active
          ? "bg-surface-high text-on-surface"
          : "border border-outline-variant text-on-surface-variant hover:text-on-surface",
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function Language() {
  const { t, locale, setLocale } = useI18n();
  return (
    <Section title={t("settings.language")}>
      <div className="flex flex-wrap gap-2">
        {LOCALES.map((l) => (
          <Pill key={l.id} active={locale === l.id} onClick={() => setLocale(l.id)}>
            {l.label}
          </Pill>
        ))}
      </div>
    </Section>
  );
}

function Folder({ platform, mock }: { platform: ArchivePlatform; mock: boolean }) {
  const { t } = useI18n();
  const { reopen } = useArchive();
  const [path, setPath] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void platform.inboxPath().then(setPath);
  }, [platform]);

  const change = async (next: string | null) => {
    setError(null);
    try {
      setPath(await platform.setInboxPath(next));
      await reopen();
    } catch (e) {
      setError(t("settings.folder.error", { message: e instanceof Error ? e.message : String(e) }));
    }
  };

  return (
    <Section title={t("settings.folder")} note={t("settings.folder.note")}>
      <p className="t-body break-all text-on-surface">{mock ? t("settings.folder.mock") : path}</p>
      {error && <p className="t-preview text-error">{error}</p>}
      {!mock && (
        <div className="flex flex-wrap gap-2 pt-3">
          <button
            type="button"
            onClick={async () => {
              const picked = await platform.pickFolder();
              if (picked) await change(picked);
            }}
            className="t-label flex min-h-11 items-center gap-2 rounded-full border border-outline-variant px-5 text-on-surface transition-state hover:bg-surface-high"
          >
            <FolderOpen size={20} aria-hidden />
            {t("settings.folder.choose")}
          </button>
          <Pill active={false} onClick={() => change(null)}>
            {t("settings.folder.default")}
          </Pill>
        </div>
      )}
    </Section>
  );
}

function processLine(t: ReturnType<typeof useI18n>["t"], a: Activity, locale: string): string {
  if (a.running === "process") return t("settings.process.running");
  const p = a.process;
  if (!p) return t("settings.process.idle");
  switch (p.kind) {
    case "done":
      return t("settings.process.done", { count: p.processed });
    case "needs_key":
      return t("settings.process.needsKey");
    case "key_rejected":
      return t("settings.process.keyRejected", { message: p.message });
    case "waiting_quota":
      return t("settings.process.quota", {
        time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
          p.until,
        ),
      });
    case "offline":
      return t("settings.process.offline", { message: p.message });
    case "error":
      return t("settings.process.error", { message: p.message });
  }
}

function Processing({ hasGemini }: { hasGemini: boolean }) {
  const { t, locale } = useI18n();
  const { prefs, setPrefs, activity, process, state } = useArchive();
  const usage = geminiUsage(prefs);
  const mock = state.status === "ready" && state.mock;
  return (
    <Section title={t("settings.process")} note={t("settings.process.note")}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Pill
            active={prefs.autoProcess}
            onClick={() => setPrefs({ ...prefs, autoProcess: !prefs.autoProcess })}
          >
            {prefs.autoProcess ? t("settings.process.autoOn") : t("settings.process.autoOff")}
          </Pill>
        </div>
        <div className="flex flex-col gap-2">
          <span className="t-title text-on-surface">{t("settings.process.model")}</span>
          <div className="flex flex-wrap gap-2">
            <Pill
              active={prefs.model === "flash"}
              onClick={() => setPrefs({ ...prefs, model: "flash" })}
            >
              {t("settings.process.flash")}
            </Pill>
            <Pill
              active={prefs.model === "flashLite"}
              onClick={() => setPrefs({ ...prefs, model: "flashLite" })}
            >
              {t("settings.process.flashLite")}
            </Pill>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => void process()}
            disabled={activity.running !== null || mock}
            className="t-label min-h-11 rounded-full bg-primary px-6 text-on-primary transition-state hover:opacity-90 disabled:opacity-40"
          >
            {t("settings.process.now")}
          </button>
          <span className="t-meta text-on-surface-muted">
            {t("settings.process.usage", { used: usage.used, limit: usage.limit })}
          </span>
        </div>
        <p className="t-preview text-on-surface-variant" aria-live="polite">
          {mock
            ? t("settings.mock")
            : !hasGemini && !activity.process
              ? t("settings.process.needsKey")
              : processLine(t, activity, locale)}
        </p>
      </div>
    </Section>
  );
}

function Telegram({
  configured,
  onEdit,
  onGuide,
}: {
  configured: boolean;
  onEdit(): void;
  onGuide(): void;
}) {
  const { t } = useI18n();
  const { activity, pullTelegram, state } = useArchive();
  const mock = state.status === "ready" && state.mock;
  const r = activity.telegram;
  let line = configured ? t("settings.telegram.ready") : t("settings.telegram.notSet");
  if (activity.running === "telegram") line = t("settings.telegram.running");
  else if (r && "error" in r) line = t("settings.telegram.error", { message: r.error });
  else if (r)
    line = t("settings.telegram.done", {
      saved: r.saved,
      duplicates: r.duplicates,
      failed: r.failed.length,
    });
  return (
    <Section title={t("settings.telegram")} note={t("settings.telegram.note")}>
      <Row
        title={t("settings.telegram.bot")}
        subtitle={t("settings.telegram.botSub")}
        status={configured ? t("settings.key.set") : t("settings.key.unset")}
        on={configured}
        onClick={onEdit}
      />
      <div className="flex flex-wrap items-center gap-2 pt-3">
        <button
          type="button"
          onClick={() => void pullTelegram()}
          disabled={!configured || activity.running !== null || mock}
          className="t-label flex min-h-11 items-center gap-2 rounded-full border border-outline-variant px-5 text-on-surface transition-state hover:bg-surface-high disabled:opacity-40"
        >
          <TelegramLogo size={20} aria-hidden />
          {t("settings.telegram.pull")}
        </button>
        <button
          type="button"
          onClick={onGuide}
          className="t-label flex min-h-11 items-center gap-2 px-3 text-on-surface-variant transition-state hover:text-on-surface"
        >
          <ArrowSquareOut size={18} aria-hidden />
          {t("settings.telegram.guide")}
        </button>
      </div>
      <p className="t-preview pt-2 text-on-surface-variant" aria-live="polite">
        {line}
      </p>
    </Section>
  );
}

const capitalize = (s: string) => (s === "" ? s : s[0]?.toUpperCase() + s.slice(1));

const field =
  "t-body w-full rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline";

async function clipboard(): Promise<string> {
  return (await navigator.clipboard?.readText().catch(() => "")) ?? "";
}

function KeySheet({
  info,
  platform,
  hasValue,
  onClose,
}: {
  info: KeyInfo;
  platform: ArchivePlatform;
  hasValue: boolean;
  onClose(): void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (value.trim() === "") return;
    await platform.secrets.set(info.id, value.trim());
    onClose();
  };
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={info.name}
      closeLabel={t("common.close")}
    >
      <form onSubmit={save} className="flex flex-col gap-3">
        <p className="t-preview text-on-surface-variant">
          {capitalize(t(info.purpose))}. {t("settings.key.private")}
        </p>
        <input
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={hasValue ? t("settings.key.replace") : t("settings.key.placeholder")}
          aria-label={t("settings.key.placeholder")}
          className={field}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => setValue((await clipboard()).trim())}
            className="t-label flex min-h-11 items-center gap-2 rounded-full border border-outline-variant px-4 text-on-surface transition-state hover:bg-surface-high"
          >
            <ClipboardText size={20} aria-hidden />
            {t("capture.paste")}
          </button>
          <button
            type="button"
            onClick={() => void platform.openUrl(info.url)}
            className="t-label flex min-h-11 items-center gap-2 px-3 text-on-surface-variant transition-state hover:text-on-surface"
          >
            <ArrowSquareOut size={18} aria-hidden />
            {t("settings.key.get")}
          </button>
        </div>
        <button
          type="submit"
          disabled={value.trim() === ""}
          className="t-label min-h-12 rounded-full bg-primary text-on-primary transition-state hover:opacity-90 disabled:opacity-40"
        >
          {t("capture.save")}
        </button>
        {hasValue && (
          <button
            type="button"
            onClick={async () => {
              await platform.secrets.set(info.id, null);
              onClose();
            }}
            className="t-label min-h-11 rounded-full text-error transition-state hover:bg-surface-high"
          >
            {t("settings.key.delete")}
          </button>
        )}
      </form>
    </Sheet>
  );
}

function TelegramSheet({ platform, onClose }: { platform: ArchivePlatform; onClose(): void }) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [had, setHad] = useState(false);
  useEffect(() => {
    // Адреса не секретна для власника: показуємо її, ключ — ні.
    void platform.secrets.get("telegram.url").then((u) => {
      setUrl(u ?? "");
      setHad(Boolean(u));
    });
  }, [platform]);
  const urlOk = isScriptUrl(url.trim());
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!urlOk || (!had && key.trim() === "")) return;
    await platform.secrets.set("telegram.url", url.trim());
    if (key.trim() !== "") await platform.secrets.set("telegram.key", key.trim());
    onClose();
  };
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("settings.telegram.bot")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={save} className="flex flex-col gap-3">
        <p className="t-preview text-on-surface-variant">{t("settings.telegram.botSub")}</p>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://script.google.com/macros/s/…/exec"
          aria-label={t("settings.telegram.url")}
          className={field}
        />
        {url.trim() !== "" && !urlOk && (
          <p className="t-preview text-error">{t("settings.telegram.badUrl")}</p>
        )}
        <input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={had ? t("settings.key.replace") : t("settings.telegram.key")}
          aria-label={t("settings.telegram.key")}
          className={field}
        />
        <button
          type="submit"
          disabled={!urlOk || (!had && key.trim() === "")}
          className="t-label min-h-12 rounded-full bg-primary text-on-primary transition-state hover:opacity-90 disabled:opacity-40"
        >
          {t("capture.save")}
        </button>
        {had && (
          <button
            type="button"
            onClick={async () => {
              await platform.secrets.set("telegram.url", null);
              await platform.secrets.set("telegram.key", null);
              onClose();
            }}
            className="t-label min-h-11 rounded-full text-error transition-state hover:bg-surface-high"
          >
            {t("settings.telegram.disconnect")}
          </button>
        )}
      </form>
    </Sheet>
  );
}
