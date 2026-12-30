import type { IndexRecord, Kind } from "@study/search";
import { Button, EmptyState } from "@study/ui";
import { useState } from "react";
import { useT } from "../i18n";
import { useDock } from "../shared/dock";
import { Tile } from "../shared/ui";

const PAGE = 120;

export function Library({
  kind,
  selected,
  onSelect,
}: {
  kind: Kind;
  selected: string | null;
  onSelect(record: IndexRecord): void;
}) {
  const { records, roots, addFolder } = useDock();
  const t = useT();
  const [limit, setLimit] = useState(PAGE);
  const list = records.filter((r) => r.kind === kind).sort((a, b) => b.modified - a.modified);

  if (roots.length === 0)
    return (
      <EmptyState
        icon="folder_open"
        title={t("empty.title")}
        description={t("empty.body")}
        action={<Button onClick={() => void addFolder()}>{t("settings.add")}</Button>}
      />
    );
  if (list.length === 0) return <EmptyState icon="search_off" title={t("empty.kind")} />;
  return (
    <>
      <div className="grid grid-cols-2 gap-2 medium:grid-cols-3 expanded:grid-cols-4 landscape:grid-cols-4">
        {list.slice(0, limit).map((r) => (
          <Tile
            key={r.path}
            record={r}
            selected={selected === r.path}
            onClick={() => onSelect(r)}
          />
        ))}
      </div>
      {list.length > limit && (
        <div className="flex justify-center py-4">
          <Button variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>
            {t("common.more")}
          </Button>
        </div>
      )}
    </>
  );
}
