import type { FilesHost } from "./index";

const MIME = { csv: "text/csv;charset=utf-8", json: "application/json" } as const;

/** Браузер: збереження — завантаження файлу, відкриття — `<input type="file">`. */
export const browserFiles: FilesHost = {
  async save(fileName, kind, contents) {
    const url = URL.createObjectURL(new Blob([contents], { type: MIME[kind] }));
    try {
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.append(a);
      a.click();
      a.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return fileName;
  },
  open() {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json,.json";
      input.addEventListener("change", () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        file.text().then(resolve, reject);
      });
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    });
  },
};
