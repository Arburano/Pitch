import type { Cue } from "@study/core";
import { useEffect, useMemo, useState } from "react";
import type { MessageKey } from "../i18n";
import { useSettings } from "../settings/store";
import { aiErrorKind, askGemini } from "./client";

/** Репліки перекладаються порціями: контекст сусідніх рядків і небагато запитів на фільм. */
export const CHUNK = 40;

const SCHEMA = {
  type: "OBJECT",
  properties: { lines: { type: "ARRAY", items: { type: "STRING" } } },
  required: ["lines"],
};

/** Переклад рядків у тому ж порядку; кількість не збіглась — помилка, а не зсунутий текст. */
export async function translateLines(
  lines: readonly string[],
  from: string,
  to: "uk" | "en",
  kind: "dialogue" | "song",
): Promise<string[]> {
  const answer = await askGemini({
    system: `Translate each numbered line of a ${kind} from "${from}" into ${to === "uk" ? "Ukrainian" : "simple English"}. Keep the meaning natural, not word for word. Return exactly ${lines.length} strings in "lines", in the same order, without numbers.`,
    prompt: lines.map((l, i) => `${i + 1}. ${l.replace(/\s+/g, " ")}`).join("\n"),
    schema: SCHEMA,
  });
  const out = Array.isArray(answer.lines) ? answer.lines.map(String) : [];
  if (out.length !== lines.length) throw new Error("line count mismatch");
  return out;
}

/** Переклад поточної репліки: порція завантажується, коли до неї дійшли (і наступна — заздалегідь). */
export function useLineTranslation(cues: readonly Cue[], index: number, enabled: boolean) {
  const to = useSettings((s) => s.translationLang);
  const [chunks, setChunks] = useState<Record<number, string[]>>({});
  const [error, setError] = useState<MessageKey | null>(null);
  const wanted = useMemo(() => {
    if (!enabled || index < 0) return [];
    const chunk = Math.floor(index / CHUNK);
    const nearEnd = index % CHUNK >= CHUNK - 8 && (chunk + 1) * CHUNK < cues.length;
    return nearEnd ? [chunk, chunk + 1] : [chunk];
  }, [enabled, index, cues.length]);
  const key = wanted.join(",");

  // biome-ignore lint/correctness/useExhaustiveDependencies: інші субтитри чи мова — переклад спочатку
  useEffect(() => {
    setChunks({});
    setError(null);
  }, [cues, to]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` — потрібні порції; решта змінює їх сама
  useEffect(() => {
    let alive = true;
    for (const chunk of key ? key.split(",").map(Number) : []) {
      if (chunks[chunk]) continue;
      const lines = cues.slice(chunk * CHUNK, (chunk + 1) * CHUNK).map((c) => c.text);
      translateLines(lines, "en", to, "dialogue")
        .then((out) => {
          if (!alive) return;
          setChunks((c) => ({ ...c, [chunk]: out }));
          setError(null);
        })
        .catch((e) => alive && setError(`ai.errors.${aiErrorKind(e)}`));
    }
    return () => {
      alive = false;
    };
  }, [key, cues, to]);

  const text = index >= 0 ? chunks[Math.floor(index / CHUNK)]?.[index % CHUNK] : undefined;
  return { text, error, loading: enabled && index >= 0 && text === undefined && error === null };
}
