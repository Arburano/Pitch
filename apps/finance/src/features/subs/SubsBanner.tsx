import type { SubDue, SubDueItem } from "@study/finance-module";
import { cn, IconButton } from "@study/ui";
import { useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { useCommand, useFinance } from "../../shared/data";
import { money } from "../../shared/format";

const itemText = (i: SubDueItem) => `${i.title} ${money(i.amountMinor, i.currency)}`;

/**
 * Банер при запуску: списання сьогодні й завтра, скільки пропущених записав `sub.settle`
 * і які не вдалося записати (немає курсу). Ховається до наступного запуску.
 */
export function SubsBanner() {
  const { t } = useI18n();
  const { startup, mock } = useFinance();
  const [hidden, setHidden] = useState(false);
  const due = useCommand<SubDue>("finance.sub.due", { days: 1 });
  if (hidden || !due.data) return null;
  const today = due.data.charges.filter((c) => c.daysLeft === 0);
  const tomorrow = due.data.charges.filter((c) => c.daysLeft === 1);
  const settled = startup?.charged.filter((c) => c.created).length ?? 0;
  // Прострочені (settle не зміг записати — немає курсу): зникають, щойно списання записали.
  const overdue = due.data.charges.filter((c) => c.daysLeft < 0);
  const lines = [
    today.length ? t("banner.today", { items: today.map(itemText).join(", ") }) : null,
    tomorrow.length ? t("banner.tomorrow", { items: tomorrow.map(itemText).join(", ") }) : null,
    settled ? t("banner.settled", { count: settled }) : null,
    overdue.length ? t("banner.overdue", { items: overdue.map((f) => f.title).join(", ") }) : null,
  ].filter((l): l is string => l !== null);
  if (lines.length === 0) return null;
  return (
    <section
      aria-label={t("banner.label")}
      className={cn(
        "flex items-start gap-3 border-b border-outline-variant bg-accent-container px-4 py-2 text-on-surface",
        // Над демо-смужкою безпечну зону вже враховано.
        !mock && "pt-[calc(var(--s-2)+var(--safe-top))]",
      )}
    >
      <a href={href({ tab: "subs" })} className="flex min-w-0 flex-1 flex-col gap-0.5 py-1">
        <span className="t-label-sm text-accent">{t("banner.open")}</span>
        <span className="t-body-md">{lines.join(" · ")}</span>
      </a>
      <IconButton icon="close" label={t("banner.dismiss")} onClick={() => setHidden(true)} />
    </section>
  );
}
