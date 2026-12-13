import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "finance-app", environment: "node", include: ["src/**/*.test.{ts,tsx}"] },
});
