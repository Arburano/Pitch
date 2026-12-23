import { type Block, inline } from "@study/courses";
import { cn, Icon } from "@study/ui";
import { Demo } from "./demos";

function Rich({ text }: { text: string }) {
  return inline(text).map((part, i) =>
    part.strong ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: текст уроку незмінний
      <strong key={i} className="font-bold text-on-surface">
        {part.text}
      </strong>
    ) : (
      part.text
    ),
  );
}

/** Текст уроку: абзаци, списки, таблиці й інтерактиви. */
export function LessonBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="flex flex-col gap-4.5">
      {blocks.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: текст уроку незмінний
        <BlockView key={i} block={b} />
      ))}
    </div>
  );
}

function BlockView({ block: b }: { block: Block }) {
  switch (b.type) {
    case "h":
      return (
        <h2 className="pt-3 t-title-lg">
          <Rich text={b.text} />
        </h2>
      );
    case "p":
      return (
        <p className="t-body-lg">
          <Rich text={b.text} />
        </p>
      );
    case "note":
      return (
        <p className="flex gap-3 rounded-lg bg-surface p-4.5 t-body-lg">
          <Icon name="lightbulb" className="mt-0.5 text-accent" />
          <span className="min-w-0">
            <Rich text={b.text} />
          </span>
        </p>
      );
    case "formula":
      return (
        <p className="overflow-x-auto rounded-lg border border-outline-variant px-4.5 py-4 text-center t-title-md tabular-nums">
          {b.text}
        </p>
      );
    case "list": {
      const Tag = b.ordered ? "ol" : "ul";
      return (
        <Tag className="flex flex-col gap-2.5">
          {b.items.map((item, i) => (
            <li key={item} className="flex gap-3 t-body-lg">
              <span
                aria-hidden="true"
                className={cn(
                  "w-5 shrink-0 text-accent tabular-nums",
                  b.ordered && "text-right font-bold",
                )}
              >
                {b.ordered ? (
                  `${i + 1}.`
                ) : (
                  <span className="mt-2.5 ml-1.5 block size-1.5 rounded-full bg-accent" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <Rich text={item} />
              </span>
            </li>
          ))}
        </Tag>
      );
    }
    case "table":
      return (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full border-collapse text-left t-body-md">
            <thead>
              <tr>
                {b.head.map((cell, i) => (
                  <th
                    // biome-ignore lint/suspicious/noArrayIndexKey: клітинка без назви можлива
                    key={i}
                    className="border-b border-outline-variant py-2.5 pr-3 align-bottom font-semibold text-on-surface-variant"
                  >
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row) => (
                <tr key={row.join("|")}>
                  {row.map((cell, i) => (
                    <td
                      // biome-ignore lint/suspicious/noArrayIndexKey: порядок стовпців сталий
                      key={i}
                      className={cn(
                        "border-b border-outline-variant py-2.5 pr-3 align-top tabular-nums",
                        i === 0 && "font-semibold",
                      )}
                    >
                      <Rich text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "demo":
      return <Demo id={b.id} />;
  }
}
