import { guessRelease } from "@study/core";
import {
  type SubtitleHit,
  type SubtitleProvider,
  searchCascade,
  searchTitles,
  type TitleHit,
  wyzieProvider,
} from "@study/media-sources";
import { Button, Icon, Input, MetaLabel } from "@study/ui";
import { type FormEvent, useEffect, useId, useState } from "react";
import { platform } from "../../platform";
import { useT } from "../../shared/i18n";
import { usePlayerSource } from "../../shared/media/sourceStore";
import { getServiceKey } from "../../shared/services/keys";
import { ButtonLink } from "../../shared/ui/ButtonLink";

type Step =
  | { kind: "query" }
  | { kind: "busy"; what: "titles" | "subtitles" | "download" }
  | { kind: "titles"; hits: TitleHit[] }
  | { kind: "subtitles"; title: TitleHit; provider: SubtitleProvider; hits: SubtitleHit[] }
  | { kind: "done"; name: string }
  | { kind: "error"; message: string };

interface Keys {
  tmdb: string | null;
  wyzie: string | null;
}

/**
 * Автопошук субтитрів (docs/ARCHITECTURE.md §6): назва з імені файлу → фільм/серіал у TMDB →
 * сезон і серія → каскад джерел (поки Wyzie) → файл потрапляє в плеєр, як вибраний вручну.
 */
export function SubtitleSearch({ videoName, language }: { videoName: string; language: string }) {
  const t = useT();
  const guess = guessRelease(videoName);
  const [keys, setKeys] = useState<Keys | null>(null);
  const [query, setQuery] = useState(guess.title);
  const [title, setTitle] = useState<TitleHit | null>(null);
  const [season, setSeason] = useState(String(guess.season ?? 1));
  const [episode, setEpisode] = useState(String(guess.episode ?? 1));
  const [step, setStep] = useState<Step>({ kind: "query" });

  useEffect(() => {
    void Promise.all([getServiceKey("tmdb"), getServiceKey("wyzie")]).then(([tmdb, wyzie]) =>
      setKeys({ tmdb, wyzie }),
    );
  }, []);

  const fail = (e: unknown) =>
    setStep({ kind: "error", message: e instanceof Error ? e.message : String(e) });

  async function findTitles(e: FormEvent) {
    e.preventDefault();
    if (!keys?.tmdb || !query.trim()) return;
    setStep({ kind: "busy", what: "titles" });
    try {
      setStep({
        kind: "titles",
        hits: await searchTitles(platform.fetch, keys.tmdb, query.trim()),
      });
    } catch (err) {
      fail(err);
    }
  }

  async function findSubtitles(target: TitleHit) {
    if (!keys?.wyzie) return;
    setTitle(target);
    setStep({ kind: "busy", what: "subtitles" });
    const tv = target.kind === "tv";
    try {
      const found = await searchCascade([wyzieProvider(platform.fetch, keys.wyzie)], {
        tmdbId: target.tmdbId,
        season: tv ? Number(season) || 1 : null,
        episode: tv ? Number(episode) || 1 : null,
        language,
      });
      setStep(
        found
          ? {
              kind: "subtitles",
              title: target,
              provider: found.provider,
              hits: found.hits.slice(0, 12),
            }
          : { kind: "error", message: t("player.search.nothing") },
      );
    } catch (err) {
      fail(err);
    }
  }

  async function take(provider: SubtitleProvider, hit: SubtitleHit) {
    setStep({ kind: "busy", what: "download" });
    try {
      const file = await provider.download(hit);
      if (usePlayerSource.getState().setSubtitleText(file.fileName, file.text) === 0) {
        setStep({ kind: "error", message: t("player.source.subtitlesInvalid") });
        return;
      }
      setStep({ kind: "done", name: file.fileName });
    } catch (err) {
      fail(err);
    }
  }

  if (!keys) return null;

  return (
    <div className="flex flex-col gap-3 rounded-md border border-outline-variant p-3">
      <span className="t-title-md">{t("player.search.title")}</span>
      {!keys.tmdb || !keys.wyzie ? (
        <>
          <p className="t-body-md text-on-surface-variant">{t("player.search.needKeys")}</p>
          <ButtonLink to="/settings" variant="outline" icon="key" className="self-start">
            {t("player.search.openSettings")}
          </ButtonLink>
        </>
      ) : (
        <>
          <form className="flex gap-2" onSubmit={findTitles}>
            <Input
              icon="search"
              className="flex-1"
              aria-label={t("player.search.query")}
              placeholder={t("player.search.query")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button type="submit" disabled={!query.trim() || step.kind === "busy"}>
              {t("player.search.find")}
            </Button>
          </form>

          {(title?.kind === "tv" || guess.season !== null) && (
            <div className="flex items-center gap-2">
              <NumberField label={t("player.search.season")} value={season} onChange={setSeason} />
              <NumberField
                label={t("player.search.episode")}
                value={episode}
                onChange={setEpisode}
              />
            </div>
          )}

          {step.kind === "busy" && (
            <p className="t-body-md text-on-surface-variant" role="status">
              {t(`player.search.busy.${step.what}`)}
            </p>
          )}

          {step.kind === "titles" &&
            (step.hits.length === 0 ? (
              <p className="t-body-md text-on-surface-variant">{t("player.search.noTitles")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {step.hits.slice(0, 8).map((hit) => (
                  <li key={`${hit.kind}:${hit.tmdbId}`}>
                    <ResultButton
                      icon={hit.kind === "tv" ? "live_tv" : "movie"}
                      title={hit.title}
                      meta={[
                        t(hit.kind === "tv" ? "player.search.tv" : "player.search.movie"),
                        hit.year ? String(hit.year) : null,
                      ]}
                      onClick={() => void findSubtitles(hit)}
                    />
                  </li>
                ))}
              </ul>
            ))}

          {step.kind === "subtitles" && (
            <>
              <MetaLabel>
                {t("player.search.found", { title: step.title.title, count: step.hits.length })}
              </MetaLabel>
              <ul className="flex flex-col gap-1">
                {step.hits.map((hit) => (
                  <li key={hit.id}>
                    <ResultButton
                      icon="subtitles"
                      title={hit.name}
                      meta={[
                        hit.format.toUpperCase(),
                        hit.hearingImpaired ? t("player.search.hi") : null,
                        hit.downloads !== null
                          ? t("player.search.downloads", { count: hit.downloads })
                          : null,
                        hit.source,
                      ]}
                      onClick={() => void take(step.provider, hit)}
                    />
                  </li>
                ))}
              </ul>
              {title?.kind === "tv" && (
                <Button
                  variant="ghost"
                  icon="refresh"
                  className="self-start"
                  onClick={() => void findSubtitles(step.title)}
                >
                  {t("player.search.again")}
                </Button>
              )}
            </>
          )}

          {step.kind === "done" && (
            <p className="t-body-md text-on-surface-variant" role="status">
              {t("player.search.done", { name: step.name })}
            </p>
          )}
          {step.kind === "error" && (
            <p className="t-body-md text-error" role="alert">
              {step.message}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function ResultButton({
  icon,
  title,
  meta,
  onClick,
}: {
  icon: string;
  title: string;
  meta: (string | null)[];
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full touch:min-h-11 items-start gap-3 rounded-md px-2 py-2 text-left transition-state hover:bg-surface-high"
    >
      <Icon name={icon} className="text-on-surface-variant" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate t-title-md">{title}</span>
        <MetaLabel>{meta.filter(Boolean).join(" · ")}</MetaLabel>
      </span>
    </button>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="t-label-lg">
        {label}
      </label>
      <Input
        id={id}
        className="w-20"
        type="number"
        inputMode="numeric"
        min={0}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
