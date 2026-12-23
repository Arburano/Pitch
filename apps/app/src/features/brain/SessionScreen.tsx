import { EXERCISES, type ExerciseId, type SessionStep } from "@study/core";
import { cn, Icon, ScreenShell, Skeleton } from "@study/ui";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../../shared/i18n";
import { loadSession } from "../../shared/training/data";
import { formatLevel, formatScore } from "../../shared/training/format";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { FIXED_LEVEL, GAMES } from "./games";
import { type GameResult, loadStats, type StatsMap, saveResult } from "./results";

type Done = Partial<Record<ExerciseId, { result: GameResult; record: boolean }>>;

/** Сесія дня: чотири вправи поспіль, між ними лише правила наступної. */
export function SessionScreen() {
  const { t, locale } = useI18n();
  const [plan, setPlan] = useState<SessionStep[] | null>(null);
  const [stats, setStats] = useState<StatsMap | null>(null);
  const [done, setDone] = useState<Done>({});
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState<"load" | "save" | null>(null);

  useEffect(() => {
    Promise.all([loadSession(), loadStats()])
      .then(([p, s]) => {
        setPlan(p);
        setStats(s);
      })
      .catch(() => setFailed("load"));
  }, []);

  const index = plan?.findIndex((s) => !s.done) ?? 0;
  const id = plan?.[index]?.id;
  const info = EXERCISES.find((e) => e.id === id);

  const finish = useCallback(
    (result: GameResult) => {
      if (!id) return;
      setPlaying(false);
      saveResult(id, result)
        .then((record) => setDone((d) => ({ ...d, [id]: { result, record } })))
        .catch(() => {
          setFailed("save");
          setDone((d) => ({ ...d, [id]: { result, record: false } }));
        })
        .finally(() =>
          setPlan((p) => p?.map((s) => (s.id === id ? { ...s, done: true } : s)) ?? null),
        );
    },
    [id],
  );

  const Game = id && GAMES[id];
  const level = id && stats?.[id].nextLevel;
  return (
    <ScreenShell
      immersive
      primaryMaxWidth="reading"
      header={{
        title: playing && info ? t(`training.exercises.${info.id}.title`) : t("training.session"),
        plain: true,
        back: <IconLink to="/brain" icon="arrow_back" label={t("training.backToBrain")} />,
      }}
      primary={
        failed === "load" ? (
          <p className="t-body-lg text-error" role="alert">
            {t("training.loadFailed")}
          </p>
        ) : !plan || !stats ? (
          <Skeleton className="h-40 w-full" />
        ) : playing && Game && level ? (
          <Game key={id} startLevel={level} onFinish={finish} />
        ) : (
          <div className="flex min-h-[70dvh] flex-col justify-center gap-6">
            <ol
              className="flex gap-2"
              aria-label={t("training.sessionStep", { n: index + 1, total: plan.length })}
            >
              {plan.map((s, i) => (
                <li
                  key={s.id}
                  className={cn(
                    "h-1.5 flex-1 rounded-full",
                    s.done ? "bg-accent" : i === index ? "bg-on-surface" : "bg-surface-high",
                  )}
                />
              ))}
            </ol>
            {info && level ? (
              <>
                <div className="flex flex-col gap-3">
                  <h2 className="t-display-lg-m">{t(`training.exercises.${info.id}.title`)}</h2>
                  <p className="t-body-lg">{t(`training.exercises.${info.id}.rules`)}</p>
                  {!FIXED_LEVEL.has(info.id) && (
                    <p className="t-body-md text-on-surface-variant">
                      {formatLevel(t, info, level)}
                    </p>
                  )}
                </div>
                <BigButton onClick={() => setPlaying(true)}>{t("training.start")}</BigButton>
              </>
            ) : (
              <>
                <h2 className="t-display-lg-m">{t("training.sessionDone")}</h2>
                <ul className="flex flex-col">
                  {plan.map((s) => {
                    const own = EXERCISES.find((e) => e.id === s.id);
                    const mine = done[s.id];
                    const score = mine?.result.score ?? stats[s.id].last?.score;
                    return (
                      <li key={s.id} className="flex min-h-12 items-center gap-3 py-2">
                        <Icon name="check" className="text-accent" />
                        <span className="min-w-0 flex-1 t-title-md">
                          {t(`training.exercises.${s.id}.title`)}
                          {mine?.record && (
                            <span className="block t-body-md text-accent">
                              {t("training.newRecord")}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 t-body-md text-on-surface-variant tabular-nums">
                          {own && score !== undefined && formatScore(t, locale, own, score)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <BigLink to="/brain">{t("training.toBrain")}</BigLink>
              </>
            )}
            {failed === "save" && (
              <p className="t-body-md text-error" role="alert">
                {t("training.saveFailed")}
              </p>
            )}
          </div>
        )
      }
    />
  );
}
