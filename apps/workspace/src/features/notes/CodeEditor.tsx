import {
  autocompletion,
  type Completion,
  type CompletionContext,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  startCompletion,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  MatchDecorator,
  placeholder,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { cn, Icon } from "@study/ui";
import { useEffect, useRef, useState } from "react";

/**
 * Markdown-редактор нотатки на CodeMirror 6 (окремий чанк — вантажиться лише в режимі
 * «Редагувати»). Тема й підсвітка — класи з CSS-змінними токенів (`index.css`, `.cm-md-*`).
 * Панель інструментів: зверху (ПК) або над клавіатурою (дотик).
 */
export interface CodeEditorLabels {
  editor: string;
  toolbar: string;
  heading: string;
  bold: string;
  italic: string;
  list: string;
  checkbox: string;
  wikilink: string;
  code: string;
  link: string;
  placeholder: string;
}

export interface CodeEditorProps {
  initial: string;
  onChange(text: string): void;
  /** Ctrl/Cmd+S — зберегти зараз. */
  onSaveNow(): void;
  /** Назви нотаток для підказки `[[`. */
  notes: ReadonlyArray<{ title: string; folder: string }>;
  labels: CodeEditorLabels;
  toolbar: "top" | "bottom";
  /** Нижня панель без клавіатури: відступ знизу (CSS), напр. висота нижньої навігації. */
  bottomOffset?: string;
  /** Лівий край нижньої панелі (CSS) — праворуч від рейки навігації. */
  leftOffset?: string;
  autoFocus?: boolean;
}

const highlight = HighlightStyle.define([
  { tag: tags.heading, class: "cm-md-heading" },
  { tag: tags.strong, class: "cm-md-strong" },
  { tag: tags.emphasis, class: "cm-md-em" },
  { tag: tags.strikethrough, class: "cm-md-strike" },
  { tag: [tags.monospace], class: "cm-md-code" },
  { tag: [tags.link, tags.url], class: "cm-md-link" },
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], class: "cm-md-mark" },
  { tag: tags.quote, class: "cm-md-quote" },
]);

/** `[[…]]` — акцентом поверх markdown-підсвітки (сам markdown їх не знає). */
const wikiTheme = EditorView.theme({
  "&": { color: "var(--c-on-surface)", backgroundColor: "transparent" },
  ".cm-content": {
    fontFamily: "var(--ff-mono)",
    caretColor: "var(--c-accent)",
    padding: "var(--s-2) 0",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--c-accent)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: "var(--c-accent-container)" },
  ".cm-line": { padding: "0" },
  ".cm-placeholder": { color: "var(--c-on-surface-muted)" },
  ".cm-tooltip": {
    border: "var(--ws-line) solid var(--c-outline-variant)",
    backgroundColor: "var(--c-surface-high)",
    borderRadius: "var(--r-md)",
    overflow: "hidden",
  },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--ff-ui)", maxHeight: "16em" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "var(--s-2) var(--s-3)", minHeight: "44px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--c-accent-container)",
    color: "var(--c-on-surface)",
  },
  ".cm-completionDetail": { color: "var(--c-on-surface-muted)", marginLeft: "var(--s-2)" },
});

const WIKI_RE = /\[\[([^\]\n]*)\]\]/g;

/** Підсвітка `[[…]]` у тексті через MatchDecorator. */
const wikiMatcher = new MatchDecorator({
  regexp: WIKI_RE,
  decoration: Decoration.mark({ class: "cm-md-wikilink" }),
});
const wikiHighlight = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = wikiMatcher.createDeco(view);
    }
    update(u: ViewUpdate) {
      this.decorations = wikiMatcher.updateDeco(u, this.decorations);
    }
  },
  { decorations: (v) => v.decorations },
);

/** Підказка нотаток після `[[`: вставляє назву й закриває `]]`. */
function wikiCompletion(notes: () => ReadonlyArray<{ title: string; folder: string }>) {
  return (ctx: CompletionContext) => {
    const before = ctx.matchBefore(/\[\[[^\]\n|#]*/);
    if (!before) return null;
    const from = before.from + 2;
    const after = ctx.state.sliceDoc(ctx.pos, ctx.pos + 2);
    const options: Completion[] = notes().map((n) => ({
      label: n.title,
      detail: n.folder,
      type: "text",
      apply: after === "]]" ? n.title : `${n.title}]]`,
    }));
    return { from, options, validFor: /^[^\]\n|#]*$/ };
  };
}

// ---------- дії панелі ----------

function wrap(view: EditorView, mark: string, placeholderText = "") {
  view.dispatch(
    view.state.changeByRange((range) => {
      const text = view.state.sliceDoc(range.from, range.to) || placeholderText;
      const insert = `${mark}${text}${mark}`;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.range(
          range.from + mark.length,
          range.from + mark.length + text.length,
        ),
      };
    }),
  );
}

/** Префікс рядків виділення (`- `, `- [ ] `); якщо вже є в усіх — прибрати. */
function linePrefix(view: EditorView, prefix: string, match: RegExp) {
  const { state } = view;
  const lines = new Set<number>();
  for (const r of state.selection.ranges) {
    for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++)
      lines.add(l);
  }
  const all = [...lines].map((n) => state.doc.line(n));
  const remove = all.every((l) => match.test(l.text));
  view.dispatch({
    changes: all.map((l) => {
      const m = match.exec(l.text);
      return remove && m
        ? { from: l.from, to: l.from + m[0].length, insert: "" }
        : { from: l.from, insert: prefix };
    }),
  });
}

function heading(view: EditorView) {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const m = /^(#{1,6})\s+/.exec(line.text);
  // Без заголовка → ##; ## → ###; ###### → прибрати.
  const level = m?.[1]?.length ?? 1;
  const next = m ? (level >= 6 ? "" : `${"#".repeat(level + 1)} `) : "## ";
  view.dispatch({
    changes: { from: line.from, to: line.from + (m?.[0].length ?? 0), insert: next },
  });
}

function wikilink(view: EditorView) {
  const r = view.state.selection.main;
  const text = view.state.sliceDoc(r.from, r.to);
  view.dispatch({
    changes: { from: r.from, to: r.to, insert: `[[${text}]]` },
    selection: { anchor: r.from + 2 + text.length },
  });
  if (!text) startCompletion(view);
}

function code(view: EditorView) {
  const r = view.state.selection.main;
  const text = view.state.sliceDoc(r.from, r.to);
  if (text.includes("\n")) {
    view.dispatch({
      changes: { from: r.from, to: r.to, insert: `\`\`\`\n${text}\n\`\`\`` },
      selection: { anchor: r.from + 4, head: r.from + 4 + text.length },
    });
  } else wrap(view, "`");
}

function link(view: EditorView) {
  const r = view.state.selection.main;
  const text = view.state.sliceDoc(r.from, r.to);
  const url = "https://";
  const insert = `[${text}](${url})`;
  const urlFrom = r.from + text.length + 3;
  view.dispatch({
    changes: { from: r.from, to: r.to, insert },
    selection: { anchor: urlFrom, head: urlFrom + url.length },
  });
}

/** Висота екранної клавіатури (visualViewport), щоб панель стояла над нею. */
function useKeyboardInset(enabled: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = globalThis.visualViewport;
    if (!enabled || !vv) return;
    const on = () => setInset(Math.max(0, innerHeight - vv.height - vv.offsetTop));
    on();
    vv.addEventListener("resize", on);
    vv.addEventListener("scroll", on);
    return () => {
      vv.removeEventListener("resize", on);
      vv.removeEventListener("scroll", on);
    };
  }, [enabled]);
  return inset;
}

export default function CodeEditor({
  initial,
  onChange,
  onSaveNow,
  notes,
  labels,
  toolbar,
  bottomOffset = "0px",
  leftOffset = "0px",
  autoFocus,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ onChange, onSaveNow, notes });
  latest.current = { onChange, onSaveNow, notes };
  const inset = useKeyboardInset(toolbar === "bottom");

  // biome-ignore lint/correctness/useExhaustiveDependencies: редактор створюється один раз; початковий текст і підписи беруться під час створення
  useEffect(() => {
    if (!host.current) return;
    const extensions: Extension[] = [
      history(),
      closeBrackets(),
      markdown({ base: markdownLanguage }),
      syntaxHighlighting(highlight),
      wikiHighlight,
      wikiTheme,
      EditorView.lineWrapping,
      placeholder(labels.placeholder),
      EditorView.contentAttributes.of({
        "aria-label": labels.editor,
        "aria-multiline": "true",
        spellcheck: "true",
        autocapitalize: "sentences",
      }),
      autocompletion({
        override: [wikiCompletion(() => latest.current.notes)],
        icons: false,
      }),
      keymap.of([
        {
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            latest.current.onSaveNow();
            return true;
          },
        },
        {
          key: "Mod-b",
          run: (v) => {
            wrap(v, "**");
            return true;
          },
        },
        {
          key: "Mod-i",
          run: (v) => {
            wrap(v, "*");
            return true;
          },
        },
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) latest.current.onChange(u.state.doc.toString());
      }),
    ];
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({ doc: initial, extensions }),
    });
    view.current = v;
    if (autoFocus) v.focus();
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);

  const tools: Array<{ icon: string; label: string; run(v: EditorView): void; text?: string }> = [
    { icon: "title", label: labels.heading, run: heading, text: "H" },
    { icon: "format_bold", label: labels.bold, run: (v) => wrap(v, "**") },
    { icon: "format_italic", label: labels.italic, run: (v) => wrap(v, "*") },
    {
      icon: "format_list_bulleted",
      label: labels.list,
      run: (v) => linePrefix(v, "- ", /^\s*[-*+]\s+(?!\[[ xX]\])/),
    },
    {
      icon: "check_box",
      label: labels.checkbox,
      run: (v) => linePrefix(v, "- [ ] ", /^\s*[-*+]\s+\[[ xX]\]\s+/),
    },
    { icon: "", label: labels.wikilink, run: wikilink, text: "[[ ]]" },
    { icon: "code", label: labels.code, run: code },
    { icon: "link", label: labels.link, run: link },
  ];
  const bar = (
    <div
      role="toolbar"
      aria-label={labels.toolbar}
      className={cn(
        "flex items-center gap-1 overflow-x-auto bg-surface-low [scrollbar-width:none]",
        toolbar === "bottom"
          ? "fixed inset-x-0 z-30 border-t border-outline-variant px-2 py-1 pr-safe pl-safe"
          : "sticky top-0 z-10 -mx-1 rounded-xl px-1 py-1",
      )}
      style={
        toolbar === "bottom"
          ? {
              left: leftOffset,
              bottom: inset > 0 ? `${inset}px` : `calc(${bottomOffset} + var(--safe-bottom))`,
            }
          : undefined
      }
    >
      {tools.map((tool) => (
        <button
          key={tool.label}
          type="button"
          aria-label={tool.label}
          title={tool.label}
          // Не забирати фокус у редактора (клавіатура лишається відкритою).
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const v = view.current;
            if (!v) return;
            tool.run(v);
            v.focus();
          }}
          className={cn(
            "flex h-10 min-w-10 shrink-0 items-center justify-center rounded-lg px-2 text-on-surface-variant transition-state hover:bg-surface-high hover:text-on-surface touch:h-11 touch:min-w-11",
            tool.text === "[[ ]]" && "font-mono",
          )}
        >
          {tool.text ? (
            <span className={cn("t-label", tool.text === "H" && "font-bold")}>{tool.text}</span>
          ) : (
            <Icon name={tool.icon} size={20} />
          )}
        </button>
      ))}
    </div>
  );

  return (
    <div className={cn("flex flex-col", toolbar === "bottom" && "pb-editor-toolbar")}>
      {toolbar === "top" && bar}
      <div ref={host} className="cm-host min-h-64" />
      {toolbar === "bottom" && bar}
    </div>
  );
}
