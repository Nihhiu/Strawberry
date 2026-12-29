import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  isLanguage,
  languageFromTag,
  languageHtmlLang,
  type Language,
} from "./languages";
import type { AvatarTone } from "./providers/types";

export type { Language } from "./languages";

/** Tom do avatar do utilizador local: partilhado pelo cartão da sidebar e
 *  pelo cabeçalho das mensagens no modo Discord. */
export const SELF_AVATAR_TONE: AvatarTone = "peach";

/** União tipada para futuros layouts; `strawberry` é o único layout suportado. */
export type SidebarLayout = "strawberry";

export const PROFILE_STORAGE_KEY = "strawberry-profile-v1";

/** Idioma do sistema, com PT-PT como fallback. */
export function detectLanguage(): Language {
  if (typeof navigator === "undefined") return "pt";
  return languageFromTag(navigator.language) ?? "pt";
}

export function defaultName(language: Language): string {
  return language === "en" ? "You" : "Você";
}

export function htmlLang(language: Language): string {
  return languageHtmlLang(language);
}

/** Iniciais dinâmicas a partir do nome definido no onboarding/Settings. */
/** Nome local do utilizador, quando definido (ignora os pronomes por omissão). */
export function resolvedSelfName(name: string | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed && !["You", "Você", "Eu"].includes(trimmed) ? trimmed : "";
}

export function nameInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface ProfileState {
  name: string;
  language: Language;
  sidebarLayout: SidebarLayout;
  onboardingCompleted: boolean;
  setName: (name: string) => void;
  setLanguage: (language: Language) => void;
  setSidebarLayout: (layout: SidebarLayout) => void;
  completeOnboarding: () => void;
  resetOnboarding: () => void;
}

export const useProfileStore = create<ProfileState>()(
  persist(
    (set, get) => ({
      name: "",
      language: detectLanguage(),
      sidebarLayout: "strawberry",
      onboardingCompleted: false,
      setName: (name) => set({ name }),
      setLanguage: (language) => set({ language }),
      setSidebarLayout: (sidebarLayout) => set({ sidebarLayout }),
      completeOnboarding: () => {
        const { name, language } = get();
        set({ name: name.trim() || defaultName(language), onboardingCompleted: true });
      },
      resetOnboarding: () => set({ onboardingCompleted: false }),
    }),
    {
      name: PROFILE_STORAGE_KEY,
      version: 1,
      partialize: ({ name, language, sidebarLayout, onboardingCompleted }) => ({
        name,
        language,
        sidebarLayout,
        onboardingCompleted,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ProfileState>;
        return {
          ...current,
          name: typeof saved.name === "string" ? saved.name : current.name,
          language: isLanguage(saved.language) ? saved.language : current.language,
          sidebarLayout: "strawberry",
          onboardingCompleted: saved.onboardingCompleted === true,
        };
      },
    },
  ),
);
