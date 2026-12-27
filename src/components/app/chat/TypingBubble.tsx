import { useEffect, useState } from "react";
import { useI18n } from "../../../lib/i18n";
import { MOTION } from "../../../lib/messageMotion";

function useDocumentVisible() {
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

/**
 * Typing — respirar. Pill de vidro tintado que respira; três pontos ripple
 * left→right (~1.15 s, stagger ~130 ms, lift ~2 px) + halo muito suave
 * (~2.4 s). Aparece com ~250 ms de atraso para não piscar; sai imediatamente
 * quando a mensagem chega (sem exit animation, para a bolha tomar o lugar sem
 * salto nem animação dupla). Depois de ~6 s acalma a amplitude; pausa com o
 * documento oculto; reduced motion fica estático.
 */
export function TypingBubble({
  show,
  title,
  layout = "bubbles",
}: {
  show: boolean;
  title: string;
  /** "discord": linha de texto plana em vez da pill de bolha. */
  layout?: "bubbles" | "discord";
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const [calm, setCalm] = useState(false);
  const documentVisible = useDocumentVisible();

  useEffect(() => {
    if (!show) {
      setShown(false);
      setCalm(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), MOTION.typingDelayMs);
    return () => window.clearTimeout(timer);
  }, [show]);

  useEffect(() => {
    if (!show || !shown) {
      setCalm(false);
      return;
    }
    const timer = window.setTimeout(() => setCalm(true), MOTION.typingCalmMs);
    return () => window.clearTimeout(timer);
  }, [show, shown]);

  if (!show || !shown) return null;

  if (layout === "discord") {
    return (
      <div className="flex items-start pt-5" role="status" aria-label={t("chat.typingAria", { title })}>
        <span aria-hidden className="w-14 shrink-0" />
        <span className="text-[13px] text-ink-muted">
          {t("chat.typingAria", { title })}…
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-start pt-3.5">
      <div
        role="status"
        aria-label={t("chat.typingAria", { title })}
        className="typing-bubble relative"
        data-calm={calm ? "true" : "false"}
        data-paused={!documentVisible ? "true" : "false"}
      >
        <span aria-hidden="true" className="typing-halo" />
        <div aria-hidden="true" className="typing-pill">
          {[0, 1, 2].map((i) => (
            <span key={i} className="typing-dot" />
          ))}
        </div>
      </div>
    </div>
  );
}
