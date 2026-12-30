import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/*",
      "modules/*",
      "services/*",
      "apps/app",
      "apps/cli",
      "apps/archive",
      "apps/finance",
      "apps/workspace",
      "apps/sport",
      "apps/dock",
    ],
  },
});
