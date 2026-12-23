import { current, divider, GATES, ledResistor, nextE12, rcCharge } from "@study/courses";
import { cn } from "@study/ui";
import { useState } from "react";
import { useI18n } from "../../../shared/i18n";
import { DemoFrame, Pick, Range, Readout } from "./kit";

function useNum() {
  const { locale } = useI18n();
  return (v: number, d = 1) => v.toLocaleString(locale, { maximumFractionDigits: d });
}
/** Повзунок за рядом номіналів: рівні кроки замість рівних омів. */
const OHMS = [100, 220, 330, 470, 1000, 2000, 3300, 4700, 10_000, 22_000, 47_000, 100_000];
function useOhms() {
  const num = useNum();
  return (v: number) => (v >= 1000 ? `${num(v / 1000)} кΩ` : `${num(v, 0)} Ω`);
}
const ohmsAt = (i: number) => OHMS[i] as number;

export function OhmDemo() {
  const { t } = useI18n();
  const num = useNum();
  const ohms = useOhms();
  const [u, setU] = useState(5);
  const [r, setR] = useState(4);
  const i = current(u, ohmsAt(r));
  const watts = u * i;
  return (
    <DemoFrame title={t("courses.demo.ohm.title")}>
      <Range
        label={t("courses.demo.ohm.voltage")}
        value={u}
        text={`${num(u)} ${t("courses.unit.volt")}`}
        min={0}
        max={24}
        step={0.5}
        onChange={setU}
      />
      <Range
        label={t("courses.demo.ohm.resistance")}
        value={r}
        text={ohms(ohmsAt(r))}
        min={0}
        max={OHMS.length - 1}
        onChange={setR}
      />
      <div className="grid grid-cols-2 gap-4">
        <Readout
          value={`${num(i * 1000, i < 0.01 ? 2 : 0)} ${t("courses.unit.milliamp")}`}
          label={t("courses.demo.ohm.current")}
        />
        <Readout
          value={`${num(watts, watts < 0.1 ? 4 : 2)} ${t("courses.unit.watt")}`}
          label={t("courses.demo.ohm.power")}
        />
      </div>
      <p className={cn("t-body-md", watts > 0.25 ? "text-danger" : "text-on-surface-variant")}>
        {t(watts > 0.25 ? "courses.demo.ohm.hot" : "courses.demo.ohm.fine")}
      </p>
    </DemoFrame>
  );
}

export function DividerDemo() {
  const { t } = useI18n();
  const num = useNum();
  const ohms = useOhms();
  const [r1, setR1] = useState(4);
  const [r2, setR2] = useState(5);
  const out = divider(5, ohmsAt(r1), ohmsAt(r2));
  return (
    <DemoFrame title={t("courses.demo.divider.title")}>
      <div className="flex items-stretch gap-5">
        <div
          className="flex h-44 w-12 shrink-0 flex-col overflow-hidden rounded-md"
          aria-hidden="true"
        >
          <span
            className="flex items-center justify-center bg-surface-highest t-label-sm transition-[height] duration-200"
            style={{ height: `${(1 - out / 5) * 100}%` }}
          >
            R1
          </span>
          <span className="flex flex-1 items-center justify-center bg-accent t-label-sm text-on-accent">
            R2
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <span className="t-body-md">5 {t("courses.unit.volt")}</span>
          <Readout
            value={`${num(out, 2)} ${t("courses.unit.volt")}`}
            label={t("courses.demo.divider.out")}
          />
          <span className="t-body-md">0 {t("courses.unit.volt")}</span>
        </div>
      </div>
      <Range
        label="R1"
        value={r1}
        text={ohms(ohmsAt(r1))}
        min={0}
        max={OHMS.length - 1}
        onChange={setR1}
      />
      <Range
        label="R2"
        value={r2}
        text={ohms(ohmsAt(r2))}
        min={0}
        max={OHMS.length - 1}
        onChange={setR2}
      />
    </DemoFrame>
  );
}

const LEDS = [
  { id: "red", forward: 2 },
  { id: "blue", forward: 3 },
] as const;
export function LedDemo() {
  const { t } = useI18n();
  const num = useNum();
  const ohms = useOhms();
  const [led, setLed] = useState<"red" | "blue">("red");
  const [supply, setSupply] = useState(5);
  const [ma, setMa] = useState(10);
  const forward = led === "red" ? 2 : 3;
  const exact = ledResistor(supply, forward, ma / 1000);
  const real = nextE12(exact);
  const works = supply > forward;
  return (
    <DemoFrame title={t("courses.demo.led.title")}>
      <Pick
        label={t("courses.demo.led.color")}
        options={LEDS.map((l) => ({ id: l.id, name: t(`courses.demo.led.${l.id}`) }))}
        value={led}
        onChange={setLed}
      />
      <Range
        label={t("courses.demo.led.supply")}
        value={supply}
        text={`${num(supply)} ${t("courses.unit.volt")}`}
        min={3}
        max={12}
        step={0.5}
        onChange={setSupply}
      />
      <Range
        label={t("courses.demo.led.current")}
        value={ma}
        text={`${ma} ${t("courses.unit.milliamp")}`}
        min={2}
        max={20}
        onChange={setMa}
      />
      {works ? (
        <div className="grid grid-cols-2 gap-4">
          <Readout value={ohms(exact)} label={t("courses.demo.led.exact")} />
          <Readout value={ohms(real)} label={t("courses.demo.led.real")} />
        </div>
      ) : (
        <p className="t-body-md text-danger">{t("courses.demo.led.low")}</p>
      )}
    </DemoFrame>
  );
}

export function RcDemo() {
  const { t } = useI18n();
  const num = useNum();
  const [r, setR] = useState(10);
  const [c, setC] = useState(100);
  const tau = (r * 1000 * c) / 1e6;
  const span = 5;
  const path = Array.from({ length: 61 }, (_, i) => {
    const s = (i / 60) * span;
    return `${i ? "L" : "M"}${(i / 60) * 300} ${110 - rcCharge(1, r * 1000, c / 1e6, s) * 100}`;
  }).join("");
  const x = Math.min(300, (tau / span) * 300);
  return (
    <DemoFrame title={t("courses.demo.rc.title")}>
      <svg viewBox="0 0 300 130" role="img" aria-label={t("courses.demo.rc.title")}>
        <path d="M0 110H300" className="stroke-(--c-outline-variant)" strokeWidth="1.5" />
        {tau <= span && (
          <path
            d={`M${x} 110V${110 - 63.2}H0`}
            className="stroke-(--c-on-surface-variant)"
            strokeDasharray="4 4"
            fill="none"
          />
        )}
        <path d={path} className="stroke-(--c-accent)" strokeWidth="3.5" fill="none" />
        <text x="0" y="127" className="fill-(--c-on-surface-variant) text-[11px]">
          0
        </text>
        <text
          x="300"
          y="127"
          textAnchor="end"
          className="fill-(--c-on-surface-variant) text-[11px]"
        >
          {span} {t("courses.unit.second")}
        </text>
      </svg>
      <Range
        label={t("courses.demo.ohm.resistance")}
        value={r}
        text={`${r} кΩ`}
        min={1}
        max={47}
        onChange={setR}
      />
      <Range
        label={t("courses.demo.rc.capacity")}
        value={c}
        text={`${c} ${t("courses.unit.microfarad")}`}
        min={10}
        max={470}
        step={10}
        onChange={setC}
      />
      <Readout
        value={`${num(tau, 2)} ${t("courses.unit.second")}`}
        label={t("courses.demo.rc.tau")}
      />
    </DemoFrame>
  );
}

export function PwmDemo() {
  const { t } = useI18n();
  const num = useNum();
  const [value, setValue] = useState(128);
  const duty = value / 255;
  const wave = Array.from({ length: 5 }, (_, i) => {
    const x = i * 60;
    return `M${x} 60V${duty ? 10 : 60}H${x + 60 * duty}V60H${x + 60}`;
  }).join("");
  return (
    <DemoFrame title={t("courses.demo.pwm.title")}>
      <div className="flex items-center gap-5">
        <svg
          viewBox="0 0 300 70"
          className="min-w-0 flex-1"
          role="img"
          aria-label={t("courses.demo.pwm.title")}
        >
          <path d={wave} className="stroke-(--c-accent)" strokeWidth="3" fill="none" />
        </svg>
        <span
          aria-hidden="true"
          className="size-12 shrink-0 rounded-full bg-mark-thought"
          style={{ opacity: 0.08 + duty * 0.92 }}
        />
      </div>
      <Range
        label="analogWrite"
        value={value}
        text={String(value)}
        min={0}
        max={255}
        onChange={setValue}
      />
      <div className="grid grid-cols-2 gap-4">
        <Readout value={`${num(duty * 100, 0)} %`} label={t("courses.demo.pwm.duty")} />
        <Readout
          value={`${num(duty * 5, 2)} ${t("courses.unit.volt")}`}
          label={t("courses.demo.pwm.average")}
        />
      </div>
    </DemoFrame>
  );
}

const GATE_IDS = Object.keys(GATES) as (keyof typeof GATES)[];
export function GatesDemo() {
  const { t } = useI18n();
  const [gate, setGate] = useState<keyof typeof GATES>("AND");
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  const out = GATES[gate](a, b);
  const bit = (name: string, on: boolean, flip: () => void) => (
    <button
      type="button"
      aria-pressed={on}
      aria-label={t("courses.demo.gates.input", { name })}
      onClick={flip}
      className={cn(
        "flex size-14 items-center justify-center rounded-md t-title-lg transition-state",
        on ? "bg-accent text-on-accent" : "bg-surface-high",
      )}
    >
      {on ? 1 : 0}
    </button>
  );
  return (
    <DemoFrame title={t("courses.demo.gates.title")}>
      <Pick
        label={t("courses.demo.gates.gate")}
        options={GATE_IDS.map((id) => ({ id, name: id }))}
        value={gate}
        onChange={setGate}
      />
      <div className="flex items-center justify-center gap-4 py-2">
        <div className="flex flex-col gap-3">
          {bit("A", a, () => setA(!a))}
          {bit("B", b, () => setB(!b))}
        </div>
        <span aria-hidden="true" className="h-0.5 w-6 bg-outline-variant" />
        <span className="flex h-24 min-w-24 items-center justify-center rounded-l-md rounded-r-full bg-surface-highest pr-3 pl-2 t-title-md">
          {gate}
        </span>
        <span aria-hidden="true" className="h-0.5 w-6 bg-outline-variant" />
        <output
          aria-label={t("courses.demo.gates.output")}
          className={cn(
            "flex size-14 items-center justify-center rounded-full t-title-lg",
            out ? "bg-accent text-on-accent" : "bg-surface-high",
          )}
        >
          {out ? 1 : 0}
        </output>
      </div>
    </DemoFrame>
  );
}
