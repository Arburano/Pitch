import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "archive", environment: "node", include: ["src/**/*.test.{ts,tsx}"] },
});
