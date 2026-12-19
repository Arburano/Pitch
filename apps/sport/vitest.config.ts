import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "sport-app", environment: "node", include: ["src/**/*.test.{ts,tsx}"] },
});
