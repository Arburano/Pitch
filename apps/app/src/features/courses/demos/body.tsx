import { BodyLive, type BodyStatus, type Shot, type Turn } from "@study/body3d/view";
import type { DemoId } from "@study/courses";
import { Icon, IconButton } from "@study/ui";
import { useState } from "react";
import { useT } from "../../../shared/i18n";
import { BigButton } from "../../../shared/ui/Big";
import { DemoFrame, Pick } from "./kit";

export type BodyDemoId = Extract<DemoId, `body-${string}`>;

/** Сцени уроків: ракурс і те, що можна підсвітити (назви — `courses.demo.body.parts`). */
const SCENES = {
  "body-skeleton": { shot: { skeleton: true, az: 24 }, parts: {} },
  "body-spine": {
    shot: { skeleton: true, az: 90, el: 2, h: 0.86, at: [0, 1.22, 0] },
    parts: {},
  },
  "body-elbow": {
    shot: { clip: "curl", skeleton: true, h: 0.8, at: [0.04, 1.18, 0.12], az: 38 },
    parts: { biceps: { biceps: 4 }, triceps: { triceps: 4 } },
  },
  "body-front": {
    shot: { az: 18, h: 0.95, at: [0, 1.22, 0] },
    parts: {
      chest: { chest: 4 },
      delts: { delts: 4 },
      biceps: { biceps: 4 },
      forearms: { forearms: 4 },
    },
  },
  "body-core": {
    shot: { az: 28, h: 0.75, at: [0, 1.08, 0] },
    parts: { abs: { abs: 4 }, obliques: { obliques: 4 } },
  },
  "body-back": {
    shot: { az: 180, h: 0.95, at: [0, 1.22, 0] },
    parts: { traps: { traps: 4 }, lats: { lats: 4 }, lowerback: { lowerback: 4 } },
  },
  "body-legs": {
    shot: { az: 150, h: 1.2, at: [0, 0.52, 0] },
    parts: {
      glutes: { glutes: 4 },
      quads: { quads: 4 },
      hamstrings: { hamstrings: 4 },
      adductors: { adductors: 4 },
      calves: { calves: 4 },
    },
  },
} as const satisfies Record<BodyDemoId, { shot: Shot; parts: Record<string, Shot["levels"]> }>;

type PartId =
  | "chest"
  | "delts"
  | "biceps"
  | "triceps"
  | "forearms"
  | "abs"
  | "obliques"
  | "traps"
  | "lats"
  | "lowerback"
  | "glutes"
  | "quads"
  | "hamstrings"
  | "adductors"
  | "calves";
/** М'язи, які видно лише спереду: фігура сама повертається до них. */
const FRONT_VIEW: Partial<Record<PartId, number>> = { quads: 20, adductors: 0 };

export default function BodyDemo({ id }: { id: BodyDemoId }) {
  const t = useT();
  const scene: { shot: Shot; parts: Record<string, Shot["levels"]> } = SCENES[id];
  const ids = Object.keys(scene.parts) as PartId[];
  const [part, setPart] = useState<PartId | undefined>(ids[0]);
  const [turn, setTurn] = useState<Turn>({ az: 0, el: 0 });
  const [status, setStatus] = useState<BodyStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  const [playing, setPlaying] = useState(true);
  const moves = Boolean(scene.shot.clip);
  const shot: Shot = {
    ...scene.shot,
    ...(part && FRONT_VIEW[part] !== undefined ? { az: FRONT_VIEW[part] } : {}),
    levels: part ? scene.parts[part] : undefined,
    floor: false,
  };
  const title = t(`courses.demo.body.${id.slice(5) as "skeleton"}`);
  return (
    <DemoFrame title={title}>
      <div className="relative -mx-4.5 h-96 landscape:h-72">
        <BodyLive
          key={attempt}
          shot={shot}
          label={title}
          className="absolute inset-0"
          playing={moves && playing}
          turn={turn}
          onTurn={setTurn}
          onStatus={setStatus}
        />
        {status === "loading" && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Icon name="accessibility_new" size={40} className="animate-pulse opacity-50" />
          </span>
        )}
        {status === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface px-6 text-center">
            <p className="t-body-md">{t("courses.demo.body.error")}</p>
            <BigButton
              tone="quiet"
              onClick={() => {
                setStatus("loading");
                setAttempt((a) => a + 1);
              }}
            >
              {t("courses.demo.body.retry")}
            </BigButton>
          </div>
        )}
        <div className="absolute right-3 bottom-1 flex gap-1.5">
          {moves && (
            <IconButton
              icon={playing ? "pause" : "play_arrow"}
              variant="secondary"
              label={t(playing ? "courses.demo.body.pause" : "courses.demo.body.play")}
              onClick={() => setPlaying(!playing)}
            />
          )}
          <IconButton
            icon="360"
            variant="secondary"
            label={t("courses.demo.body.turn")}
            onClick={() => setTurn((v) => ({ az: v.az + 45, el: 0 }))}
          />
        </div>
      </div>
      {ids.length > 0 && (
        <Pick
          label={t("courses.demo.body.show")}
          options={ids.map((p) => ({ id: p, name: t(`courses.demo.body.parts.${p}`) }))}
          value={part as PartId}
          onChange={(p) => {
            setPart(p);
            setTurn({ az: 0, el: 0 });
          }}
        />
      )}
    </DemoFrame>
  );
}
