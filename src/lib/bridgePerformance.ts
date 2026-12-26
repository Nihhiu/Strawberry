import { useCallback, useEffect, useRef } from "react";
import { usePerformanceSettings } from "./performanceSettings";

/**
 * Tempo de tolerância antes de suspender as bridges quando a janela fica
 * oculta/minimizada. 20s evita matar/rearrancar processos (e perder ligações
 * Signal/WhatsApp) num alt-tab rápido, mas liberta memória em segundo plano.
 */
export const BACKGROUND_SUSPEND_GRACE_MS = 20_000;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function invokeTauri(
  cmd: string,
  args: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      invoke(cmd, args).then(
        () => {
          clearTimeout(timer);
          resolve();
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
    return true;
  } catch (err) {
    console.warn(`[bridgePerformance] ${cmd} falhou:`, err);
    return false;
  }
}

/** Limita (ou deixa de limitar) a memória JVM do signal-cli no próximo arranque. */
export async function setSignalMemoryLimit(enabled: boolean): Promise<void> {
  await invokeTauri("set_signal_memory_limit", { enabled });
}

/** Pede ao núcleo Rust para suspender/retomar as bridges locais. */
export async function setBridgesSuspended(suspended: boolean): Promise<boolean> {
  return invokeTauri("set_bridges_suspended", { suspended });
}

/**
 * Integra os interruptores de desempenho dos bridges com o ciclo de vida da
 * janela:
 *  - `limitSignalMemory`: sincroniza `set_signal_memory_limit` com a store.
 *  - `suspendBridgesInBackground`: quando a app fica oculta (`visibilityState
 *    === "hidden"`) agenda a suspensão após `BACKGROUND_SUSPEND_GRACE_MS`;
 *    quando volta a ficar visível (ou o interruptor é desligado) retoma
 *    imediatamente. Devolve `resumeBridges` para a app esperar pela retoma
 *    antes de ressincronizar as contas (sem nunca bloquear para sempre).
 */
export function useBridgePerformance(): { resumeBridges: () => Promise<void> } {
  const suspendEnabled = usePerformanceSettings((s) => s.suspendBridgesInBackground);
  const limitSignalMemory = usePerformanceSettings((s) => s.limitSignalMemory);
  const suspendEnabledRef = useRef(suspendEnabled);
  suspendEnabledRef.current = suspendEnabled;

  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Estado que o backend tem (ou está a receber): true = suspenso.
  const suspendedRef = useRef(false);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current != null) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const enqueueSuspend = useCallback((suspended: boolean, force = false) => {
    const run = async () => {
      if (!force && suspendedRef.current === suspended) return;
      const ok = await setBridgesSuspended(suspended);
      if (ok || suspended) suspendedRef.current = suspended;
    };
    // Serializa invocações para suspender/retomar nunca chegarem fora de ordem.
    const next = queueRef.current.then(run, run);
    queueRef.current = next.catch(() => {});
    return next;
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null;
      if (document.visibilityState === "hidden" && suspendEnabledRef.current) {
        void enqueueSuspend(true);
      }
    }, BACKGROUND_SUSPEND_GRACE_MS);
  }, [clearHideTimer, enqueueSuspend]);

  const resumeBridges = useCallback(async () => {
    clearHideTimer();
    await enqueueSuspend(false);
  }, [clearHideTimer, enqueueSuspend]);

  // Sincroniza o limite de memória do Signal com o backend (sem UI).
  useEffect(() => {
    void setSignalMemoryLimit(limitSignalMemory);
  }, [limitSignalMemory]);

  // Listeners de visibilidade + limpeza no unmount.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (suspendEnabledRef.current) scheduleHide();
      } else {
        clearHideTimer();
        // Com o interruptor ligado força a retoma no backend mesmo que o
        // estado local ache que já não estava suspenso (ex.: webview
        // recarregada com bridges suspensas).
        if (suspendEnabledRef.current || suspendedRef.current) {
          void enqueueSuspend(false, suspendEnabledRef.current);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    // Ao montar: se visível e o interruptor está ligado, garante que o
    // backend não ficou suspenso de uma webview anterior; se oculto, agenda.
    if (document.visibilityState === "hidden") {
      if (suspendEnabledRef.current) scheduleHide();
    } else if (suspendEnabledRef.current) {
      void enqueueSuspend(false, true);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearHideTimer();
      // Nunca deixar bridges presas em suspenso ao desmontar/recarregar.
      if (suspendEnabledRef.current || suspendedRef.current) {
        void enqueueSuspend(false, suspendEnabledRef.current);
      }
    };
  }, [clearHideTimer, enqueueSuspend, scheduleHide]);

  // Ligar/desligar o interruptor: desligar retoma já; ligar oculto agenda.
  useEffect(() => {
    if (!suspendEnabled) {
      clearHideTimer();
      // Não-forçado: se houver uma suspensão em voo na fila, esta retoma
      // corre depois dela e vê o estado atualizado; sem nada suspenso não
      // chama o backend (default não mexe em nada).
      void enqueueSuspend(false);
    } else if (document.visibilityState === "hidden") {
      scheduleHide();
    }
  }, [suspendEnabled, clearHideTimer, enqueueSuspend, scheduleHide]);

  return { resumeBridges };
}
