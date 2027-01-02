/**
 * Deteção da plataforma do anfitrião para escolher o pacote nativo do catálogo.
 * No desktop Tauri pergunta ao Rust (`host_target`) em vez de adivinhar pelo
 * user-agent (Apple Silicon reporta "Intel Mac" no UA); no browser/simulador
 * usa uma heurística suficiente para mostrar o estado certo.
 */
import { normalizeHostTarget, type HostTarget } from "./catalog.ts";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Heurística para browser/simulador; nunca é usada para instalar fora do Tauri. */
export function browserHostTarget(
  userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "",
  platform = typeof navigator !== "undefined" ? navigator.platform : "",
): HostTarget | undefined {
  const ua = userAgent.toLowerCase();
  const plat = platform.toLowerCase();
  const arm = /arm64|aarch64|arm64e/.test(ua) || /arm64|aarch64/.test(plat);
  // Android ANTES de /linux/: o UA Android contém "Linux; Android …" e sem
  // este ramo cairia em linux-* (nunca o alvo certo para pacotes/host).
  if (/android/.test(ua) || /android/.test(plat)) return "android-arm64";
  if (/windows/.test(ua) || /win/.test(plat)) return arm ? "windows-arm64" : "windows-x64";
  // O UA de Apple Silicon diz "Intel Mac OS X"; assumir arm64 é o palpite certo.
  if (/mac os|macintosh/.test(ua) || /mac/.test(plat)) return "macos-arm64";
  if (/linux|x11/.test(ua) || /linux/.test(plat)) return arm ? "linux-arm64" : "linux-x64";
  return undefined;
}

/** Alvo da plataforma atual ("windows-x64", "macos-arm64", …), se conhecido. */
export async function detectHostTarget(): Promise<HostTarget | undefined> {
  if (isTauriRuntime()) {
    try {
      // Import dinâmico (como em install.ts): mantém este módulo importável
      // em Node para os testes de `browserHostTarget`, sem Tauri carregado.
      const { invoke } = await import("@tauri-apps/api/core");
      const raw = await invoke<string>("host_target");
      const target = normalizeHostTarget(String(raw ?? ""));
      if (target) return target;
    } catch {
      /* comando indisponível numa versão antiga do núcleo: cai na heurística */
    }
  }
  return browserHostTarget();
}
