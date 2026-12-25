import { create } from "zustand";
import { persist } from "zustand/middleware";

export const READ_RECEIPTS_STORAGE_KEY = "strawberry-read-receipts-v1";

interface ReadReceiptsSettingsState {
  /** Enviar confirmação de leitura (seen) ao provider. Ligado por omissão. */
  sendReadReceipts: boolean;
  setSendReadReceipts: (enabled: boolean) => void;
}

export const useReadReceiptsSettings = create<ReadReceiptsSettingsState>()(
  persist(
    (set) => ({
      sendReadReceipts: true,
      setSendReadReceipts: (sendReadReceipts) => set({ sendReadReceipts }),
    }),
    {
      name: READ_RECEIPTS_STORAGE_KEY,
      version: 1,
      partialize: ({ sendReadReceipts }) => ({ sendReadReceipts }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          sendReadReceipts:
            typeof saved.sendReadReceipts === "boolean"
              ? saved.sendReadReceipts
              : current.sendReadReceipts,
        };
      },
    },
  ),
);
