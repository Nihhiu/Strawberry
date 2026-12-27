/**
 * Actualização automática da app (Tauri updater oficial, desktop).
 *
 * Fluxo: check() ao endpoint latest.json do GitHub Releases → download com
 * progresso → `prepare_for_update` no Rust (pára bridges, marca quitting)
 * → install() → relaunch() no macOS/Linux. No Windows o instalador NSIS em
 * modo passive termina o processo e volta a abrir a app (restartAfterInstall
 * por omissão), por isso o relaunch pode nunca chegar a correr — é normal.
 *
 * No-op silencioso fora do desktop empacotado: browser, `tauri dev` e mobile
 * (Android/iOS) não fazem checks nem instalam nada.
 */
import { invoke } from "@tauri-apps/api/core";
import type { Update } from "@tauri-apps/plugin-updater";
import { isTauriRuntime } from "./notifications";

export type UpdatePhase = "downloading" | "installing";

export interface UpdateProgress {
  downloaded: number;
  /** Tamanho total quando o servidor o anuncia; pode ficar undefined. */
  total?: number;
}

export interface RunAutoUpdateOptions {
  onPhase?: (phase: UpdatePhase, version: string, progress?: UpdateProgress) => void;
}

/** O updater só existe no desktop empacotado (produção, fora de mobile/browser). */
export function isUpdaterSupported(): boolean {
  if (!isTauriRuntime()) return false;
  if (!import.meta.env.PROD) return false;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return false;
  return true;
}

/** Verifica se há uma actualização; devolve o recurso do plugin (não-null = há update). */
export async function checkForUpdate(): Promise<Update | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  return check({ timeout: 30_000 });
}

let activeInstall: Promise<void> | null = null;

/**
 * Descarrega e instala uma actualização já verificada, uma de cada vez
 * (chamadas repetidas — arranque automático + botão manual — partilham a
 * mesma instalação). Antes de instalar, persiste o estado local e pede ao
 * Rust para parar bridges e marcar saída intencional.
 */
export function installAvailableUpdate(
  update: Update,
  onPhase?: RunAutoUpdateOptions["onPhase"],
): Promise<void> {
  if (activeInstall) return activeInstall;
  activeInstall = (async () => {
    const version = update.version;
    let downloaded = 0;
    let total: number | undefined;
    let lastPercent = -1;
    await update.download((event) => {
      if (event.event === "Started") {
        total = event.data.contentLength;
        onPhase?.("downloading", version, { downloaded, total });
      } else if (event.event === "Progress") {
        downloaded += event.data.chunkLength;
        const percent = total ? Math.floor((downloaded / total) * 100) : -1;
        if (percent !== lastPercent) {
          lastPercent = percent;
          onPhase?.("downloading", version, { downloaded, total });
        }
      }
    });
    // Flush síncrono do estado persistido antes de o processo terminar.
    window.dispatchEvent(new Event("pagehide"));
    await invoke("prepare_for_update").catch(() => undefined);
    onPhase?.("installing", version);
    await update.install();
    // macOS/Linux: o instalador não reabre a app; no Windows já terá saído.
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  })().finally(() => {
    activeInstall = null;
  });
  return activeInstall;
}

let activeRun: Promise<string | null> | null = null;

/**
 * Arranque automático: verifica uma vez e, se houver versão nova, instala-a.
 * Devolve a versão instalada ou null quando não há nada para fazer.
 */
export function runAutoUpdate(options: RunAutoUpdateOptions = {}): Promise<string | null> {
  if (!isUpdaterSupported()) return Promise.resolve(null);
  if (activeRun) return activeRun;
  activeRun = (async () => {
    const update = await checkForUpdate();
    if (!update) return null;
    const version = update.version;
    await installAvailableUpdate(update, options.onPhase);
    return version;
  })().finally(() => {
    activeRun = null;
  });
  return activeRun;
}
