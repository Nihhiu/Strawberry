import { useEffect, useRef, useState } from "react";
import { Toaster } from "sonner";
import { cn } from "../../lib/cn";
import { useResolvedTheme } from "../../lib/theme-provider";
import { useAppStore } from "../../lib/store";
import { useThickCaret } from "../../lib/useThickCaret";
import { useTypingGlow } from "../../lib/useTypingGlow";
import { LiquidOpticsDefs } from "../ui/RefractiveGlass";
import { TooltipProvider } from "../ui/Tooltip";
import { ConversationView } from "./ConversationView";
import { SettingsDialog } from "./ExtensionsPanel";
import { Sidebar } from "./Sidebar";

/**
 * App real (Kitchen Sink): sidebar escura 288px + conversa.
 * A sidebar colapsa para dar toda a largura à conversa (o botão de expandir
 * vive no cabeçalho da conversa); em mobile continua a ser um drawer.
 * O showcase de design continua acessível em `#/design`.
 */
export function DesktopApp() {
  useTypingGlow();
  useThickCaret();
  const resolved = useResolvedTheme();
  const selectedId = useAppStore((s) => s.selectedId);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const prevCollapsedRef = useRef(sidebarCollapsed);

  // Mantém o foco num controlo visível ao colapsar/expandir: o botão que
  // acabou de desaparecer nunca deixa o teclado "perdido" no body. Comparar
  // com o valor anterior evita focar no mount (incl. duplo efeito do StrictMode).
  useEffect(() => {
    if (prevCollapsedRef.current === sidebarCollapsed) return;
    prevCollapsedRef.current = sidebarCollapsed;
    const frame = window.requestAnimationFrame(() => {
      const selector = sidebarCollapsed
        ? '[data-sidebar-toggle="expand"]'
        : '[data-sidebar-toggle="collapse"]';
      document.querySelector<HTMLElement>(selector)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [sidebarCollapsed]);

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
    <TooltipProvider delayDuration={220} skipDelayDuration={140}>
      <div className="flex h-dvh overflow-hidden bg-canvas text-ink">
        <LiquidOpticsDefs />

        {/* Desktop: sidebar fixa 288px, colapsável */}
        <div
          aria-hidden={sidebarCollapsed || undefined}
          inert={sidebarCollapsed || undefined}
          className={cn(
            "hidden h-full shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-out md:block",
            sidebarCollapsed ? "w-0 opacity-0" : "w-[288px] opacity-100",
          )}
        >
          <div className="h-full w-[288px]">
            <Sidebar onCollapse={() => setSidebarCollapsed(true)} />
          </div>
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
          key={selectedId}
          onOpenMobile={() => setMobileOpen(true)}
          showExpandSidebar={sidebarCollapsed}
          onExpandSidebar={() => setSidebarCollapsed(false)}
        />
        <SettingsDialog />
      </div>
      <Toaster
        theme={resolved}
        position="bottom-right"
        offset={{ bottom: 112, right: 28 }}
        mobileOffset={{ bottom: 184, right: 12, left: 12 }}
        toastOptions={{
          style: {
            background: "var(--surface-panel)",
            border: "1px solid var(--border-soft)",
            color: "var(--text-primary)",
            borderRadius: "16px",
            boxShadow: "var(--shadow-float)",
            fontFamily: "var(--font-sans)",
          },
        }}
      />
    </TooltipProvider>
  );
}
