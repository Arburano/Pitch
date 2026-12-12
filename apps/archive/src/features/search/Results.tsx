import { ArrowSquareOut, CircleNotch, MagnifyingGlass, Question } from "@phosphor-icons/react";
import type { FactCheckReport, FactCheckStage, ResearchResult, ResearchStage } from "@study/inbox";
import type { WebResult } from "@study/providers";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { FactCheckReportView } from "../../shared/FactCheckReport";
import { hostOf } from "../../shared/feed";
import { Row, Section } from "../../shared/list";
import {
  type AiProblem,
  type AskResult,
  type AskStage,
  answerParts,
  archiveTitles,
  newRefs,
  problemText,
} from "../../shared/research";
import { Empty } from "../../shared/ui";

export type Stage = AskStage | ResearchStage | FactCheckStage;

const STAGE_KEY: Record<Stage, MessageKey> = {
  reading: "stage.reading",
  answering: "stage.answering",
  planning: "stage.planning",
  searching: "stage.searching",
  writing: "stage.writing",
  claims: "stage.claims",
  judging: "stage.judging",
};

/** Рядок прогресу: що саме робиться зараз. */
export function StageLine({ stage }: { stage: Stage | null }) {
  const { t } = useI18n();
  return (
    <p
      role="status"
      aria-live="polite"
      className="t-preview flex items-center gap-3 px-page py-8 text-on-surface-variant"
    >
      <CircleNotch size={20} className="animate-spin" aria-hidden />
      {t(stage ? STAGE_KEY[stage] : "stage.working")}
    </p>
  );
}

/** Помилка AI-дії: текст причини, до налаштувань (немає/відхилено ключ) або «Повторити». */
export function ProblemView({ problem, onRetry }: { problem: AiProblem; onRetry: () => void }) {
  const { t, locale } = useI18n();
  const { key, params } = problemText(problem, locale);
  const toSettings = problem.kind === "needs_key" || problem.kind === "key_rejected";
  return (
    <Empty icon={Question} title={t(key, params)}>
      {problem.kind !== "private" && (
        <button
          type="button"
          onClick={toSettings ? () => go({ tab: "settings" }) : onRetry}
          className="t-label mt-2 min-h-12 self-start rounded-full border border-outline px-6 text-on-surface transition-state hover:bg-surface"
        >
          {toSettings ? t("ai.openSettings") : t("ai.retry")}
        </button>
      )}
    </Empty>
  );
}

/** Посилання `[n]` на запис архіву. */
function ItemRef({ n, id }: { n: number; id: string }) {
  return (
    <a
      href={href({ tab: "item", id })}
      className="t-label mx-0.5 inline-flex min-h-6 items-center text-on-surface underline"
    >
      [{n}]
    </a>
  );
}

/** Відповідь Gemini: `[n]` — посилання на запис. */
export function AskView({ result }: { result: AskResult }) {
  const { t } = useI18n();
  if (result.passages.length === 0) {
    return (
      <Empty
        icon={MagnifyingGlass}
        title={t("search.ask.nothingTitle")}
        description={t("search.ask.nothingBody", { question: result.question })}
      />
    );
  }
  return (
    <div className="flex flex-col gap-8 pb-8 pt-6">
      {result.answer !== "" && (
        <Section title={t("search.ask.answer")}>
          <p className="t-body px-page text-on-surface">
            {answerParts(result.answer, result.passages.length).map((part, i) =>
              "ref" in part ? (
                <ItemRef
                  // biome-ignore lint/suspicious/noArrayIndexKey: частини відповіді стабільні
                  key={i}
                  n={part.ref}
                  id={result.passages[part.ref - 1]?.id ?? ""}
                />
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: частини відповіді стабільні
                <span key={i}>{part.text}</span>
              ),
            )}
          </p>
        </Section>
      )}
      <Section title={t("search.ask.passages")}>
        {result.passages.map((p, i) => (
          <Row
            key={p.id}
            title={p.title !== "" ? p.title : p.text}
            subtitle={p.title !== "" ? p.text : undefined}
            value={`[${i + 1}]`}
            onClick={() => go({ tab: "item", id: p.id })}
          />
        ))}
      </Section>
    </div>
  );
}

/** Джерела веб-пошуку: рядок відкриває посилання зовнішнім застосунком. */
export function SourceList({
  sources,
  onOpen,
}: {
  sources: WebResult[];
  onOpen: (url: string) => void;
}) {
  return (
    <>
      {sources.map((s, i) => (
        <Row
          key={s.url}
          icon={ArrowSquareOut}
          title={`[${i + 1}] ${s.title}`}
          subtitle={`${hostOf(s.url) ?? s.source}${s.snippet ? ` · ${s.snippet}` : ""}`}
          onClick={() => onOpen(s.url)}
          chevron={false}
        />
      ))}
    </>
  );
}

/** Номери `[n]` джерел знахідки; кожен відкриває своє джерело. */
function SourceRefs({
  refs,
  sources,
  onOpen,
}: {
  refs: number[];
  sources: WebResult[];
  onOpen: (url: string) => void;
}) {
  return (
    <>
      {refs.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => {
            const url = sources[n - 1]?.url;
            if (url) onOpen(url);
          }}
          className="t-label ml-1 min-h-6 text-on-surface-variant underline"
        >
          [{n}]
        </button>
      ))}
    </>
  );
}

/** Результат дошуку: що вже є в архіві, що нове, що лишилось відкритим, джерела. */
export function ResearchView({
  result,
  onOpen,
}: {
  result: ResearchResult;
  onOpen: (url: string) => void;
}) {
  const { t } = useI18n();
  if (result.sources.length === 0 && result.findings.length === 0) {
    return (
      <div className="flex flex-1 flex-col">
        <Empty icon={MagnifyingGlass} title={t("research.nothingNew")} />
        {result.gaps.length > 0 && <Gaps gaps={result.gaps} />}
      </div>
    );
  }
  const own = archiveTitles(result);
  return (
    <div className="flex flex-col gap-8 pb-8 pt-6">
      <p className="t-meta px-page text-on-surface-muted">
        {t("research.note", { question: result.question })}
      </p>
      {(result.known !== "" || own.length > 0) && (
        <Section
          title={t("research.inArchive")}
          description={result.known !== "" ? result.known : undefined}
        >
          {own.map((a) => (
            <Row key={a.id} title={a.title} onClick={() => go({ tab: "item", id: a.id })} />
          ))}
        </Section>
      )}
      {result.findings.length > 0 && (
        <Section title={t("research.new")}>
          <ul className="t-body flex flex-col gap-4 px-page text-on-surface">
            {result.findings.map((f) => (
              <li key={f.text}>
                {f.text}
                <SourceRefs
                  refs={newRefs(f.text, f.sources)}
                  sources={result.sources}
                  onOpen={onOpen}
                />
                {newRefs(f.text, f.archive).map((n) => {
                  const id = own[n - 1]?.id;
                  return id ? <ItemRef key={`a${n}`} n={n} id={id} /> : null;
                })}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {result.gaps.length > 0 && <Gaps gaps={result.gaps} />}
      {result.sources.length > 0 && (
        <Section title={t("research.sources")}>
          <SourceList sources={result.sources} onOpen={onOpen} />
        </Section>
      )}
    </div>
  );
}

function Gaps({ gaps }: { gaps: string[] }) {
  const { t } = useI18n();
  return (
    <Section title={t("research.stillOpen")}>
      <ul className="t-body flex list-disc flex-col gap-1 px-page pl-9 text-on-surface-variant">
        {gaps.map((g) => (
          <li key={g}>{g}</li>
        ))}
      </ul>
    </Section>
  );
}

/** Вердикт по кожному твердженню і джерела. */
export function FactCheckView({
  report,
  onOpen,
}: {
  report: FactCheckReport;
  onOpen: (url: string) => void;
}) {
  const { t } = useI18n();
  if (report.claims.length === 0) {
    return <Empty icon={Question} title={t("factCheck.noClaims")} />;
  }
  return (
    <div className="px-page pb-8 pt-6">
      <FactCheckReportView report={report} onOpen={onOpen} />
    </div>
  );
}
