import {
  ArrowSquareOut,
  ArrowsClockwise,
  Check,
  ClipboardText,
  Cpu,
  Desktop,
  DeviceMobile,
  DownloadSimple,
  FileX,
  FolderSimple,
  Key,
  Prohibit,
  Sparkle,
  TelegramLogo,
  Translate,
  Trash,
  UploadSimple,
} from "@phosphor-icons/react";
import { Sheet } from "@study/ui";
import { backupName } from "@study/vault";
import { type FormEvent, useEffect, useState } from "react";
import { go } from "../../app/route";
import { type Locale, type MessageKey, useI18n } from "../../i18n";
import type { ArchivePlatform, SecretKey } from "../../platform";
import { type Activity, errorText, useArchive } from "../../shared/data";
import { Row, Section, SwitchRow } from "../../shared/list";
import {
  geminiUsage,
  isScriptUrl,
  keepOptions,
  languageName,
  toggleKeep,
} from "../../shared/processing";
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
        size="small"
      />
      <div className="flex flex-col gap-10 pt-4 pb-32">
        <Language />
        <Section title={t("settings.keys")} description={t("settings.keys.note")}>
          {KEYS.map((k) => (
            <Row
              key={k.id}
              icon={Key}
              title={k.name}
              subtitle={t("settings.keys.usedFor", { purpose: t(k.purpose) })}
              value={secrets[k.id] ? t("settings.key.set") : t("settings.key.unset")}
              emphasizeValue={Boolean(secrets[k.id])}
              onClick={() => setEditing(k)}
            />
          ))}
        </Section>
        <TranslationSettings />
        <Processing hasGemini={Boolean(secrets["gemini.key"])} />
        <Telegram
          configured={Boolean(secrets["telegram.url"] && secrets["telegram.key"])}
          onEdit={() => setEditing("telegram")}
          onGuide={() => platform?.openUrl(BOT_GUIDE)}
        />
        {platform && <Folder platform={platform} mock={state.status === "ready" && state.mock} />}
        <SyncSettings />
        <Backups />
        <TrashSection />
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

/** Малий аркуш з варіантами: рядки з галочкою біля вибраного. */
function OptionSheet<T extends string>({
  title,
  options,
  selected,
  onSelect,
  onClose,
}: {
  title: string;
  options: { id: T; label: string }[];
  selected: T;
  onSelect(id: T): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={title} closeLabel={t("common.close")}>
      <div className="-mx-page flex flex-col">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={o.id === selected}
            onClick={() => {
              onSelect(o.id);
              onClose();
            }}
            className="flex min-h-11 items-center gap-4 px-page py-3 text-left transition-state hover:bg-surface"
          >
            <span className="t-title flex-1 text-on-surface">{o.label}</span>
            {o.id === selected && <Check size={24} weight="light" aria-hidden />}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function Language() {
  const { t, locale, setLocale } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Section title={t("settings.language")}>
      <Row
        icon={Translate}
        title={t("settings.language")}
        value={LOCALES.find((l) => l.id === locale)?.label}
        onClick={() => setOpen(true)}
      />
      {open && (
        <OptionSheet
          title={t("settings.language")}
          options={LOCALES}
          selected={locale}
          onSelect={setLocale}
          onClose={() => setOpen(false)}
        />
      )}
    </Section>
  );
}

/** Мультивибір: рядки з галочкою, аркуш лишається відкритим. */
function MultiSheet({
  title,
  options,
  selected,
  onToggle,
  onClose,
}: {
  title: string;
  options: { id: string; label: string }[];
  selected: string[];
  onToggle(id: string): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={title} closeLabel={t("common.close")}>
      <div className="-mx-page flex max-h-[60vh] flex-col overflow-y-auto">
        {options.map((o) => {
          const on = selected.includes(o.id);
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(o.id)}
              className="flex min-h-11 items-center gap-4 px-page py-3 text-left transition-state hover:bg-surface"
            >
              <span className="t-title flex-1 text-on-surface">{o.label}</span>
              {on && <Check size={24} weight="light" aria-hidden />}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

function TranslationSettings() {
  const { t, locale } = useI18n();
  const { prefs, setPrefs } = useArchive();
  const [picking, setPicking] = useState<"keep" | "to" | null>(null);
  const options = keepOptions(prefs.translateKeep).map((id) => ({
    id,
    label: languageName(id, locale),
  }));
  const value =
    prefs.translateKeep.length === 0
      ? t("settings.translate.none")
      : keepOptions(prefs.translateKeep)
          .filter((c) => prefs.translateKeep.includes(c))
          .map((c) => languageName(c, locale))
          .join(", ");
  return (
    <Section title={t("settings.translate")} description={t("settings.translate.note")}>
      <Row
        icon={Prohibit}
        title={t("settings.translate.keep")}
        subtitle={value}
        onClick={() => setPicking("keep")}
      />
      <Row
        icon={Translate}
        title={t("settings.translate.to")}
        value={LOCALES.find((l) => l.id === prefs.translateTo)?.label}
        onClick={() => setPicking("to")}
      />
      {picking === "keep" && (
        <MultiSheet
          title={t("settings.translate.keep")}
          options={options}
          selected={prefs.translateKeep}
          onToggle={(id) =>
            setPrefs({ ...prefs, translateKeep: toggleKeep(prefs.translateKeep, id) })
          }
          onClose={() => setPicking(null)}
        />
      )}
      {picking === "to" && (
        <OptionSheet
          title={t("settings.translate.to")}
          options={LOCALES}
          selected={prefs.translateTo}
          onSelect={(translateTo) => setPrefs({ ...prefs, translateTo })}
          onClose={() => setPicking(null)}
        />
      )}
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
    <Section title={t("settings.storage")} description={t("settings.folder.note")}>
      <Row
        icon={FolderSimple}
        title={t("settings.folder")}
        subtitle={<span className="break-all">{mock ? t("settings.folder.mock") : path}</span>}
        chevron={!mock}
        onClick={
          mock
            ? undefined
            : async () => {
                const picked = await platform.pickFolder();
                if (picked) await change(picked);
              }
        }
      />
      {!mock && (
        <Row
          icon={ArrowsClockwise}
          title={t("settings.folder.default")}
          onClick={() => change(null)}
        />
      )}
      {error && <p className="t-preview px-page pt-2 text-error">{error}</p>}
    </Section>
  );
}

/** Результат останньої дії: успіх або зрозуміла помилка. */
type Notice = { kind: "ok" | "error"; text: string } | null;

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <p
      role="status"
      className={`t-preview px-page pt-2 ${notice.kind === "error" ? "text-error" : "text-on-surface-variant"}`}
    >
      {notice.text}
    </p>
  );
}

function SyncSettings() {
  const { t } = useI18n();
  const { state } = useArchive();
  const [notice, setNotice] = useState<Notice>(null);
  const vault = state.status === "ready" ? state.vault : null;
  const phone = vault?.deviceKind === "phone";
  return (
    <Section title={t("settings.sync")} description={t("settings.sync.help")}>
      <Row
        icon={phone ? DeviceMobile : Desktop}
        title={t("settings.device")}
        value={t(phone ? "settings.device.phone" : "settings.device.pc")}
      />
      <Row
        icon={FileX}
        title={t("settings.stignore")}
        disabled={!vault}
        onClick={async () => {
          if (!vault) return;
          try {
            await vault.writeStignore();
            setNotice({ kind: "ok", text: t("settings.stignore.done") });
          } catch (e) {
            setNotice({ kind: "error", text: errorText(t, e) });
          }
        }}
      />
      <NoticeLine notice={notice} />
    </Section>
  );
}

function Backups() {
  const { t } = useI18n();
  const { state, reload } = useArchive();
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  if (state.status !== "ready") return null;
  const { vault, platform } = state;

  const create = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const saved = await platform.saveBackup(backupName(new Date()), await vault.createBackup());
      // Скасування діалогу — тиха відміна.
      if (saved) setNotice({ kind: "ok", text: t("settings.backup.done") });
    } catch (e) {
      setNotice({
        kind: "error",
        text: t("settings.backup.failed", { error: errorText(t, e) }),
      });
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const zip = await platform.pickBackup();
      if (zip === null) return;
      const count = await vault.restoreBackup(zip);
      await reload();
      setNotice({
        kind: "ok",
        text:
          count === 0
            ? t("settings.restore.none")
            : count === 1
              ? t("settings.restore.one")
              : t("settings.restore.many", { count }),
      });
    } catch (e) {
      setNotice({
        kind: "error",
        text: t("settings.restore.failed", { error: errorText(t, e) }),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={t("settings.backups")} description={t("settings.backups.help")}>
      <Row
        icon={DownloadSimple}
        title={t("settings.backup.create")}
        disabled={busy}
        onClick={create}
      />
      <Row
        icon={UploadSimple}
        title={t("settings.backup.restore")}
        disabled={busy}
        onClick={restore}
      />
      <NoticeLine notice={notice} />
    </Section>
  );
}

/** Рядок «Кошик» з кількістю записів; веде на `#/trash`. */
function TrashSection() {
  const { t } = useI18n();
  const { state } = useArchive();
  const vault = state.status === "ready" ? state.vault : null;
  const entries = state.status === "ready" ? state.entries : null;
  const [count, setCount] = useState<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: кількість змінюється разом зі списком записів
  useEffect(() => {
    void vault?.listTrash().then(
      (l) => setCount(l.length),
      (e: unknown) => console.error("Could not read the trash", e),
    );
  }, [vault, entries]);
  return (
    <Section title={t("settings.trash")}>
      <Row
        icon={Trash}
        title={t("settings.trash")}
        subtitle={t("settings.trash.sub")}
        value={count ?? undefined}
        onClick={() => go({ tab: "trash" })}
      />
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
  const [picking, setPicking] = useState(false);
  const usage = geminiUsage(prefs);
  const mock = state.status === "ready" && state.mock;
  const models = [
    { id: "flash" as const, label: t("settings.process.flash") },
    { id: "flashLite" as const, label: t("settings.process.flashLite") },
  ];
  const status = mock
    ? t("settings.mock")
    : !hasGemini && !activity.process
      ? t("settings.process.needsKey")
      : processLine(t, activity, locale);
  return (
    <Section title={t("settings.process")} description={t("settings.process.note")}>
      <SwitchRow
        icon={Sparkle}
        title={t("settings.process.auto")}
        checked={prefs.autoProcess}
        onChange={(autoProcess) => setPrefs({ ...prefs, autoProcess })}
      />
      <Row
        icon={Cpu}
        title={t("settings.process.model")}
        value={models.find((m) => m.id === prefs.model)?.label}
        onClick={() => setPicking(true)}
      />
      <Row
        icon={ArrowsClockwise}
        title={t("settings.process.now")}
        subtitle={
          <span aria-live="polite" className="flex flex-col">
            <span>{status}</span>
            <span>{t("settings.process.usage", { used: usage.used, limit: usage.limit })}</span>
          </span>
        }
        disabled={activity.running !== null || mock}
        onClick={() => void process()}
      />
      {picking && (
        <OptionSheet
          title={t("settings.process.model")}
          options={models}
          selected={prefs.model}
          onSelect={(model) => setPrefs({ ...prefs, model })}
          onClose={() => setPicking(false)}
        />
      )}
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
    <Section title={t("settings.telegram")} description={t("settings.telegram.note")}>
      <Row
        icon={TelegramLogo}
        title={t("settings.telegram.bot")}
        subtitle={t("settings.telegram.botSub")}
        value={configured ? t("settings.key.set") : t("settings.key.unset")}
        emphasizeValue={configured}
        onClick={onEdit}
      />
      <Row
        icon={ArrowsClockwise}
        title={t("settings.telegram.pull")}
        subtitle={<span aria-live="polite">{line}</span>}
        disabled={!configured || activity.running !== null || mock}
        onClick={() => void pullTelegram()}
      />
      <Row
        icon={ArrowSquareOut}
        title={t("settings.telegram.guide")}
        chevron={false}
        onClick={onGuide}
      />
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
