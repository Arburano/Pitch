import { IconButton, SegmentedControl, Sheet } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { useDock } from "../shared/dock";
import { Bin } from "./Bin";
import { AddFolder } from "./Folders";
import { SharedFolder } from "./SharedFolder";

export function Settings({ open, onClose }: { open: boolean; onClose(): void }) {
  const dock = useDock();
  const { t, locale, setLocale } = useI18n();
  const [autostart, setAutostart] = useState(false);
  const host = dock.platform.autostart;
  const agent = dock.platform.agent;
  const [sharing, setSharing] = useState({ search: false, fragments: false });

  useEffect(() => {
    if (open) void host?.get().then(setAutostart);
  }, [open, host]);

  useEffect(() => {
    if (open) void agent?.sharing().then(setSharing);
  }, [open, agent]);

  const share = (next: typeof sharing) => void agent?.setSharing(next).then(() => setSharing(next));

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("settings.title")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-4 p-4">
        <h3 className="t-title-md">{t("settings.folders")}</h3>
        <ul className="flex flex-col gap-1">
          {dock.roots.map((root) => (
            <li key={root.path} className="flex items-center gap-2 rounded-md bg-surface px-3">
              <span className="min-w-0 flex-1 break-all py-2 t-body-md">{root.path}</span>
              <IconButton
                icon="close"
                label={t("settings.remove", { name: root.name })}
                onClick={() => void dock.removeFolder(root.path)}
              />
            </li>
          ))}
        </ul>
        <AddFolder />
        {host && (
          <Toggle
            label={t("settings.autostart")}
            on={autostart}
            onChange={(on) => void host.set(on).then(() => setAutostart(on))}
          />
        )}
        <Toggle
          label={t("settings.battery")}
          on={dock.pauseOnBattery}
          onChange={dock.setPauseOnBattery}
        />
        <Bin open={open} />
        <SharedFolder />
        {agent && (
          <>
            <h3 className="t-title-md">{t("settings.agent")}</h3>
            <Toggle
              label={t("settings.agentSearch")}
              on={sharing.search}
              onChange={(search) => share({ ...sharing, search })}
            />
            {sharing.search && (
              <Toggle
                label={t("settings.agentFragments")}
                on={sharing.fragments}
                onChange={(fragments) => share({ ...sharing, fragments })}
              />
            )}
            <p className="text-on-surface-variant t-body-md">{t("settings.agentNote")}</p>
          </>
        )}
        <SegmentedControl
          label={t("settings.language")}
          value={locale}
          onChange={setLocale}
          options={[
            { value: "uk", label: "Українська" },
            { value: "en", label: "English" },
          ]}
        />
      </div>
    </Sheet>
  );
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange(on: boolean): void;
}) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 t-body-lg">
      {label}
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 accent-accent"
      />
    </label>
  );
}
