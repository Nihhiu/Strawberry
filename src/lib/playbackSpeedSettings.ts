import { create } from "zustand";
import { persist } from "zustand/middleware";

export const PLAYBACK_SPEED_STORAGE_KEY = "strawberry-playback-speed-v1";

/** Velocidades oferecidas no seletor do player de áudio (0.5×–2×). */
export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export function isPlaybackSpeed(value: unknown): value is PlaybackSpeed {
  return (
    typeof value === "number" &&
    (PLAYBACK_SPEEDS as readonly number[]).includes(value)
  );
}

export function formatPlaybackSpeed(speed: number): string {
  return `${speed}×`;
}

interface PlaybackSpeedSettingsState {
  /** Velocidade padrão, partilhada por todos os players de áudio. */
  playbackSpeed: PlaybackSpeed;
  setPlaybackSpeed: (speed: PlaybackSpeed) => void;
}

export const usePlaybackSpeedSettings = create<PlaybackSpeedSettingsState>()(
  persist(
    (set) => ({
      playbackSpeed: 1,
      setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),
    }),
    {
      name: PLAYBACK_SPEED_STORAGE_KEY,
      version: 1,
      partialize: ({ playbackSpeed }) => ({ playbackSpeed }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          playbackSpeed: isPlaybackSpeed(saved.playbackSpeed)
            ? saved.playbackSpeed
            : current.playbackSpeed,
        };
      },
    },
  ),
);
