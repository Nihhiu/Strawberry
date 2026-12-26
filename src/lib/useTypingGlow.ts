import { useEffect } from "react";
import { usePerformanceSettings } from "./performanceSettings";

/** How long the focus outline keeps glowing after the last input event. */
const TYPING_GLOW_MS = 650;

/**
 * Lights up the gradient outline of any `.focus-gradient` host while the user
 * is typing inside it: input/textarea/contenteditable events set
 * `data-typing="true"` on the closest host, then clear it shortly after the
 * last keystroke. CSS turns that attribute into an outer Aurora glow, so this
 * works for Input, the composer and any future `.focus-gradient` consumer.
 */
export function useTypingGlow() {
  const disabled = usePerformanceSettings((s) => s.disableTypingGlow);

  useEffect(() => {
    if (disabled) {
      document
        .querySelectorAll<HTMLElement>(".focus-gradient[data-typing]")
        .forEach((host) => delete host.dataset.typing);
      return;
    }

    const timers = new Map<HTMLElement, number>();

    const clearHost = (host: HTMLElement) => {
      delete host.dataset.typing;
      const timer = timers.get(host);
      if (timer !== undefined) window.clearTimeout(timer);
      timers.delete(host);
    };

    const findHost = (target: EventTarget | null) => {
      if (
        !(target instanceof HTMLElement) ||
        !target.matches('input, textarea, [contenteditable="true"]')
      ) {
        return null;
      }
      return target.closest<HTMLElement>(".focus-gradient");
    };

    const handleInput = (event: Event) => {
      const host = findHost(event.target);
      if (!host) return;
      const previous = timers.get(host);
      if (previous !== undefined) window.clearTimeout(previous);
      host.dataset.typing = "true";
      timers.set(
        host,
        window.setTimeout(() => clearHost(host), TYPING_GLOW_MS),
      );
    };

    const handleFocusOut = (event: FocusEvent) => {
      const host = findHost(event.target);
      if (host) clearHost(host);
    };

    document.addEventListener("input", handleInput, true);
    document.addEventListener("focusout", handleFocusOut, true);
    return () => {
      document.removeEventListener("input", handleInput, true);
      document.removeEventListener("focusout", handleFocusOut, true);
      timers.forEach((timer, host) => {
        window.clearTimeout(timer);
        delete host.dataset.typing;
      });
      timers.clear();
    };
  }, [disabled]);
}
