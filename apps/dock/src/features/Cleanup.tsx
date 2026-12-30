import { type Card, cleanupDeck, type Decision, type Kind, type Reason } from "@study/search";
import { Button, cn, EmptyState, Icon, Sheet } from "@study/ui";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { useDock } from "../shared/dock";
import { fileName, folderName, formatSize } from "../shared/format";
import { Chip, Preview } from "../shared/ui";

const FILTERS: Record<string, readonly Reason[] | null> = {
  all: null,
  copies: ["exact", "copy"],
  series: ["series"],
  large: ["large"],
  old: ["installer", "screenshot"],
};
type Filter = "all" | "copies" | "series" | "large" | "old";
const SWIPE_PX = 110;

export function Cleanup({ kind }: { kind: Kind }) {
  const { records, groups, decisions, decide, undo, canUndo, emptyQueue, platform } = useDock();
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState<Filter>("all");
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const byPath = useMemo(() => new Map(records.map((r) => [r.path, r])), [records]);
  const deck = useMemo(
    () => cleanupDeck(records, decisions, Date.now(), groups),
    [records, decisions, groups],
  );
  const mine = deck.filter((c) => byPath.get(c.path)?.kind === kind);
  const inFilter = (c: Card, f: Filter) => FILTERS[f]?.includes(c.reason) ?? true;
  const cards = mine.filter((c) => inFilter(c, filter));
  const card = cards[0];
  const record = card ? byPath.get(card.path) : undefined;
  const group = card?.keeps ? groups.find((g) => g.paths[0] === card.keeps) : undefined;
  const queued = records.filter((r) => decisions.get(r.path) === "delete");
  const queuedSize = formatSize(
    queued.reduce((sum, r) => sum + r.size, 0),
    locale,
  );

  const answer = (decision: Decision) => {
    if (card) void decide(card.path, decision);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (confirm || e.repeat) return;
      if (e.key === "ArrowLeft") answer("delete");
      else if (e.key === "ArrowRight") answer("keep");
      else if (e.key === "Backspace") void undo();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const trash = async () => {
    setBusy(true);
    const { spared, failed } = await emptyQueue();
    setBusy(false);
    setConfirm(false);
    setNotice(
      [
        spared ? t("cleanup.spared", { count: spared }) : "",
        failed ? t("cleanup.failed", { count: failed }) : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  };

  return (
    <div className="flex min-h-full flex-col items-center gap-3">
      <div className="flex max-w-full gap-2 overflow-x-auto">
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <Chip key={f} on={filter === f} onClick={() => setFilter(f)}>
            {`${t(`cleanup.filter.${f}`)} ${mine.filter((c) => inFilter(c, f)).length}`}
          </Chip>
        ))}
      </div>

      {card && record ? (
        <>
          <div className="text-center landscape:sr-only">
            <h2 className="t-headline-md">{t(`cleanup.why.${card.reason}`)}</h2>
            <p className="text-on-surface-variant t-body-md">
              {t(group ? "cleanup.keeps" : "cleanup.yours")}
            </p>
          </div>
          <SwipeCard key={card.path} onDecide={answer}>
            <Preview record={record} />
            <div className="absolute inset-x-0 bottom-0 bg-scrim px-4 py-2">
              <p className="truncate t-title-md">{fileName(record.path)}</p>
              <p className="truncate t-small">
                <span className="hidden landscape:inline">
                  {t(`cleanup.why.${card.reason}`)} ·{" "}
                </span>
                {record.width ? `${record.width}×${record.height} · ` : ""}
                {formatSize(record.size, locale)} · {folderName(record.path)}
              </p>
            </div>
          </SwipeCard>
          {group && (
            <div className="flex max-w-full gap-3 overflow-x-auto p-1 landscape:hidden">
              {group.paths.map((path, i) => {
                const member = byPath.get(path);
                return member ? (
                  <div
                    key={path}
                    title={path}
                    className={cn(
                      "h-16 w-20 shrink-0 overflow-hidden rounded-sm",
                      i === 0 && "outline-2 outline-keep outline-offset-2",
                      path === card.path && "outline-2 outline-primary outline-offset-2",
                    )}
                  >
                    <Preview record={member} />
                  </div>
                ) : null;
              })}
            </div>
          )}
          <div className="flex items-center gap-6">
            <Round
              label={t("cleanup.delete")}
              icon="close"
              tone="danger"
              onClick={() => answer("delete")}
            />
            <Round
              label={t("cleanup.undo")}
              icon="undo"
              onClick={() => void undo()}
              disabled={!canUndo}
            />
            <Round
              label={t("cleanup.keep")}
              icon="check"
              tone="keep"
              onClick={() => answer("keep")}
            />
          </div>
        </>
      ) : (
        <EmptyState
          icon="task_alt"
          title={t("cleanup.done")}
          {...(canUndo
            ? {
                action: (
                  <Button variant="secondary" onClick={() => void undo()}>
                    {t("cleanup.undo")}
                  </Button>
                ),
              }
            : {})}
        />
      )}

      {notice && (
        <p role="status" className="text-center text-on-surface-variant t-body-md">
          {notice}
        </p>
      )}
      {queued.length > 0 && (
        <Button variant="secondary" onClick={() => setConfirm(true)}>
          {t("cleanup.queue", { count: queued.length, size: queuedSize })}
        </Button>
      )}
      <Sheet
        open={confirm}
        onOpenChange={setConfirm}
        title={t("cleanup.confirmTitle")}
        closeLabel={t("common.close")}
      >
        <div className="flex flex-col gap-3 p-4">
          <p className="t-body-lg">
            {t(platform.phone ? "cleanup.confirmBin" : "cleanup.confirm", {
              count: queued.length,
              size: queuedSize,
            })}
          </p>
          <ul className="max-h-60 overflow-y-auto text-on-surface-variant t-body-md">
            {queued.map((r) => (
              <li key={r.path} className="break-all">
                {r.path}
              </li>
            ))}
          </ul>
          <Button disabled={busy} onClick={() => void trash()}>
            {t("cleanup.confirmYes")}
          </Button>
          <Button variant="secondary" onClick={() => setConfirm(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

/** Свайп ліворуч — видалити, праворуч — лишити; ті самі дії є кнопками й клавішами. */
function SwipeCard({
  children,
  onDecide,
}: {
  children: React.ReactNode;
  onDecide(d: Decision): void;
}) {
  const start = useRef<number | null>(null);
  const [dx, setDx] = useState(0);
  const up = () => {
    start.current = null;
    if (Math.abs(dx) > SWIPE_PX) onDecide(dx < 0 ? "delete" : "keep");
    setDx(0);
  };
  return (
    <div
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        start.current = e.clientX;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current !== null) setDx(e.clientX - start.current);
      }}
      onPointerUp={up}
      onPointerCancel={() => {
        start.current = null;
        setDx(0);
      }}
      style={{ transform: `translateX(${dx}px) rotate(${dx / 30}deg)` }}
      className={cn(
        "relative min-h-40 w-full max-w-xl flex-1 touch-none select-none overflow-hidden rounded-xl border-2 bg-surface",
        dx < -SWIPE_PX ? "border-danger" : dx > SWIPE_PX ? "border-keep" : "border-transparent",
      )}
    >
      <div className="absolute inset-0">{children}</div>
    </div>
  );
}

function Round({
  label,
  icon,
  tone,
  disabled,
  onClick,
}: {
  label: string;
  icon: string;
  tone?: "danger" | "keep";
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex items-center justify-center rounded-full border disabled:opacity-40",
        tone ? "size-14" : "size-11",
        tone === "danger" && "border-danger text-danger",
        tone === "keep" && "border-keep text-keep",
        !tone && "border-outline-variant text-on-surface-variant",
      )}
    >
      <Icon name={icon} size={tone ? 28 : 20} />
    </button>
  );
}
