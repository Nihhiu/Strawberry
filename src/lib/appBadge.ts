import { useEffect, useRef } from "react";
import { useAppStore } from "./store";
import { isTauriRuntime, useNotificationsStore } from "./notifications";
import { accentHex, isValidHex, useThemeStore } from "./theme";
import { computeAppBadgeCount } from "./appBadgeCount";

export { computeAppBadgeCount } from "./appBadgeCount";

const DEBOUNCE_MS = 80;

/** Mantém o badge do ícone do SO sincronizado com o estado não lido da app. */
export function useAppBadge(): void {
  const conversations = useAppStore((s) => s.conversations);
  const hiddenConversationIds = useAppStore((s) => s.hiddenConversationIds);
  const conversationArchiveOverrides = useAppStore((s) => s.conversationArchiveOverrides);
  const unreadConversationIds = useAppStore((s) => s.unreadConversationIds);
  const badgeEnabled = useNotificationsStore((s) => s.badgeEnabled);
  const accent = useThemeStore((s) => s.accent);
  const customColor = useThemeStore((s) => s.customColor);

  const hex = accentHex(accent, customColor);
  const color = isValidHex(hex) ? hex : "#ff2d55";
  const count = badgeEnabled
    ? computeAppBadgeCount({
        conversations,
        hiddenConversationIds,
        conversationArchiveOverrides,
        unreadConversationIds,
      })
    : 0;

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRef = useRef<string>("");
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const key = `${count}:${color}`;
    if (lastRef.current === key) return;
    lastRef.current = key;

    if (timerRef.current != null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!isTauriRuntime()) return;
      // Serializa as chamadas para o badge nunca ficar dessincronizado por
      // chegarem respostas fora de ordem.
      const next = queueRef.current.then(async () => {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("set_app_badge_count", { count, color });
        } catch {
          // Plataforma sem suporte ou janela a fechar: badge é cosmético.
        }
      });
      queueRef.current = next;
    }, DEBOUNCE_MS);

    return () => {
      if (timerRef.current != null) clearTimeout(timerRef.current);
    };
  }, [count, color]);
}
