import { Icon } from "@study/ui";
import { goNotes } from "../../app/route";
import { useCommand } from "../../shared/data";

/** Файли агента (`Agent/…`) — відкриваються як нотатки. */
export function FileList({ onClose }: { onClose(): void }) {
  const files = useCommand<{ paths: string[] }>("agent.files.list", {}, { once: true });
  return (
    <>
      {files.status === "error" && <p className="t-meta text-danger">{files.message}</p>}
      <ul className="flex flex-col gap-1">
        {files.data?.paths.map((path) => (
          <li key={path}>
            <button
              type="button"
              onClick={() => {
                onClose();
                goNotes({ view: "note", path });
              }}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl bg-surface-high px-4 text-left transition-state hover:bg-surface-highest"
            >
              <Icon name="description" size={18} className="shrink-0 text-on-surface-muted" />
              <span className="t-body min-w-0 flex-1 truncate">{path.replace("Agent/", "")}</span>
              <Icon name="chevron_right" size={20} className="shrink-0 text-on-surface-muted" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
