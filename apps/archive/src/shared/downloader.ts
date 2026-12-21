import type { DownloaderStatus } from "../platform/downloader";

/** Яких програм бракує, у порядку показу. */
export function missingTools(s: DownloaderStatus): string[] {
  return [...(s.ytDlp === null ? ["yt-dlp"] : []), ...(s.ffmpeg === null ? ["ffmpeg"] : [])];
}

/**
 * Команда, яка встановлює те, чого бракує. `[default]` у pipx — разом з yt-dlp-ejs, без якого
 * YouTube віддає не всі формати. `null` — нічого не бракує.
 */
export function installCommand(s: DownloaderStatus): string | null {
  const missing = missingTools(s);
  if (missing.length === 0) return null;
  if (s.os === "windows") {
    const ids = missing.map((m) => (m === "yt-dlp" ? "yt-dlp.yt-dlp" : "Gyan.FFmpeg"));
    return `winget install ${ids.join(" ")}`;
  }
  if (s.os === "macos") return `brew install ${missing.join(" ")}`;
  return missing
    .map((m) => (m === "yt-dlp" ? 'pipx install "yt-dlp[default]"' : "sudo apt install ffmpeg"))
    .join(" && ");
}
