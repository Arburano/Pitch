import { Button } from "@study/ui";
import { useEffect, useState } from "react";
import { useT } from "../i18n";
import type { Root } from "../platform";
import { useDock } from "../shared/dock";

export function SharedFolder() {
  const { platform, shared, setShared, remote } = useDock();
  const t = useT();
  const [choices, setChoices] = useState<Root[]>([]);
  const { phone } = platform;

  useEffect(() => {
    void phone?.folderChoices().then(setChoices);
  }, [phone]);

  return (
    <>
      <h3 className="t-title-md">{t("settings.sync")}</h3>
      <p className="text-on-surface-variant t-body-md">{t("sync.note")}</p>
      {shared ? (
        <>
          <p className="break-all t-body-md">{shared}</p>
          <p className="t-body-md">{t("sync.count", { count: remote.length })}</p>
          <Button variant="secondary" onClick={() => void setShared(null)}>
            {t("sync.off")}
          </Button>
        </>
      ) : phone ? (
        <div className="flex flex-wrap justify-center gap-2">
          {choices.map((c) => (
            <Button key={c.path} variant="secondary" onClick={() => void setShared(c.path)}>
              {c.name}
            </Button>
          ))}
        </div>
      ) : (
        <Button variant="secondary" onClick={() => void setShared()}>
          {t("sync.pick")}
        </Button>
      )}
    </>
  );
}
