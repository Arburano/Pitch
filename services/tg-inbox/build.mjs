// Збирає src/gas.ts в один файл для Apps Script: IIFE + верхньорівневі функції,
// бо GAS шукає doPost/doGet/тригери серед глобальних function-декларацій.

import { copyFileSync, mkdirSync } from "node:fs";
import { build } from "esbuild";

mkdirSync("dist", { recursive: true });
await build({
  entryPoints: ["src/gas.ts"],
  bundle: true,
  format: "iife",
  globalName: "TgInbox",
  target: "es2020",
  outfile: "dist/Code.js",
  footer: {
    js: [
      "function doPost(e) { return TgInbox.doPost(e); }",
      "function doGet(e) { return TgInbox.doGet(e); }",
      "function pollTelegram() { return TgInbox.pollTelegram(); }",
      "function setup() { return TgInbox.setup(); }",
    ].join("\n"),
  },
});
copyFileSync("appsscript.json", "dist/appsscript.json");
console.log("dist/Code.js ready");
