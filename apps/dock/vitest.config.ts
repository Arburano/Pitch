import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "dock", environment: "node", include: ["src/**/*.test.ts"] },
});
