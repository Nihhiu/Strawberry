import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore } from "../../lib/store";
import { BootSplash } from "./BootSplash";
import { ConversationView } from "./ConversationView";
import { SettingsDialog } from "./ExtensionsPanel";
import { Sidebar } from "./Sidebar";
import { initOsNotificationClicks } from "../../lib/notifications";
import { useAppBadge } from "../../lib/appBadge";
import { useScheduledSender } from "../../lib/useScheduledSender";
import { usePendingSender } from "../../lib/usePendingSender";
import { useBridgePerformance } from "../../lib/bridgePerformance";

/**
 * App real (Kitchen Sink): sidebar escura 288px fixa + conversa.
 * A sidebar não pode ser fechada/recolhida no desktop; em mobile continua a
 * ser um drawer de navegação.
 */
export function DesktopApp() {
  const setExtensionsOpen = useAppStore((s) => s.setExtensionsOpen);
  const syncConnectedAccounts = useAppStore((s) => s.syncConnectedAccounts);
  const refreshInstalledExtensionManifests = useAppStore(
    (s) => s.refreshInstalledExtensionManifests,
  );

  // Relê os manifestos instalados no disco (campos novos como `formatting`
  // passam a valer sem reinstalar a extensão).
  useEffect(() => {
    void refreshInstalledExtensionManifests();
  }, [refreshInstalledExtensionManifests]);

  // Entrega local dos agendados enquanto a app está aberta (e recupera os
  // que ficaram dentro da janela de tolerância durante o fecho).
  useScheduledSender();
  // Contagem e entrega dos envios pendentes (anular envio / juntar envio).
  usePendingSender();
  // Número de não lidas no ícone da app (taskbar / dock / launcher).
  useAppBadge();
  // Interruptores opt-in de desempenho dos bridges (suspender em segundo
  // plano / limitar memória do signal-cli). Sem efeito com os defaults.
  const { resumeBridges } = useBridgePerformance();

  // Voltar à app (foco ou visibilidade) = retomar bridges se estavam
  // suspensas e ressincronizar as contas ligadas: cobre o tempo em que a
  // janela esteve minimizada/atrás, com eventos que o push pode ter perdido.
  // Debounced/coalescido na store.
  useEffect(() => {
    const syncAfterResume = () => {
      void resumeBridges()
        .catch(() => undefined)
        .finally(() => syncConnectedAccounts());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") syncAfterResume();
    };
    const onFocus = () => syncAfterResume();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [syncConnectedAccounts, resumeBridges]);

  // Clique em notificação mostrada em background (sem janela viva): o Rust
  // guardou a conversa como pendente antes de recriar esta janela — consumi-la
  // uma vez ao montar e abrir essa conversa.
  useEffect(() => {
    void invoke<string | null>("take_pending_conversation")
      .then((cid) => {
        if (cid) useAppStore.getState().selectConversation(cid);
      })
      .catch(() => undefined);
  }, []);

  // Clique numa notificação do SO: trazer a janela à frente e abrir a conversa.
  useEffect(() => {
    initOsNotificationClicks((cid) => {
      void import("@tauri-apps/api/window")
        .then(async (m) => {
          const w = m.getCurrentWindow();
          await w.unminimize().catch(() => undefined);
          await w.show().catch(() => undefined);
          await w.setFocus().catch(() => undefined);
        })
        .catch(() => undefined);
      useAppStore.getState().selectConversation(cid);
    });
  }, []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const reduceMotion = useReducedMotion() ?? false;

  // O drawer mobile nunca deve ficar aberto ao passar para desktop.
  useEffect(() => {
    if (!mobileOpen) return;
    const media = window.matchMedia("(min-width: 768px)");
    const onChange = () => {
      if (media.matches) setMobileOpen(false);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [mobileOpen]);

  // Escape fecha o drawer (o backdrop e o botão X continuam a ser as vias
  // principais em toque).
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Escape fecha primeiro a camada de cima (popover/menu aberto dentro do
      // drawer); só fecha o drawer quando não há nenhuma aberta.
      if (
        document.querySelector(
          '[data-radix-popper-content-wrapper], [role="menu"], [role="listbox"]',
        )
      ) {
        return;
      }
      setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  return (
      <div className="flex h-dvh overflow-hidden bg-canvas pt-[var(--safe-top)] text-ink">
        {/* Desktop: sidebar fixa 288px, sempre visível */}
        <div className="hidden h-full w-[288px] shrink-0 md:block">
          <Sidebar />
        </div>

        {/* Mobile: sidebar como drawer. Entra/sai com slide a partir da
            esquerda + fade do backdrop; com movimento reduzido fica só um
            fade curto. O painel tem largura limitada para deixar sempre uma
            faixa de backdrop tocável mesmo em ecrãs de 320px. */}
        <AnimatePresence>
          {mobileOpen && (
            <motion.div
              key="mobile-drawer"
              className="fixed inset-0 z-40 md:hidden"
              initial={false}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: reduceMotion ? 0.12 : 0.18, ease: "easeIn" } }}
            >
              <motion.button
                type="button"
                aria-label="Fechar conversas"
                className="absolute inset-0 bg-black/45"
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0.12 : 0.22, ease: "easeOut" }}
                onClick={() => setMobileOpen(false)}
              />
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Conversas"
                className="mobile-drawer absolute inset-y-0 left-0 w-[min(288px,calc(100vw-48px))] overflow-hidden bg-sidebar pb-[var(--safe-bottom)] pl-[var(--safe-left)] pt-[var(--safe-top)] shadow-float will-change-transform"
                initial={reduceMotion ? { opacity: 0 } : { x: "-100%" }}
                animate={reduceMotion ? { opacity: 1 } : { x: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { x: "-100%" }}
                transition={
                  reduceMotion
                    ? { duration: 0.14, ease: "easeOut" }
                    : { type: "spring", stiffness: 420, damping: 40, mass: 0.85 }
                }
              >
                <Sidebar onCloseMobile={() => setMobileOpen(false)} />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <ConversationView
          onOpenMobile={() => setMobileOpen(true)}
          onOpenSettings={() => {
            setMobileOpen(false);
            setExtensionsOpen(true);
          }}
        />
        <SettingsDialog />
        <BootSplash />
      </div>
  );
}
