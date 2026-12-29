export interface SelectionRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

const MIRROR_STYLE_PROPERTIES = [
  "boxSizing",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "borderTopStyle",
  "borderRightStyle",
  "borderBottomStyle",
  "borderLeftStyle",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontVariant",
  "fontStretch",
  "lineHeight",
  "letterSpacing",
  "wordSpacing",
  "textTransform",
  "textIndent",
  "textAlign",
  "wordBreak",
  "overflowWrap",
  "tabSize",
] as const;

/**
 * Mede o retângulo (viewport) onde um intervalo de texto selecionado aparece
 * dentro de uma `<textarea>`, recorrendo a um espelho oculto com os mesmos
 * estilos e largura. Usado para ancorar popovers de formatação por cima da
 * seleção (arrasto, teclado ou clique direito), e não no canto da caixa.
 */
export function measureTextareaSelection(
  textarea: HTMLTextAreaElement,
  start: number,
  end: number,
): SelectionRect | null {
  if (end <= start || typeof document === "undefined") return null;
  const width = textarea.offsetWidth;
  if (width <= 0) return null;
  const value = textarea.value;
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  if (to <= from) return null;

  const style = window.getComputedStyle(textarea);
  const mirror = document.createElement("div");
  mirror.setAttribute("aria-hidden", "true");
  Object.assign(mirror.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: `${width}px`,
    height: "auto",
    visibility: "hidden",
    pointerEvents: "none",
    boxSizing: "border-box",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  for (const prop of MIRROR_STYLE_PROPERTIES) {
    mirror.style[prop] = style[prop];
  }
  mirror.textContent = value.slice(0, from);
  const marker = document.createElement("span");
  marker.textContent = value.slice(from, to) || "\u200b";
  mirror.appendChild(marker);
  // Zero-width ajuda o browser a preservar quebras de linha no fim.
  const tail = document.createTextNode(`${value.slice(to)}\u200b`);
  mirror.appendChild(tail);
  document.body.appendChild(mirror);

  const mirrorRect = mirror.getBoundingClientRect();
  const markerRect = marker.getBoundingClientRect();
  mirror.remove();

  const base = textarea.getBoundingClientRect();
  const left = base.left + (markerRect.left - mirrorRect.left) - textarea.scrollLeft;
  const top = base.top + (markerRect.top - mirrorRect.top) - textarea.scrollTop;
  const w = markerRect.width;
  const h = markerRect.height;
  return { left, top, width: w, height: h, right: left + w, bottom: top + h };
}
