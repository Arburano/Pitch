import { DEFAULT_KNOWN_TOP } from "@study/core";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { platform } from "../../platform";
import type { Locale } from "../i18n/types";

/** Мова перекладу в інспекторі слова: українська або англійські тлумачення. */
export type TranslationLang = "uk" | "en";

/** Позиція субтитрів на весь екран: центр нижнього краю «пігулки», % від сцени. */
export interface SubtitlePosition {
  x: number;
  y: number;
}
/** Варіанти цілі дня, хв. */
export const GOAL_OPTIONS = [15, 30, 45, 60] as const;

export const DEFAULT_SUBTITLE_POSITION: SubtitlePosition = { x: 50, y: 90 };

export interface SettingsState {
  uiLocale: Locale;
  translationLang: TranslationLang;
  setUiLocale: (locale: Locale) => void;
  setTranslationLang: (lang: TranslationLang) => void;
  /** Ціль дня, хв. */
  goalMinutes: number;
  setGoalMinutes: (minutes: number) => void;
  /** Раз на скільки тижнів нагадувати про перевірку здібностей; 0 — не нагадувати. */
  benchmarkWeeks: number;
  setBenchmarkWeeks: (weeks: number) => void;
  /** Скорочитання: вбудовані тексти однією з мов або уривки з книги `readingBook`. */
  readingSource: "uk" | "en" | "book";
  setReadingSource: (source: "uk" | "en" | "book") => void;
  readingBook: string | null;
  setReadingBook: (id: string) => void;
  /** Плеєр: автопауза після кожної репліки. */
  autopause: boolean;
  setAutopause: (on: boolean) => void;
  /** Плеєр: переклад під реплікою (Gemini). */
  lineTranslation: boolean;
  setLineTranslation: (on: boolean) => void;
  /** Скільки найчастіших слів уже знаєш: решта підкреслюється як нова. */
  knownTop: number;
  setKnownTop: (top: number) => void;
  /** Читалка: у скільки разів більший текст і з засічками чи без. */
  readerScale: number;
  setReaderScale: (scale: number) => void;
  readerFont: "serif" | "sans";
  setReaderFont: (font: "serif" | "sans") => void;
  /** Прочитано, що саме надсилається в Gemini. */
  aiNoticeSeen: boolean;
  setAiNoticeSeen: (seen: boolean) => void;
  subtitlePosition: SubtitlePosition;
  setSubtitlePosition: (pos: SubtitlePosition) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      uiLocale: "uk",
      translationLang: "uk",
      setUiLocale: (uiLocale) => set({ uiLocale }),
      setTranslationLang: (translationLang) => set({ translationLang }),
      goalMinutes: 30,
      setGoalMinutes: (goalMinutes) => set({ goalMinutes }),
      benchmarkWeeks: 4,
      setBenchmarkWeeks: (benchmarkWeeks) => set({ benchmarkWeeks }),
      readingSource: "uk",
      setReadingSource: (readingSource) => set({ readingSource }),
      readingBook: null,
      setReadingBook: (readingBook) => set({ readingBook }),
      autopause: false,
      setAutopause: (autopause) => set({ autopause }),
      lineTranslation: false,
      setLineTranslation: (lineTranslation) => set({ lineTranslation }),
      knownTop: DEFAULT_KNOWN_TOP,
      setKnownTop: (knownTop) => set({ knownTop }),
      readerScale: 1,
      setReaderScale: (readerScale) => set({ readerScale }),
      readerFont: "serif",
      setReaderFont: (readerFont) => set({ readerFont }),
      aiNoticeSeen: false,
      setAiNoticeSeen: (aiNoticeSeen) => set({ aiNoticeSeen }),
      subtitlePosition: DEFAULT_SUBTITLE_POSITION,
      setSubtitlePosition: (subtitlePosition) => set({ subtitlePosition }),
    }),
    {
      name: "settings",
      version: 1,
      storage: createJSONStorage(() => ({
        getItem: (key) => platform.kv.get(key),
        setItem: (key, value) => platform.kv.set(key, value),
        removeItem: (key) => platform.kv.remove(key),
      })),
      partialize: ({
        uiLocale,
        translationLang,
        goalMinutes,
        benchmarkWeeks,
        readingSource,
        readingBook,
        autopause,
        lineTranslation,
        knownTop,
        readerScale,
        readerFont,
        aiNoticeSeen,
        subtitlePosition,
      }) => ({
        uiLocale,
        translationLang,
        goalMinutes,
        benchmarkWeeks,
        readingSource,
        readingBook,
        autopause,
        lineTranslation,
        knownTop,
        readerScale,
        readerFont,
        aiNoticeSeen,
        subtitlePosition,
      }),
    },
  ),
);
