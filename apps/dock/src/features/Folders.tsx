import { Button } from "@study/ui";
import { useEffect, useState } from "react";
import { useT } from "../i18n";
import type { Root } from "../platform";
import { useDock } from "../shared/dock";

/** Додати теку: на ПК — системний діалог, на телефоні — список тек спільного сховища. */
export function AddFolder() {
  const { platform, roots, addFolder } = useDock();
  const t = useT();
  const [choices, setChoices] = useState<Root[]>([]);
  const { phone } = platform;

  // biome-ignore lint/correctness/useExhaustiveDependencies: після додавання список інший
  useEffect(() => {
    void phone?.folderChoices().then(setChoices);
  }, [phone, roots]);

  if (!phone) return <Button onClick={() => void addFolder()}>{t("settings.add")}</Button>;
  const left = choices.filter((c) => !roots.some((r) => r.path === c.path));
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {left.map((c) => (
        <Button key={c.path} variant="secondary" onClick={() => void addFolder(c.path)}>
          {`+ ${c.name}`}
        </Button>
      ))}
    </div>
  );
}
