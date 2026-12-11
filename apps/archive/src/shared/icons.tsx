import {
  File as FileIcon,
  FileMd,
  FilePdf,
  FileText,
  Globe,
  type Icon,
  Image,
  InstagramLogo,
  Note,
  PinterestLogo,
  RedditLogo,
  Sparkle,
  TelegramLogo,
  TextAlignLeft,
  TiktokLogo,
  VideoCamera,
  Waveform,
  XLogo,
  YoutubeLogo,
} from "@phosphor-icons/react";
import type { Item, MediaFile } from "@study/vault";

/** Звідки запис або що це — як `kindIcon` у Flutter-версії (Phosphor). */
export function kindIcon(item: Item): Icon {
  switch (item.platform) {
    case "youtube":
      return YoutubeLogo;
    case "tiktok":
      return TiktokLogo;
    case "instagram":
      return InstagramLogo;
    case "pinterest":
      return PinterestLogo;
    case "reddit":
      return RedditLogo;
    case "x":
      return XLogo;
    case "telegram":
      return TelegramLogo;
    case "ai_chat":
      return Sparkle;
  }
  const first = item.media[0];
  if (first) return fileIcon(first);
  if (item.kind === "link" || item.kind === "article") return Globe;
  if (item.kind === "note") return Note;
  return TextAlignLeft;
}

export function fileIcon(m: MediaFile): Icon {
  if (m.isPdf) return FilePdf;
  if (m.extension === ".md" || m.extension === ".markdown") return FileMd;
  if (m.isText) return FileText;
  if (m.isImage) return Image;
  if (m.isVideo) return VideoCamera;
  if (m.isAudio) return Waveform;
  return FileIcon;
}
