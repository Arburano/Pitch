import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Tauri (S10) підставлятиме TAURI_DEV_HOST під час `tauri android dev`.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    // Study — 1420, Archive — 1430, Finance — 1440, Workspace — 1450, Sport — 1460.
    port: 1460,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1461 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  preview: { port: 4460, strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: ["chrome111", "safari16"],
    sourcemap: Boolean(process.env.TAURI_ENV_DEBUG),
  },
});
