import { create } from "zustand";
import { persist } from "zustand/middleware";

export const COMPOSER_SETTINGS_STORAGE_KEY = "strawberry-composer-v1";

/** Opções de "Anular envio" no composer (segundos). 0 = envio imediato. */
export const UNDO_SEND_OPTIONS = [0, 5, 10, 20] as const;
export type UndoSendSeconds = (typeof UNDO_SEND_OPTIONS)[number];

export const DEFAULT_UNDO_SEND_SECONDS: UndoSendSeconds = 0;

export function isUndoSendSeconds(value: unknown): value is UndoSendSeconds {
  return (UNDO_SEND_OPTIONS as readonly unknown[]).includes(value);
}

interface ComposerSettingsState {
  undoSendSeconds: UndoSendSeconds;
  /** Guarda linhas curtas alguns segundos para as juntar numa só mensagem. Desligado por omissão. */
  joinShortMessages: boolean;
  setUndoSendSeconds: (seconds: UndoSendSeconds) => void;
  setJoinShortMessages: (enabled: boolean) => void;
}

export const useComposerSettings = create<ComposerSettingsState>()(
  persist(
    (set) => ({
      undoSendSeconds: DEFAULT_UNDO_SEND_SECONDS,
      joinShortMessages: false,
      setUndoSendSeconds: (undoSendSeconds) => set({ undoSendSeconds }),
      setJoinShortMessages: (joinShortMessages) => set({ joinShortMessages }),
    }),
    {
      name: COMPOSER_SETTINGS_STORAGE_KEY,
      version: 2,
      // v1 defaulted to a 5s delay. Immediate is the default now, so upgrade
      // stored v1 settings once on first boot (join choice is preserved).
      migrate: (persistedState) => {
        const saved = (persistedState ?? {}) as Record<string, unknown>;
        return {
          undoSendSeconds: DEFAULT_UNDO_SEND_SECONDS,
          joinShortMessages:
            typeof saved.joinShortMessages === "boolean"
              ? saved.joinShortMessages
              : false,
        };
      },
      partialize: ({ undoSendSeconds, joinShortMessages }) => ({
        undoSendSeconds,
        joinShortMessages,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          undoSendSeconds: isUndoSendSeconds(saved.undoSendSeconds)
            ? saved.undoSendSeconds
            : current.undoSendSeconds,
          joinShortMessages:
            typeof saved.joinShortMessages === "boolean"
              ? saved.joinShortMessages
              : current.joinShortMessages,
        };
      },
    },
  ),
);
