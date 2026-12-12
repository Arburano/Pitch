import { CalendarBlank, HardDrives, Tray } from "@phosphor-icons/react";
import { Skeleton } from "@study/ui";
import { listBackupFiles } from "@study/vault";
import { useEffect, useState } from "react";
import { back } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorText, useArchive } from "../../shared/data";
import { Row, Section, SwitchRow } from "../../shared/list";
import { ScreenTitle } from "../../shared/ui";
import { ChoiceSheet } from "./BackupSettings";
import {
  decodeOption,
  encodeOption,
  formatBytes,
  PERIOD_OPTIONS,
  setTopicRule,
  TOPIC_LIMIT_OPTIONS,
  type TopicUsage,
  topicRows,
  topicUsage,
} from "./backupView";

type Picking = { topic: string; what: "limit" | "period" } | null;
type Usage =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; byTopic: Record<string, TopicUsage> };

/** «Теми в копії»: для кожної теми й «Без теми» — чи брати, ліміт розміру і за який час. */
export function BackupTopicsScreen() {
  const { t, locale } = useI18n();
  const { state, backupPolicy: policy, setBackupPolicy } = useArchive();
  const [picking, setPicking] = useState<Picking>(null);
  const [usage, setUsage] = useState<Usage>({ status: "loading" });
  // A pushed screen opens at the top, not at the settings list's scroll position.
  useEffect(() => {
    globalThis.scrollTo?.(0, 0);
  }, []);
  const ready = state.status === "ready" ? state : null;

  // Розмір теми в копії й загалом — за тим самим планом, що й справжня копія.
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void (async () => {
      try {
        const [files, plan] = await Promise.all([
          listBackupFiles(ready.platform.fs, ready.vault.root),
          ready.vault.planBackup(policy),
        ]);
        const byTopic = topicUsage(ready.entries, ready.projects, files, plan, ready.vault.root);
        if (alive) setUsage({ status: "ready", byTopic });
      } catch (e) {
        if (alive) setUsage({ status: "error", message: errorText(t, e) });
      }
    })();
    return () => {
      alive = false;
    };
  }, [ready, policy, t]);

  const limitLabel = (v: number | null) =>
    v === null ? t("backupTopics.unlimited") : formatBytes(v, locale);
  const periodLabel = (v: number | null) =>
    v === null ? t("backupTopics.allTime") : t("backupTopics.days", { count: v });

  const title = (
    <ScreenTitle
      title={t("backupTopics.title")}
      onBack={back}
      backLabel={t("common.back")}
      size="small"
    />
  );
  if (!ready)
    return (
      <>
        {title}
        <div className="flex flex-col gap-3 px-page pt-4">
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      </>
    );

  const rows = topicRows(ready.projects, policy, locale);
  const sizeLine = (id: string) => {
    if (usage.status === "loading") return t("backupTopics.counting");
    if (usage.status === "error") return usage.message;
    const u = usage.byTopic[id] ?? { planned: 0, total: 0 };
    return t("backupTopics.size", {
      planned: formatBytes(u.planned, locale),
      total: formatBytes(u.total, locale),
    });
  };
  const current = picking && rows.find((r) => r.id === picking.topic);

  return (
    <>
      {title}
      <div className="flex flex-col gap-10 pt-4 pb-32">
        <p className="t-preview px-page text-on-surface-variant">{t("backupTopics.note")}</p>
        {rows.map((r) => (
          <Section
            key={r.id}
            title={r.name ?? t("backupTopics.none")}
            description={<span aria-live="polite">{sizeLine(r.id)}</span>}
          >
            <SwitchRow
              icon={Tray}
              title={t("backupTopics.include")}
              checked={r.rule.include}
              onChange={(include) => setBackupPolicy(setTopicRule(policy, r.id, { include }))}
            />
            <Row
              icon={HardDrives}
              title={t("backupTopics.limit")}
              value={limitLabel(r.rule.limitBytes)}
              disabled={!r.rule.include}
              onClick={() => setPicking({ topic: r.id, what: "limit" })}
            />
            <Row
              icon={CalendarBlank}
              title={t("backupTopics.period")}
              value={periodLabel(r.rule.periodDays)}
              disabled={!r.rule.include}
              onClick={() => setPicking({ topic: r.id, what: "period" })}
            />
          </Section>
        ))}
      </div>
      {picking && current && (
        <ChoiceSheet
          title={`${current.name ?? t("backupTopics.none")} · ${t(
            picking.what === "limit" ? "backupTopics.limit" : "backupTopics.period",
          )}`}
          options={(picking.what === "limit" ? TOPIC_LIMIT_OPTIONS : PERIOD_OPTIONS).map((v) => ({
            id: encodeOption(v),
            label: picking.what === "limit" ? limitLabel(v) : periodLabel(v),
          }))}
          selected={encodeOption(
            picking.what === "limit" ? current.rule.limitBytes : current.rule.periodDays,
          )}
          onSelect={(id) =>
            setBackupPolicy(
              setTopicRule(
                policy,
                current.id,
                picking.what === "limit"
                  ? { limitBytes: decodeOption(id) }
                  : { periodDays: decodeOption(id) },
              ),
            )
          }
          onClose={() => setPicking(null)}
        />
      )}
    </>
  );
}
