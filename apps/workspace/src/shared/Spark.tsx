import { cn } from "@study/ui";
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useAgentUi, usePendingProposals } from "./agent";

/**
 * Настрій Іскри завжди щось означає: спокійна, слухає (ти пишеш), думає (чекаємо відповідь),
 * має пропозицію, радіє (підтверджено зміну чи закрито задачу), спить (немає мережі або ліміт).
 */
export type SparkMood = "calm" | "listen" | "think" | "offer" | "done" | "sleep";

/** Розмір за місцем: меню, рейка, біля відповіді, екран «Агент», права панель (tokens.css). */
export type SparkSize = "nav" | "rail" | "reply" | "stage" | "dock" | "strip";

const VIEW = "150 150 724 724";
const BODY =
  "M512 206c24 0 40 16 50 44 34 98 114 178 212 212 28 10 44 26 44 50s-16 40-44 50c-98 34-178 114-212 212-10 28-26 44-50 44s-40-16-50-44c-34-98-114-178-212-212-28-10-44-26-44-50s16-40 44-50c98-34 178-114 212-212 10-28 26-44 50-44z";
/** Фігурки агентів команди; головна Іскра — завжди зірка. */
const SHAPES: Record<string, string> = {
  star: BODY,
  circle: "M512 222a290 290 0 1 1 0 580a290 290 0 1 1 0-580z",
  square: "M252 252h520v520H252z",
  diamond: "M512 204L820 512L512 820L204 512z",
  rectangle: "M214 318h596v388H214z",
  triangle: "M512 214L822 766H202z",
};
const SparkShapeContext = createContext("star");

/** Під ним жива Іскра має фігуру співрозмовника. */
export function SparkShape({ shape, children }: { shape: string; children: ReactNode }) {
  return <SparkShapeContext.Provider value={shape}>{children}</SparkShapeContext.Provider>;
}

const ORBS = [
  { turn: 0, r: 26 },
  { turn: 120, r: 19 },
  { turn: 240, r: 13 },
];

/** Фігурка агента команди: та сама Іскра з очима, свого кольору. */
export function AgentAvatar({
  color,
  shape = "star",
  size = 40,
}: {
  color: string;
  shape?: string;
  size?: number;
}) {
  const d = SHAPES[shape] ?? BODY;
  return (
    <span data-agent={color} className="inline-flex shrink-0">
      <svg viewBox={VIEW} width={size} height={size} aria-hidden="true">
        <path
          d={d}
          fill="var(--c-spark-edge)"
          stroke="var(--c-spark-edge)"
          strokeWidth="60"
          strokeLinejoin="round"
        />
        {[-1, 1].map((side) => (
          <rect
            key={side}
            x={512 + side * 74 - 30}
            y="456"
            width="60"
            height="116"
            rx="30"
            fill="var(--c-spark-eye)"
          />
        ))}
      </svg>
    </span>
  );
}

/** Плаский силует Іскри: знак агента в рядках, рейці ПК і порожнє місце в меню. */
export function SparkGlyph({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox={VIEW}
      width={size}
      height={size}
      aria-hidden="true"
      className={cn("shrink-0 fill-current stroke-current", className)}
    >
      <path d={BODY} strokeWidth="60" strokeLinejoin="round" />
    </svg>
  );
}

function Eye({ side }: { side: -1 | 1 }) {
  const x = 512 + side * 74;
  const curve = 512 + side * 78;
  return (
    <>
      <g className="spark-eye">
        <rect x={x - 27} y="460" width="54" height="104" rx="27" fill="var(--c-spark-eye)" />
        <circle cx={x + 7} cy="487" r="11" fill="var(--c-spark-core)" />
      </g>
      <path
        className="spark-arc"
        d={`M${curve - 38} 528q38-62 76 0`}
        fill="none"
        stroke="var(--c-spark-eye)"
        strokeWidth="26"
        strokeLinecap="round"
      />
      <path
        className="spark-lid"
        d={`M${curve - 36} 510q36 30 72 0`}
        fill="none"
        stroke="var(--c-spark-eye)"
        strokeWidth="22"
        strokeLinecap="round"
      />
    </>
  );
}

/** Іскра з очима й рухом (рух — у index.css; `prefers-reduced-motion` його вимикає). */
function Spark({
  size,
  mood,
  ref,
}: {
  size: SparkSize;
  mood: SparkMood;
  ref?: React.Ref<HTMLSpanElement>;
}) {
  const id = useId();
  const body = SHAPES[useContext(SparkShapeContext)] ?? BODY;
  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-spark={size}
      data-mood={mood}
      className="spark"
      style={{ "--spark-size": `var(--ws-spark-${size})` } as CSSProperties}
    >
      <svg viewBox={VIEW} className="spark-orb" aria-hidden="true">
        {ORBS.map((o) => (
          <circle
            key={o.turn}
            cx="512"
            cy="98"
            r={o.r}
            fill="var(--c-spark-orb)"
            transform={`rotate(${o.turn} 512 512)`}
          />
        ))}
      </svg>
      <span className="spark-body">
        <svg viewBox={VIEW} aria-hidden="true">
          <defs>
            <radialGradient id={id} cx="42%" cy="34%" r="78%">
              <stop offset="0" stopColor="var(--c-spark-core)" />
              <stop offset=".6" stopColor="var(--c-spark-mid)" />
              <stop offset="1" stopColor="var(--c-spark-edge)" />
            </radialGradient>
          </defs>
          <path
            d={body}
            fill={`url(#${id})`}
            stroke={`url(#${id})`}
            strokeWidth="60"
            strokeLinejoin="round"
          />
          <g className="spark-look">
            <Eye side={-1} />
            <Eye side={1} />
          </g>
        </svg>
      </span>
    </span>
  );
}

// ---------- Переліт ----------

const FLIGHT_MS = 620;
/** Де Іскру бачили востаннє: звідси вона летить на нове місце. */
let last: { rect: DOMRect; view: string } | null = null;
const viewKey = () => `${innerWidth}x${innerHeight}`;
const place = (r: DOMRect, scale: number) => `translate(${r.left}px, ${r.top}px) scale(${scale})`;

/**
 * Жива Іскра. На екрані вона одна: коли місце змінюється (меню → екран «Агент» → біля відповіді),
 * нова копія не з'являється, а прилітає з попереднього місця.
 */
export function LiveSpark({ size, mood }: { size: SparkSize; mood?: SparkMood }) {
  const ref = useRef<HTMLSpanElement>(null);
  const auto = useSparkMood();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = last;
    let clone: HTMLElement | null = null;
    let frame = 0;
    if (
      from &&
      from.view === viewKey() &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      el.style.visibility = "hidden";
      // Наступний кадр: розмітка вже стала на місце (чат прокрутився донизу).
      frame = requestAnimationFrame(() => {
        const to = el.getBoundingClientRect();
        const far = Math.hypot(to.left - from.rect.left, to.top - from.rect.top) > 8;
        if (!far || to.width === 0) {
          el.style.visibility = "";
          return;
        }
        clone = el.cloneNode(true) as HTMLElement;
        clone.style.visibility = "";
        clone.classList.add("spark-flight");
        // Копія летить поза своїм блоком — колір агента переносимо на неї.
        const agent = el.closest("[data-agent]")?.getAttribute("data-agent");
        if (agent) clone.dataset.agent = agent;
        document.body.append(clone);
        clone.animate(
          [
            { transform: place(from.rect, from.rect.width / to.width) },
            { transform: place(to, 1) },
          ],
          { duration: FLIGHT_MS, easing: "cubic-bezier(.45,.05,.2,1.12)", fill: "both" },
        ).onfinish = () => {
          clone?.remove();
          clone = null;
          el.style.visibility = "";
        };
      });
    }
    return () => {
      cancelAnimationFrame(frame);
      last = { rect: (clone ?? el).getBoundingClientRect(), view: viewKey() };
      clone?.remove();
      el.style.visibility = "";
    };
  }, []);
  return <Spark ref={ref} size={size} mood={mood ?? auto} />;
}

// ---------- Настрій ----------

interface SparkState {
  /** Іскра радіє мить: задачу закрито або пропозицію підтверджено. */
  celebrate(): void;
  /** Ти пишеш агенту. */
  setListening(on: boolean): void;
  /** Місце під слова Іскри на її екрані (права панель ПК, поки розмова порожня). */
  saySlot: HTMLElement | null;
  setSaySlot(el: HTMLElement | null): void;
  cheering: boolean;
  listening: boolean;
}

const SparkContext = createContext<SparkState>({
  celebrate: () => {},
  setListening: () => {},
  saySlot: null,
  setSaySlot: () => {},
  cheering: false,
  listening: false,
});
export const useSpark = () => useContext(SparkContext);

const CHEER_MS = 1400;

export function SparkProvider({ children }: { children: ReactNode }) {
  const [cheering, setCheering] = useState(false);
  const [listening, setListening] = useState(false);
  const [saySlot, setSaySlot] = useState<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const celebrate = useCallback(() => {
    clearTimeout(timer.current);
    setCheering(true);
    timer.current = setTimeout(() => setCheering(false), CHEER_MS);
  }, []);
  const value = useMemo<SparkState>(
    () => ({ celebrate, setListening, saySlot, setSaySlot, cheering, listening }),
    [celebrate, saySlot, cheering, listening],
  );
  return <SparkContext.Provider value={value}>{children}</SparkContext.Provider>;
}

const watchOnline = (cb: () => void) => {
  addEventListener("online", cb);
  addEventListener("offline", cb);
  return () => {
    removeEventListener("online", cb);
    removeEventListener("offline", cb);
  };
};

/** Настрій за станом агента; найважливіше — першим. */
export function useSparkMood(): SparkMood {
  const { cheering, listening } = useSpark();
  const agent = useAgentUi();
  const proposals = usePendingProposals();
  const online = useSyncExternalStore(watchOnline, () => navigator.onLine);
  if (cheering) return "done";
  if (Object.keys(agent.pending).length > 0) return "think";
  if (listening) return "listen";
  if (agent.asleep || !online) return "sleep";
  return proposals > 0 ? "offer" : "calm";
}
