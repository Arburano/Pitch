import type { ModelUsage } from "@study/agent-module";
import { Icon, SegmentedControl } from "@study/ui";
import { useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { clockOf } from "../../shared/agentFormat";
import { agentRoutines } from "../../shared/agentRoutines";
import { useCommand } from "../../shared/data";
import { ActionButton, SectionTitle } from "../../shared/ui";
import { FileList } from "./FileList";

/**
 * «Файли агента» й «Використання моделей» в налаштуваннях: душа, пам'ять, журнал — звичайні
 * нотатки в `Agent/`; ліміти — запити з цього пристрою проти безкоштовної квоти.
 */
export function FilesSection({ onClose }: { onClose(): void }) {
  const { t } = useI18n();
  const auto = useSyncExternalStore(agentRoutines.subscribe, agentRoutines.enabled);
  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface">{t("agentFiles.title")}</h3>
      <div className="flex items-center gap-3 rounded-2xl bg-surface p-4">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="t-body">{t("agentFiles.auto")}</span>
          <span className="t-meta text-on-surface-muted">{t("agentFiles.autoNote")}</span>
        </span>
        <SegmentedControl
          label={t("agentFiles.auto")}
          value={auto ? "on" : "off"}
          onChange={(v) => agentRoutines.set(v === "on")}
          options={[
            { value: "on", label: t("agentFiles.on") },
            { value: "off", label: t("agentFiles.off") },
          ]}
        />
      </div>
      <FileList onClose={onClose} />
      <p className="t-meta text-on-surface-muted">{t("agentFiles.note")}</p>
      <Usage />
    </section>
  );
}

function Usage() {
  const { t, locale } = useI18n();
  const q = useCommand<{ models: ModelUsage[] }>("agent.usage.report", {}, { once: true });
  return (
    <>
      <SectionTitle title={t("usageModels.title")} />
      {q.data?.models.map((m) => (
        <div key={m.ref} className="flex flex-col gap-1.5 rounded-2xl bg-surface p-4">
          <div className="t-body flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">{m.label}</span>
            <span className="shrink-0 tabular-nums">
              {t("count.of", { done: m.today, total: m.perDay })}
            </span>
          </div>
          <span className="h-1.5 overflow-hidden rounded-full bg-surface-highest">
            <span
              className="block h-full rounded-full bg-accent"
              style={{ width: `${Math.min(100, (m.today / m.perDay) * 100)}%` }}
            />
          </span>
          <p className="t-meta text-on-surface-muted">
            {t("usageModels.meta", {
              minute: m.lastMinute,
              perMinute: m.perMinute,
              time: clockOf(m.resetAt, locale) ?? "",
              week: m.days.reduce((a, b) => a + b, 0),
            })}
          </p>
        </div>
      ))}
      <p className="t-meta text-on-surface-muted">{t("usageModels.note")}</p>
      {q.status === "error" && <p className="t-meta text-danger">{q.message}</p>}
      <ActionButton tone="outline" icon="refresh" onClick={q.retry}>
        {t("usageModels.refresh")}
      </ActionButton>
    </>
  );
}
