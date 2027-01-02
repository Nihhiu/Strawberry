/**
 * Registo de extensões com provider NATIVO no Android: o núcleo da extensão
 * corre in-process dentro da APK (sem processo Node/sidecar, sem pacote .zip
 * para descarregar). Este mapa é a fonte de verdade no frontend e ESPELHA as
 * variantes `BridgeProc::Native*` do host Rust (PLAN §4.2/§4.4): cada entrada
 * aqui tem de corresponder a uma variante lá, e vice-versa.
 *
 * O registo começa com o provider nativo Android já implementado.
 *
 * O manifesto continua `transport: "sidecar"` (espelhado desktop, PLAN §4.4):
 * é este registo, e não o transport, que distingue no Android o id nativo
 * (instala sem download/extract e arranca via host) do id sidecar comum
 * (continua bloqueado no Android, como hoje).
 */

/** Id da extensão Instagram (manifesto do repo da extensão). */
export const INSTAGRAM_EXTENSION_ID = "com.strawberry.instagram";

export interface NativeAndroidProviderInfo {
  /** Variante `BridgeProc::*` no host (src-tauri) que implementa este id. */
  hostVariant: string;
}

/** Id da extensão → provider nativo Android. Fonte de verdade do frontend. */
export const NATIVE_ANDROID_PROVIDERS: Readonly<Record<string, NativeAndroidProviderInfo>> = {
  [INSTAGRAM_EXTENSION_ID]: { hostVariant: "NativeInstagram" },
};

/** Verdadeiro se `id` tem provider nativo embutido no host Android. */
export function isNativeAndroidProvider(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(NATIVE_ANDROID_PROVIDERS, id);
}

/** Entrada do registo para `id`, ou undefined se não for nativa no Android. */
export function nativeAndroidProvider(id: string): NativeAndroidProviderInfo | undefined {
  return isNativeAndroidProvider(id) ? NATIVE_ANDROID_PROVIDERS[id] : undefined;
}

/**
 * Pasta local sintética do manifesto instalado de um id nativo no Android —
 * o mesmo sítio onde o importador poria os ficheiros (`<id>` sob
 * `.strawberry-extensions/`), mas SEM ficheiros: o host interceta o arranque
 * stdio do id nativo antes de tocar no disco (PLAN §4.2). Ter `localBridgeDir`
 * preenchido é o que faz a store usar o transporte stdio existente
 * (`BridgeAdapter` via `bridge_rpc`) em vez de HTTP para um endpoint morto.
 * Undefined para ids sem provider nativo.
 */
export function nativeAndroidLocalBridgeDir(id: string): string | undefined {
  return isNativeAndroidProvider(id) ? `.strawberry-extensions/${id}` : undefined;
}

/** Subconjunto de manifesto que os guards Android precisam de ver. */
export interface AndroidGuardManifest {
  id: string;
  transport: string;
}

/**
 * Verdadeiro se a extensão está BLOQUEADA no Android: sidecar (precisaria de
 * processo Node local) sem provider nativo embutido. Bridges remotas
 * (`transport: "bridge"`) nunca são bloqueadas por este guard.
 */
export function androidSidecarBlocked(manifest: AndroidGuardManifest, onAndroid: boolean): boolean {
  return onAndroid && manifest.transport === "sidecar" && !isNativeAndroidProvider(manifest.id);
}

/**
 * Verdadeiro se a instalação deve seguir o caminho NATIVO no Android:
 * sidecar com provider nativo embutido — salta download/extract do pacote e
 * instala só o manifesto, para arrancar via host.
 */
export function androidNativeInstall(manifest: AndroidGuardManifest, onAndroid: boolean): boolean {
  return onAndroid && manifest.transport === "sidecar" && isNativeAndroidProvider(manifest.id);
}
