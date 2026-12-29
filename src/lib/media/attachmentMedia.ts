import type { Message } from "../providers/types";

/**
 * Media lazy das bridges stdio (Bridge v1.7, feature `media.file`).
 *
 * As mensagens chegam com URLs sintéticas `sbmedia://<conta>/<mediaId>` em vez
 * de data URLs: nada é descarregado durante listMessages/sync. Quando um
 * componente visível pede a URL, o resolver pede `getMediaFile` à bridge
 * (que devolve um caminho relativo dentro de `session/media/`), manda o Rust
 * copiar o ficheiro para a cache da app (`stage_bridge_media`) e devolve uma
 * URL `asset://` local. Nunca há bytes/base64 em JSON-RPC nem no estado.
 */
export const MEDIA_PROXY_PREFIX = "sbmedia://";
export const MAX_LAZY_MEDIA_BYTES = 256 * 1024 * 1024;

const RESOLVED_MAX_ENTRIES = 512;
const resolved = new Map<string, string>();
const inFlight = new Map<string, Promise<string | undefined>>();
const warnedFailures = new Set<string>();

export function isMediaProxyUrl(url: string | undefined): boolean {
  return !!url && url.startsWith(MEDIA_PROXY_PREFIX);
}

export function mediaProxyUrl(accountId: string, url: string | undefined): string | undefined {
  if (!url) return undefined;
  const match = url.match(/^\/media\/(.+)$/);
  if (!match) return url;
  return `${MEDIA_PROXY_PREFIX}${encodeURIComponent(accountId)}/${encodeURIComponent(match[1])}`;
}

export function parseMediaProxyUrl(url: string): { accountId: string; mediaId: string } | null {
  if (!isMediaProxyUrl(url)) return null;
  const rest = url.slice(MEDIA_PROXY_PREFIX.length);
  const slash = rest.indexOf("/");
  if (slash <= 0) return null;
  try {
    const accountId = decodeURIComponent(rest.slice(0, slash));
    const mediaId = decodeURIComponent(rest.slice(slash + 1));
    if (!accountId || !mediaId) return null;
    return { accountId, mediaId };
  } catch {
    return null;
  }
}

export function rewriteMessageMediaUrls(accountId: string, message: Message): Message {
  if (!message.attachments?.length) return message;
  let changed = false;
  const attachments = message.attachments.map((attachment) => {
    const next = mediaProxyUrl(accountId, attachment.url);
    if (next === attachment.url) return attachment;
    changed = true;
    return { ...attachment, url: next };
  });
  return changed ? { ...message, attachments } : message;
}

export function peekResolvedMediaUrl(url: string): string | undefined {
  const hit = resolved.get(url);
  if (hit === undefined) return undefined;
  resolved.delete(url);
  resolved.set(url, hit);
  return hit;
}

function rememberResolved(url: string, value: string): void {
  resolved.delete(url);
  resolved.set(url, value);
  while (resolved.size > RESOLVED_MAX_ENTRIES) {
    const oldest = resolved.keys().next().value;
    if (oldest === undefined) break;
    resolved.delete(oldest);
  }
}

export function resolveMediaProxyUrl(url: string): Promise<string | undefined> {
  const cached = peekResolvedMediaUrl(url);
  if (cached !== undefined) return Promise.resolve(cached);
  const existing = inFlight.get(url);
  if (existing) return existing;
  const parsed = parseMediaProxyUrl(url);
  if (!parsed) return Promise.resolve(undefined);
  const task = (async () => {
    try {
      const core = await import("@tauri-apps/api/core");
      const meta = await core.invoke<{
        path?: string;
        contentType?: string;
        sizeBytes?: number;
      }>("bridge_rpc", {
        id: parsed.accountId,
        method: "getMediaFile",
        params: { id: parsed.mediaId },
      });
      if (!meta?.path) return undefined;
      if (meta.sizeBytes != null && meta.sizeBytes > MAX_LAZY_MEDIA_BYTES) return undefined;
      const staged = await core.invoke<{ path?: string; version?: number }>("stage_bridge_media", {
        accountId: parsed.accountId,
        relativePath: meta.path,
      });
      if (!staged?.path) return undefined;
      const base = core.convertFileSrc(staged.path);
      const out = staged.version != null ? `${base}${base.includes("?") ? "&" : "?"}v=${staged.version}` : base;
      rememberResolved(url, out);
      return out;
    } catch (error) {
      if (!warnedFailures.has(url)) {
        warnedFailures.add(url);
        console.warn(`[media] falha ao resolver ${parsed.mediaId} da conta ${parsed.accountId}`, error);
      }
      return undefined;
    } finally {
      inFlight.delete(url);
    }
  })();
  inFlight.set(url, task);
  return task;
}

export function clearResolvedMediaUrls(runtimeId?: string): void {
  if (runtimeId === undefined) {
    resolved.clear();
    inFlight.clear();
    warnedFailures.clear();
    return;
  }
  const prefix = `${MEDIA_PROXY_PREFIX}${encodeURIComponent(runtimeId)}/`;
  for (const key of Array.from(resolved.keys())) {
    if (key.startsWith(prefix)) resolved.delete(key);
  }
  for (const key of Array.from(inFlight.keys())) {
    if (key.startsWith(prefix)) inFlight.delete(key);
  }
  for (const key of Array.from(warnedFailures)) {
    if (key.startsWith(prefix)) warnedFailures.delete(key);
  }
}
