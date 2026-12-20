import { AgentError, type AnswerResult, type QuestionView } from "@study/agent-module";
import { cn, Icon } from "@study/ui";
import { deviceTimeZone, localDateOf, wallOf } from "@study/workspace-module";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { errorMessage, ReadOnlyError, useWorkspace } from "../../shared/data";
import { dayMonth } from "../../shared/format";
import { ActionButton } from "../../shared/ui";

/** «18:30» (сьогодні) або «22 груд 18:30». */
function whenOf(iso: string, locale: "uk" | "en"): string {
  const tz = deviceTimeZone();
  const ms = Date.parse(iso);
  const w = wallOf(ms, tz);
  return w.date === localDateOf(Date.now(), tz) ? w.time : `${dayMonth(w.date, locale)} ${w.time}`;
}

/**
 * Картка питання агента (SCREENS §23, макети 29 і D5): 2–6 варіантів (радіо або чекбокси для
 * `multi`) з рядком наслідку, «Інше…» (`allowOther`), «Обрати» і підказка, що вибір одразу
 * змінить план. Після відповіді — «Обрано: …» (і «зі шторки»); прострочене — «Питання закрито
 * о …». Вибір = підтвердження: `agent.answer` застосовує дії вибраних варіантів.
 */
export function QuestionCard({
  question: q,
  threadId,
}: {
  question: QuestionView;
  threadId: string;
}) {
  const { t, locale } = useI18n();
  const ids = useId();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const [chosen, setChosen] = useState<string[]>(q.defaultId ? [q.defaultId] : []);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const open = q.status === "open";
  const hasActions = q.options.some((o) => o.action);
  const picked = open ? chosen : (q.answer?.optionIds ?? []);
  const canSubmit = open && !busy && !readOnly && (chosen.length > 0 || other.trim().length > 0);

  const toggle = (id: string) => {
    if (!open) return;
    if (q.multi) setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
    else setChosen([id]);
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    try {
      const r = await mutate<AnswerResult>("agent.answer", {
        questionId: q.id,
        optionIds: chosen,
        ...(other.trim() ? { other: other.trim() } : {}),
        via: "app",
      });
      if (r.failed.length > 0) {
        agent.notice(t("question.failed", { n: r.failed.length }));
      } else if (r.error) {
        agent.notice(t("question.saved"), {
          label: t("question.continue"),
          run: () => void agent.retry(threadId),
        });
      } else if (r.applied.length > 0) {
        agent.notice(t("question.applied", { n: r.applied.length }));
      }
    } catch (err) {
      if (!(err instanceof AgentError))
        console.error("workspace: answering the question failed", err);
      agent.notice(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("question.error", { message: errorMessage(err) }),
      );
    } finally {
      setBusy(false);
    }
  };

  const labels = (q.answer?.optionIds ?? [])
    .map((id) => q.options.find((o) => o.id === id)?.label ?? id)
    .join(", ");
  const name = `${ids}-q`;
  return (
    <form
      onSubmit={submit}
      aria-label={`${t("question.label")}: ${q.question}`}
      className={cn(
        "ml-9 flex flex-col gap-3 rounded-2xl p-4 landscape:max-w-[var(--ws-question-w)]",
        open ? "ring-accent-soft bg-surface" : "bg-surface-low",
      )}
    >
      <p
        className={cn(
          "t-section flex items-center gap-2",
          open ? "text-accent" : "text-on-surface-muted",
        )}
      >
        <Icon name="help" size={16} />
        {open && q.expiresAt
          ? t("question.until", { time: whenOf(q.expiresAt, locale) })
          : t("question.label")}
      </p>
      <h3 className={cn("t-title break-words", !open && "text-on-surface-variant")}>
        {q.question}
      </h3>
      <fieldset className="flex flex-col gap-2" disabled={!open || busy || readOnly}>
        <legend className="sr-only">{q.question}</legend>
        {q.options.map((o) => {
          const on = picked.includes(o.id);
          return (
            <label
              key={o.id}
              className={cn(
                "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-state",
                open ? "bg-bg hover:bg-surface-high" : "bg-transparent",
                on && open && "ring-accent",
                !open && !on && "opacity-60",
              )}
            >
              <input
                type={q.multi ? "checkbox" : "radio"}
                name={name}
                checked={on}
                onChange={() => toggle(o.id)}
                className="h-5 w-5 shrink-0 accent-accent"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-label break-words">{o.label}</span>
                {o.detail && (
                  <span className="t-caption break-words text-on-surface-muted">{o.detail}</span>
                )}
              </span>
              {open && o.id === q.defaultId && (
                <span className="t-caption shrink-0 text-accent">{t("question.suggested")}</span>
              )}
            </label>
          );
        })}
        {q.allowOther && open && (
          <input
            value={other}
            onChange={(e) => setOther(e.target.value)}
            maxLength={500}
            aria-label={t("question.other")}
            placeholder={t("question.other")}
            className="t-body h-12 rounded-xl bg-bg px-4 outline-none placeholder:text-on-surface-muted focus:ring-accent"
          />
        )}
      </fieldset>
      {open ? (
        <div className="flex flex-wrap items-center gap-3">
          <ActionButton type="submit" tone="accent" disabled={!canSubmit} aria-busy={busy}>
            {busy ? t("question.applying") : t("question.choose")}
          </ActionButton>
          {hasActions && <span className="t-meta text-on-surface-muted">{t("question.hint")}</span>}
        </div>
      ) : (
        <p className="t-meta flex items-center gap-1.5 text-on-surface-variant">
          <Icon
            name={
              q.status === "answered" ? "check" : q.status === "expired" ? "schedule" : "update"
            }
            size={16}
          />
          {q.status === "answered"
            ? [
                labels ? t("question.chosen", { labels }) : null,
                q.answer?.other ? t("question.otherText", { text: q.answer.other }) : null,
                q.answer?.via === "notification" ? t("question.viaShade") : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : q.status === "expired"
              ? t("question.closed", { time: q.expiresAt ? whenOf(q.expiresAt, locale) : "" })
              : t("question.superseded")}
        </p>
      )}
    </form>
  );
}
