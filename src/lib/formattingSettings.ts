import { create } from "zustand";
import { persist } from "zustand/middleware";

export const FORMATTING_SETTINGS_STORAGE_KEY = "strawberry-formatting-v1";

interface FormattingSettingsState {
  /** Verifica formatação ao escrever (preview rico + remover formatação). */
  formattingCheck: boolean;
  setFormattingCheck: (enabled: boolean) => void;
}

export const useFormattingSettings = create<FormattingSettingsState>()(
  persist(
    (set) => ({
      formattingCheck: true,
      setFormattingCheck: (formattingCheck) => set({ formattingCheck }),
    }),
    {
      name: FORMATTING_SETTINGS_STORAGE_KEY,
      version: 1,
      partialize: ({ formattingCheck }) => ({ formattingCheck }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          formattingCheck:
            typeof saved.formattingCheck === "boolean"
              ? saved.formattingCheck
              : current.formattingCheck,
        };
      },
    },
  ),
);
