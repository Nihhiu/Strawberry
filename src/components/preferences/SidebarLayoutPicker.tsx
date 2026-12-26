import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { useProfileStore } from "../../lib/profile";
import { AuroraFrame, AURORA_DIVIDER, MINI } from "./AppearanceThumbnail";

/**
 * Miniatura pequena e esquemática da app. O rail ameixa escuro mantém a
 * estrutura real: botão + search | navegação | mensagens, separados por linhas.
 */
export function SidebarWireframe({
  active = false,
  className,
}: {
  active?: boolean;
  className?: string;
}) {
  return (
    <AuroraFrame active={active} className={cn("h-[86px] w-[152px]", className)}>
      <div className="flex h-full w-full" style={{ backgroundColor: MINI.canvasLight }}>
        {/* Rail esquerdo: sempre ameixa escura, em ambos os temas */}
        <div
          className="flex w-[26%] shrink-0 flex-col gap-[2.5px] px-[5px] py-[5px]"
          style={{ backgroundColor: MINI.sidebarLight }}
        >
          {/* Botão primário & search */}
          <span className="h-[4px] w-[70%] rounded-pill bg-[#fbf7f4]/85" />
          <span className="aurora-wash h-[8px] w-full rounded-[3px]" />
          <span className="flex h-[6px] w-full items-center gap-[3px] rounded-[3px] border border-white/10 bg-white/[0.06] px-[3px]">
            <span className="size-[3px] shrink-0 rounded-full bg-white/40" />
            <span className="h-[2px] w-[65%] rounded-pill bg-white/35" />
          </span>

          <span aria-hidden className="my-[1px] h-px w-full bg-white/[0.12]" />

          {/* Botões de navegação */}
          <div className="flex flex-col gap-[2.5px]">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex h-[4px] items-center gap-[3px]">
                <span
                  className={cn(
                    "size-[3.5px] shrink-0 rounded-[1px]",
                    row === 0 ? "bg-berry" : "bg-white/35",
                  )}
                />
                <span
                  className={cn(
                    "h-[2.5px] rounded-pill",
                    row === 0 ? "w-[60%] bg-white/85" : "w-[50%] bg-white/40",
                  )}
                />
              </div>
            ))}
          </div>

          <span aria-hidden className="my-[1px] h-px w-full bg-white/[0.12]" />

          {/* Mensagens / Filtro + contador de não-lidas */}
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-[2px]">
              <span className="h-[2.5px] w-[36%] rounded-pill bg-white/35" />
              <span className="size-[2px] rotate-45 border-b border-r border-white/35" />
            </span>
            <span className="size-[2.5px] shrink-0 rounded-full bg-berry" />
          </div>
          <div className="flex flex-col gap-[2.5px]">
            {[0, 1].map((row) => (
              <div key={row} className="flex h-[5px] items-center gap-[3px]">
                <span
                  className={cn(
                    "size-[5px] shrink-0 rounded-full",
                    row === 0 ? "bg-[var(--accent-peach)]" : "bg-white/25",
                  )}
                />
                <span
                  className={cn(
                    "h-[2.5px] rounded-pill",
                    row === 0 ? "w-[68%] bg-white/80" : "w-[55%] bg-white/35",
                  )}
                />
              </div>
            ))}
          </div>
        </div>

        <div
          aria-hidden
          className="w-[2px] shrink-0 opacity-90"
          style={{ backgroundImage: AURORA_DIVIDER }}
        />

        {/* Área principal: cabeçalho, mensagens e composer */}
        <div className="flex min-w-0 flex-1 flex-col gap-[5px] p-[7px]">
          <div className="flex items-center gap-[4px] border-b border-[#efe5df] pb-[5px]">
            <span className="size-[7px] shrink-0 rounded-full bg-[var(--accent-peach)]" />
            <span className="h-[3.5px] w-[48%] rounded-pill bg-[#1c1518]/50" />
          </div>
          <div className="mt-auto space-y-[4px]">
            <span className="block h-[3px] w-[72%] rounded-pill bg-[#756b70]/30" />
            <span className="block h-[3px] w-[54%] rounded-pill bg-[#756b70]/25" />
          </div>
          <div className="h-[7px] w-full rounded-[4px] border border-[#efe5df] bg-white" />
        </div>
      </div>
    </AuroraFrame>
  );
}

/** Cartão compacto e selecionável do layout da sidebar. */
export function SidebarLayoutPicker({ hideLabel = false }: { hideLabel?: boolean }) {
  const { t } = useI18n();
  const layout = useProfileStore((s) => s.sidebarLayout);
  const setLayout = useProfileStore((s) => s.setSidebarLayout);
  const active = layout === "strawberry";

  return (
    <div className="space-y-2">
      {!hideLabel && <p className="text-[13px] font-semibold text-ink">{t("prefs.sidebarLabel")}</p>}
      <button
        type="button"
        aria-pressed={active}
        aria-label={t("prefs.sidebarSelected")}
        onClick={() => setLayout("strawberry")}
        className="focus-aura inline-flex flex-col items-center gap-2 rounded-[14px] p-1.5 transition-colors hover:bg-panel/60"
      >
        <SidebarWireframe active={active} />
        <span
          className={cn(
            "flex items-center gap-1 text-[12px] font-medium",
            active ? "text-ink" : "text-ink-muted",
          )}
        >
          {t("prefs.sidebarLayoutName")}
          {active && <Check className="size-3 text-berry" strokeWidth={2.5} aria-hidden />}
        </span>
      </button>
    </div>
  );
}
