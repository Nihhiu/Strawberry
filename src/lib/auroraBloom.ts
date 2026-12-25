import { useSyncExternalStore } from "react";

export type AuroraBloomKind = "send" | "edit" | "receipt";

export interface AuroraBloomEntry {
  id: string;
  key: string;
  kind: AuroraBloomKind;
  /** O momento de envio/edição pede a Aurora Lens transitória (Phase 2). */
  lens: boolean;
  seq: number;
  startedAt: number;
}

/**
 * Controlador de bloom único: só pode existir uma Aurora bloom ativa de cada
 * vez. Um pedido novo substitui (e descarta) o anterior — bursts rápidos nunca
 * empilham camadas. O timer é limpo/substituído em cada pedido e expira
 * sozinho; componentes podem libertar o seu bloom ao desmontar.
 */
let active: AuroraBloomEntry | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function clearTimer() {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function requestAuroraBloom(request: {
  key: string;
  kind: AuroraBloomKind;
  lens?: boolean;
  durationMs?: number;
}): number {
  // Reduced motion: sem bloom, sem lens, sem timers.
  if (prefersReducedMotion()) return 0;
  clearTimer();
  const entry: AuroraBloomEntry = {
    id: `${request.kind}:${request.key}`,
    key: request.key,
    kind: request.kind,
    lens: Boolean(request.lens),
    seq: ++seq,
    startedAt: typeof performance !== "undefined" ? performance.now() : Date.now(),
  };
  active = entry;
  emit();
  const duration =
    request.durationMs ??
    (request.kind === "receipt" ? 200 : request.kind === "edit" ? 250 : 230);
  timer = setTimeout(() => {
    if (active?.seq === entry.seq) {
      active = null;
      timer = undefined;
      emit();
    }
  }, duration);
  return entry.seq;
}

export function releaseAuroraBloom(key: string, kind: AuroraBloomKind): void {
  if (active?.key !== key || active.kind !== kind) return;
  clearTimer();
  active = null;
  emit();
}

export function clearAuroraBloom(): void {
  clearTimer();
  if (active) {
    active = null;
    emit();
  }
}

export function getActiveAuroraBloom(): AuroraBloomEntry | null {
  return active;
}

function subscribeAuroraBloom(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Devolve o bloom ativo se pertencer a `key` (e opcionalmente `kind`). */
export function useActiveAuroraBloom(
  key: string,
  kind?: AuroraBloomKind,
): AuroraBloomEntry | null {
  const entry = useSyncExternalStore(
    subscribeAuroraBloom,
    getActiveAuroraBloom,
    () => null,
  );
  if (!entry) return null;
  if (entry.key !== key) return null;
  if (kind !== undefined && entry.kind !== kind) return null;
  return entry;
}
