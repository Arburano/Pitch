import { Skeleton } from "@study/ui";
import { type ReactNode, useState } from "react";
import { useI18n } from "../i18n";
import { errorMessage, ReadOnlyError } from "./data";

/** Спільні шматки форм у шторках (Заощадження, Налаштування). */
export const fieldLabel = "t-label-sm text-on-surface-muted";
export const selectClass =
  "h-10 touch:h-11 w-full min-w-0 rounded-md border border-outline-variant bg-surface-lowest px-3 t-body-md text-on-surface";
export const submitClass =
  "bg-action inline-flex h-11 min-h-11 flex-1 items-center justify-center rounded-full t-label-lg transition-state hover:brightness-110 disabled:opacity-40";
/** Валюти рахунків у формах (інші — через CLI/агента). */
export const ACCOUNT_CURRENCIES = ["UAH", "USD", "EUR", "GBP", "PLN"];

export function FormSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      <Skeleton className="h-11" />
      <Skeleton className="h-11" />
      <Skeleton className="h-24" />
    </div>
  );
}

export function Field({ id, text, children }: { id: string; text: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={fieldLabel}>
        {text}
      </label>
      {children}
    </div>
  );
}

export function useSubmit(onDone: (text: string) => void) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (what: string, fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await fn());
    } catch (err) {
      console.error(`finance: ${what} failed`, err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("tx.error", { message: errorMessage(err) }),
      );
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

export function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="t-body-md text-danger">
      {text}
    </p>
  );
}
