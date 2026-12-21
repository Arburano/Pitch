import { STEP_CANCELLED, VIDEO_TOO_LARGE } from "@study/inbox";
import { describe, expect, it } from "vitest";
import fixtures from "../../../../docs/port/fixtures/ui-item.json";
import { en } from "../i18n/en";
import {
  acceptedProjects,
  fetchedBody,
  formatDuration,
  formatSpeed,
  gotNothing,
  isLongText,
  markdownMaxBlocks,
  missingVideo,
  parseTranslation,
  previewDuplicatesFetched,
  type StepInput,
  stepLines,
  stepsSummary,
  topicSuggestions,
  translationByDefault,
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

  it.each(g.stepLines)("stepLines: $name", (c) => {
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
    expect(a[0]?.action?.kind).toBe("force");
    const b = stepLines({ status: { fetch: "skipped" }, url: "u", gotNothing: true });
    expect(b[0]?.key).toBe("item.dl.nothing");
  });
  it("offers to stop yt-dlp and explains cancelled and oversized downloads", () => {
    const running = stepLines({ status: { fetch: "running" }, progress: 12, cancellable: true });
    expect(running[0]?.action).toEqual({ key: "item.dl.cancel", kind: "cancel" });
    const audio = stepLines({ status: { transcribe: "running" }, cancellable: true });
    expect(audio[0]?.action?.kind).toBe("cancel");
    const errors = { fetch: STEP_CANCELLED, transcribe: STEP_CANCELLED };
    const cancelled = stepLines({ status: { fetch: "failed", transcribe: "failed" }, errors });
    expect(cancelled.map((l) => [l.key, l.action?.kind])).toEqual([
      ["item.dl.cancelled", "retry"],
      ["item.tr.cancelled", "retry"],
    ]);
    const big = { status: { fetch: "done" }, url: "u", missingVideo: true };
    expect(stepLines({ ...big, errors: { fetch: VIDEO_TOO_LARGE } })[0]?.key).toBe(
      "item.dl.tooLarge",
    );
  });
  it("does not miss a video in an audio-only item", () => {
    const media = [{ role: "audio" }];
    expect(missingVideo({ url: "u", kind: "audio", media, durationSec: 5 })).toBe(false);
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

describe("translation and topic suggestions", () => {
  const layer = { to: "uk", from: "de", title: "T", summary: "S", keyPoints: ["a", 1], text: "x" };

  it("uses the layer only for the current target language", () => {
    expect(parseTranslation(layer, "uk")?.keyPoints).toEqual(["a"]);
    expect(parseTranslation(layer, "en")).toBeNull();
    expect(parseTranslation(null, "uk")).toBeNull();
  });

  it("shows the translation by default only for languages not kept", () => {
    expect(translationByDefault("de", ["uk", "en", "ru"])).toBe(true);
    expect(translationByDefault("EN", ["uk", "en"])).toBe(false);
    expect(translationByDefault("", ["uk"])).toBe(false);
  });

  const projects = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C", archived: true },
    { id: "d", name: "D" },
    { id: "e", name: "E" },
  ];
  const item = (classify: string, ids: string[] = []) => ({
    status: { classify },
    projectIds: ids,
    json: {
      candidates: [
        { id: "b", p: 0.3 },
        { id: "__new__", p: 0.25 },
        { id: "a", p: 0.4 },
        { id: "c", p: 0.2 },
        { id: "d", p: 0.1 },
        { id: "e", p: 0.05 },
      ],
    },
  });

  it("suggests at most 3 known open topics by probability", () => {
    expect(topicSuggestions(item("needs_review"), projects).map((s) => s.id)).toEqual([
      "a",
      "b",
      "d",
    ]);
    expect(topicSuggestions(item("done"), projects)).toEqual([]);
    expect(topicSuggestions(item("needs_review", ["a"]), projects).map((s) => s.id)).toEqual([
      "b",
      "d",
      "e",
    ]);
  });

  it("accepting keeps other user topics and drops AI ones", () => {
    const current = [
      { id: "x", primary: true, by: "user" },
      { id: "y", primary: false, by: "ai", confidence: 0.5 },
    ];
    expect(acceptedProjects(current, "a")).toEqual([
      { id: "a", primary: true, by: "user" },
      { id: "x", primary: false, by: "user" },
    ]);
    expect(acceptedProjects(undefined, "a")).toEqual([{ id: "a", primary: true, by: "user" }]);
  });
});
