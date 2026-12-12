import {
  ArrowsClockwise,
  CalendarBlank,
  Check,
  ClockCounterClockwise,
  DownloadSimple,
  FolderSimple,
  HardDrives,
  SquaresFour,
  Stack,
  Timer,
  UploadSimple,
} from "@phosphor-icons/react";
import { Sheet } from "@study/ui";
import { type BackupPlan, BackupTooLargeError, NO_TOPIC } from "@study/vault";
import { useEffect, useState } from "react";
import { go } from "../../app/route";
import { type TFunction, useI18n } from "../../i18n";
import { errorText, useArchive } from "../../shared/data";
import { Row, Section, SwitchRow } from "../../shared/list";
import {
  customTopicCount,
  decodeOption,
  EVERY_OPTIONS,
  encodeOption,
  formatBytes,
  KEEP_OPTIONS,
  MAX_SIZE_OPTIONS,
  relativeTime,
} from "./backupView";

/** Аркуш з варіантами: рядки з галочкою біля вибраного, вибір закриває аркуш. */
export function ChoiceSheet({
  title,
  options,
  selected,
  onSelect,
  onClose,
}: {
  title: string;
  options: { id: string; label: string }[];
  selected: string;
  onSelect(id: string): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={title} closeLabel={t("common.close")}>
      <div className="-mx-page flex max-h-[60vh] flex-col overflow-y-auto">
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

/** Текст помилки копії: завелика копія — з розмірами, решта — як скрізь. */
export function backupErrorText(t: TFunction, e: unknown, locale: string): string {
  if (e instanceof BackupTooLargeError)
    return t("settings.backup.tooLarge", {
      size: formatBytes(e.total, locale),
      limit: formatBytes(e.limit, locale),
    });
  return errorText(t, e);
}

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

type Picking = "every" | "keep" | "maxSize" | null;

/** Розділ «Резервні копії»: тека, автокопії, інтервал, скільки зберігати, розмір, теми, копія й відновлення. */
export function BackupSettings() {
  const { t, locale } = useI18n();
  const {
    state,
    backupPolicy: policy,
    setBackupPolicy,
    backup,
    createBackup,
    restoreBackup,
  } = useArchive();
  const [notice, setNotice] = useState<Notice>(null);
  const [picking, setPicking] = useState<Picking>(null);
  const [plan, setPlan] = useState<BackupPlan | null>(null);
  const [defaultDir, setDefaultDir] = useState("");
  const ready = state.status === "ready" ? state : null;
  const host = ready?.platform.backups ?? null;
  const vault = ready?.vault ?? null;
  const entries = ready?.entries;

  useEffect(() => {
    void host?.defaultDir().then(setDefaultDir);
  }, [host]);

  // Оцінка наступної копії за політикою; перераховується при зміні правил чи записів.
  // biome-ignore lint/correctness/useExhaustiveDependencies: записи змінюють розмір копії
  useEffect(() => {
    if (!vault) return;
    let alive = true;
    setPlan(null);
    vault.planBackup(policy).then(
      (p) => alive && setPlan(p),
      (e: unknown) => console.error("Could not estimate the backup", e),
    );
    return () => {
      alive = false;
    };
  }, [vault, policy, entries]);

  if (!ready) return null;
  const mock = host === null;
  const busy = backup.running !== null;

  const topicName = (id: string) =>
    id === NO_TOPIC
      ? t("backupTopics.none")
      : (ready.projects.find((p) => p.id === id)?.name ?? id);
  const sizeLabel = (v: number | null) =>
    v === null ? t("settings.backup.noLimit") : formatBytes(v, locale);
  const keepLabel = (k: number) => (k === 0 ? t("settings.backup.keep.all") : String(k));
  const custom = customTopicCount(policy);

  const pickFolder = async () => {
    if (!host) return;
    setNotice(null);
    try {
      const picked = await ready.platform.pickFolder();
      if (!picked) return;
      setBackupPolicy({ ...policy, folder: await host.allowDir(picked) });
    } catch (e) {
      setNotice({
        kind: "error",
        text: t("settings.backup.folder.error", {
          message: e instanceof Error ? e.message : String(e),
        }),
      });
    }
  };

  const create = async () => {
    setNotice(null);
    try {
      const r = await createBackup();
      if (r === "busy") setNotice({ kind: "error", text: t("settings.backup.busy") });
      else if (r)
        setNotice({
          kind: "ok",
          text:
            r.deleted.length > 0
              ? t("settings.backup.rotated", { count: r.deleted.length })
              : t("settings.backup.done"),
        });
    } catch (e) {
      setNotice({
        kind: "error",
        text: t("settings.backup.failed", { error: backupErrorText(t, e, locale) }),
      });
    }
  };

  const restore = async () => {
    setNotice(null);
    try {
      const count = await restoreBackup();
      if (count === null) return;
      if (count === "busy") {
        setNotice({ kind: "error", text: t("settings.backup.busy") });
        return;
      }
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
    }
  };

  const createStatus =
    backup.running === "backup"
      ? backup.progress && backup.progress.total > 0
        ? t("settings.backup.progress", {
            percent: Math.floor((backup.progress.done / backup.progress.total) * 100),
          })
        : t("settings.backup.running")
      : undefined;

  const estimate = plan ? (
    <span className="flex flex-col">
      <span>{t("settings.backup.estimate", { size: formatBytes(plan.totalBytes, locale) })}</span>
      {plan.skipped.map((s) => (
        <span key={s.topicId}>
          {t("settings.backup.skipped", {
            topic: topicName(s.topicId),
            count: s.items,
            size: formatBytes(s.bytes, locale),
          })}
        </span>
      ))}
    </span>
  ) : (
    t("settings.backup.estimating")
  );

  return (
    <Section title={t("settings.backups")} description={t("settings.backups.help")}>
      <Row
        icon={FolderSimple}
        title={t("settings.backup.folder")}
        subtitle={
          <span className="break-all">
            {mock ? t("settings.backup.folder.mock") : (policy.folder ?? defaultDir)}
          </span>
        }
        chevron={!mock}
        {...(mock ? {} : { onClick: () => void pickFolder() })}
      />
      {!mock && policy.folder && (
        <Row
          icon={ArrowsClockwise}
          title={t("settings.backup.folder.default")}
          onClick={() => {
            const { folder: _, ...rest } = policy;
            setBackupPolicy(rest);
          }}
        />
      )}
      <SwitchRow
        icon={Timer}
        title={t("settings.backup.auto")}
        subtitle={t("settings.backup.auto.sub")}
        checked={policy.auto}
        onChange={(auto) => setBackupPolicy({ ...policy, auto })}
      />
      <Row
        icon={CalendarBlank}
        title={t("settings.backup.every")}
        value={t(`settings.backup.every.${policy.every}`)}
        disabled={!policy.auto}
        onClick={() => setPicking("every")}
      />
      <Row
        icon={Stack}
        title={t("settings.backup.keep")}
        subtitle={t("settings.backup.keep.sub")}
        value={keepLabel(policy.keep)}
        onClick={() => setPicking("keep")}
      />
      <Row
        icon={HardDrives}
        title={t("settings.backup.maxSize")}
        value={sizeLabel(policy.maxBytes)}
        onClick={() => setPicking("maxSize")}
      />
      <Row
        icon={SquaresFour}
        title={t("settings.backup.topics")}
        subtitle={t("settings.backup.topics.sub")}
        value={
          custom === 0
            ? t("settings.backup.topics.all")
            : t("settings.backup.topics.custom", { count: custom })
        }
        onClick={() => go({ tab: "settings", view: "backup-topics" })}
      />
      <Row
        icon={ClockCounterClockwise}
        title={t("settings.backup.last")}
        subtitle={<span aria-live="polite">{estimate}</span>}
        value={relativeTime(policy.lastBackupAt, new Date(), locale) ?? t("settings.backup.never")}
      />
      {plan?.tooLarge && (
        <p role="alert" className="t-preview px-page pb-2 text-error">
          {t("settings.backup.tooLarge", {
            size: formatBytes(plan.tooLarge.total, locale),
            limit: formatBytes(plan.tooLarge.limit, locale),
          })}
        </p>
      )}
      {backup.autoError !== null && (
        <p role="status" className="t-preview px-page pb-2 text-error">
          {t("settings.backup.autoFailed", {
            error: backupErrorText(t, backup.autoError, locale),
          })}
        </p>
      )}
      <Row
        icon={DownloadSimple}
        title={t("settings.backup.create")}
        subtitle={createStatus && <span aria-live="polite">{createStatus}</span>}
        disabled={busy}
        onClick={() => void create()}
      />
      <Row
        icon={UploadSimple}
        title={t("settings.backup.restore")}
        subtitle={backup.running === "restore" ? t("settings.backup.restoring") : undefined}
        disabled={busy}
        onClick={() => void restore()}
      />
      <NoticeLine notice={notice} />
      {picking === "every" && (
        <ChoiceSheet
          title={t("settings.backup.every")}
          options={EVERY_OPTIONS.map((id) => ({ id, label: t(`settings.backup.every.${id}`) }))}
          selected={policy.every}
          onSelect={(id) => {
            const every = EVERY_OPTIONS.find((e) => e === id);
            if (every) setBackupPolicy({ ...policy, every });
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {picking === "keep" && (
        <ChoiceSheet
          title={t("settings.backup.keep")}
          options={KEEP_OPTIONS.map((k) => ({ id: String(k), label: keepLabel(k) }))}
          selected={String(policy.keep)}
          onSelect={(id) => {
            const keep = KEEP_OPTIONS.find((k) => String(k) === id);
            if (keep !== undefined) setBackupPolicy({ ...policy, keep });
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {picking === "maxSize" && (
        <ChoiceSheet
          title={t("settings.backup.maxSize")}
          options={MAX_SIZE_OPTIONS.map((v) => ({ id: encodeOption(v), label: sizeLabel(v) }))}
          selected={encodeOption(policy.maxBytes)}
          onSelect={(id) => setBackupPolicy({ ...policy, maxBytes: decodeOption(id) })}
          onClose={() => setPicking(null)}
        />
      )}
    </Section>
  );
}
