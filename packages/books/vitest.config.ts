import { defineConfig } from "vitest/config";

export default defineConfig({ test: { name: "books", environment: "jsdom" } });
