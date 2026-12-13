import type { Project } from "@study/vault";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "../../i18n";
import { CaptureForm } from "./CaptureForm";

const render = (
  initial?: Parameters<typeof CaptureForm>[0]["initial"],
  pick = false,
  projects: Project[] = [],
) =>
  renderToStaticMarkup(
    <I18nProvider>
      <CaptureForm
        {...(initial ? { initial } : {})}
        projects={projects}
        create={async () => {
          throw new Error("unused");
        }}
        pickFiles={pick ? async () => ({ files: [], skipped: 0 }) : null}
        onSaved={() => {}}
      />
    </I18nProvider>,
  );

describe("CaptureForm markup", () => {
  it("disables Save when empty and hides link-only and project-only controls", () => {
    const html = render();
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
    expect(html).not.toContain('role="switch"');
    expect(html).not.toContain("aria-pressed");
  });

  it("shows the switch only with a link", () => {
    expect(render({ text: "see https://youtu.be/abc", files: [] })).toContain('role="switch"');
    expect(render({ text: "just a note", files: [] })).not.toContain('role="switch"');
  });

  it("renders a file row with a Remove button and enables Save", () => {
    const html = render({ text: "", files: [{ path: "/c/a.jpg", name: "a.jpg", size: 2048 }] });
    expect(html).toContain("a.jpg");
    expect(html).toContain("Прибрати a.jpg");
    expect(html).not.toMatch(/type="submit"[^>]*disabled=""/);
  });

  it("shows topic chips only when the archive has projects", () => {
    const withProjects = render(undefined, false, [{ id: "a", name: "Alpha" } as Project]);
    expect(withProjects).toContain("Alpha");
    expect(withProjects).toContain("Тема автоматично");
  });

  it("shows Attach files only where the host can pick", () => {
    expect(render(undefined, true)).toContain("Додати файли");
    expect(render(undefined, false)).not.toContain("Додати файли");
  });
});
