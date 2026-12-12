import { describe, expect, it } from "vitest";
import { MemoryFs } from "./memory";
import { STIGNORE_TEXT, writeStignore } from "./stignore";

describe("stignore", () => {
  it("matches the fixture text exactly and ignores *.tmp", () => {
    expect(STIGNORE_TEXT).toBe(
      "// Share Archive: local caches and temporary files\n.cache\n*.tmp\n*.partial\n",
    );
    expect(STIGNORE_TEXT).toContain("*.tmp");
  });

  it("writes and overwrites Inbox/.stignore", async () => {
    const fs = new MemoryFs();
    await fs.mkdir("/Inbox");
    await fs.writeText("/Inbox/.stignore", "old");
    await writeStignore(fs, "/Inbox");
    expect(await fs.readText("/Inbox/.stignore")).toBe(STIGNORE_TEXT);
  });
});
