/**
 * Guarda um anexo descarregado (imagem do lightbox, ficheiro do separador
 * «Ficheiros») na pasta de anexos da própria app
 * (`<app_data_dir>/attachments/`, via comando Rust `save_attachment`),
 * em vez de o deixar cair na pasta de transferências do sistema.
 *
 * No browser (dev sem Tauri) não há pasta da app: mantém-se o download
 * clássico por `<a download>`, cuja pasta é a escolhida pelo browser.
 *
 * Devolve o caminho final onde o ficheiro ficou guardado no desktop,
 * ou `null` no fallback de browser. Lança em caso de falha (HTTP, rede,
 * escrita) para o chamador mostrar o erro localizado.
 */

import { isMediaProxyUrl, resolveMediaProxyUrl } from "./media/attachmentMedia";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Uint8Array → base64 por blocos, para anexos grandes não rebentarem a pilha. */
function bytesToBase64(data: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < data.byteLength; i += CHUNK) {
    binary += String.fromCharCode(...data.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export async function saveAttachmentFromUrl(url: string, name: string): Promise<string | null> {
  // URLs lazy da bridge (`sbmedia://`) nunca vão para fetch() diretamente:
  // resolvem primeiro para a URL local (asset://) e só então descarregam.
  const fetchUrl = isMediaProxyUrl(url) ? await resolveMediaProxyUrl(url) : url;
  if (!fetchUrl) throw new Error("media unavailable");
  const res = await fetch(fetchUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();

  if (!isTauriRuntime()) {
    // Fallback de browser: a pasta destino é a do browser (Downloads);
    // `download` cross-origin é ignorado, daí o blob local.
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return null;
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("save_attachment", {
    name,
    contentBase64: bytesToBase64(bytes),
  });
}
