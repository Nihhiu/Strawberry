import type { ExtensionManifest } from "./manifest.ts";

/**
 * Descrição mostrada na app: vem sempre do manifesto da extensão, nunca de
 * textos embutidos no núcleo. Assim, atualizar uma descrição exige apenas uma
 * nova versão da extensão/catálogo, não uma atualização da app.
 * O segundo parâmetro mantém-se por compatibilidade com os chamadores.
 */
export function extensionDescription(manifest: ExtensionManifest, _language?: string): string {
  return manifest.description ?? "";
}
