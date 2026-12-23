import { useLayoutClass } from "@study/ui";
import { createContext, type ReactNode, useContext } from "react";

/** Підказка етапу: її показує сам тест, а місце їй дає розкладка. */
export const HintContext = createContext<ReactNode>(null);

/** Поле, підказка й відповіді: стовпчиком на телефоні, поруч — коли екран широкий. */
export function StageLayout({ field, controls }: { field: ReactNode; controls?: ReactNode }) {
  const hint = useContext(HintContext);
  if (useLayoutClass() === "compact")
    return (
      <>
        <div className="relative min-h-0 flex-1 overflow-hidden">{field}</div>
        <div className="flex flex-col gap-4 bg-surface px-5 pt-4 pb-[calc(20px+var(--safe-bottom))]">
          {hint}
          {controls}
        </div>
      </>
    );
  return (
    <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)_minmax(260px,340px)]">
      <div className="relative min-h-0 overflow-hidden">{field}</div>
      <div className="flex flex-col justify-center gap-5 overflow-y-auto py-3 pr-[calc(20px+var(--safe-right))] pl-4">
        {hint}
        {controls}
      </div>
    </div>
  );
}
