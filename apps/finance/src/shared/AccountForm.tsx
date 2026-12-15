import { type AccountWithBalance, minorToDecimal } from "@study/finance-module";
import { Button, Input, SegmentedControl } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../i18n";
import { useCommand, useFinance } from "./data";
import {
  ACCOUNT_CURRENCIES,
  ErrorLine,
  Field,
  FormSkeleton,
  fieldLabel,
  selectClass,
  submitClass,
  useSubmit,
} from "./form";
import { parseRatePercent } from "./savingsForm";
import { ErrorCard } from "./ui";

export type AccountKind = "card" | "cash" | "deposit" | "broker" | "crypto" | "other";
/** Заощадження (F8): брокер, депозит, крипта. */
export const SAVINGS_ACCOUNT_KINDS: readonly AccountKind[] = ["broker", "deposit", "crypto"];
/** Налаштування → Рахунки (F9): усі типи. */
export const ALL_ACCOUNT_KINDS: readonly AccountKind[] = [
  "card",
  "cash",
  "deposit",
  "broker",
  "crypto",
  "other",
];

export const ACCOUNT_ICON: Record<AccountKind, string> = {
  card: "credit_card",
  cash: "payments",
  deposit: "account_balance",
  broker: "monitoring",
  crypto: "currency_bitcoin",
  other: "account_balance_wallet",
};

/**
 * Рахунок: новий або зміна (назва, тип, залишок на старті, параметри депозиту, архів).
 * Спільний для «Заощаджень» (лише брокер/депозит/крипта) і «Налаштувань» (усі типи).
 */
export function AccountForm({
  id,
  kinds,
  onDone,
}: {
  id?: string;
  kinds: readonly AccountKind[];
  onDone(text: string): void;
}) {
  const { t } = useI18n();
  const accounts = useCommand<AccountWithBalance[]>(
    "finance.account.list",
    { includeArchived: true },
    { once: true },
  );
  if (accounts.status === "error") {
    return (
      <ErrorCard title={t("state.error")} message={accounts.message} onRetry={accounts.retry} />
    );
  }
  if (!accounts.data) return <FormSkeleton />;
  const prev = id ? (accounts.data.find((a) => a.id === id) ?? null) : null;
  return <AccountFields prev={prev} kinds={kinds} onDone={onDone} />;
}

function AccountFields({
  prev,
  kinds,
  onDone,
}: {
  prev: AccountWithBalance | null;
  kinds: readonly AccountKind[];
  onDone(text: string): void;
}) {
  const { t } = useI18n();
  const { mutate } = useFinance();
  const ids = useId();
  // Повний набір типів (Налаштування) дозволяє змінити тип і залишок на старті й наявного.
  const full = kinds.length > SAVINGS_ACCOUNT_KINDS.length;
  const prevKind =
    prev && kinds.includes(prev.kind as AccountKind) ? (prev.kind as AccountKind) : null;
  const [name, setName] = useState(prev?.name ?? "");
  const [kind, setKind] = useState<AccountKind>(prevKind ?? (full ? "card" : "deposit"));
  const [currency, setCurrency] = useState(prev?.currency ?? "UAH");
  const [opening, setOpening] = useState(
    prev && full ? minorToDecimal(prev.openingBalanceMinor, prev.currency).replace(".", ",") : "",
  );
  const [rate, setRate] = useState(
    prev?.rateBp != null ? String(prev.rateBp / 100).replace(".", ",") : "",
  );
  const [matures, setMatures] = useState(prev?.maturesOn ?? "");
  const { busy, error, setError, run } = useSubmit(onDone);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const rateBp = kind === "deposit" ? parseRatePercent(rate) : null;
    if (!name.trim() || rateBp === undefined) return setError(t("account.invalid"));
    void run("saving the account", async () => {
      const deposit = kind === "deposit" ? { rateBp, maturesOn: matures || null } : {};
      if (prev) {
        await mutate("finance.account.update", {
          id: prev.id,
          name,
          ...(full ? { kind, ...(opening.trim() ? { openingBalance: opening } : {}) } : {}),
          ...deposit,
        });
      } else {
        await mutate("finance.account.add", {
          name,
          kind,
          currency,
          icon: ACCOUNT_ICON[kind],
          ...(opening.trim() ? { openingBalance: opening } : {}),
          ...deposit,
        });
      }
      return t("account.saved");
    });
  };
  const archive = () =>
    prev &&
    void run("archiving the account", async () => {
      await mutate("finance.account.archive", { id: prev.id, archived: !prev.archived });
      return t(prev.archived ? "account.restored" : "account.archivedDone");
    });
  const showKind = !prev || full;
  return (
    <form onSubmit={save} className="flex flex-col gap-5 pb-2">
      <Field id={`${ids}-name`} text={t("account.name")}>
        <Input
          id={`${ids}-name`}
          value={name}
          maxLength={80}
          autoFocus={!prev}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {showKind &&
        (kinds.length <= 3 ? (
          <div className="flex flex-col gap-2">
            <span className={fieldLabel}>{t("account.kind")}</span>
            <SegmentedControl
              block
              label={t("account.kind")}
              value={kind}
              onChange={setKind}
              options={kinds.map((k) => ({ value: k, label: t(`account.kind.${k}`) }))}
            />
          </div>
        ) : (
          <Field id={`${ids}-kind`} text={t("account.kind")}>
            <select
              id={`${ids}-kind`}
              value={kind}
              onChange={(e) => setKind(e.target.value as AccountKind)}
              className={selectClass}
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {t(`account.kind.${k}`)}
                </option>
              ))}
            </select>
          </Field>
        ))}
      {(!prev || full) && (
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
          <Field id={`${ids}-opening`} text={t("account.opening")}>
            <Input
              id={`${ids}-opening`}
              inputMode="decimal"
              placeholder="0"
              value={opening}
              onChange={(e) => setOpening(e.target.value)}
              className="tabular-nums"
            />
          </Field>
          <Field id={`${ids}-currency`} text={t("account.currency")}>
            {prev ? (
              // Валюта рахунку з операціями не змінюється (модуль відмовить) — лише показуємо.
              <Input id={`${ids}-currency`} value={prev.currency} readOnly disabled />
            ) : (
              <select
                id={`${ids}-currency`}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className={selectClass}
              >
                {ACCOUNT_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      )}
      {kind === "deposit" && (
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${ids}-rate`} text={t("account.rate")}>
            <Input
              id={`${ids}-rate`}
              inputMode="decimal"
              placeholder="13,5"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              className="tabular-nums"
            />
          </Field>
          <Field id={`${ids}-matures`} text={t("account.matures")}>
            <Input
              id={`${ids}-matures`}
              type="date"
              value={matures}
              onChange={(e) => setMatures(e.target.value)}
            />
          </Field>
        </div>
      )}
      <ErrorLine text={error} />
      <div className="flex gap-3">
        {prev && full && (
          <Button
            type="button"
            variant="secondary"
            icon={prev.archived ? "unarchive" : "archive"}
            onClick={archive}
            disabled={busy}
          >
            {t(prev.archived ? "account.restore" : "account.archive")}
          </Button>
        )}
        <button type="submit" disabled={busy} className={submitClass}>
          {t("tx.save")}
        </button>
      </div>
    </form>
  );
}
