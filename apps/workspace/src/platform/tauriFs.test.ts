import { describe, expect, it, vi } from "vitest";

const files = new Map<string, string>([["/n/a.md", "привіт, світ"]]);
const removed: string[] = [];

vi.mock("@tauri-apps/plugin-fs", () => ({
  readTextFile: async (p: string) => {
    const v = files.get(p);
    if (v === undefined) throw new Error("not found");
    return v;
  },
  exists: async (p: string) => files.has(p) || p === "/n",
  remove: async (p: string) => void removed.push(p),
  readDir: async () => [
    { name: "a.md", isDirectory: false, isFile: true, isSymlink: false },
    { name: ".trash", isDirectory: true, isFile: false, isSymlink: false },
  ],
}));

const { tauriNotesFs } = await import("./tauriFs");

describe("tauriNotesFs", () => {
  it("cuts a UTF-8 prefix by bytes and measures size in bytes", async () => {
    expect(await tauriNotesFs.readTextPrefix("/n/a.md", 6)).toBe("при");
    expect(await tauriNotesFs.size("/n/a.md")).toBe(
      new TextEncoder().encode("привіт, світ").length,
    );
  });

  it("lists folders, treats a missing folder as empty and skips removing what is gone", async () => {
    expect(await tauriNotesFs.list("/n")).toEqual([
      { name: "a.md", isDir: false },
      { name: ".trash", isDir: true },
    ]);
    expect(await tauriNotesFs.list("/missing")).toEqual([]);
    await tauriNotesFs.remove("/n/gone.md");
    await tauriNotesFs.remove("/n/a.md");
    expect(removed).toEqual(["/n/a.md"]);
  });

  it("refuses byte operations the notes folder has no permission for", async () => {
    await expect(tauriNotesFs.readBytes("/n/a.md")).rejects.toThrow(/not available/);
  });
});
