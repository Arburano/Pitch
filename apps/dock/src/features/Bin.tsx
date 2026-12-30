import { Button } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { useDock } from "../shared/dock";
import { formatSize } from "../shared/format";

/** Кошик телефона: повернути все або видалити назавжди (з підтвердженням). */
export function Bin({ open }: { open: boolean }) {
  const { platform, rescan } = useDock();
  const { t, locale } = useI18n();
  const [bin, setBin] = useState({ count: 0, bytes: 0 });
  const [sure, setSure] = useState(false);
  const [failed, setFailed] = useState(0);
  const { phone } = platform;

  useEffect(() => {
    setSure(false);
    if (open) void phone?.bin().then(setBin);
  }, [open, phone]);

  if (!phone) return null;
  const reload = async () => {
    setBin(await phone.bin());
    rescan();
  };
  const restore = async () => {
    setFailed(await phone.restore());
    await reload();
  };
  /** Перший натиск лише перепитує. */
  const clear = async () => {
    if (!sure) return setSure(true);
    await phone.empty();
    setSure(false);
    await reload();
  };

  return (
    <>
      <h3 className="t-title-md">{t("settings.bin")}</h3>
      <p className="text-on-surface-variant t-body-md">
        {bin.count === 0
          ? t("bin.empty")
          : t("bin.holds", { count: bin.count, size: formatSize(bin.bytes, locale) })}
      </p>
      {bin.count > 0 && (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void restore()}>
            {t("bin.restore")}
          </Button>
          <Button variant="secondary" onClick={() => void clear()}>
            {t(sure ? "bin.sure" : "bin.clear")}
          </Button>
        </div>
      )}
      {failed > 0 && <p className="t-body-md">{t("bin.failed", { count: failed })}</p>}
    </>
  );
}
