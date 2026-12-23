import type { BudgetMonth, FinanceSettings } from "@study/finance-module";
import { cn, IconButton } from "@study/ui";
import { useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { useCommand, useFinance } from "../../shared/data";
import { money } from "../../shared/format";

/**
 * Банер перевищення ліміту (налаштування «Перевищення ліміту», F9): категорії поточного місяця,
 * що вийшли за ліміт, або весь місяць. Ховається до наступного запуску.
 */
export function BudgetAlert() {
  const { t } = useI18n();
  const { mock } = useFinance();
  const [hidden, setHidden] = useState(false);
  const settings = useCommand<FinanceSettings>("finance.settings.get", {});
  const budget = useCommand<BudgetMonth>("finance.budget.month", {});
  if (hidden || !settings.data?.budgetAlerts || !budget.data) return null;
  const b = budget.data;
  const over = b.categories.filter((c) => c.over && c.leftMinor !== null);
  const items = over.map(
    (c) => `${c.name ?? t("ops.noCategory")} +${money(-(c.leftMinor ?? 0), b.baseCurrency)}`,
  );
  if (b.over && b.leftMinor !== null && items.length === 0) {
    items.push(t("budget.alert.total", { amount: money(-b.leftMinor, b.baseCurrency) }));
  }
  if (items.length === 0) return null;
  return (
    <section
      aria-label={t("budget.alert.label")}
      className={cn(
        "flex items-start gap-3 border-b border-outline-variant bg-surface-high px-4 py-2 text-on-surface",
        // Над демо-смужкою безпечну зону вже враховано (як у банері підписок).
        !mock && "pt-[calc(var(--s-2)+var(--safe-top))]",
      )}
    >
      <a
        href={href({ tab: "budget", view: "month" })}
        className="flex min-w-0 flex-1 flex-col gap-0.5 py-1"
      >
        <span className="t-label-sm text-danger">{t("budget.alert.title")}</span>
        <span className="t-body-md">{items.join(" · ")}</span>
      </a>
      <IconButton icon="close" label={t("banner.dismiss")} onClick={() => setHidden(true)} />
    </section>
  );
}
