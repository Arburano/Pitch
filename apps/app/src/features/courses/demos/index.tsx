import type { DemoId } from "@study/courses";
import { Skeleton } from "@study/ui";
import { type ComponentType, lazy, Suspense } from "react";
import type { BodyDemoId } from "./body";
import { DividerDemo, GatesDemo, LedDemo, OhmDemo, PwmDemo, RcDemo } from "./electronics";
import {
  AttentionDemo,
  GpuDemo,
  KvDemo,
  QuantDemo,
  SamplingDemo,
  TokensDemo,
  VectorsDemo,
  VramDemo,
} from "./llm";
import { ChunksDemo, ForgettingDemo } from "./memory";

// 3D-тіло тягне three.js і модель на 4 МБ, тож вантажиться лише в анатомії.
const BodyDemo = lazy(() => import("./body"));

const DEMOS: Record<Exclude<DemoId, BodyDemoId>, ComponentType> = {
  tokens: TokensDemo,
  vectors: VectorsDemo,
  attention: AttentionDemo,
  sampling: SamplingDemo,
  kv: KvDemo,
  gpu: GpuDemo,
  vram: VramDemo,
  quant: QuantDemo,
  ohm: OhmDemo,
  divider: DividerDemo,
  led: LedDemo,
  rc: RcDemo,
  pwm: PwmDemo,
  gates: GatesDemo,
  forgetting: ForgettingDemo,
  chunks: ChunksDemo,
};
const isBody = (id: DemoId): id is BodyDemoId => id.startsWith("body-");

export function Demo({ id }: { id: DemoId }) {
  if (isBody(id))
    return (
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <BodyDemo id={id} />
      </Suspense>
    );
  const View = DEMOS[id];
  return <View />;
}
