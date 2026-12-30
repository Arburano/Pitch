import { describe, expect, it } from "vitest";
import { type ComputerCtx, type FileSearchReply, filesSearch } from "./computer";
import { countOf, toolLabel } from "./labels";

const reply: FileSearchReply = {
  allowed: true,
  fragments: false,
  results: [{ path: "/p/dog.jpg", name: "dog.jpg", kind: "photo", size: 2048, modified: 0 }],
  indexed: 1,
  total: 3,
};
const run = (ctx: ComputerCtx) => filesSearch.run({ query: "пес", kinds: [], limit: 8 }, ctx);

describe("files.search", () => {
  it("віддає результати з датою й розміром і рахується як файли", async () => {
    const out = await run({ files: { search: async () => reply } });
    expect(out.results[0]).toEqual({
      path: "/p/dog.jpg",
      name: "dog.jpg",
      kind: "photo",
      modified: "1970-01-01T00:00:00.000Z",
      sizeKB: 2,
    });
    expect(toolLabel("uk", "files.search", "done", { count: countOf(out) })).toBe("Знайшов 1 файл");
  });

  it("пояснює, коли шукати ніде або заборонено", async () => {
    await expect(run({})).rejects.toThrow("AI Dock");
    await expect(
      run({ files: { search: async () => ({ ...reply, allowed: false }) } }),
    ).rejects.toThrow("turned off");
  });
});
