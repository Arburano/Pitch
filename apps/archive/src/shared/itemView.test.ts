import { describe, expect, it } from "vitest";
import fixtures from "../../../../docs/port/fixtures/ui-item.json";
import { en } from "../i18n/en";
import {
  fetchedBody,
  formatDuration,
  formatSpeed,
  gotNothing,
  isLongText,
  markdownMaxBlocks,
  missingVideo,
  previewDuplicatesFetched,
  type StepInput,
  stepLines,
  stepsSummary,
  type VideoProbe,
} from "./itemView";

const g = fixtures.groups;
const render = (m: { key: keyof typeof en; params?: Record<string, string | number> }) =>
  en[m.key].replace(/\{(\w+)\}/g, (_, n: string) => String(m.params?.[n] ?? ""));

describe("ui-item parity", () => {
  it.each(g.formatSpeed)("formatSpeed: $name", (c) => {
    expect(formatSpeed(c.input)).toBe(c.expected);
  });
  it.each(g.formatDuration)("formatDuration: $name", (c) => {
    expect(formatDuration(c.input)).toBe(c.expected);
  });
  it.each(g.fetchedBody)("fetchedBody: $name", (c) => {
    expect(fetchedBody(c.input)).toBe(c.expected);
  });
  it.each(g.missingVideo)("missingVideo: $name", (c) => {
    expect(missingVideo(c.input as VideoProbe)).toBe(c.expected);
  });
  it.each(g.itemSummaryLine)("stepsSummary: $name", (c) => {
    expect(render(stepsSummary(c.input))).toBe(c.expected);
  });
  it.each(g.foldedText)("folded text: $name", (c) => {
    const input = c.input as { text?: string; length?: number; lines: number };
    if ("maxBlocks" in c.expected) {
      expect(markdownMaxBlocks(input.lines)).toBe(c.expected.maxBlocks);
      return;
    }
    const text = input.length ? "x".repeat(input.length) : (input.text ?? "");
    expect(isLongText(text, input.lines)).toBe(c.expected.long);
  });

  // Пропущено: "fetch pending on metered network" (на десктопі мережа не «платна»).
  const supported = g.stepLines.filter((c) => !("metered" in c.input && c.input.metered === true));
  it.each(supported)("stepLines: $name", (c) => {
    const lines = stepLines(c.input as StepInput);
    expect(lines).toHaveLength(1);
    const line = lines[0];
    if (!line) return;
    expect(render(line)).toBe(c.expected.text);
    expect(line.action ? en[line.action.key] : null).toBe(c.expected.action);
  });
});

describe("stepLines extras", () => {
  it("shows the missing-video and nothing-downloaded lines with a retry", () => {
    const a = stepLines({ status: { fetch: "done" }, url: "u", missingVideo: true });
    expect(a[0]?.key).toBe("item.dl.noVideo");
    expect(a[0]?.action?.kind).toBe("retry");
    const b = stepLines({ status: { fetch: "skipped" }, url: "u", gotNothing: true });
    expect(b[0]?.key).toBe("item.dl.nothing");
  });
  it("hides done steps and explains pending enrich", () => {
    expect(stepLines({ status: { fetch: "done", transcribe: "done", enrich: "done" } })).toEqual(
      [],
    );
    const l = stepLines({ status: { enrich: "pending" }, readiness: "waiting_for_transcript" });
    expect(l[0]?.key).toBe("item.ai.waitTranscript");
    expect(stepLines({ status: { enrich: "pending" }, readiness: "ready" })).toEqual([]);
  });
});

describe("gotNothing / preview duplicate", () => {
  it("is false when text was downloaded, even Cyrillic", () => {
    const fetched = "# 5x5\n\nТри тренування на тиждень, п'ять підходів.";
    expect(gotNothing({ url: "u", fetched, media: [] })).toBe(false);
  });
  it("is true for a link with no text and no files; false for notes and files", () => {
    expect(gotNothing({ url: "u", fetched: "# Title", media: [] })).toBe(true);
    expect(gotNothing({ url: "u", fetched: "", media: [{ fetched: true }] })).toBe(false);
    expect(gotNothing({ url: undefined, fetched: "", media: [] })).toBe(false);
  });
  it("detects a preview that repeats the start of the fetched text", () => {
    const fetched = "# T\n\nПерший абзац.\n\nДругий.";
    expect(previewDuplicatesFetched("Перший абзац.\nДругий.", fetched)).toBe(true);
    expect(previewDuplicatesFetched("Інший текст", fetched)).toBe(false);
    expect(previewDuplicatesFetched("", fetched)).toBe(false);
    expect(previewDuplicatesFetched("Перший абзац.", "Перший абзац.\n\nДругий.")).toBe(true);
  });
});
