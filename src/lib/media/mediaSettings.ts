import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  isImageCompressionMode,
  isImageCompressionPreset,
  type ImageCompressionMode,
  type ImageCompressionPreset,
} from "./imagePolicy";

export const MEDIA_SETTINGS_STORAGE_KEY = "strawberry-media-v1";

/** Preferência por omissão: comprimir só quando a imagem excede o limite da extensão. */
export const DEFAULT_IMAGE_MODE: ImageCompressionMode = "limit";
/** Preset "Equilibrada". */
export const DEFAULT_IMAGE_PRESET: ImageCompressionPreset = "balanced";

interface MediaSettingsState {
  imageMode: ImageCompressionMode;
  imagePreset: ImageCompressionPreset;
  setImageMode: (mode: ImageCompressionMode) => void;
  setImagePreset: (preset: ImageCompressionPreset) => void;
}

export const useMediaSettings = create<MediaSettingsState>()(
  persist(
    (set) => ({
      imageMode: DEFAULT_IMAGE_MODE,
      imagePreset: DEFAULT_IMAGE_PRESET,
      setImageMode: (imageMode) => set({ imageMode }),
      setImagePreset: (imagePreset) => set({ imagePreset }),
    }),
    {
      name: MEDIA_SETTINGS_STORAGE_KEY,
      version: 1,
      partialize: ({ imageMode, imagePreset }) => ({ imageMode, imagePreset }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          imageMode: isImageCompressionMode(saved.imageMode) ? saved.imageMode : current.imageMode,
          imagePreset: isImageCompressionPreset(saved.imagePreset)
            ? saved.imagePreset
            : current.imagePreset,
        };
      },
    },
  ),
);
