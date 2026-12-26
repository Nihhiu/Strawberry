import { create } from "zustand";
import { persist } from "zustand/middleware";

export const TYPING_SETTINGS_STORAGE_KEY = "strawberry-typing-v1";

interface TypingSettingsState {
  /** Enviar indicador de escrita ao provider. Ligado por omissão. */
  sendTypingIndicator: boolean;
  setSendTypingIndicator: (enabled: boolean) => void;
}

export const useTypingSettings = create<TypingSettingsState>()(
  persist(
    (set) => ({
      sendTypingIndicator: true,
      setSendTypingIndicator: (sendTypingIndicator) => set({ sendTypingIndicator }),
    }),
    {
      name: TYPING_SETTINGS_STORAGE_KEY,
      version: 1,
      partialize: ({ sendTypingIndicator }) => ({ sendTypingIndicator }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          sendTypingIndicator:
            typeof saved.sendTypingIndicator === "boolean"
              ? saved.sendTypingIndicator
              : current.sendTypingIndicator,
        };
      },
    },
  ),
);
