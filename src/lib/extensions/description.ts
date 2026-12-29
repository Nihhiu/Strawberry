import { t, type TranslationKey } from "../i18n";
import type { Language } from "../profile";
import type { ExtensionManifest } from "./manifest";

/** Descrições localizadas das extensões embutidas; as restantes usam o manifesto. */
const DESCRIPTION_KEYS: Record<string, TranslationKey> = {
  "com.strawberry.whatsapp": "onboarding.ext.whatsappDesc",
  "com.strawberry.signal": "onboarding.ext.signalDesc",
  "com.strawberry.instagram": "onboarding.ext.instagramDesc",
  "com.strawberry.messenger": "onboarding.ext.messengerDesc",
  "com.strawberry.telegram-mtproto": "onboarding.ext.telegramDesc",
};

export function extensionDescription(manifest: ExtensionManifest, language: Language): string {
  const key = DESCRIPTION_KEYS[manifest.id];
  return key ? t(language, key) : (manifest.description ?? "");
}
