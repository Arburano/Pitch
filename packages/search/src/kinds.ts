/** Вкладки бібліотеки: фото, відео, звуки, документи, решта файлів. */
export const KINDS = ["photo", "video", "audio", "document", "file"] as const;
export type Kind = (typeof KINDS)[number];

const BY_EXTENSION: Record<Exclude<Kind, "file">, string> = {
  photo: "jpg jpeg png webp gif bmp heic heif avif tif tiff",
  video: "mp4 mkv mov webm avi m4v 3gp ts",
  audio: "mp3 m4a aac ogg opus wav flac wma",
  document:
    "pdf doc docx odt rtf txt md markdown epub fb2 xls xlsx ods csv tsv ppt pptx odp zip rar 7z tar gz",
};

const KIND_OF = new Map<string, Kind>(
  Object.entries(BY_EXTENSION).flatMap(([kind, list]) =>
    list.split(" ").map((ext) => [ext, kind as Kind] as const),
  ),
);

export function extensionOf(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function kindOf(path: string): Kind {
  return KIND_OF.get(extensionOf(path)) ?? "file";
}
