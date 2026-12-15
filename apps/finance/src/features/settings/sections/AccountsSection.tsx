import type { AccountWithBalance } from "@study/finance-module";
import { Button, EmptyState, Icon, Sheet, Skeleton } from "@study/ui";
import { type ReactNode, useState } from "react";
import { useI18n } from "../../../i18n";
import {
  ACCOUNT_ICON,
  AccountForm,
  type AccountKind,
  ALL_ACCOUNT_KINDS,
} from "../../../shared/AccountForm";
import { materialIcon } from "../../../shared/category";
import { useCommand } from "../../../shared/data";
import { money } from "../../../shared/format";
import { ErrorCard } from "../../../shared/ui";
import { Row, SettingsSection } from "../list";

type Target = { id?: string } | null;

/** Рахунки: список (активні й архів), додати, змінити, архівувати — шторка `AccountForm`. */
export function AccountsSection({ onNotice }: { onNotice(text: string): void }) {
  const { t } = useI18n();
  const [target, setTarget] = useState<Target>(null);
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {
    includeArchived: true,
  });
  let body: ReactNode;
  if (accounts.status === "error") {
    body = (
      <div className="p-4">
        <ErrorCard title={t("state.error")} message={accounts.message} onRetry={accounts.retry} />
      </div>
    );
  } else if (!accounts.data) {
    body = (
      <div className="flex flex-col gap-3 p-4" aria-busy>
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  } else if (accounts.data.length === 0) {
    body = (
      <EmptyState
        icon="account_balance_wallet"
        title={t("settings.accounts.empty")}
        action={
          <Button variant="primary" icon="add" onClick={() => setTarget({})}>
            {t("settings.accounts.add")}
          </Button>
        }
      />
    );
  } else {
    const live = accounts.data.filter((a) => !a.archived);
    const archived = accounts.data.filter((a) => a.archived);
    const row = (a: AccountWithBalance) => (
      <Row
        key={a.id}
        icon={
          <Icon
            name={materialIcon(a.icon, ACCOUNT_ICON[a.kind as AccountKind] ?? "account_balance")}
            size={24}
          />
        }
        title={a.name}
        subtitle={`${t(`account.kind.${a.kind as AccountKind}`)} · ${a.currency}`}
        value={money(a.balanceMinor, a.currency)}
        onClick={() => setTarget({ id: a.id })}
      />
    );
    body = (
      <div className="flex flex-col gap-2">
        <div className="flex flex-col">{live.map(row)}</div>
        <div className="px-4 py-2">
          <Button variant="secondary" icon="add" onClick={() => setTarget({})}>
            {t("settings.accounts.add")}
          </Button>
        </div>
        {archived.length > 0 && (
          <SettingsSection title={t("settings.archive")}>{archived.map(row)}</SettingsSection>
        )}
      </div>
    );
  }
  return (
    <>
      {body}
      <Sheet
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={t(target?.id ? "account.edit" : "account.new")}
        closeLabel={t("common.close")}
      >
        {target && (
          <AccountForm
            key={target.id ?? "new"}
            id={target.id}
            kinds={ALL_ACCOUNT_KINDS}
            onDone={(text) => {
              setTarget(null);
              onNotice(text);
            }}
          />
        )}
      </Sheet>
    </>
  );
}
