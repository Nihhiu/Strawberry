import { useEffect } from "react";

/**
 * Browsers don't expose a `caret-width` property, so the native insertion
 * caret is always ~1px wide. This hook hides the native caret only while an
 * editable field is focused and draws a thicker, blinking bar at the exact
 * selection position, measured with an off-screen typography mirror.
 *
 * Works for every text input and textarea (including the composer) and follows
 * `--brand` so the bar keeps the active platform colour.
 */
const BAR_WIDTH = 3;
const RESTART_MS = 40;

type Editable = HTMLInputElement | HTMLTextAreaElement;

const NON_TEXT_INPUTS = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

const MIRROR_PROPERTIES = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontVariant",
  "fontStretch",
  "letterSpacing",
  "wordSpacing",
  "textTransform",
  "textIndent",
  "tabSize",
  "lineHeight",
  "direction",
  "unicodeBidi",
  "wordBreak",
] as const;

function isEditable(target: EventTarget | null): target is Editable {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

export function useThickCaret() {
  useEffect(() => {
    const bar = document.createElement("div");
    bar.className = "thick-caret-bar";
    bar.setAttribute("aria-hidden", "true");

    const mirror = document.createElement("span");
    mirror.className = "thick-caret-mirror";
    mirror.setAttribute("aria-hidden", "true");

    const marker = document.createElement("span");
    mirror.appendChild(marker);

    document.body.append(bar, mirror);
    document.documentElement.classList.add("thick-caret-active");

    let active: Editable | null = null;
    let frame = 0;
    let restartTimer = 0;

    const hide = () => {
      bar.dataset.visible = "false";
    };

    const paint = () => {
      frame = 0;
      const el = active;
      if (!el || !el.isConnected || document.activeElement !== el) {
        hide();
        return;
      }

      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        hide();
        return;
      }

      const isTextarea = el instanceof HTMLTextAreaElement;
      const padL = parseFloat(cs.paddingLeft) || 0;
      const padR = parseFloat(cs.paddingRight) || 0;
      const padT = parseFloat(cs.paddingTop) || 0;
      const padB = parseFloat(cs.paddingBottom) || 0;
      const borderL = parseFloat(cs.borderLeftWidth) || 0;
      const borderT = parseFloat(cs.borderTopWidth) || 0;
      const borderR = parseFloat(cs.borderRightWidth) || 0;
      const fontSize = parseFloat(cs.fontSize) || 14;
      const lineHeight = parseFloat(cs.lineHeight) || fontSize * 1.4;

      for (const prop of MIRROR_PROPERTIES) {
        mirror.style[prop] = cs[prop];
      }
      mirror.style.whiteSpace = isTextarea ? "pre-wrap" : "pre";
      mirror.style.overflowWrap = isTextarea ? "break-word" : "normal";
      mirror.style.width = isTextarea
        ? `${Math.max(1, el.clientWidth - padL - padR)}px`
        : "auto";

      const selectionStart = el.selectionStart ?? el.value.length;
      mirror.textContent = el.value.slice(0, selectionStart) || "\u200b";
      mirror.appendChild(marker);

      const mirrorRect = mirror.getBoundingClientRect();
      const markerRect = marker.getBoundingClientRect();
      const offsetX = markerRect.left - mirrorRect.left;
      const offsetY = markerRect.top - mirrorRect.top;

      let x = rect.left + borderL + padL + offsetX - el.scrollLeft;
      let y: number;
      let height: number;

      if (isTextarea) {
        y = rect.top + borderT + padT + offsetY - el.scrollTop;
        height = Math.min(lineHeight, rect.height - borderT - padT - padB);
      } else {
        height = Math.min(lineHeight, rect.height - padT - padB);
        y = rect.top + (rect.height - height) / 2;
      }

      const minX = rect.left + borderL;
      const maxX = rect.right - borderR - padR - BAR_WIDTH;
      x = Math.max(minX, Math.min(x, maxX));

      bar.style.width = `${BAR_WIDTH}px`;
      bar.style.height = `${Math.max(12, height)}px`;
      bar.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      bar.dataset.visible = "true";
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(paint);
    };

    // Event-driven tracking: no permanent rAF polling. Layout/overlay moves
    // are caught by ResizeObserver on the field and its ancestors plus
    // transition/animation events; text and caret moves by input/selection.
    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            if (active) schedule();
          })
        : null;

    const observeActive = (el: Editable | null) => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      if (!el) return;
      let node: Element | null = el;
      for (let depth = 0; node && depth < 4; depth += 1) {
        resizeObserver.observe(node);
        node = node.parentElement;
      }
    };

    const restartBlink = () => {
      bar.style.animation = "none";
      void bar.offsetWidth;
      bar.style.animation = "";
      if (restartTimer) window.clearTimeout(restartTimer);
      restartTimer = window.setTimeout(schedule, RESTART_MS);
      schedule();
    };

    const onFocusIn = (event: FocusEvent) => {
      if (!isEditable(event.target)) return;
      active = event.target;
      observeActive(active);
      schedule();
    };

    const onFocusOut = () => {
      active = null;
      observeActive(null);
      hide();
    };

    const onEditableEvent = (event: Event) => {
      if (!active) return;
      if (event.type === "input") restartBlink();
      else schedule();
    };

    const onGlobalEvent = () => schedule();

    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("input", onEditableEvent, true);
    document.addEventListener("keydown", onEditableEvent, true);
    document.addEventListener("keyup", onEditableEvent, true);
    document.addEventListener("click", onEditableEvent, true);
    document.addEventListener("select", onEditableEvent, true);
    document.addEventListener("compositionstart", onEditableEvent, true);
    document.addEventListener("compositionupdate", onEditableEvent, true);
    document.addEventListener("compositionend", onEditableEvent, true);
    document.addEventListener("selectionchange", onGlobalEvent);
    document.addEventListener("scroll", onGlobalEvent, true);
    document.addEventListener("transitionrun", onGlobalEvent, true);
    document.addEventListener("transitionend", onGlobalEvent, true);
    document.addEventListener("animationstart", onGlobalEvent, true);
    document.addEventListener("animationend", onGlobalEvent, true);
    document.addEventListener("visibilitychange", onGlobalEvent);
    window.addEventListener("resize", onGlobalEvent);
    window.visualViewport?.addEventListener("resize", onGlobalEvent);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      observeActive(null);
      if (restartTimer) window.clearTimeout(restartTimer);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("input", onEditableEvent, true);
      document.removeEventListener("keydown", onEditableEvent, true);
      document.removeEventListener("keyup", onEditableEvent, true);
      document.removeEventListener("click", onEditableEvent, true);
      document.removeEventListener("select", onEditableEvent, true);
      document.removeEventListener("compositionstart", onEditableEvent, true);
      document.removeEventListener("compositionupdate", onEditableEvent, true);
      document.removeEventListener("compositionend", onEditableEvent, true);
      document.removeEventListener("selectionchange", onGlobalEvent);
      document.removeEventListener("scroll", onGlobalEvent, true);
      document.removeEventListener("transitionrun", onGlobalEvent, true);
      document.removeEventListener("transitionend", onGlobalEvent, true);
      document.removeEventListener("animationstart", onGlobalEvent, true);
      document.removeEventListener("animationend", onGlobalEvent, true);
      document.removeEventListener("visibilitychange", onGlobalEvent);
      window.removeEventListener("resize", onGlobalEvent);
      window.visualViewport?.removeEventListener("resize", onGlobalEvent);
      document.documentElement.classList.remove("thick-caret-active");
      bar.remove();
      mirror.remove();
    };
  }, []);
}
