import { useEffect, useState } from "react";
import { useI18n } from "../../../lib/i18n";
import { MOTION } from "../../../lib/messageMotion";
import type { AvatarTone } from "../../../lib/providers/types";
import { Avatar } from "../../ui/Avatar";
import { WithPhoneFlags } from "../../ui/PhoneText";

export interface TypingBubbleActor {
  id: string;
  name: string;
  initials: string;
  tone: AvatarTone;
  avatarUrl?: string;
}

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
 *
 * Em grupos, `actors` identifica quem está a escrever: avatares + frase
 * ("Ana está a escrever") dentro da mesma pill. Sem atores (bridge antiga),
 * mantém a pill anónima original.
 */
export function TypingBubble({
  show,
  title,
  label,
  actors,
  layout = "bubbles",
}: {
  show: boolean;
  /** Nome da conversa/contacto, usado no aria-label quando não há `label`. */
  title: string;
  /** Frase já traduzida com quem escreve (ex.: "Ana está a escrever"). */
  label?: string;
  /** Participantes atribuídos (grupos); vazio/ausente = indicador genérico. */
  actors?: readonly TypingBubbleActor[];
  /** "discord": linha de texto plana em vez da pill de bolha. */
  layout?: "bubbles" | "discord";
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const [calm, setCalm] = useState(false);
  const documentVisible = useDocumentVisible();
  const attributed = Boolean(label && actors?.length);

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

  const ariaLabel = attributed && label ? label : t("chat.typingAria", { title });

  if (layout === "discord") {
    return (
      <div className="flex items-start pt-5" role="status" aria-label={ariaLabel}>
        {attributed && actors && actors.length > 0 ? (
          <span aria-hidden className="flex w-14 shrink-0 justify-center">
            <Avatar
              initials={actors[0].initials}
              size="lg"
              tone={actors[0].tone}
              src={actors[0].avatarUrl}
            />
          </span>
        ) : (
          <span aria-hidden className="w-14 shrink-0" />
        )}
        <span className="text-[13px] text-ink-muted">
          <WithPhoneFlags text={attributed && label ? label : `${t("chat.typingAria", { title })}`} />…
        </span>
      </div>
    );
  }

  const avatars = (actors ?? []).slice(0, 2);
  return (
    <div className="flex items-center gap-2 pt-3.5">
      {attributed && avatars.length > 0 && (
        <span aria-hidden className="flex shrink-0 items-center -space-x-1.5">
          {avatars.map((actor) => (
            <span key={actor.id} className="rounded-full ring-2 ring-canvas">
              <Avatar
                initials={actor.initials}
                size="xs"
                tone={actor.tone}
                src={actor.avatarUrl}
              />
            </span>
          ))}
        </span>
      )}
      <div
        role="status"
        aria-label={ariaLabel}
        className="typing-bubble relative"
        data-calm={calm ? "true" : "false"}
        data-paused={!documentVisible ? "true" : "false"}
      >
        <span aria-hidden="true" className="typing-halo" />
        <div aria-hidden="true" className="typing-pill">
          {[0, 1, 2].map((i) => (
            <span key={i} className="typing-dot" />
          ))}
          {attributed && label && (
            <span className="typing-name">
              <WithPhoneFlags text={label} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
