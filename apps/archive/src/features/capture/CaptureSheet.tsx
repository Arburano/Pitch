import { Sheet } from "@study/ui";
import type { CaptureInput, CreateResult } from "@study/vault";
import { useEffect, useRef, useState } from "react";
import { type TFunction, useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import type { Notice } from "../../shared/Notice";
import { CaptureForm } from "./CaptureForm";
import { type Draft, saveNotice } from "./captureModel";

/** «Збережено» / «Вже є в архіві» з посиланням на запис. */
export function noticeFor(t: TFunction, r: CreateResult): Notice {
  const n = saveNotice(r);
  return { text: t(n.kind === "duplicate" ? "capture.duplicate" : "capture.saved"), id: n.id };
}

/** Шторка «Зберегти в архів» з FAB «+»: порожня форма, фокус у полі. */
export function CaptureSheet({
  open,
  onOpenChange,
  onNotice,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onNotice(n: Notice): void;
}) {
  const { t } = useI18n();
  const { state, saved } = useArchive();
  const pickFiles = state.status === "ready" ? state.platform.pickFiles : null;
  const projects = state.status === "ready" ? state.projects : [];
  const create = state.status === "ready" ? (i: CaptureInput) => state.vault.createItem(i) : null;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("capture.title")}
      closeLabel={t("common.close")}
    >
      <CaptureForm
        autofocus
        projects={projects}
        create={create}
        pickFiles={pickFiles}
        onSaved={(r) => {
          onNotice(noticeFor(t, r));
          onOpenChange(false);
          if (r.type === "created") void saved();
        }}
      />
    </Sheet>
  );
}

const FINISH_DELAY_MS = 1400;

/**
 * Шторка для Android Share: форма з даними з payload, без автофокусу.
 * Після збереження — сповіщення, через ~1,4 с `finish()`; закриття без збереження — `finish()` одразу.
 */
export function ShareSheet({
  draft,
  onNotice,
  onDone,
}: {
  draft: Draft;
  onNotice(n: Notice): void;
  /** Стан Share очищено (викликається до `finish()`). */
  onDone(): void;
}) {
  const { t } = useI18n();
  const { state, saved } = useArchive();
  const [open, setOpen] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const share = state.status === "ready" ? state.platform.share : null;
  const pickFiles = state.status === "ready" ? state.platform.pickFiles : null;
  const projects = state.status === "ready" ? state.projects : [];
  const create = state.status === "ready" ? (i: CaptureInput) => state.vault.createItem(i) : null;

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // finish() — без await: після нього Activity може бути знищена.
  const finish = () => {
    onDone();
    void share?.finish();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(v) => {
        if (v || !open) return;
        setOpen(false);
        if (timer.current === null) finish();
      }}
      title={t("capture.title")}
      closeLabel={t("common.close")}
    >
      <CaptureForm
        initial={draft}
        projects={projects}
        create={create}
        pickFiles={pickFiles}
        onSaved={(r) => {
          onNotice(noticeFor(t, r));
          setOpen(false);
          if (r.type === "created") void saved();
          timer.current = setTimeout(finish, FINISH_DELAY_MS);
        }}
      />
    </Sheet>
  );
}
