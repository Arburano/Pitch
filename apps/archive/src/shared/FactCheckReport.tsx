import type { FactCheckReport } from "@study/inbox";
import { cn } from "@study/ui";
import { useI18n } from "../i18n";
import { hostOf } from "./feed";
import { Row, Section } from "./list";
import { refsLabel, VERDICT_LOOK } from "./research";

/** Звіт факт-чеку: підсумок, вердикт по кожному твердженню, джерела (рядок відкриває посилання). */
export function FactCheckReportView({
  report,
  onOpen,
}: {
  report: FactCheckReport;
  onOpen: (url: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-6">
      {report.summary !== "" && <p className="t-body text-on-surface">{report.summary}</p>}
      <ul className="flex flex-col gap-3">
        {report.claims.map((c) => {
          const look = VERDICT_LOOK[c.verdict];
          return (
            <li
              key={c.claim}
              className="flex flex-col gap-2 rounded-lg border border-outline-variant p-4"
            >
              <p
                className={cn(
                  "t-label flex items-center gap-2",
                  look.strong ? "text-on-surface" : "text-on-surface-variant",
                )}
              >
                <look.icon size={18} weight={look.strong ? "fill" : "regular"} aria-hidden />
                {t(look.label)}
              </p>
              <p className="t-body text-on-surface">{c.claim}</p>
              {c.explanation !== "" && (
                <p className="t-preview text-on-surface-variant">
                  {c.explanation} {refsLabel(c)}
                </p>
              )}
              {c.basis === "modelKnowledge" && (
                <p className="t-meta text-on-surface-muted">{t("factCheck.modelKnowledge")}</p>
              )}
            </li>
          );
        })}
      </ul>
      {report.sources.length > 0 && (
        <div className="-mx-page">
          <Section title={t("factCheck.sources")}>
            {report.sources.map((s, i) => (
              <Row
                key={s.url}
                title={`[${i + 1}] ${s.title}`}
                subtitle={hostOf(s.url) ?? s.source}
                onClick={() => onOpen(s.url)}
                chevron={false}
              />
            ))}
          </Section>
        </div>
      )}
    </div>
  );
}
