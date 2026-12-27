import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { normalizeChatLayout, useChatLayoutSettings, type ChatLayout } from "../../lib/chatLayoutSettings";
import { useI18n } from "../../lib/i18n";
import { AuroraFrame, MINI } from "./AppearanceThumbnail";

/** Miniatura das bolhas: a minha à direita (berry), a recebida à esquerda. */
function BubblesWireframe({ active = false }: { active?: boolean }) {
  return (
    <AuroraFrame active={active} className="h-[86px] w-[152px]">
      <div className="flex h-full w-full flex-col justify-end gap-[6px] p-[10px]" style={{ backgroundColor: MINI.canvasLight }}>
        <span className="block w-[58%] space-y-[4px] rounded-[8px] rounded-bl-[3px] border border-[#efe5df] bg-white p-[6px]">
          <span className="block h-[3px] w-[85%] rounded-pill bg-[#756b70]/40" />
          <span className="block h-[3px] w-[60%] rounded-pill bg-[#756b70]/30" />
        </span>
        <span className="block w-[52%] self-end space-y-[4px] rounded-[8px] rounded-br-[3px] bg-[var(--accent-berry)] p-[6px]">
          <span className="block h-[3px] w-[80%] rounded-pill bg-white/80" />
          <span className="block h-[3px] w-[55%] rounded-pill bg-white/60" />
        </span>
      </div>
    </AuroraFrame>
  );
}

/** Miniatura estilo Discord: avatar + nome + data, e continuação sem avatar. */
function DiscordWireframe({ active = false }: { active?: boolean }) {
  return (
    <AuroraFrame active={active} className="h-[86px] w-[152px]">
      <div className="flex h-full w-full flex-col gap-[10px] p-[10px]" style={{ backgroundColor: MINI.canvasDark }}>
        <div className="flex gap-[7px]">
          <span className="size-[15px] shrink-0 rounded-full bg-[var(--accent-peach)]" />
          <span className="min-w-0 flex-1 space-y-[4px] pt-[1px]">
            <span className="flex items-center gap-[5px]">
              <span className="block h-[4px] w-[34%] rounded-pill bg-white/85" />
              <span className="block h-[3px] w-[18%] rounded-pill bg-white/35" />
            </span>
            <span className="block h-[3px] w-[82%] rounded-pill bg-white/45" />
            <span className="block h-[3px] w-[64%] rounded-pill bg-white/35" />
          </span>
        </div>
        <div className="flex gap-[7px]">
          <span className="flex w-[15px] shrink-0 justify-center pt-[1px]">
            <span className="block h-[3px] w-[11px] rounded-pill bg-white/30" />
          </span>
          <span className="min-w-0 flex-1 space-y-[4px]">
            <span className="block h-[3px] w-[74%] rounded-pill bg-white/45" />
            <span className="block h-[3px] w-[48%] rounded-pill bg-white/35" />
          </span>
        </div>
      </div>
    </AuroraFrame>
  );
}

/** Cartões selecionáveis da aparência das mensagens (bolhas ou estilo Discord). */
export function ChatLayoutPicker({ hideLabel = false }: { hideLabel?: boolean }) {
  const { t } = useI18n();
  const chatLayout = useChatLayoutSettings((s) => s.chatLayout);
  const setChatLayout = useChatLayoutSettings((s) => s.setChatLayout);

  const options: { value: ChatLayout; label: string; selectedLabel: string; wireframe: (active: boolean) => React.ReactNode }[] = [
    {
      value: "bubbles",
      label: t("prefs.chatLayoutBubbles"),
      selectedLabel: t("prefs.chatLayoutBubblesSelected"),
      wireframe: (active) => <BubblesWireframe active={active} />,
    },
    {
      value: "discord",
      label: t("prefs.chatLayoutDiscord"),
      selectedLabel: t("prefs.chatLayoutDiscordSelected"),
      wireframe: (active) => <DiscordWireframe active={active} />,
    },
  ];

  return (
    <div className="space-y-2">
      {!hideLabel && <p className="text-[13px] font-semibold text-ink">{t("prefs.chatLayoutLabel")}</p>}
      <div role="group" aria-label={t("prefs.chatLayoutLabel")} className="flex flex-wrap gap-3">
        {options.map((option) => {
          const active = normalizeChatLayout(chatLayout) === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              aria-label={option.selectedLabel}
              onClick={() => setChatLayout(option.value)}
              className="focus-aura inline-flex flex-col items-center gap-2 rounded-[14px] p-1.5 transition-colors hover:bg-panel/60"
            >
              {option.wireframe(active)}
              <span
                className={cn(
                  "flex items-center gap-1 text-[12px] font-medium",
                  active ? "text-ink" : "text-ink-muted",
                )}
              >
                {option.label}
                {active && <Check className="size-3 text-berry" strokeWidth={2.5} aria-hidden />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
