import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type MarkdownHandlers, renderMarkdown, safeHref, type WikiState } from "./Markdown";

const handlers = (states: Record<string, WikiState> = {}): MarkdownHandlers => ({
  linkState: (t) => states[t] ?? "ok",
  onWiki: () => {},
  onTag: () => {},
  labels: {
    ambiguous: "ambiguous",
    broken: "broken",
    tag: "tag",
    external: "external",
    done: "done",
    todo: "todo",
  },
});

const html = (src: string, states?: Record<string, WikiState>) =>
  renderToStaticMarkup(<div>{renderMarkdown(src, handlers(states))}</div>);

describe("renderMarkdown", () => {
  it("never passes raw HTML through", () => {
    const out = html('<img src=x onerror="alert(1)"><script>alert(2)</script>\n\n<b>hi</b>');
    expect(out).not.toMatch(/<img|<script|<b>/);
    expect(out).toContain("&lt;script&gt;");
  });

  it("drops unsafe link schemes and opens external links safely", () => {
    const out = html("[a](javascript:alert(1)) [b](https://example.com) <https://x.org>");
    expect(out).not.toContain(`href="javascript`);
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).toContain('target="_blank"');
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(safeHref("mailto:a@b.c")).toBe("mailto:a@b.c");
  });

  it("does not load images", () => {
    expect(html("![pic](https://t.example/p.png)")).not.toContain("<img");
  });

  it("renders wiki links with ok / ambiguous / broken states, alias and heading", () => {
    const out = html("See [[A]], [[B|bee]], [[C#Part]] and ![[D]].", {
      B: "ambiguous",
      C: "broken",
    });
    expect(out).toContain('data-wikilink="A" data-state="ok"');
    expect(out).toContain('data-wikilink="B" data-state="ambiguous"');
    expect(out).toContain("[[bee]]");
    expect(out).toContain('data-wikilink="C" data-state="broken"');
    expect(out).toContain("[[C › Part]]");
    expect(out).toContain('data-wikilink="D"');
  });

  it("keeps [[links]] and #tags inside code as text", () => {
    const out = html("`[[A]] #x`\n\n```\n[[B]] #y\n```");
    expect(out).not.toContain("data-wikilink");
    expect(out).not.toContain('aria-label="tag');
    expect(out).toContain("[[B]] #y");
  });

  it("renders #tags as buttons, but not headings, numbers or mid-word hashes", () => {
    const out = html("# Title\n\nText #minecraft-rust and #2026 and a#b (#огляд)");
    expect(out).toContain('aria-label="tag #minecraft-rust"');
    expect(out).toContain('aria-label="tag #огляд"');
    expect(out).not.toContain("#2026</button>");
    expect(out).not.toContain('aria-label="tag #b"');
    expect(out).toMatch(/<h2[^>]*>Title<\/h2>/);
  });

  it("renders task lists, tables with escaped pipes and code blocks", () => {
    const out = html(
      "- [x] done\n- [ ] todo\n\n| a | b |\n| --- | :-: |\n| [[X\\|y]] | `c` |\n\n```rust\nfn x() {}\n```",
    );
    expect(out).toContain('aria-label="done"');
    expect(out).toContain('aria-label="todo"');
    expect(out).not.toContain("[ ]");
    expect(out).toContain("<table>");
    expect(out).toContain('data-wikilink="X"');
    expect(out).toContain("[[y]]");
    expect(out).toContain('class="text-center"');
    expect(out).toContain('data-lang="rust"');
    expect(out).toContain("fn x() {}");
  });
});
