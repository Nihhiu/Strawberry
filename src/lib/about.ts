import { isTauriRuntime } from "./notifications";

/** Links públicos do projeto e do autor, usados na tab Sobre. */
export const ABOUT_LINKS = {
  repository: "https://github.com/Nihhiu/Strawberry",
  issues: "https://github.com/Nihhiu/Strawberry/issues",
  releases: "https://github.com/Nihhiu/Strawberry/releases",
  license: "https://www.gnu.org/licenses/gpl-3.0.html",
  linktree: "https://linktr.ee/nihhiu",
} as const;

/** Versão nativa no Tauri (tauri.conf.json / Cargo.toml); no browser cai
 *  para a versão injetada pelo Vite a partir do package.json. */
export async function getAppVersion(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const { getVersion } = await import("@tauri-apps/api/app");
      return await getVersion();
    } catch {
      // Fall through para a versão do frontend.
    }
  }
  return __APP_VERSION__;
}
