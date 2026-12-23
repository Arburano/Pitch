import { IconButton, Keycap } from "@study/ui";
import { useI18n } from "../../shared/i18n";
import { DEFAULT_SUBTITLE_POSITION, useSettings } from "../../shared/settings/store";
import { BigButton } from "../../shared/ui/Big";
import { SwitchRow } from "../../shared/ui/Switch";

const OFFSET_STEP = 250;

/** Рідкісні дії плеєра — в одній шторці, щоб на екрані лишались репліка й п'ять кнопок. */
export function PlayerMenu(props: {
  autopause: boolean;
  onAutopause: (on: boolean) => void;
  loop: boolean;
  onLoop: (on: boolean) => void;
  translate: boolean;
  onTranslate: () => void;
  offsetMs: number;
  onOffset: (ms: number) => void;
  hasSubtitles: boolean;
  fullscreen: boolean;
  onPickFiles: () => void;
}) {
  const { t, locale } = useI18n();
  const resetPosition = useSettings((s) => s.setSubtitlePosition);
  const seconds = new Intl.NumberFormat(locale, {
    signDisplay: "exceptZero",
    minimumFractionDigits: 2,
  }).format(props.offsetMs / 1000);
  return (
    <div className="flex flex-col gap-1">
      {props.hasSubtitles && (
        <>
          <SwitchRow
            checked={props.translate}
            onChange={props.onTranslate}
            label={t("player.translate")}
            hint={t("player.translateHint")}
          />
          <SwitchRow
            checked={props.autopause}
            onChange={props.onAutopause}
            label={t("player.autopause")}
          />
          <SwitchRow checked={props.loop} onChange={props.onLoop} label={t("player.loop")} />
          <div className="flex min-h-14 items-center gap-2 py-2">
            <span className="flex-1 t-title-md">{t("player.offsetLabel")}</span>
            <IconButton
              icon="remove"
              variant="secondary"
              label={t("player.offsetEarlier")}
              onClick={() => props.onOffset(props.offsetMs - OFFSET_STEP)}
            />
            <span className="min-w-16 text-center t-title-md tabular-nums">
              {t("player.offset", { value: seconds })}
            </span>
            <IconButton
              icon="add"
              variant="secondary"
              label={t("player.offsetLater")}
              onClick={() => props.onOffset(props.offsetMs + OFFSET_STEP)}
            />
          </div>
        </>
      )}
      <div className="mt-3 flex flex-col gap-2">
        {props.fullscreen && (
          <BigButton tone="quiet" onClick={() => resetPosition(DEFAULT_SUBTITLE_POSITION)}>
            {t("player.resetSubtitles")}
          </BigButton>
        )}
        <BigButton tone="quiet" onClick={props.onPickFiles}>
          {t("player.changeFiles")}
        </BigButton>
      </div>
      <p className="mt-4 hidden flex-wrap items-center gap-2 t-body-md text-on-surface-variant mouse:flex">
        <Keycap>␣</Keycap> {t("player.keys.toggle")}
        <Keycap>←</Keycap>
        <Keycap>→</Keycap> {t("player.keys.step")}
        <Keycap>R</Keycap> {t("player.keys.repeat")}
        <Keycap>F</Keycap> {t("player.keys.fullscreen")}
      </p>
    </div>
  );
}
