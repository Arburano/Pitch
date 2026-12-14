import { parseLinkInner } from "@study/notes-module";
import { cn, Icon } from "@study/ui";
import MarkdownIt from "markdown-it";
import type { ReactNode } from "react";

/**
 * Markdown нотатки → React-елементи без HTML-рядків (без `dangerouslySetInnerHTML`): markdown-it
 * розбирає текст у токени (`html: false` — сирий HTML лишається текстом), а цей модуль будує з
 * них елементи. Розширення Obsidian: `[[wiki-посилання]]` (і `![[…]]`), `#теги`, чекбокси `- [ ]`.
 */

type Parser = InstanceType<typeof MarkdownIt>;
type Token = ReturnType<Parser["parse"]>[number];

interface WikiMeta {
  target: string;
  heading: string | null;
  alias: string | null;
  embed: boolean;
  raw: string;
}

/** `[[ціль#заголовок|alias]]` / `![[…]]` → токен `wikilink`. */
function wikiRule(
  state: {
    src: string;
    pos: number;
    posMax: number;
    push(type: string, tag: string, nesting: number): Token;
  },
  silent: boolean,
): boolean {
  const start = state.pos;
  const embed = state.src.charCodeAt(start) === 0x21; /* ! */
  const open = embed ? start + 1 : start;
  if (!state.src.startsWith("[[", open)) return false;
  const close = state.src.indexOf("]]", open + 2);
  if (close < 0 || close > state.posMax) return false;
  const inner = state.src.slice(open + 2, close);
  if (inner.trim() === "" || inner.includes("\n") || inner.includes("[")) return false;
  if (!silent) {
    const parsed = parseLinkInner(inner);
    const token = state.push("wikilink", "", 0);
    token.meta = {
      target: parsed.target,
      heading: parsed.heading,
      alias: parsed.alias,
      embed,
      raw: state.src.slice(start, close + 2),
    } satisfies WikiMeta;
  }
  state.pos = close + 2;
  return true;
}

/** Як у модулі нотаток: `#тег`, `#a/b`; не лише цифри; лише на початку або після пробілу / `(,;`. */
const TAG_AT = /^#([\p{L}\p{N}_/-]+)/u;
function tagRule(
  state: {
    src: string;
    pos: number;
    push(type: string, tag: string, nesting: number): Token;
  },
  silent: boolean,
): boolean {
  const start = state.pos;
  if (state.src.charCodeAt(start) !== 0x23 /* # */) return false;
  const prev = start > 0 ? state.src[start - 1] : " ";
  if (prev !== undefined && !/[\s(,;]/.test(prev)) return false;
  const m = TAG_AT.exec(state.src.slice(start));
  const tag = m?.[1];
  if (!tag || /^[\p{N}]+$/u.test(tag.replace(/[/_-]/g, ""))) return false;
  if (!silent) {
    const token = state.push("hashtag", "", 0);
    token.meta = { tag: tag.toLowerCase() };
    token.content = tag;
  }
  state.pos = start + 1 + tag.length;
  return true;
}

/** `- [ ] текст` / `- [x] текст`: пункт списку отримує `meta.task`, маркер прибирається. */
function taskListRule(state: { tokens: Token[] }) {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    const para = tokens[i - 1];
    const item = tokens[i - 2];
    if (inline?.type !== "inline" || para?.type !== "paragraph_open") continue;
    if (item?.type !== "list_item_open") continue;
    const first = inline.children?.[0];
    const m = first?.type === "text" ? /^\[([ xX])\][ \t]+/.exec(first.content) : null;
    if (!first || !m) continue;
    first.content = first.content.slice(m[0].length);
    item.meta = { ...(item.meta ?? {}), task: m[1] !== " " };
  }
}

function createParser(): Parser {
  const md = new MarkdownIt("default", { html: false, linkify: true, typographer: false });
  md.inline.ruler.before("link", "wikilink", wikiRule as never);
  md.inline.ruler.before("emphasis", "hashtag", tagRule as never);
  md.core.ruler.push("task_list", taskListRule as never);
  return md;
}

let parser: Parser | null = null;
export const parseMarkdown = (src: string): Token[] => {
  parser ??= createParser();
  return parser.parse(src, {});
};

/** Лише безпечні зовнішні схеми; решта посилань — звичайний текст. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  return /^(https?:|mailto:)/i.test(h) ? h : null;
}

/** Стан `[[посилання]]` у нотатці: є ціль, кілька кандидатів або немає. */
export type WikiState = "ok" | "ambiguous" | "broken";

export interface MarkdownHandlers {
  /** Стан посилання за ціллю (як написано, без `.md`). */
  linkState(target: string): WikiState;
  onWiki(target: string, heading: string | null): void;
  onTag(tag: string): void;
  /** Підписи для доступності. */
  labels: {
    ambiguous: string;
    broken: string;
    tag: string;
    external: string;
    done: string;
    todo: string;
  };
}

interface Node {
  token: Token | null;
  children: Node[];
}

/** Плоский потік токенів → дерево за `nesting` (+1 відкриває, −1 закриває). */
function toTree(tokens: Token[]): Node {
  const root: Node = { token: null, children: [] };
  const stack: Node[] = [root];
  for (const token of tokens) {
    const top = stack[stack.length - 1] as Node;
    if (token.nesting === 1) {
      const node: Node = { token, children: [] };
      top.children.push(node);
      stack.push(node);
    } else if (token.nesting === -1) {
      if (stack.length > 1) stack.pop();
    } else top.children.push({ token, children: [] });
  }
  return root;
}

const ALIGN: Record<string, string> = {
  "text-align:left": "text-left",
  "text-align:center": "text-center",
  "text-align:right": "text-right",
};

function renderInline(nodes: Node[], h: MarkdownHandlers, key: string): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}.${i}`;
    const t = n.token as Token;
    const kids = () => renderInline(n.children, h, k);
    switch (t.type) {
      case "text":
        return t.content;
      case "softbreak":
        return "\n";
      case "hardbreak":
        return <br key={k} />;
      case "strong_open":
        return (
          <strong key={k} className="font-semibold text-on-surface">
            {kids()}
          </strong>
        );
      case "em_open":
        return <em key={k}>{kids()}</em>;
      case "s_open":
        return (
          <del key={k} className="text-on-surface-muted">
            {kids()}
          </del>
        );
      case "code_inline":
        return (
          <code key={k} className="md-code-inline">
            {t.content}
          </code>
        );
      case "link_open": {
        const href = safeHref(String(t.attrGet("href") ?? ""));
        if (!href) return <span key={k}>{kids()}</span>;
        return (
          <a
            key={k}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={`${h.labels.external}: ${href}`}
            className="text-accent underline decoration-1 underline-offset-2"
          >
            {kids()}
          </a>
        );
      }
      case "image": {
        // Зовнішні картинки не вантажимо (трекінг); показуємо як посилання з підписом.
        const src = safeHref(String(t.attrGet("src") ?? ""));
        const alt = t.content || src || "";
        return src ? (
          <a
            key={k}
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-accent underline decoration-1 underline-offset-2"
          >
            <Icon name="image" size={16} />
            {alt}
          </a>
        ) : (
          alt
        );
      }
      case "wikilink": {
        const m = t.meta as unknown as WikiMeta;
        if (m.target === "") {
          return (
            <span key={k} className="text-on-surface-variant">
              {m.alias ?? m.heading ?? m.raw}
            </span>
          );
        }
        const state = h.linkState(m.target);
        const text = m.alias ?? (m.heading ? `${m.target} › ${m.heading}` : m.target);
        return (
          <button
            key={k}
            type="button"
            data-wikilink={m.target}
            data-state={state}
            title={
              state === "broken"
                ? h.labels.broken
                : state === "ambiguous"
                  ? h.labels.ambiguous
                  : undefined
            }
            onClick={() => h.onWiki(m.target, m.heading)}
            className={cn(
              "wikilink inline cursor-pointer text-left underline decoration-1 underline-offset-2 transition-state",
              state === "broken"
                ? "text-on-surface-muted decoration-dashed"
                : "text-accent hover:brightness-125",
              state === "ambiguous" && "decoration-dotted",
            )}
          >
            [[{text}]]
            {state === "ambiguous" && (
              <sup aria-hidden="true" className="pl-0.5 text-on-surface-muted">
                ?
              </sup>
            )}
          </button>
        );
      }
      case "hashtag":
        return (
          <button
            key={k}
            type="button"
            aria-label={`${h.labels.tag} #${t.content}`}
            onClick={() => h.onTag((t.meta as { tag: string }).tag)}
            className="inline cursor-pointer text-accent hover:underline"
          >
            #{t.content}
          </button>
        );
      default:
        return n.children.length ? <span key={k}>{kids()}</span> : t.content;
    }
  });
}

function renderBlocks(nodes: Node[], h: MarkdownHandlers, key: string, tight = false): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}.${i}`;
    const t = n.token as Token;
    const kids = (inTight = false) => renderBlocks(n.children, h, k, inTight);
    switch (t.type) {
      case "inline":
        return renderInline(toTree(t.children ?? []).children, h, k);
      case "paragraph_open":
        return tight || t.hidden ? (
          <span key={k}>{kids()}</span>
        ) : (
          <p key={k} className="md-p">
            {kids()}
          </p>
        );
      case "heading_open": {
        const level = Number(t.tag.slice(1)) || 2;
        // Назва нотатки — h1 екрана, тож `#` тіла — h2 і далі вниз.
        const Tag = (["h2", "h3", "h4", "h5", "h6", "h6"] as const)[level - 1] ?? "h6";
        return (
          <Tag key={k} className={cn("md-h", `md-h${Math.min(level, 4)}`)}>
            {kids()}
          </Tag>
        );
      }
      case "bullet_list_open":
        return (
          <ul key={k} className="md-ul">
            {kids()}
          </ul>
        );
      case "ordered_list_open": {
        const start = Number(t.attrGet("start") ?? 1);
        return (
          <ol key={k} start={start} className="md-ol">
            {kids()}
          </ol>
        );
      }
      case "list_item_open": {
        const task = (t.meta as { task?: boolean } | null)?.task;
        if (task === undefined) return <li key={k}>{kids()}</li>;
        return (
          <li key={k} className="md-task">
            <span
              role="img"
              aria-label={task ? h.labels.done : h.labels.todo}
              className={cn(
                "md-box",
                task ? "border-accent bg-accent text-on-accent" : "border-outline",
              )}
            >
              {task && <Icon name="check" size={16} />}
            </span>
            <span className={cn("min-w-0 flex-1", task && "text-on-surface-muted line-through")}>
              {kids(true)}
            </span>
          </li>
        );
      }
      case "blockquote_open":
        return (
          <blockquote key={k} className="md-quote">
            {kids()}
          </blockquote>
        );
      case "fence":
      case "code_block": {
        const lang = t.info.trim().split(/\s+/)[0] ?? "";
        return (
          <pre key={k} className="md-pre" data-lang={lang || undefined}>
            <code>{t.content.replace(/\n$/, "")}</code>
          </pre>
        );
      }
      case "hr":
        return <hr key={k} className="md-hr" />;
      case "table_open":
        return (
          <div key={k} className="md-table">
            <table>{kids()}</table>
          </div>
        );
      case "thead_open":
        return <thead key={k}>{kids()}</thead>;
      case "tbody_open":
        return <tbody key={k}>{kids()}</tbody>;
      case "tr_open":
        return <tr key={k}>{kids()}</tr>;
      case "th_open":
      case "td_open": {
        const Tag = t.type === "th_open" ? "th" : "td";
        return (
          <Tag key={k} className={ALIGN[String(t.attrGet("style") ?? "")]}>
            {kids()}
          </Tag>
        );
      }
      default:
        // html_block не з'являється (`html: false`); невідомі токени — лише вміст.
        return n.children.length ? <div key={k}>{kids()}</div> : null;
    }
  });
}

/** Тіло нотатки як React-елементи. */
export function renderMarkdown(src: string, h: MarkdownHandlers): ReactNode {
  return renderBlocks(toTree(parseMarkdown(src)).children, h, "m");
}

export function Markdown({ source, handlers }: { source: string; handlers: MarkdownHandlers }) {
  return <div className="md">{renderMarkdown(source, handlers)}</div>;
}
