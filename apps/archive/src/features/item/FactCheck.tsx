import { CircleNotch, Question } from "@phosphor-icons/react";
import type { FactCheckReport, FactCheckStage } from "@study/inbox";
import { useCallback, useEffect, useRef, useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import { FactCheckReportView } from "../../shared/FactCheckReport";
import { dateLabel } from "../../shared/feed";
import {
  type AiProblem,
  factCheckItem,
  problemText,
  readFactCheck,
  researchDeps,
  useAiTask,
} from "../../shared/research";

const STAGES: Record<FactCheckStage, MessageKey> = {
  claims: "stage.claims",
  searching: "stage.searching",
  judging: "stage.judging",
};

/** Збережений звіт запису (`factcheck.json`) і запуск перевірки; звіт «Перевірити знову» перезаписує. */
export function useItemFactCheck(id: string, priv: boolean) {
  const { state, prefs } = useArchive();
  const ready = state.status === "ready" ? state : null;
  const task = useAiTask<FactCheckReport, FactCheckStage>();
  const [saved, setSaved] = useState<FactCheckReport | null>(null);
  const [blocked, setBlocked] = useState(false);
  const vault = ready?.vault;

  useEffect(() => {
    setBlocked(false);
    let live = true;
    if (!vault) return;
    readFactCheck(vault, id)
      .then((r) => live && setSaved(r))
      .catch((e: unknown) => console.error("factcheck.json unreadable", e));
    return () => {
      live = false;
    };
  }, [vault, id]);

  const run = useCallback(() => {
    if (!ready) return;
    if (priv) {
      setBlocked(true);
      return;
    }
    setBlocked(false);
    void task.start(async (onStage) => {
      const deps = await researchDeps(ready.platform, prefs);
      const report = await factCheckItem(deps, ready.vault, id, onStage);
      setSaved(report);
      return report;
    });
  }, [ready, priv, prefs, id, task.start]);

  return { saved, task: task.state, blocked, run };
}

/** Секція «Факт-чек» в записі: прогрес, помилка або збережений звіт з датою. */
export function FactCheckSection({
  fc,
  onOpen,
}: {
  fc: ReturnType<typeof useItemFactCheck>;
  onOpen: (url: string) => void;
}) {
  const { t, locale } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const running = fc.task.status === "running";
  // Після запуску з панелі дій показати секцію.
  useEffect(() => {
    if (running) ref.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [running]);

  if (!running && fc.task.status !== "failed" && !fc.saved && !fc.blocked) return null;
  const report = fc.saved;
  const problem: AiProblem | null =
    fc.task.status === "failed" ? fc.task.problem : fc.blocked ? { kind: "private" } : null;

  return (
    <section ref={ref} className="flex flex-col gap-3 px-page" aria-label={t("factCheck.title")}>
      <h2 className="t-title text-on-surface">{t("factCheck.title")}</h2>
      {running && (
        <p role="status" className="t-preview flex items-center gap-3 text-on-surface-variant">
          <CircleNotch size={20} className="animate-spin" aria-hidden />
          {t(
            fc.task.status === "running" && fc.task.stage ? STAGES[fc.task.stage] : "stage.working",
          )}
        </p>
      )}
      {problem && <Problem problem={problem} locale={locale} />}
      {report && !running && (
        <>
          <p className="t-meta flex items-center justify-between gap-3 text-on-surface-muted">
            <span>
              {t("factCheck.checked", { date: dateLabel(report.checkedAt, new Date(), locale) })}
            </span>
            <button
              type="button"
              onClick={fc.run}
              className="t-label min-h-11 rounded-full px-4 text-on-surface transition-state hover:bg-surface-high"
            >
              {t("factCheck.again")}
            </button>
          </p>
          <Report report={report} onOpen={onOpen} />
        </>
      )}
    </section>
  );
}

function Problem({ problem, locale }: { problem: AiProblem; locale: string }) {
  const { t } = useI18n();
  const { key, params } = problemText(problem, locale);
  const toSettings = problem.kind === "needs_key" || problem.kind === "key_rejected";
  return (
    <p role="alert" className="t-preview text-on-surface-variant">
      {t(key, params)}
      {toSettings && (
        <button
          type="button"
          onClick={() => go({ tab: "settings" })}
          className="t-label ml-2 min-h-11 rounded-full px-3 text-on-surface underline"
        >
          {t("ai.openSettings")}
        </button>
      )}
    </p>
  );
}

function Report({ report, onOpen }: { report: FactCheckReport; onOpen: (url: string) => void }) {
  const { t } = useI18n();
  if (report.claims.length === 0) {
    return (
      <p className="t-preview flex items-center gap-2 text-on-surface-variant">
        <Question size={18} aria-hidden />
        {t("factCheck.noClaims")}
      </p>
    );
  }
  return <FactCheckReportView report={report} onOpen={onOpen} />;
}
