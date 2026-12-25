import { useEffect } from "react";
import { toast } from "sonner";
import { t as translate } from "./i18n";
import { useProfileStore } from "./profile";
import { formatScheduleLabel } from "./scheduleTime";
import { useAppStore } from "./store";

const TICK_MS = 15_000;

/**
 * Relógio de envio dos agendados. Corre enquanto a app está aberta:
 * tick de 15 s + foco/visibilidade + arranque. Só entrega dentro da janela
 * de tolerância (≤ 60 min de atraso); acima disso o agendado fica visível
 * como "Atrasada" à espera de decisão do utilizador.
 */
export function useScheduledSender() {
  useEffect(() => {
    let cancelled = false;
    let running = false;

    async function run() {
      if (running) return;
      running = true;
      try {
        const sent = await useAppStore.getState().dispatchDueScheduled();
        if (cancelled || sent.length === 0) return;
        const language = useProfileStore.getState().language;
        const conversations = useAppStore.getState().conversations;
        for (const entry of sent) {
          const title = conversations.find((c) => c.id === entry.conversationId)?.title;
          toast(translate(language, "chat.scheduledSent"), {
            description: title
              ? `${title} · ${formatScheduleLabel(entry.sendAt, Date.now(), language)}`
              : undefined,
          });
        }
      } catch {
        // Falha inesperada: o próximo tick volta a tentar.
      } finally {
        running = false;
      }
    }

    // Reassocia os bytes de anexos agendados antes da primeira entrega.
    void useAppStore.getState().hydrateScheduledAttachments().finally(() => {
      if (!cancelled) void run();
    });
    const timer = window.setInterval(() => void run(), TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void run();
    };
    const onFocus = () => void run();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
}
