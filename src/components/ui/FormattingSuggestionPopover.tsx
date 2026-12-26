import { useRef, type Ref } from "react";
import { Popover } from "radix-ui";
import { Keycap } from "./Keycap";

interface FormattingSuggestionPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchorPoint: { x: number; y: number } | null;
  getAnchorPoint?: () => { x: number; y: number } | null;
  label: string;
  title?: string;
  primaryLabel: string;
  onPrimary: () => void;
  primaryButtonRef?: Ref<HTMLButtonElement>;
  restoreFocus?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

/**
 * Hint de formatação do composer: mesma linguagem visual do popover do
 * spellcheck (painel adaptativo, seta, linha de ação e keycap do atalho).
 */
export function FormattingSuggestionPopover({
  open,
  onOpenChange,
  anchorPoint,
  getAnchorPoint,
  label,
  title,
  primaryLabel,
  onPrimary,
  primaryButtonRef,
  restoreFocus,
  secondaryLabel,
  onSecondary,
}: FormattingSuggestionPopoverProps) {
  const virtualRef = useRef<{ getBoundingClientRect: () => DOMRect } | null>(null);
  const point = getAnchorPoint?.() ?? anchorPoint;
  if (!point) return null;
  virtualRef.current = {
    getBoundingClientRect: () => {
      const current = getAnchorPoint?.() ?? anchorPoint ?? point;
      const x = current?.x ?? 0;
      const y = current?.y ?? 0;
      return {
        x,
        y,
        width: 0,
        height: 0,
        top: y,
        left: x,
        right: x,
        bottom: y,
        toJSON: () => ({}),
      } as DOMRect;
    },
  };

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Popover.Anchor virtualRef={virtualRef as never} />
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="center"
          sideOffset={8}
          collisionPadding={12}
          role="dialog"
          aria-label={label}
          className="overlay-popover pointer-events-auto z-[95] w-[230px] max-w-[calc(100vw-24px)] rounded-[15px] border border-line bg-panel p-1 text-ink shadow-float outline-none"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            onOpenChange(false);
            restoreFocus?.();
          }}
          onPointerDownOutside={() => onOpenChange(false)}
          onMouseDown={(event) => event.preventDefault()}
        >
          <Popover.Arrow width={10} height={5} className="fill-panel" />
          <div className="flex w-full flex-col gap-0.5">
            {title ? (
              <span className="px-2.5 pt-1 text-[11.5px] font-medium leading-snug text-ink-muted">
                {title}
              </span>
            ) : null}
            <button
              ref={primaryButtonRef}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onKeyDown={(event) => {
                if (event.key !== "Tab") return;
                event.preventDefault();
                onPrimary();
              }}
              onClick={onPrimary}
              className="focus-aura flex min-h-7 w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1 text-left text-[12.5px] font-medium leading-none text-ink outline-none transition-colors duration-100 hover:bg-inset"
            >
              <span>{primaryLabel}</span>
              <Keycap
                variant="soft"
                className="h-[18px] min-w-0 rounded-[5px] px-1.5 text-[9px] font-medium"
              >
                Tab
              </Keycap>
            </button>
            {secondaryLabel && onSecondary ? (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={onSecondary}
                className="focus-aura flex min-h-7 w-full items-center gap-2 rounded-[8px] px-2 py-1 text-left text-[11.5px] font-medium leading-none text-ink-secondary outline-none transition-colors duration-100 hover:bg-inset hover:text-ink"
              >
                {secondaryLabel}
              </button>
            ) : null}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
