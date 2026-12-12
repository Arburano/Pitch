import { FolderSimpleDashed, GearSix, Tray } from "@phosphor-icons/react";
import { Skeleton } from "@study/ui";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import { Feed } from "../../shared/FeedView";
import { Empty, IconAction, ScreenTitle } from "../../shared/ui";

export function InboxScreen() {
  const { t } = useI18n();
  const { state } = useArchive();
  const title = (
    <ScreenTitle
      title={t("inbox.title")}
      size="small"
      actions={
        <IconAction
          icon={GearSix}
          label={t("settings.title")}
          onClick={() => go({ tab: "settings" })}
        />
      }
    />
  );

  if (state.status === "loading") {
    return (
      <>
        {title}
        <div className="flex flex-col gap-4 px-page pt-8">
          <Skeleton className="h-10 w-48" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      </>
    );
  }
  if (state.status === "error") {
    return (
      <>
        {title}
        <Empty icon={FolderSimpleDashed} title={t("inbox.error", { message: state.message })} />
      </>
    );
  }
  return (
    <>
      {title}
      {state.mock && <p className="t-meta px-page text-on-surface-muted">{t("mock.banner")}</p>}
      {state.entries.length === 0 ? (
        <Empty
          icon={Tray}
          title={t("inbox.empty.title")}
          description={t("inbox.empty.description")}
        />
      ) : (
        <Feed entries={state.entries} />
      )}
    </>
  );
}
