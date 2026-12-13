import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Tauri CLI підставляє TAURI_DEV_HOST під час `tauri android dev` (F5).
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    // Study — 1420, Archive — 1430, Finance — 1440.
    port: 1440,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1441 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  preview: { port: 4440, strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: ["chrome111", "safari16"],
    sourcemap: Boolean(process.env.TAURI_ENV_DEBUG),
  },
});
