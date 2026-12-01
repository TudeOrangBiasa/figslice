import type { Page } from "playwright";

export type DomNode = {
  tag: string;
  text: string;
  box: { x: number; y: number; width: number; height: number };
  css: Record<string, string>;
  figmaId?: string;
};

/** Computed-style properties compared against the pruned spec (FR-13). */
export const DOM_CSS_PROPS: readonly string[] = [
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "color",
  "background-color",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "gap",
  "border-radius",
  "border-width",
  "border-color",
  "box-shadow"
];

/**
 * Collect visible descendant elements with boxes and computed style.
 * Runs in the page, in the same session as the screenshot.
 */
export async function extractDom(page: Page): Promise<DomNode[]> {
  return page.evaluate((props: readonly string[]) => {
    const out: Array<{
      tag: string;
      text: string;
      box: { x: number; y: number; width: number; height: number };
      css: Record<string, string>;
      figmaId?: string;
    }> = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let current = walker.nextNode();
    while (current !== null) {
      const el = current as Element;
      const tag = el.tagName.toLowerCase();
      if (tag !== "script" && tag !== "style") {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const cs = getComputedStyle(el);
          const css: Record<string, string> = {};
          for (const p of props) css[p] = cs.getPropertyValue(p);
          const node: (typeof out)[number] = {
            tag,
            text: (el.textContent ?? "").trim().slice(0, 300),
            box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            css
          };
          const figmaId = el.getAttribute("data-figma-id");
          if (figmaId !== null) node.figmaId = figmaId;
          out.push(node);
        }
      }
      current = walker.nextNode();
    }
    return out;
  }, DOM_CSS_PROPS);
}
