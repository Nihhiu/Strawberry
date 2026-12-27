import { useEffect, useState } from "react";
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
 * O showcase de design continua acessível em `#/design`.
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

  // Clique numa notificação do SO: trazer a janela à frente e abrir a conversa.
  useEffect(() => {
    initOsNotificationClicks((cid) => {
      void import("@tauri-apps/api/window")
        .then(async (m) => {
          const w = m.getCurrentWindow();
          await w.show().catch(() => undefined);
          await w.setFocus().catch(() => undefined);
        })
        .catch(() => undefined);
      useAppStore.getState().selectConversation(cid);
    });
  }, []);
  const [mobileOpen, setMobileOpen] = useState(false);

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

  return (
      <div className="flex h-dvh overflow-hidden bg-canvas text-ink">
        {/* Desktop: sidebar fixa 288px, sempre visível */}
        <div className="hidden h-full w-[288px] shrink-0 md:block">
          <Sidebar />
        </div>

        {/* Mobile: sidebar como drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <button
              type="button"
              aria-label="Fechar conversas"
              className="absolute inset-0 bg-black/45"
              onClick={() => setMobileOpen(false)}
            />
            <div className="absolute left-0 top-0 h-full shadow-float">
              <Sidebar onCloseMobile={() => setMobileOpen(false)} />
            </div>
          </div>
        )}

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
