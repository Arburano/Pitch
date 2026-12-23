import { describe, expect, it } from "vitest";
import { type DownloaderStatus, toYtDlpError } from "../platform/downloader";
import { installCommand, missingTools } from "./downloader";

const status = (s: Partial<DownloaderStatus>): DownloaderStatus => ({
  os: "linux",
  ytDlp: null,
  ffmpeg: null,
  customYtDlp: false,
  customFfmpeg: false,
  ...s,
});

describe("downloader", () => {
  it("offers a command only for what is missing", () => {
    expect(installCommand(status({}))).toBe(
      'pipx install "yt-dlp[default]" && sudo apt install ffmpeg',
    );
    expect(installCommand(status({ ytDlp: "/usr/bin/yt-dlp" }))).toBe("sudo apt install ffmpeg");
    expect(installCommand(status({ os: "windows" }))).toBe(
      "winget install yt-dlp.yt-dlp Gyan.FFmpeg",
    );
    expect(installCommand(status({ os: "macos" }))).toBe("brew install yt-dlp ffmpeg");
    const all = status({ ytDlp: "a", ffmpeg: "b" });
    expect(installCommand(all)).toBeNull();
    expect(missingTools(all)).toEqual([]);
  });

  it("reads plugin errors of both platforms", () => {
    expect(toYtDlpError({ code: "canceled", message: "Canceled" })).toMatchObject({
      code: "canceled",
      message: "Canceled",
    });
    expect(toYtDlpError({ message: "no code" }).code).toBe("init");
    expect(toYtDlpError("not allowed by ACL")).toMatchObject({
      code: "init",
      message: "not allowed by ACL",
    });
  });
});
