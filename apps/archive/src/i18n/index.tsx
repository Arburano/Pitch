import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { en } from "./en";
import { uk } from "./uk";

export type Locale = "uk" | "en";
export type MessageKey = keyof typeof uk;
export type TFunction = (key: MessageKey, params?: Record<string, string | number>) => string;

const dictionaries: Record<Locale, Record<MessageKey, string>> = { uk, en };

const LocaleContext = createContext<{
  locale: Locale;
  t: TFunction;
  setLocale(l: Locale): void;
} | null>(null);

function initialLocale(): Locale {
  const saved = globalThis.localStorage?.getItem("archive.locale");
  return saved === "en" || saved === "uk" ? saved : "uk";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const value = useMemo(() => {
    const dict = dictionaries[locale];
    const t: TFunction = (key, params) =>
      (dict[key] ?? uk[key]).replace(/\{(\w+)\}/g, (_, name: string) =>
        String(params?.[name] ?? `{${name}}`),
      );
    const setLocale = (l: Locale) => {
      globalThis.localStorage?.setItem("archive.locale", l);
      document.documentElement.lang = l;
      setLocaleState(l);
    };
    return { locale, t, setLocale };
  }, [locale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useI18n() {
  const v = useContext(LocaleContext);
  if (!v) throw new Error("useI18n must be used inside <I18nProvider>");
  return v;
}

export const useT = () => useI18n().t;
