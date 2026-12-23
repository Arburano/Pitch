import type { TextRange } from "@study/core";

/** Блок тексту в читалці позначено `data-b`; його текстові вузли разом дають точно `block.x`. */
const blockOf = (node: Node): HTMLElement | null =>
  (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-b]") ?? null;
const indexOf = (el: HTMLElement) => Number(el.dataset.b);

function offsetIn(el: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** Виділення браузера → місце в книзі; null — нічого не виділено або виділено не в тексті. */
export function selectedRange(article: HTMLElement): TextRange | null {
  const selection = getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(article)) return null;
  const inside = [...article.querySelectorAll<HTMLElement>("[data-b]")].filter((el) =>
    range.intersectsNode(el),
  );
  const first = inside[0];
  const last = inside.at(-1);
  if (!first || !last) return null;
  return {
    startBlock: indexOf(first),
    startOffset: first.contains(range.startContainer)
      ? offsetIn(first, range.startContainer, range.startOffset)
      : 0,
    endBlock: indexOf(last),
    endOffset: last.contains(range.endContainer)
      ? offsetIn(last, range.endContainer, range.endOffset)
      : (last.textContent?.length ?? 0),
  };
}

/** Де в тексті торкнулися екрана. */
export function pointAt(x: number, y: number): { block: number; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (
      x: number,
      y: number,
    ) => { offsetNode: Node; offset: number; getClientRect(): DOMRect | null } | null;
  };
  // Старіші WebView знають лише caretRangeFromPoint.
  const position = doc.caretPositionFromPoint?.(x, y);
  const range = position ? null : doc.caretRangeFromPoint?.(x, y);
  const node = position?.offsetNode ?? range?.startContainer;
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const el = blockOf(node);
  if (!el) return null;
  // Порожнє місце праворуч від рядка теж дає найближчу літеру — перевіряємо, що палець на ній.
  const at = position?.offset ?? range?.startOffset ?? 0;
  const near = document.createRange();
  near.setStart(node, Math.max(0, at - 1));
  near.setEnd(node, Math.min(node.textContent?.length ?? 0, at + 1));
  const hit = [...near.getClientRects()].some(
    (r) => x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 4 && y <= r.bottom + 4,
  );
  return hit ? { block: indexOf(el), offset: offsetIn(el, node, at) } : null;
}
