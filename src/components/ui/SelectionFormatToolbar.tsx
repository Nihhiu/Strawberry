import { useMemo, useRef } from "react";
import { Bold, Code, Italic, Strikethrough, TextQuote, type LucideIcon } from "lucide-react";
import { Popover } from "radix-ui";
import { cn } from "../../lib/cn";
import {
  getTextFormattingRules,
  TEXT_FORMATS,
  type TextFormat,
  type TextFormatting,
} from "../../lib/formatting";
import { Tooltip } from "./Tooltip";

const FORMAT_ICONS: Record<TextFormat, LucideIcon> = {
  bold: Bold,
  italic: Italic,
  strikethrough: Strikethrough,
  code: Code,
  quote: TextQuote,
};

export interface SelectionFormatAnchor {
  x: number;
  y: number;
  /** Caixa da seleção (viewport); se ausente ancora só no ponto. */
  width?: number;
  height?: number;
}

export type SelectionFormatToolbarProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Retângulo da seleção no ecrã; o popover fica centrado por cima. */
  anchorRect: SelectionFormatAnchor | null;
  formatting: TextFormatting;
  /** Formatos ativos na seleção atual (para `aria-pressed`). */
  activeFormats: TextFormat[];
  onFormat: (format: TextFormat) => void;
  /** Abertura por teclado (Shift+F10/Menu): foca o primeiro botão. */
  autoFocus?: boolean;
  label: string;
  formatLabel: (format: TextFormat) => string;
};

/**
 * Pequeno popover de formatação para texto selecionado no composer.
 * Usa a mesma bandeja escura do `MessageToolbar`, ancorado por cima da
 * seleção e mantém-se aberto para combinar formatos.
 */
export function SelectionFormatToolbar({
  open,
  onOpenChange,
  anchorRect,
  formatting,
  activeFormats,
  onFormat,
  autoFocus = false,
  label,
  formatLabel,
}: SelectionFormatToolbarProps) {
  const formats = useMemo(() => {
    const rules = getTextFormattingRules(formatting);
    return TEXT_FORMATS.filter((format) => rules[format] !== undefined);
  }, [formatting]);
  const virtualRef = useRef<{ getBoundingClientRect: () => DOMRect } | null>(null);
  const lastAnchorRef = useRef<SelectionFormatAnchor | null>(null);
  if (anchorRect) lastAnchorRef.current = anchorRect;
  const anchor = anchorRect ?? lastAnchorRef.current;
  virtualRef.current = {
    getBoundingClientRect: () => {
      const x = anchor?.x ?? 0;
      const y = anchor?.y ?? 0;
      const width = anchor?.width ?? 0;
      const height = anchor?.height ?? 0;
      return {
        x,
        y,
        width,
        height,
        top: y,
        left: x,
        right: x + width,
        bottom: y + height,
        toJSON: () => ({}),
      } as DOMRect;
    },
  };

  if (formats.length === 0) return null;

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Popover.Anchor virtualRef={virtualRef} />
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="center"
          sideOffset={10}
          collisionPadding={12}
          role="dialog"
          aria-label={label}
          className="overlay-popover z-[90] outline-none"
          onOpenAutoFocus={(event) => {
            if (!autoFocus) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            onOpenChange(false);
          }}
          onPointerDownOutside={() => onOpenChange(false)}
        >
          <div
            role="toolbar"
            aria-label={label}
            aria-orientation="horizontal"
            className="flex h-[38px] items-center gap-[7px] rounded-[13px] border border-white/10 bg-[#2a2025] pl-[7px] pr-[13px] shadow-[0_10px_26px_rgba(7,4,6,0.5)]"
          >
            {formats.map((format) => {
              const Icon = FORMAT_ICONS[format];
              const active = activeFormats.includes(format);
              const actionLabel = formatLabel(format);
              return (
                <Tooltip key={format} content={actionLabel} side="top" sideOffset={10}>
                  <button
                    type="button"
                    aria-label={actionLabel}
                    aria-pressed={active || undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onFormat(format)}
                    className={cn(
                      "focus-aura relative inline-flex h-[30px] w-10 shrink-0 items-center justify-center rounded-[9px] outline-none transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.96]",
                      active
                        ? "bg-[color-mix(in_srgb,#ff2d55_24%,transparent)] text-[#ff9aaf] hover:bg-[color-mix(in_srgb,#ff2d55_32%,transparent)]"
                        : "text-[#c9bfc3] hover:bg-white/[0.07] hover:text-[#fbf7f4]",
                    )}
                  >
                    <Icon className="size-4" strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </Tooltip>
              );
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
