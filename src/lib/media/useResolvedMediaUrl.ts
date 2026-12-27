import { useEffect, useState } from "react";
import {
  isMediaProxyUrl,
  MAX_LAZY_MEDIA_BYTES,
  peekResolvedMediaUrl,
  resolveMediaProxyUrl,
} from "./attachmentMedia";

export type MediaUrlStatus = "idle" | "loading" | "ready" | "too-large" | "failed";

interface MediaUrlState {
  url?: string;
  src?: string;
  status: MediaUrlStatus;
}

function initialState(
  rawUrl: string | undefined,
  sizeBytes: number | undefined,
  enabled: boolean,
): MediaUrlState {
  if (!rawUrl) return { status: "idle" };
  if (!isMediaProxyUrl(rawUrl)) return { url: rawUrl, src: rawUrl, status: "ready" };
  if (sizeBytes != null && sizeBytes > MAX_LAZY_MEDIA_BYTES) {
    return { url: rawUrl, status: "too-large" };
  }
  if (!enabled) return { url: rawUrl, status: "idle" };
  const cached = peekResolvedMediaUrl(rawUrl);
  if (cached) return { url: rawUrl, src: cached, status: "ready" };
  return { url: rawUrl, status: "loading" };
}

/**
 * Resolve uma URL de anexo/avatar sob demanda. URLs normais (http/data/blob)
 * passam tal e qual; URLs `sbmedia://` só são resolvidas quando `enabled`
 * (ex.: a linha ficou visível) e respeitam o teto de tamanho do anexo.
 */
export function useResolvedMediaUrl(
  rawUrl: string | undefined,
  opts?: { sizeBytes?: number; enabled?: boolean },
): MediaUrlState & { retry: () => void } {
  const enabled = opts?.enabled ?? true;
  const sizeBytes = opts?.sizeBytes;
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<MediaUrlState>(() =>
    initialState(rawUrl, sizeBytes, enabled),
  );

  useEffect(() => {
    if (!rawUrl || !enabled || !isMediaProxyUrl(rawUrl)) return;
    if (sizeBytes != null && sizeBytes > MAX_LAZY_MEDIA_BYTES) return;
    if (peekResolvedMediaUrl(rawUrl)) return;
    let cancelled = false;
    setState((prev) =>
      prev.url === rawUrl && prev.status === "loading" ? prev : { url: rawUrl, status: "loading" },
    );
    void resolveMediaProxyUrl(rawUrl).then((src) => {
      if (cancelled) return;
      setState(src ? { url: rawUrl, src, status: "ready" } : { url: rawUrl, status: "failed" });
    });
    return () => {
      cancelled = true;
    };
  }, [rawUrl, enabled, sizeBytes, nonce]);

  // Estado de outro URL nunca é mostrado durante o render da troca.
  let result: MediaUrlState = state.url === rawUrl ? state : initialState(rawUrl, sizeBytes, enabled);
  if (rawUrl && isMediaProxyUrl(rawUrl)) {
    const live = peekResolvedMediaUrl(rawUrl);
    if (live) result = { url: rawUrl, src: live, status: "ready" };
  }
  return { ...result, retry: () => setNonce((n) => n + 1) };
}
