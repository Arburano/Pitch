import type { BenchmarkScore } from "@study/core";

/** Під час перевірки влучність не показуємо: підказки вчать самого тесту. */
export interface TestProps {
  onDone: (score: BenchmarkScore) => void;
}
