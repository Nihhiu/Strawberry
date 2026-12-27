import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Organização visual das mensagens: "bubbles" (bolhas) ou "discord" (plano, agrupado). */
export type ChatLayout = "bubbles" | "discord";

export const CHAT_LAYOUT_STORAGE_KEY = "strawberry-chat-layout-v1";

/** Só aceita os dois valores conhecidos; qualquer outra coisa volta às bolhas. */
export function normalizeChatLayout(value: unknown): ChatLayout {
  return value === "discord" ? "discord" : "bubbles";
}

interface ChatLayoutSettingsState {
  chatLayout: ChatLayout;
  setChatLayout: (layout: ChatLayout) => void;
}

export const useChatLayoutSettings = create<ChatLayoutSettingsState>()(
  persist(
    (set) => ({
      chatLayout: "bubbles",
      setChatLayout: (chatLayout) => set({ chatLayout: normalizeChatLayout(chatLayout) }),
    }),
    {
      name: CHAT_LAYOUT_STORAGE_KEY,
      version: 1,
      partialize: ({ chatLayout }) => ({ chatLayout }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          chatLayout: normalizeChatLayout(saved.chatLayout),
        };
      },
    },
  ),
);
