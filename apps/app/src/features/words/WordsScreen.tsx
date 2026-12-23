import { cn, IconButton, Input, ScreenShell, Sheet, Skeleton } from "@study/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addWord,
  type ContextRow,
  listWords,
  removeWord,
  setWordStatus,
  updateWordMeaning,
  type WordRow,
  wordContexts,
} from "../../shared/cards/cards";
import { useT } from "../../shared/i18n";
import { canSpeak, speak } from "../../shared/speech";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { TextButton } from "../../shared/words/WordCard";

type Filter = "learning" | "known";

/** Словник людини: що вчиться і що вже відоме. */
export function WordsScreen() {
  const t = useT();
  const [rows, setRows] = useState<WordRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("learning");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await listWords()).sort((a, b) => b.createdAt - a.createdAt));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const count = (f: Filter) => rows?.filter((r) => group(r) === f).length ?? 0;
  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      rows?.filter(
        (r) =>
          group(r) === filter &&
          (!q || r.lemma.includes(q) || r.meaning?.toLowerCase().includes(q)),
      ),
    [rows, filter, q],
  );
  const open = rows?.find((r) => r.id === openId);

  return (
    <ScreenShell
      primaryMaxWidth="reading"
      header={{
        title: t("words.title"),
        plain: true,
        large: true,
        back: <IconLink to="/languages" icon="arrow_back" label={t("common.back")} />,
      }}
      primary={
        failed ? (
          <p className="t-body-lg text-error" role="alert">
            {t("words.loadFailed")}
          </p>
        ) : !rows || !shown ? (
          <Skeleton className="h-40 w-full" />
        ) : rows.length === 0 ? (
          <div className="flex flex-col gap-5 py-6">
            <p className="t-body-lg text-on-surface-variant">{t("words.empty")}</p>
            <BigLink to="/languages/watch">{t("languages.openVideo")}</BigLink>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Input
              icon="search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("words.search")}
              aria-label={t("words.search")}
            />
            <div className="flex gap-2">
              {(["learning", "known"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "min-h-11 rounded-md px-4 t-label-lg transition-state",
                    filter === f ? "bg-accent text-on-accent" : "bg-surface",
                  )}
                >
                  {t(`words.filter.${f}`, { count: count(f) })}
                </button>
              ))}
            </div>
            {shown.length === 0 && (
              <p className="py-4 t-body-lg text-on-surface-variant">{t("words.nothing")}</p>
            )}
            <ul className="flex flex-col">
              {shown.map((w) => (
                <li key={w.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(w.id)}
                    className="-mx-3 flex w-[calc(100%+24px)] min-h-14 flex-col justify-center rounded-md px-3 py-2 text-left transition-state mouse:hover:bg-surface"
                  >
                    <span className="t-title-md" lang={w.lang}>
                      {w.lemma}
                    </span>
                    {w.meaning && (
                      <span className="line-clamp-1 t-body-md text-on-surface-variant">
                        {w.meaning}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            <Sheet
              open={open !== undefined}
              onOpenChange={(v) => !v && setOpenId(null)}
              title={open?.lemma ?? ""}
              description={open?.ipa ?? undefined}
              closeLabel={t("common.close")}
            >
              {open && (
                <WordDetails
                  key={open.id}
                  word={open}
                  onChanged={async (close) => {
                    if (close) setOpenId(null);
                    await load();
                  }}
                />
              )}
            </Sheet>
          </div>
        )
      }
    />
  );
}

const group = (r: WordRow): Filter =>
  r.status === "known" || r.status === "ignored" ? "known" : "learning";

function WordDetails({
  word,
  onChanged,
}: {
  word: WordRow;
  onChanged: (close: boolean) => Promise<void>;
}) {
  const t = useT();
  const [contexts, setContexts] = useState<ContextRow[]>([]);
  const [meaning, setMeaning] = useState(word.meaning ?? "");
  const learning = group(word) === "learning";
  useEffect(() => {
    wordContexts(word.id)
      .then(setContexts)
      .catch(() => undefined);
  }, [word.id]);
  const changed = meaning.trim() !== (word.meaning ?? "") && meaning.trim() !== "";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="word-meaning" className="t-body-md text-on-surface-variant">
          {t("words.meaning")}
        </label>
        <Input id="word-meaning" value={meaning} onChange={(e) => setMeaning(e.target.value)} />
      </div>
      {contexts.length > 0 && (
        <ul className="flex flex-col gap-3">
          {contexts.map((c) => (
            <li key={c.id} className="flex items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="t-body-lg" lang={word.lang}>
                  {c.sentence}
                </p>
                {c.sourceTitle && (
                  <p className="truncate t-body-md text-on-surface-variant">{c.sourceTitle}</p>
                )}
              </div>
              {canSpeak() && (
                <IconButton
                  icon="volume_up"
                  label={t("words.listen")}
                  onClick={() => speak(c.sentence, word.lang)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {changed ? (
        <BigButton
          onClick={() =>
            void updateWordMeaning(word.id, meaning.trim()).then(() => onChanged(false))
          }
        >
          {t("words.save")}
        </BigButton>
      ) : learning ? (
        <BigButton
          tone="quiet"
          onClick={() => void setWordStatus(word, "known").then(() => onChanged(true))}
        >
          {t("words.known")}
        </BigButton>
      ) : (
        <BigButton
          onClick={() =>
            void addWord({ ...word, rank: word.freqRank }, null).then(() => onChanged(true))
          }
        >
          {t("words.learnAgain")}
        </BigButton>
      )}
      <TextButton onClick={() => void removeWord(word.id).then(() => onChanged(true))}>
        {t("words.delete")}
      </TextButton>
    </div>
  );
}
