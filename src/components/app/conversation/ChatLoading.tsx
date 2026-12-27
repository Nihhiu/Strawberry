import { useI18n } from "../../../lib/i18n";
import { BrandMark } from "../../ui/BrandMark";

/**
 * Loading leve da conversa: o Berry Bubble monocromático (`strawberry_mono`)
 * respira enquanto o histórico é carregado/montado, em vez de o ecrã congelar
 * a renderizar dezenas de bolhas de uma vez.
 */
export function ChatLoading() {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-3 py-16 text-center"
    >
      <BrandMark size={44} className="chat-loading-mark" />
      <p className="text-[13px] font-semibold text-ink-secondary">
        {t("chat.loadingSlow")}
      </p>
    </div>
  );
}
