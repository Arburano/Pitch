import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ImagesSquare,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  PencilSimple,
  Plus,
  Stack,
  Trash,
} from "@phosphor-icons/react";
import { uuidv7 } from "@study/core";
import { Button, SegmentedControl, Skeleton, useLayoutClass } from "@study/ui";
import { type Board, boardBottom, emptyBoard, type ItemEntry, withPlaced } from "@study/vault";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { fileSrc } from "../../platform";
import { errorText, useArchive } from "../../shared/data";
import {
  addGroup,
  feedSections,
  filterTiles,
  type MoodFilter,
  type MoodTile,
  moodTiles,
  moveGroup,
  moveTile,
  moveTileToGroup,
  normalize,
  removeGroup,
  renameGroup,
  resizeGroup,
  tileName,
} from "../../shared/moodboard";
import { Empty, IconAction } from "../../shared/ui";
import { type CanvasHandle, MoodCanvas } from "./MoodCanvas";
import { MoodSheet } from "./MoodSheet";
import { TileFace } from "./MoodTileFace";

const SAVE_DELAY = 600;
const STEP = 40;
const chip =
  "t-label inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-surface-high px-4 text-on-surface transition-state hover:bg-surface-highest";
const field =
  "t-body w-full rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline";

type Load =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; board: Board };
type Panel = { kind: "tile"; key: string } | { kind: "zone"; id: string } | { kind: "new" } | null;

/** Мудборд теми: стрічка (compact) або полотно (medium+), розкладка в `boards/<topicId>.json`. */
export function Moodboard({ topicId, entries }: { topicId: string; entries: ItemEntry[] }) {
  const { t } = useI18n();
  const { state } = useArchive();
  const layout = useLayoutClass();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<MoodFilter>("all");
  const [byGroup, setByGroup] = useState(false);
  const [view, setView] = useState<"canvas" | "feed">("canvas");
  const [panel, setPanel] = useState<Panel>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [scale, setScale] = useState(0.55);
  const canvas = useRef<CanvasHandle>(null);

  const vault = state.status === "ready" ? state.vault : null;

  const tiles = useMemo(
    () =>
      moodTiles(
        entries
          .filter((e) => !e.item.deleted)
          .map((e) => ({
            id: e.item.id,
            kind: e.item.kind,
            createdAt: e.item.createdAt.toISOString(),
            media: e.item.media.map((m) => ({ file: m.file, mime: m.mime, role: m.role })),
          })),
      ),
    [entries],
  );
  const byKey = useMemo(() => new Map(tiles.map((x) => [x.key, x])), [tiles]);
  const keys = useMemo(() => tiles.map((x) => x.key), [tiles]);

  const stored = load.status === "ready" ? load.board : null;
  // Нові плитки розміщуються в пам'яті; у файл потрапляють із наступною зміною.
  const board = useMemo(
    () => (stored ? withPlaced(stored, keys) : emptyBoard(topicId)),
    [stored, keys, topicId],
  );

  const latest = useRef<Board | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const writing = useRef<Promise<void>>(Promise.resolve());
  const flush = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = latest.current;
    latest.current = null;
    if (next && vault) {
      writing.current = writing.current.then(() =>
        vault.writeBoard(next).then(
          () => setSaveError(null),
          (e: unknown) => setSaveError(errorText(t, e)),
        ),
      );
    }
    return writing.current;
  }, [vault, t]);
  useEffect(() => () => void flush(), [flush]); // вихід з екрана: відкладений запис одразу

  // Перед повторним читанням дописуємо відкладену розкладку, щоб не застосувати застаріле читання.
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt — ручний повтор читання
  useEffect(() => {
    if (!vault) return;
    let live = true;
    setLoad({ status: "loading" });
    flush()
      .then(() => vault.readBoard(topicId))
      .then(
        (board) => live && setLoad({ status: "ready", board }),
        (e: unknown) => live && setLoad({ status: "error", error: errorText(t, e) }),
      );
    return () => {
      live = false;
    };
  }, [vault, topicId, attempt, t, flush]);

  const commit = (next: Board) => {
    setLoad({ status: "ready", board: next });
    latest.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY);
  };
  const edit = (fn: (b: Board) => Board) => {
    const next = fn(board);
    const n = normalize(next);
    commit(n ? n.board : next);
  };

  const srcFor = useCallback(
    (tile: MoodTile) => {
      const media = entries.find((e) => e.item.id === tile.itemId)?.item.media;
      const file = tile.imageFile ?? tile.videoFile;
      const m = media?.find((x) => x.file === file);
      return m ? fileSrc(m.absolutePath) : null;
    },
    [entries],
  );

  if (load.status === "loading") {
    return (
      <div className="grid grid-cols-3 gap-1 px-page pt-4">
        {Array.from({ length: 6 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: статичні скелетони
          <Skeleton key={i} className="aspect-square" />
        ))}
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <Empty icon={ImagesSquare} title={t("mood.loadFailed", { error: load.error })}>
        <div>
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            {t("mood.retry")}
          </Button>
        </div>
      </Empty>
    );
  }
  if (tiles.length === 0) {
    return (
      <Empty icon={ImagesSquare} title={t("mood.empty.title")} description={t("mood.empty.body")} />
    );
  }

  const canvasOk = layout === "medium" || layout === "expanded";
  const showCanvas = canvasOk && view === "canvas";
  const visible = filterTiles(tiles, filter).map((x) => x.key);
  const openRecord = (id: string) => go({ tab: "item", id });
  const tilePanel = panel?.kind === "tile" ? byKey.get(panel.key) : undefined;
  const zonePanel =
    panel?.kind === "zone" ? board.groups.find((g) => g.id === panel.id) : undefined;

  return (
    <div
      data-mood-root
      tabIndex={-1}
      className="flex min-h-0 flex-1 flex-col gap-3 pb-6 outline-none"
    >
      <div className="flex flex-wrap items-center gap-2 px-page pt-3">
        <SegmentedControl
          label={t("mood.filter.label")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("mood.filter.all") },
            { value: "photos", label: t("mood.filter.photos") },
            { value: "videos", label: t("mood.filter.videos") },
          ]}
        />
        {!showCanvas && (
          <IconAction
            icon={Stack}
            label={t("mood.order.group")}
            aria-pressed={byGroup}
            className={byGroup ? "bg-surface-high" : ""}
            onClick={() => setByGroup((v) => !v)}
          />
        )}
        {canvasOk && (
          <SegmentedControl
            label={t("mood.view.label")}
            value={view}
            onChange={setView}
            options={[
              { value: "canvas", label: t("mood.view.canvas") },
              { value: "feed", label: t("mood.view.feed") },
            ]}
          />
        )}
        <span className="ml-auto flex items-center">
          {showCanvas && (
            <>
              <IconAction
                icon={MagnifyingGlassMinus}
                label={t("mood.zoom.out")}
                onClick={() => setScale((v) => Math.max(0.15, v * 0.8))}
              />
              <IconAction
                icon={MagnifyingGlassPlus}
                label={t("mood.zoom.in")}
                onClick={() => setScale((v) => Math.min(3, v * 1.25))}
              />
            </>
          )}
          <IconAction
            icon={Plus}
            label={t("mood.addGroup")}
            onClick={() => setPanel({ kind: "new" })}
          />
        </span>
      </div>
      {saveError && (
        <p role="alert" className="t-preview px-page text-on-surface-variant">
          {t("mood.saveFailed", { error: saveError })}
        </p>
      )}
      {showCanvas ? (
        <>
          {board.groups.length === 0 && (
            <p className="t-preview px-page text-on-surface-variant">{t("mood.hint")}</p>
          )}
          <MoodCanvas
            ref={canvas}
            scale={scale}
            board={board}
            tiles={new Map(filterTiles(tiles, filter).map((x) => [x.key, x]))}
            srcFor={srcFor}
            selected={panel?.kind === "tile" ? panel.key : null}
            onChange={commit}
            onTile={(key) => setPanel({ kind: "tile", key })}
            onZone={(id) => setPanel({ kind: "zone", id })}
          />
        </>
      ) : visible.length === 0 ? (
        <p className="t-preview px-page text-on-surface-variant">{t("mood.filter.empty")}</p>
      ) : (
        <div className="flex flex-col gap-4 px-page">
          {feedSections(board, visible, byGroup).map((s) => (
            <section key={s.groupId ?? s.kind} className="flex flex-col gap-2">
              {s.kind !== "all" && (
                <h3 className="t-label text-on-surface-variant">
                  {t("mood.section", {
                    title: s.kind === "ungrouped" ? t("mood.ungrouped") : s.name || t("mood.group"),
                    count: s.keys.length,
                  })}
                </h3>
              )}
              <ul
                className="grid gap-1"
                style={{ gridTemplateColumns: "repeat(auto-fill, minmax(7.5rem, 1fr))" }}
              >
                {s.keys.map((key) => {
                  const tile = byKey.get(key);
                  if (!tile) return null;
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        aria-label={`${tile.isVideo ? t("mood.video") : t("mood.photo")}: ${tileName(tile)}`}
                        className="block aspect-square w-full overflow-hidden rounded-lg bg-surface-high"
                        onClick={() => setPanel({ kind: "tile", key })}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openRecord(tile.itemId);
                        }}
                      >
                        <TileFace tile={tile} src={srcFor(tile)} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <MoodSheet
        open={panel?.kind === "tile" && tilePanel !== undefined}
        onOpenChange={(o) => !o && setPanel(null)}
        title={t("mood.tile.title")}
        description={tilePanel ? tileName(tilePanel) : undefined}
        closeLabel={t("common.close")}
      >
        {tilePanel && panel?.kind === "tile" && (
          <>
            <Button variant="secondary" onClick={() => openRecord(tilePanel.itemId)}>
              {t("mood.tile.open")}
            </Button>
            {showCanvas && (
              <Arrows
                label={t("mood.move")}
                onMove={(dx, dy) => edit((b) => moveTile(b, panel.key, dx, dy))}
              />
            )}
            <section className="flex flex-col gap-2">
              <h3 className="t-label text-on-surface-variant">{t("mood.toZone")}</h3>
              {board.groups.length === 0 ? (
                <p className="t-preview text-on-surface-variant">{t("mood.noZones")}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {board.groups.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className={chip}
                      onClick={() => edit((b) => moveTileToGroup(b, panel.key, g.id))}
                    >
                      {g.name || t("mood.group")}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </MoodSheet>

      <MoodSheet
        open={panel?.kind === "zone" && zonePanel !== undefined}
        onOpenChange={(o) => !o && setPanel(null)}
        title={t("mood.zone.title")}
        description={zonePanel?.name || t("mood.group")}
        closeLabel={t("common.close")}
      >
        {zonePanel && (
          <ZoneForm
            key={zonePanel.id}
            initial={zonePanel.name}
            submitLabel={t("mood.zone.save")}
            onSubmit={(name) => {
              edit((b) => renameGroup(b, zonePanel.id, name));
              setPanel(null);
            }}
          >
            {showCanvas && (
              <>
                <Arrows
                  label={t("mood.move")}
                  onMove={(dx, dy) => edit((b) => moveGroup(b, zonePanel.id, dx, dy))}
                />
                <Resize onResize={(dx, dy) => edit((b) => resizeGroup(b, zonePanel.id, dx, dy))} />
              </>
            )}
            <p className="t-preview text-on-surface-variant">{t("mood.zone.deleteNote")}</p>
            <button
              type="button"
              className={chip}
              onClick={() => {
                edit((b) => removeGroup(b, zonePanel.id));
                setPanel(null);
              }}
            >
              <Trash size={20} aria-hidden />
              {t("mood.zone.delete")}
            </button>
          </ZoneForm>
        )}
      </MoodSheet>

      <MoodSheet
        open={panel?.kind === "new"}
        onOpenChange={(o) => !o && setPanel(null)}
        title={t("mood.zone.new")}
        closeLabel={t("common.close")}
      >
        {panel?.kind === "new" && (
          <ZoneForm
            initial=""
            submitLabel={t("mood.addGroup")}
            onSubmit={(name) => {
              const center = showCanvas
                ? (canvas.current?.center() ?? { x: 0, y: 0 })
                : { x: 320, y: boardBottom(board) + 80 + 220 };
              edit((b) => addGroup(b, uuidv7(), name.trim(), center));
              setPanel(null);
            }}
          />
        )}
      </MoodSheet>
    </div>
  );
}

function ZoneForm({
  initial,
  submitLabel,
  onSubmit,
  children,
}: {
  initial: string;
  submitLabel: string;
  onSubmit(name: string): void;
  children?: React.ReactNode;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(name);
  };
  return (
    <>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("mood.zone.name")}
          aria-label={t("mood.zone.name")}
          className={field}
        />
        <Button type="submit">
          <PencilSimple size={20} aria-hidden />
          {submitLabel}
        </Button>
      </form>
      {children}
    </>
  );
}

function Arrows({ label, onMove }: { label: string; onMove(dx: number, dy: number): void }) {
  const { t } = useI18n();
  const btn = (text: string, Glyph: typeof ArrowUp, dx: number, dy: number) => (
    <button type="button" className={chip} onClick={() => onMove(dx, dy)}>
      <Glyph size={20} aria-hidden />
      {text}
    </button>
  );
  return (
    <section className="flex flex-col gap-2">
      <h3 className="t-label text-on-surface-variant">{label}</h3>
      <div className="flex flex-wrap gap-2">
        {btn(t("mood.move.left"), ArrowLeft, -STEP, 0)}
        {btn(t("mood.move.right"), ArrowRight, STEP, 0)}
        {btn(t("mood.move.up"), ArrowUp, 0, -STEP)}
        {btn(t("mood.move.down"), ArrowDown, 0, STEP)}
      </div>
    </section>
  );
}

function Resize({ onResize }: { onResize(dx: number, dy: number): void }) {
  const { t } = useI18n();
  const btn = (text: string, dx: number, dy: number) => (
    <button type="button" className={chip} onClick={() => onResize(dx, dy)}>
      {text}
    </button>
  );
  return (
    <section className="flex flex-col gap-2">
      <h3 className="t-label text-on-surface-variant">{t("mood.resize")}</h3>
      <div className="flex flex-wrap gap-2">
        {btn(t("mood.resize.wider"), STEP, 0)}
        {btn(t("mood.resize.narrower"), -STEP, 0)}
        {btn(t("mood.resize.taller"), 0, STEP)}
        {btn(t("mood.resize.shorter"), 0, -STEP)}
      </div>
    </section>
  );
}
