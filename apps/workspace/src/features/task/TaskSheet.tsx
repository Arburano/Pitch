import { Sheet } from "@study/ui";
import { useI18n } from "../../i18n";
import { TaskEditor } from "./TaskEditor";

/** Задача в шторці: bottom sheet на телефоні, бічна шторка інакше (Сьогодні, списки). */
export function TaskSheet({
  taskId,
  onClose,
  onNotice,
}: {
  taskId: string | null;
  onClose(): void;
  onNotice(text: string): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={taskId !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("task.title")}
      closeLabel={t("common.close")}
    >
      {taskId && (
        <TaskEditor
          key={taskId}
          taskId={taskId}
          variant="sheet"
          onDone={(text) => {
            onNotice(text);
            onClose();
          }}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}
