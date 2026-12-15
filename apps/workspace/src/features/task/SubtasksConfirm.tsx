import { Sheet } from "@study/ui";
import type { TaskView } from "@study/workspace-module";
import { useI18n } from "../../i18n";
import { ActionButton } from "../../shared/ui";

/** Запит перед виконанням задачі з відкритими підзадачами: «Завершити всі» / «Лише цю». */
export function SubtasksConfirm({
  target,
  onAnswer,
  onClose,
}: {
  target: { task: TaskView; open: number } | null;
  onAnswer(withSubtasks: boolean): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("confirm.subtasksTitle")}
      description={
        target ? t("confirm.subtasksText", { title: target.task.title, n: target.open }) : ""
      }
      closeLabel={t("common.close")}
    >
      <SubtasksChoice onAnswer={onAnswer} />
    </Sheet>
  );
}

/** Дві кнопки відповіді (і в шторці, і всередині форми задачі). */
export function SubtasksChoice({ onAnswer }: { onAnswer(withSubtasks: boolean): void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2.5 pb-2">
      <ActionButton tone="accent" size="lg" icon="done_all" onClick={() => onAnswer(true)}>
        {t("confirm.subtasksAll")}
      </ActionButton>
      <ActionButton tone="outline" size="lg" onClick={() => onAnswer(false)}>
        {t("confirm.subtasksOnly")}
      </ActionButton>
    </div>
  );
}
