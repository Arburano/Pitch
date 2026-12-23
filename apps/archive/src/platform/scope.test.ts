import { expect, it } from "vitest";
import conf from "../../src-tauri/tauri.conf.json";

// The vault keeps staging files in `Inbox/.cache/`. By default the fs scope refuses paths with a
// leading dot on Android and Linux, and every download fails with "forbidden path".
it("allows the hidden cache folder of the vault", () => {
  expect(conf.plugins.fs.requireLiteralLeadingDot).toBe(false);
});
