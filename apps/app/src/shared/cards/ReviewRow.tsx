import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { RowLink } from "../ui/Big";
import { loadQueue } from "./cards";

/** Приблизно скільки секунд іде на картку. */
const CARD_SECONDS = 9;

export function useDueCards(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    loadQueue()
      .then((q) => setCount(q.length))
      .catch(() => setCount(0));
  }, []);
  return count;
}

/** «23 картки · 4 хв» — лише коли є що повторити. */
export function ReviewRow({ count }: { count: number | null }) {
  const t = useT();
  if (!count) return null;
  return (
    <RowLink
      to="/review"
      icon="style"
      title={t("review.title")}
      aside={`${t("review.row", { count })}, ${t("common.minutesShort", {
        count: Math.max(1, Math.round((count * CARD_SECONDS) / 60)),
      })}`}
    />
  );
}
