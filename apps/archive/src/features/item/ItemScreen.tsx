import {
  ArrowSquareOut,
  BookmarkSimple,
  Check,
  ClipboardText,
  Plus,
  Question,
  SealCheck,
  Sparkle,
  Spinner,
  Trash,
} from "@phosphor-icons/react";
import { enrichReadiness, usesYtDlp } from "@study/inbox";
import { MissingKey } from "@study/providers";
import { Sheet, Skeleton } from "@study/ui";
import type { ItemEntry } from "@study/vault";
import { useEffect, useState } from "react";
import { back } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { useArchive, useCurrentStep } from "../../shared/data";
import { installCommand, missingTools } from "../../shared/downloader";
import { TopicSuggestions } from "../../shared/FeedView";
import { dateLabel, dayLabel, hostOf, timeLabel } from "../../shared/feed";
import { kindIcon } from "../../shared/icons";
import {
  fetchedBody,
  gotNothing,
  missingVideo,
  parseTranslation,
  previewDuplicatesFetched,
  type StepLine,
  stepLines,
  stepsSummary,
  type TranslationLayer,
  translationByDefault,
} from "../../shared/itemView";
import { Row } from "../../shared/list";
import { NewTopicSheet } from "../../shared/NewTopicSheet";
import { inPrivateTopic, PrivateItem } from "../../shared/processing";
import { Empty, IconAction, ScreenTitle } from "../../shared/ui";
import { FactCheckSection, useItemFactCheck } from "./FactCheck";
import { FoldedText } from "./FoldedText";
import { ItemCover, ItemFiles, ItemImages } from "./ItemMedia";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ItemScreen({ id }: { id: string }) {
  const { t } = useI18n();
  const { state } = useArchive();
  const title = (actions?: React.ReactNode) => (
    <ScreenTitle
      title={t("item.title")}
      size="small"
      onBack={back}
      backLabel={t("common.back")}
      actions={actions}
    />
  );

  if (state.status === "loading") {
    return (
      <>
        {title()}
        <div className="flex flex-col gap-4 px-page pt-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-10" />
          <Skeleton className="h-32" />
        </div>
      </>
    );
  }
  const entry = state.status === "ready" ? state.entries.find((e) => e.item.id === id) : undefined;
  if (!entry) {
    return (
      <>
        {title()}
        <Empty icon={Question} title={t("item.gone.title")} description={t("item.gone.body")} />
      </>
    );
  }
  return <Loaded entry={entry} />;
}

function Loaded({ entry }: { entry: ItemEntry }) {
  const { t, locale } = useI18n();
  const archive = useArchive();
  const current = useCurrentStep();
  const { state } = archive;
  const item = entry.item;
  const projects = state.status === "ready" ? state.projects : [];
  const platform = state.status === "ready" ? state.platform : null;
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [newTopic, setNewTopic] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const vault = state.status === "ready" ? state.vault : null;
  const [layer, setLayer] = useState<TranslationLayer | null>(null);
  const [mode, setMode] = useState<"original" | "translation" | null>(null);
  const targetLang = archive.prefs.translateTo;
  // biome-ignore lint/correctness/useExhaustiveDependencies: перечитати шар, коли змінились запис, мова чи стан кроків
  useEffect(() => {
    let live = true;
    void vault
      ?.readItemLayer(item.id, "translation.json")
      .then((json) => live && setLayer(parseTranslation(json, targetLang)))
      .catch(() => live && setLayer(null));
    return () => {
      live = false;
    };
  }, [vault, item.id, targetLang, entry]);
  const language =
    typeof item.json.ai === "object" && item.json.ai !== null
      ? String((item.json.ai as Record<string, unknown>).language ?? "")
      : "";
  const shown =
    layer !== null &&
    (mode ??
      (translationByDefault(language, archive.prefs.translateKeep)
        ? "translation"
        : "original")) === "translation"
      ? layer
      : null;

  const fail = (key: MessageKey) => (e: unknown) => setNotice(t(key, { message: message(e) }));
  const openPath = (path: string) => void platform?.openPath(path).catch(fail("item.openFailed"));
  const openUrl = (url: string) => void platform?.openUrl(url).catch(fail("item.openFailed"));

  const copy = async () => {
    const text = entry.preview !== "" ? entry.preview : (item.url ?? "");
    if (text === "") return;
    try {
      await navigator.clipboard.writeText(text);
      setNotice(t("item.copied"));
    } catch (e) {
      fail("item.actionFailed")(e);
    }
  };

  const summarize = async () => {
    setSummarizing(true);
    setNotice(null);
    try {
      await archive.summarize(item.id);
    } catch (e) {
      if (e instanceof PrivateItem) setNotice(t("item.private"));
      else if (e instanceof MissingKey) setNotice(t("settings.process.needsKey"));
      else fail("item.actionFailed")(e);
    } finally {
      setSummarizing(false);
    }
  };

  const remove = async () => {
    setConfirm(false);
    try {
      await archive.deleteItem(item.id);
      back();
    } catch (e) {
      fail("item.actionFailed")(e);
    }
  };

  const toggleTopic = (pid: string) => {
    const has = item.projectIds.includes(pid);
    const next = has ? item.projectIds.filter((x) => x !== pid) : [...item.projectIds, pid];
    void archive.setTopics(item.id, next).catch(fail("item.actionFailed"));
  };

  const now = new Date();
  const created = item.createdAt;
  const Glyph = kindIcon(item);
  const host = hostOf(item.url);
  const fetched = fetchedBody(entry.fetched);
  const body = entry.preview;
  const showBody =
    body !== "" && body !== item.url && !previewDuplicatesFetched(body, entry.fetched);
  const bodyFromFetched = item.url !== undefined && entry.text.trim() === item.url;
  const isVideoKind = item.kind === "video";
  const priv = inPrivateTopic(item.projectIds, projects);
  // Транскрибувати нічого, якщо запис без аудіо й відео: очікування транскрипту тоді не показуємо.
  const hasAv =
    item.kind === "video" ||
    item.durationSec !== undefined ||
    item.media.some((m) => m.isVideo || m.isAudio);
  const readiness = enrichReadiness(entry);
  const videoLink =
    item.url !== undefined && URL.canParse(item.url) && usesYtDlp(new URL(item.url));
  // Поки йде прохід, файл запису перечитується лише після кроку: «зараз» береться з черги.
  const working = current?.id === item.id ? current : null;
  const status = working ? { ...item.status, [working.step]: "running" } : item.status;
  const lines = stepLines({
    status,
    ...(working?.percent !== undefined ? { progress: working.percent, cancellable: true } : {}),
    metered: archive.metered && videoLink && !item.skipVideo && archive.prefs.videoMode === "wifi",
    errors: item.errors,
    url: item.url ?? null,
    readiness: readiness === "waiting_for_transcript" && !hasAv ? undefined : readiness,
    missingVideo: missingVideo(item),
    gotNothing: gotNothing({ url: item.url, fetched: entry.fetched, media: item.media }),
  });
  /** Кнопка біля рядка кроку. Без yt-dlp «Завантажити відео» пояснює, що встановити. */
  const act = async ({ step, action }: StepLine) => {
    setNotice(null);
    if (action?.kind === "cancel") return archive.cancelDownload();
    if (action?.kind === "force") {
      const status = await platform?.downloader.refresh();
      const command = videoLink && status ? installCommand(status) : null;
      if (status && command) {
        setNotice(t("downloader.missing", { tools: missingTools(status).join(", "), command }));
        return;
      }
      return archive.downloadVideo(item.id);
    }
    return archive.retry(item.id, step);
  };
  const factCheck = useItemFactCheck(item.id, priv);
  const summary = stepsSummary(status);
  const hasSummary = item.aiSummary !== undefined && item.aiSummary !== "";
  const shownSummary = shown?.summary || item.aiSummary || "";
  const shownPoints = shown && shown.keyPoints.length > 0 ? shown.keyPoints : item.keyPoints;

  return (
    <>
      <ScreenTitle
        title={t("item.title")}
        size="small"
        onBack={back}
        backLabel={t("common.back")}
        actions={
          <>
            <IconAction
              icon={SealCheck}
              label={t("factCheck.run")}
              disabled={factCheck.task.status === "running"}
              onClick={factCheck.run}
            />
            <IconAction
              icon={BookmarkSimple}
              label={item.pinned ? t("item.unbookmark") : t("item.bookmark")}
              aria-pressed={item.pinned}
              onClick={() => void archive.setPinned(item.id, !item.pinned)}
            />
            <IconAction icon={ClipboardText} label={t("item.copy")} onClick={() => void copy()} />
            <IconAction icon={Trash} label={t("item.delete")} onClick={() => setConfirm(true)} />
          </>
        }
      />
      <article className="flex flex-col gap-5 pb-24 select-text">
        <p className="t-meta flex items-center gap-2 px-page text-on-surface-muted">
          <Glyph size={20} aria-hidden />
          {t("item.savedAt", {
            day: dayLabel(created, now, locale, {
              today: t("day.today"),
              yesterday: t("day.yesterday"),
            }),
            date: dateLabel(created, now, locale),
            time: timeLabel(created),
          })}
        </p>
        {layer !== null && (
          <fieldset
            aria-label={t("translation.switch")}
            className="mx-page flex self-start rounded-full border border-outline-variant p-1"
          >
            {(["original", "translation"] as const).map((m) => {
              const on = (shown !== null ? "translation" : "original") === m;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setMode(m)}
                  className={
                    on
                      ? "t-label min-h-11 rounded-full bg-surface-high px-4 text-on-surface"
                      : "t-label min-h-11 rounded-full px-4 text-on-surface-variant transition-state hover:text-on-surface"
                  }
                >
                  {t(m === "original" ? "translation.original" : "translation.translated")}
                </button>
              );
            })}
          </fieldset>
        )}
        {(shown?.title || entry.title) && (
          <h2 className="t-headline px-page text-on-surface">{shown?.title || entry.title}</h2>
        )}
        {item.url && (
          <div>
            <Row
              icon={ArrowSquareOut}
              title={host ?? item.url}
              subtitle={item.url}
              onClick={() => openUrl(item.url as string)}
              chevron={false}
            />
          </div>
        )}
        {item.userNote && (
          <p className="t-body mx-page border-outline border-l-2 pl-3 text-on-surface-variant">
            {item.userNote}
          </p>
        )}
        {shownSummary !== "" && <p className="t-body px-page text-on-surface">{shownSummary}</p>}
        {shownPoints.length > 0 && (
          <section className="flex flex-col gap-2 px-page">
            <h2 className="t-title text-on-surface">{t("item.keyPoints")}</h2>
            <ul className="t-body flex list-disc flex-col gap-1 pl-5 text-on-surface-variant">
              {shownPoints.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
          </section>
        )}
        {item.outline.map((o) => (
          <section key={o.heading} className="flex flex-col gap-1 px-page">
            <h3 className="t-title text-on-surface">{o.heading}</h3>
            <ul className="t-body flex list-disc flex-col gap-1 pl-5 text-on-surface-variant">
              {o.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </section>
        ))}
        {item.tags.length > 0 && (
          <p className="t-preview px-page text-on-surface-variant">
            {item.tags.map((x) => `#${x}`).join("  ")}
          </p>
        )}
        <ItemCover entry={entry} onOpen={openPath} />
        <ItemImages entry={entry} />
        <ItemFiles entry={entry} onOpen={openPath} />
        {shown?.text ? (
          <FoldedText title="" text={shown.text} lines={14} />
        ) : (
          showBody && <FoldedText title="" text={body} lines={bodyFromFetched ? 14 : 8} />
        )}
        {!shown?.text && fetched !== "" && (
          <FoldedText
            title={isVideoKind ? t("item.videoDescription") : t("item.downloadedText")}
            text={fetched}
            lines={bodyFromFetched ? 14 : 6}
          />
        )}
        {entry.transcript !== "" && (
          <FoldedText title={t("item.transcript")} text={entry.transcript} lines={8} />
        )}
        <hr className="border-outline-variant" />
        <section className="flex flex-col gap-3 px-page">
          <h2 className="t-title text-on-surface">{t("item.topics")}</h2>
          {projects.length === 0 ? (
            <p className="t-preview text-on-surface-variant">{t("item.noTopics")}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {projects.map((p) => {
                const on = item.projectIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleTopic(p.id)}
                    className={
                      on
                        ? "t-label flex min-h-11 items-center gap-2 rounded-full border border-on-surface bg-surface-high px-4 text-on-surface"
                        : "t-label flex min-h-11 items-center gap-2 rounded-full border border-outline-variant px-4 text-on-surface-variant transition-state hover:bg-surface"
                    }
                  >
                    {on && <Check size={16} aria-hidden />}
                    {p.name}
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={() => setNewTopic(true)}
            className="t-label flex min-h-11 items-center gap-2 self-start rounded-full px-3 text-on-surface-variant transition-state hover:text-on-surface"
          >
            <Plus size={16} aria-hidden />
            {t("topics.new")}
          </button>
          <TopicSuggestions entry={entry} />
          {priv && <p className="t-meta text-on-surface-muted">{t("item.private")}</p>}
        </section>
        <FactCheckSection fc={factCheck} onOpen={openUrl} />
        <div className="px-page">
          <button
            type="button"
            disabled={summarizing}
            onClick={() => void summarize()}
            className="t-label flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-outline text-on-surface transition-state hover:bg-surface disabled:opacity-60"
          >
            {summarizing ? (
              <Spinner size={20} className="animate-spin" aria-hidden />
            ) : (
              <Sparkle size={20} aria-hidden />
            )}
            {summarizing
              ? t("item.summarizing")
              : hasSummary
                ? t("item.summarizeAgain")
                : t("item.summarize")}
          </button>
        </div>
        {notice && (
          <p role="status" className="t-preview px-page text-on-surface-variant">
            {notice}
          </p>
        )}
        <section className="flex flex-col">
          <p className="t-meta px-page pb-1 text-on-surface-muted">
            {t(summary.key, summary.params)}
          </p>
          {lines.map((l) => (
            <Row
              key={l.step}
              title={t(l.key, l.params)}
              trailing={
                l.action ? (
                  <button
                    type="button"
                    onClick={() => void act(l).catch(fail("item.actionFailed"))}
                    className="t-label min-h-11 shrink-0 rounded-full px-4 text-on-surface transition-state hover:bg-surface-high"
                  >
                    {t(l.action.key)}
                  </button>
                ) : undefined
              }
            />
          ))}
        </section>
      </article>
      <NewTopicSheet
        open={newTopic}
        onOpenChange={setNewTopic}
        onCreated={(p) => archive.setTopics(item.id, [...item.projectIds, p.id])}
      />
      <Sheet
        open={confirm}
        onOpenChange={setConfirm}
        title={t("item.deleteTitle")}
        description={t("item.deleteBody")}
        closeLabel={t("common.close")}
      >
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setConfirm(false)}
            className="t-label min-h-12 flex-1 rounded-full border border-outline text-on-surface transition-state hover:bg-surface-high"
          >
            {t("item.cancel")}
          </button>
          <button
            type="button"
            onClick={() => void remove()}
            className="t-label min-h-12 flex-1 rounded-full bg-primary text-on-primary transition-state hover:opacity-90"
          >
            {t("item.delete")}
          </button>
        </div>
      </Sheet>
    </>
  );
}
