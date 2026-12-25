import { useEffect } from "react";
import { toast } from "sonner";
import { t as translate } from "./i18n";
import { useProfileStore } from "./profile";
import { useAppStore } from "./store";

const TICK_MS = 100;

/**
 * Relógio dos envios pendentes (anular envio / juntar envio).
 * Só corre enquanto existe pelo menos um pendente; tick de 100 ms para a
 * contagem e o disparo serem pontuais, mais foco/visibilidade para recuperar
 * de throttling do browser em segundo plano.
 */
export function usePendingSender() {
  const hasPending = useAppStore((s) => Object.keys(s.pendingSends).length > 0);

  useEffect(() => {
    if (!hasPending) return;
    let running = false;

    async function run() {
      if (running) return;
      running = true;
      try {
        const sent = await useAppStore.getState().dispatchDuePendingSends();
        if (sent.length === 0) return;
        const language = useProfileStore.getState().language;
        const conversations = useAppStore.getState().conversations;
        for (const entry of sent) {
          const title = conversations.find((c) => c.id === entry.conversationId)?.title;
          toast(translate(language, "chat.pendingSent"), {
            description: title || undefined,
            position: "top-center",
          });
        }
      } catch {
        // Falha inesperada: o próximo tick volta a tentar.
      } finally {
        running = false;
      }
    }

    // Fecho/reload: os buffers "Juntar envio" voltam ao rascunho persistido;
    // nunca se perde texto nem se envia uma mensagem inesperada ao reabrir.
    const flushJoins = () => useAppStore.getState().flushJoinPendingsToDrafts();
    window.addEventListener("pagehide", flushJoins);
    window.addEventListener("beforeunload", flushJoins);

    void run();
    const timer = window.setInterval(() => void run(), TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void run();
    };
    const onFocus = () => void run();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pagehide", flushJoins);
      window.removeEventListener("beforeunload", flushJoins);
    };
  }, [hasPending]);
}
