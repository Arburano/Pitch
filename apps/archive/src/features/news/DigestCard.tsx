import { Sparkle } from "@phosphor-icons/react";
import type { Digest } from "@study/inbox";
import { useI18n } from "../../i18n";
import { timeLabel } from "../../shared/feed";
import { type AiProblem, problemText } from "../../shared/research";

/** Картка «Дайджест»: заголовок, секції з пунктами й посиланнями `[n]`, кнопка створення. */
export function DigestCard({
  digest,
  digesting,
  problem,
  disabled,
  onMake,
  onOpenEntry,
}: {
  digest: Digest | null;
  /** Скільки записів зараз читається; `null` — не йде. */
  digesting: number | null;
  problem: AiProblem | null;
  disabled: boolean;
  onMake(): void;
  onOpenEntry(url: string): void;
}) {
  const { t, locale } = useI18n();
  const failure = problem ? problemText(problem, locale) : null;
  return (
    <section
      aria-label={t("news.digest")}
      className="mx-page my-3 flex flex-col gap-3 rounded-lg bg-surface p-4"
    >
      <header className="flex items-center gap-2">
        <Sparkle size={20} weight="light" className="text-on-surface" aria-hidden />
        <h2 className="t-title min-w-0 flex-1 text-on-surface">{t("news.digest")}</h2>
        {digest && (
          <span className="t-meta text-on-surface-muted">
            {t("news.digest.made", { time: timeLabel(new Date(digest.generatedAt)) })}
          </span>
        )}
      </header>
      {digesting !== null ? (
        <p role="status" className="t-preview text-on-surface-variant">
          {t("news.digest.reading", { count: digesting })}
        </p>
      ) : digest ? (
        <div className="flex flex-col gap-4">
          {digest.headline && <p className="t-title text-on-surface">{digest.headline}</p>}
          {digest.sections.map((s, si) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the digest is static; titles may repeat
            <div key={`${si}-${s.title}`} className="flex flex-col gap-2">
              <h3 className="t-meta text-on-surface-muted uppercase">{s.title}</h3>
              <ul className="flex flex-col gap-2">
                {s.points.map((p, pi) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the digest is static; texts may repeat
                  <li key={`${si}-${pi}`} className="t-body flex gap-2 text-on-surface-variant">
                    <span aria-hidden>•</span>
                    <span className="min-w-0 flex-1 select-text">
                      {p.text}{" "}
                      {p.refs.map((n) => {
                        const url = digest.entryUrls[n - 1];
                        return url ? (
                          <button
                            key={n}
                            type="button"
                            title={t("news.digest.link", { n })}
                            aria-label={t("news.digest.link", { n })}
                            onClick={() => onOpenEntry(url)}
                            className="t-meta mr-1 text-on-surface underline underline-offset-2"
                          >
                            [{n}]
                          </button>
                        ) : null;
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="t-preview text-on-surface-variant">{t("news.digest.hint")}</p>
      )}
      {failure && (
        <p role="alert" className="t-preview text-error">
          {t(failure.key, failure.params)}
        </p>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={onMake}
        className="t-label min-h-11 self-start rounded-full border border-outline-variant px-5 text-on-surface transition-state hover:bg-surface-high disabled:opacity-40"
      >
        {digest ? t("news.digest.update") : t("news.digest.make")}
      </button>
    </section>
  );
}
