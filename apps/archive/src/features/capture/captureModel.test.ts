import { describe, expect, it } from "vitest";
import fixtures from "../../../../../docs/port/fixtures/ui-capture.json";
import {
  attachOutcome,
  buildInput,
  canSave,
  draftFromShare,
  hasLink,
  mergePaste,
  topicChips,
} from "./captureModel";

// biome-ignore lint/suspicious/noExplicitAny: fixture cases have per-group shapes
type Any = any;
type Group = { id: string; cases: { in: Any; out: Any }[] };
const group = (id: string): Group => {
  const g = (fixtures.groups as Group[]).find((x) => x.id === id);
  if (!g) throw new Error(id);
  return g;
};

describe("hasLink", () => {
  it.each(group("composer.hasLink").cases)("$in.text", ({ in: i, out }) => {
    expect(hasLink(i.text)).toBe(out.hasLink);
  });
});

describe("canSave", () => {
  it.each(group("composer.canSave").cases)("$in", ({ in: i, out }) => {
    expect(canSave(i.text, i.fileCount, i.saving)).toBe(out.canSave);
  });
});

describe("mergePaste", () => {
  it.each(group("composer.paste").cases)("$in", ({ in: i, out }) => {
    const r = mergePaste(i.current, i.clipboard);
    expect(r.text).toBe(out.text);
    expect(r.error).toBe(out.error);
  });
});

describe("attachOutcome", () => {
  it.each(group("composer.attach").cases)("$in", ({ in: i, out }) => {
    const ok = (i.picked as boolean[]).filter(Boolean).length;
    const r = attachOutcome(i.picked.length, ok);
    if (!out.changed) expect(r).toBeNull();
    else expect(r?.error).toBe(out.error);
  });
});

describe("buildInput", () => {
  it.each(group("composer.captureInput").cases)("$in.text", ({ in: i, out }) => {
    const r = buildInput({
      text: i.text,
      files: i.files.map((f: Any) => ({
        ...f.file,
        mime: f.file.mime ?? undefined,
        size: f.bytes,
      })),
      note: i.note,
      projectId: i.projectId,
      skipVideo: i.skipSwitch,
    });
    expect(r.text).toBe(out.text);
    expect(r.files?.map((f) => f.path)).toEqual(out.files.map((f: Any) => f.path));
    expect(r.files?.map((f) => f.mime)).toEqual(out.files.map((f: Any) => f.mime ?? undefined));
    // TS-відхилення від legacy: порожня (або з пробілів) нотатка не передається.
    expect(r.note).toBe(out.note.trim() === "" ? undefined : out.note);
    expect(r.projectId).toBe(out.projectId ?? undefined);
    expect(r.skipVideo ?? false).toBe(out.skipVideo);
  });
});

describe("draftFromShare", () => {
  it.each(group("share.prefill").cases)("$in", ({ in: i, out }) => {
    const d = draftFromShare(i.payload);
    // fixture: null → "" у формі (поле тексту завжди рядок)
    expect(d.text).toBe(out.initialText ?? "");
    expect(
      d.files.map((f) => ({
        file: { path: f.path, name: f.name, mime: f.mime ?? null },
        bytes: f.size,
      })),
    ).toEqual(out.initialFiles);
  });
});

describe("topicChips", () => {
  it.each(group("composer.topicChips").cases)("$in", ({ in: i, out }) => {
    const chips = topicChips(i.projects, i.projectId);
    expect(chips.length > 0).toBe(out.visible);
    expect(chips.map((c) => ({ label: c.label ?? "Auto topic", selected: c.selected }))).toEqual(
      out.chips,
    );
  });
});
