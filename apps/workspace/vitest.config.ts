import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "workspace-app", environment: "node", include: ["src/**/*.test.{ts,tsx}"] },
});
