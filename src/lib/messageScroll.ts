/**
 * Centra uma mensagem rolando APENAS o scroller da conversa.
 *
 * Nunca usar `element.scrollIntoView`: esse método percorre todos os
 * antepassados que sejam scroll containers — incluindo `overflow-hidden`
 * programaticamente roláveis, como o `<main>` da pane — e arrasta o header e
 * o layout inteiro para fora do sítio. Aqui calculamos o offset relativo ao
 * scroller e fazemos clamp entre 0 e o máximo de scroll.
 */
export function scrollMessageToCenter(
  scroller: HTMLElement | null | undefined,
  messageId: string,
  behavior: ScrollBehavior,
): boolean {
  if (!scroller) return false;
  const target = scroller.querySelector<HTMLElement>(
    `[data-message-id="${CSS.escape(messageId)}"]`,
  );
  if (!target) return false;
  const viewport = scroller.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const desired =
    scroller.scrollTop + (rect.top - viewport.top) - (scroller.clientHeight - rect.height) / 2;
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const top = Math.min(max, Math.max(0, desired));
  scroller.scrollTo({ top, behavior });
  return true;
}
