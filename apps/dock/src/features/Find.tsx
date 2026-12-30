import { type IndexRecord, KINDS, type Kind } from "@study/search";
import { EmptyState, Icon } from "@study/ui";
import { useEffect, useMemo, useState } from "react";
import { useT } from "../i18n";
import { useDock } from "../shared/dock";
import { findFiles } from "../shared/find";
import { fileName } from "../shared/format";
import { Chip, Tile } from "../shared/ui";

const TYPING_MS = 300;

/** Запит словами або «схожі на цей файл». */
export type Query = { text: string } | { like: IndexRecord };

export function Find({
  query,
  onQuery,
  selected,
  onSelect,
}: {
  query: Query;
  onQuery(q: Query): void;
  selected: string | null;
  onSelect(record: IndexRecord): void;
}) {
  const { records: local, remote, platform } = useDock();
  const records = useMemo(() => [...local, ...remote], [local, remote]);
  const t = useT();
  const [kind, setKind] = useState<Kind | null>(null);
  const [vector, setVector] = useState<{ text: string; value: Int8Array | null }>({
    text: "",
    value: null,
  });
  const text = "text" in query ? query.text.trim() : "";

  useEffect(() => {
    if (!text) return;
    let live = true;
    const timer = setTimeout(async () => {
      const value = await platform.embedder.query(text).catch(() => null);
      if (live) setVector({ text, value });
    }, TYPING_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, platform]);

  const hits = useMemo(() => {
    if ("like" in query) {
      const others = records.filter((r) => r.path !== query.like.path);
      return findFiles(others, "", query.like.vectors[0] ?? null);
    }
    // Поки вектор не пораховано, видно збіги за словами.
    return findFiles(records, text, vector.text === text ? vector.value : null);
  }, [records, query, text, vector]);

  const shown = kind ? hits.filter((h) => h.record.kind === kind) : hits;
  const searched = "like" in query || text.length > 0;
  const byName = text && vector.text === text && vector.value === null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 rounded-lg bg-surface px-4 py-3">
        <Icon name="search" className="text-accent" />
        <input
          type="search"
          aria-label={t("find.placeholder")}
          placeholder={t("find.placeholder")}
          value={"like" in query ? fileName(query.like.path) : query.text}
          onChange={(e) => onQuery({ text: e.target.value })}
          className="min-h-8 min-w-0 flex-1 bg-transparent t-body-lg outline-none"
        />
      </div>
      {!searched && <p className="text-on-surface-variant t-body-md">{t("find.hint")}</p>}
      {byName && <p className="text-on-surface-variant t-body-md">{t("find.byName")}</p>}
      {hits.length > 0 && (
        <div className="flex gap-2 overflow-x-auto">
          <Chip on={kind === null} onClick={() => setKind(null)}>
            {`${t("common.all")} ${hits.length}`}
          </Chip>
          {KINDS.map((k) => {
            const n = hits.filter((h) => h.record.kind === k).length;
            return n === 0 ? null : (
              <Chip key={k} on={kind === k} onClick={() => setKind(k)}>
                {`${t(`kind.${k}`)} ${n}`}
              </Chip>
            );
          })}
        </div>
      )}
      {searched && shown.length === 0 && <EmptyState icon="search_off" title={t("find.none")} />}
      <div className="grid grid-cols-2 gap-2 medium:grid-cols-3 expanded:grid-cols-5 landscape:grid-cols-4">
        {shown.map((h) => (
          <Tile
            key={h.record.path}
            record={h.record}
            at={h.at}
            badge
            selected={selected === h.record.path}
            onClick={() => onSelect(h.record)}
          />
        ))}
      </div>
    </div>
  );
}
