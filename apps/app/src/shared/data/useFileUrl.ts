import { useEffect, useState } from "react";
import { files } from "./files";

/** blob-URL файла пристрою; null — немає ключа чи самого файла (записано на іншому пристрої). */
export function useFileUrl(key: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!key) return;
    let alive = true;
    let made: string | null = null;
    files
      .get(key)
      .then((blob) => {
        if (!alive || !blob) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [key]);
  return url;
}
