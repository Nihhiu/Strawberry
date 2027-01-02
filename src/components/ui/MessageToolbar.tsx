import {
  Children,
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type Ref,
} from "react";
import type { LucideIcon } from "lucide-react";
import { Popover } from "radix-ui";
import { cn } from "../../lib/cn";
import { Tooltip } from "./Tooltip";

export type ToolbarAction = {
  id: string;
  label: string;
  icon: LucideIcon;
  onSelect?: () => void;
  active?: boolean;
  disabled?: boolean;
  /** Mantém o toolbar aberto depois de selecionar a ação (ex.: fixar/desafixar). */
  keepOpen?: boolean;
  tone?: "default" | "danger";
  /** First click arms the action (confirm copy + colour), second click runs onSelect. */
  confirm?: { label: string; durationMs?: number };
};

export type MessageToolbarTrigger = "hover" | "context-menu" | "click" | "keyboard";

export type MessageToolbarProps = {
  actions: ToolbarAction[];
  /** Single anchor element (e.g. a message bubble). Receives hover/context/keyboard handlers. */
  children: ReactElement;
  label?: string;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
  /** Defaults to hover + right-click + keyboard (Shift+F10 / ContextMenu). */
  trigger?: MessageToolbarTrigger[];
  openDelay?: number;
  closeDelay?: number;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  contentClassName?: string;
};

type AnchorProps = {
  ref?: Ref<HTMLElement>;
  onPointerEnter?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLElement>) => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void;
  onClick?: (event: ReactMouseEvent<HTMLElement>) => void;
  tabIndex?: number;
  "aria-haspopup"?: "dialog";
  "aria-expanded"?: boolean;
  "aria-controls"?: string;
};

type OpenReason = "hover" | "context" | "click" | "keyboard";

const DEFAULT_TRIGGERS: MessageToolbarTrigger[] = ["hover", "context-menu", "keyboard"];

/**
 * Reusable action popover, modelled on Penpot's "Message toolbar" (dark berry
 * tray, 40×30px icon targets, 7px gaps) with "Tooltip / Reply" hover details.
 *
 * Timing contract:
 * - Hover opens after `openDelay` (mouse/pen only) and closes `closeDelay`
 *   after leaving both the anchor and the toolbar, so the pointer can cross
 *   the gap. Touch ignores hover.
 * - Right-click, keyboard (Shift+F10 / ContextMenu) and optional click stay
 *   pinned until an action is chosen, Escape is pressed, or the user clicks
 *   outside. Right-clicking while the hover toolbar is open pins it and
 *   re-anchors the popover at the pointer point (like a context menu);
 *   hover/keyboard/click stay anchored to the bubble edge.
 * - Portals to document.body, flips at viewport edges and never steals focus
 *   from the composer on pointer open (keyboard open focuses the first action).
 */
export function MessageToolbar({
  actions,
  children,
  label = "Message actions",
  align = "end",
  side = "top",
  sideOffset = 8,
  trigger = DEFAULT_TRIGGERS,
  openDelay = 120,
  closeDelay = 160,
  open,
  defaultOpen = false,
  onOpenChange,
  contentClassName,
}: MessageToolbarProps) {
  const isControlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = isControlled ? open : uncontrolledOpen;
  // Radix Popover (positioning + portal + dismissable/focus layers) only
  // mounts after the first open. Rows that are never hovered/focused keep
  // only the lightweight anchor handlers; after first open the root stays
  // mounted so the close animation still plays through Presence.
  const [everOpened, setEverOpened] = useState(() => isOpen);

  const [armedId, setArmedId] = useState<string | null>(null);
  // Ponto do clique direito: quando aberto por context-menu, o popover é
  // ancorado aqui (elemento virtual 0×0) em vez da bolha.
  const [contextPoint, setContextPoint] = useState<{ x: number; y: number } | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  // Último tipo de ponteiro que iniciou a interação na bolha: permite
  // distinguir um toque (abre a toolbar em touch) de um clique de rato
  // (continua inerte, como no desktop).
  const lastPointerTypeRef = useRef<string | null>(null);
  const virtualAnchorRef = useRef<{ getBoundingClientRect: () => DOMRect } | null>(null);
  const contentId = useId();
  const openReasonRef = useRef<OpenReason>("hover");
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  const armedIdRef = useRef<string | null>(null);
  const restoreFocusRef = useRef(false);

  const clearOpenTimer = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  };

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const clearTimers = () => {
    clearOpenTimer();
    clearCloseTimer();
  };

  const clearConfirmTimer = () => {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
  };

  const disarm = () => {
    clearConfirmTimer();
    if (armedIdRef.current !== null) {
      armedIdRef.current = null;
      setArmedId(null);
    }
  };

  useEffect(
    () => () => {
      clearTimers();
      clearConfirmTimer();
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) disarm();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) setEverOpened(true);
  }, [isOpen]);

  const setOpenState = (next: boolean) => {
    if (next) setEverOpened(true);
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const show = (reason: OpenReason, delay = 0) => {
    clearCloseTimer();
    if (isOpen) {
      openReasonRef.current = reason;
      return;
    }
    if (delay > 0) {
      clearOpenTimer();
      openTimerRef.current = window.setTimeout(() => {
        openTimerRef.current = null;
        openReasonRef.current = reason;
        restoreFocusRef.current = reason === "keyboard";
        setOpenState(true);
      }, delay);
      return;
    }
    clearOpenTimer();
    openReasonRef.current = reason;
    restoreFocusRef.current = reason === "keyboard";
    setOpenState(true);
  };

  const hide = () => {
    clearTimers();
    disarm();
    setOpenState(false);
  };

  const scheduleHoverClose = () => {
    if (!isOpen || armedIdRef.current !== null || openReasonRef.current !== "hover") return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (openReasonRef.current === "hover" && armedIdRef.current === null) setOpenState(false);
    }, closeDelay);
  };

  const anchor = Children.only(children) as ReactElement<AnchorProps>;
  const anchorProps = anchor.props;

  const handleAnchorPointerEnter = (event: ReactPointerEvent<HTMLElement>) => {
    anchorProps.onPointerEnter?.(event);
    if (event.defaultPrevented || event.pointerType === "touch") return;
    anchorRef.current = event.currentTarget;
    clearCloseTimer();
    if (!trigger.includes("hover") || isOpen) return;
    show("hover", openDelay);
  };

  const handleAnchorPointerLeave = (event: ReactPointerEvent<HTMLElement>) => {
    anchorProps.onPointerLeave?.(event);
    if (event.defaultPrevented || event.pointerType === "touch") return;
    clearOpenTimer();
    scheduleHoverClose();
  };

  const handleAnchorPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    anchorProps.onPointerDown?.(event);
    lastPointerTypeRef.current = event.pointerType;
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    anchorProps.onContextMenu?.(event);
    if (event.defaultPrevented || !trigger.includes("context-menu")) return;
    event.preventDefault();
    anchorRef.current = event.currentTarget;
    clearTimers();
    openReasonRef.current = "context";
    restoreFocusRef.current = false;
    setContextPoint({ x: event.clientX, y: event.clientY });
    if (!isOpen) setOpenState(true);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    anchorProps.onKeyDown?.(event);
    if (event.defaultPrevented || !trigger.includes("keyboard")) return;
    const isContextKey = event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
    if (!isContextKey) return;
    event.preventDefault();
    anchorRef.current = event.currentTarget;
    clearTimers();
    openReasonRef.current = "keyboard";
    restoreFocusRef.current = true;
    if (!isOpen) setOpenState(true);
  };

  const handleClick = (event: ReactMouseEvent<HTMLElement>) => {
    anchorProps.onClick?.(event);
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    // Elementos interativos dentro da bolha (links, botões, inputs, etc.)
    // seguem o comportamento nativo e não abrem a toolbar.
    if (
      target?.closest(
        'a, button, input, textarea, select, label, summary, [role="button"], [role="link"], [contenteditable="true"]',
      )
    ) {
      return;
    }
    // Em touch/pen um toque na bolha abre a toolbar (não há hover nem
    // right-click fiável). Em desktop o clique simples continua inerte.
    const native = event.nativeEvent as MouseEvent & {
      sourceCapabilities?: { firesTouchEvents?: boolean };
    };
    const touchTap =
      lastPointerTypeRef.current === "touch" ||
      lastPointerTypeRef.current === "pen" ||
      native.sourceCapabilities?.firesTouchEvents === true;
    if (!trigger.includes("click") && !touchTap) {
      // Keep plain message clicks inert (no implicit trigger toggle).
      event.preventDefault();
      return;
    }
    anchorRef.current = event.currentTarget;
    openReasonRef.current = "click";
    if (isOpen) hide();
    else show("click");
  };

  const handlePopoverOpenChange = (next: boolean) => {
    clearTimers();
    if (!next) disarm();
    if (next) {
      restoreFocusRef.current = openReasonRef.current === "keyboard";
    }
    setOpenState(next);
  };

  const handleAction = (action: ToolbarAction) => {
    const focusBefore = document.activeElement;
    action.onSelect?.();
    // If an action deliberately moved focus (e.g. Reply → composer), keep it.
    if (document.activeElement !== focusBefore) restoreFocusRef.current = false;
    if (!action.keepOpen) hide();
  };

  const armAction = (action: ToolbarAction) => {
    const durationMs = action.confirm?.durationMs ?? 3000;
    clearCloseTimer();
    clearConfirmTimer();
    armedIdRef.current = action.id;
    setArmedId(action.id);
    confirmTimerRef.current = window.setTimeout(() => {
      confirmTimerRef.current = null;
      armedIdRef.current = null;
      setArmedId(null);
    }, durationMs);
  };

  const handleActionClick = (action: ToolbarAction) => {
    if (action.confirm && armedIdRef.current !== action.id) {
      armAction(action);
      return;
    }
    disarm();
    handleAction(action);
  };

  const anchorRefProp = anchorProps.ref;
  const setAnchorNode = useCallback(
    (node: HTMLElement | null) => {
      anchorRef.current = node;
      if (typeof anchorRefProp === "function") anchorRefProp(node);
      else if (anchorRefProp && typeof anchorRefProp === "object") {
        (anchorRefProp as { current: HTMLElement | null }).current = node;
      }
    },
    [anchorRefProp],
  );

  const composedAnchor = cloneElement(anchor, {
    ref: setAnchorNode,
    tabIndex: anchorProps.tabIndex ?? 0,
    "aria-haspopup": "dialog",
    "aria-expanded": isOpen,
    "aria-controls": isOpen ? contentId : undefined,
    onPointerEnter: handleAnchorPointerEnter,
    onPointerLeave: handleAnchorPointerLeave,
    onPointerDown: handleAnchorPointerDown,
    onContextMenu: handleContextMenu,
    onKeyDown: handleKeyDown,
    onClick: handleClick,
  });

  const usePointAnchor = openReasonRef.current === "context" && contextPoint !== null;
  virtualAnchorRef.current = {
    getBoundingClientRect: () => {
      const x = contextPoint?.x ?? 0;
      const y = contextPoint?.y ?? 0;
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
    <>
      {composedAnchor}
      {everOpened && (
        <Popover.Root open={isOpen} onOpenChange={handlePopoverOpenChange} modal={false}>
          <Popover.Anchor virtualRef={usePointAnchor ? virtualAnchorRef : anchorRef} />

          <Popover.Portal>
            <Popover.Content
              id={contentId}
              side={side}
              align={align}
              sideOffset={sideOffset}
              collisionPadding={12}
              sticky="always"
              role="dialog"
              aria-label={label}
              className="message-toolbar-popover z-[80] max-w-[calc(100vw-24px)] outline-none"
              onOpenAutoFocus={(event) => {
                if (openReasonRef.current !== "keyboard") event.preventDefault();
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (openReasonRef.current !== "keyboard" || !restoreFocusRef.current) return;
                const target = anchorRef.current;
                if (target && !target.contains(document.activeElement)) target.focus();
              }}
              onEscapeKeyDown={() => {
                restoreFocusRef.current = true;
              }}
              onKeyDownCapture={(event) => {
                if (event.key !== "Escape") return;
                // Close in one press even while a focused action's tooltip is open.
                event.preventDefault();
                event.stopPropagation();
                hide();
              }}
              onPointerEnter={(event) => {
                if (event.pointerType === "touch") return;
                clearCloseTimer();
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === "touch") return;
                scheduleHoverClose();
              }}
            >
          <div
            role="toolbar"
            aria-label={label}
            aria-orientation="horizontal"
            className={cn(
              "scrollbar-none flex h-[38px] max-w-full items-center gap-[7px] overflow-x-auto rounded-[13px] border border-white/10 bg-[#2a2025] pl-[7px] pr-[13px]",
              contentClassName,
            )}
          >
            {actions.map((action) => {
              const Icon = action.icon;
              const isArmed = armedId === action.id && Boolean(action.confirm);
              const actionLabel = (isArmed ? action.confirm?.label : undefined) ?? action.label;
              return (
                <Tooltip key={action.id} content={actionLabel} side="top" sideOffset={10}>
                  <button
                    type="button"
                    aria-label={actionLabel}
                    aria-pressed={action.active || undefined}
                    disabled={action.disabled}
                    onClick={() => handleActionClick(action)}
                    className={cn(
                      "focus-aura relative inline-flex h-[30px] w-10 shrink-0 items-center justify-center overflow-hidden rounded-[9px] outline-none transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-35 max-sm:h-[34px]",
                      isArmed
                        ? "delete-confirm-armed bg-[var(--accent-berry)] text-white shadow-[0_0_0_1.5px_color-mix(in_srgb,var(--accent-berry)_55%,transparent),0_0_16px_color-mix(in_srgb,var(--accent-berry)_48%,transparent)] hover:bg-[var(--accent-berry)]"
                        : action.active
                          ? "bg-[color-mix(in_srgb,#ff2d55_24%,transparent)] text-[#ff9aaf] hover:bg-[color-mix(in_srgb,#ff2d55_32%,transparent)]"
                          : action.tone === "danger"
                            ? "text-[#c9bfc3] hover:bg-[color-mix(in_srgb,#ff2d55_18%,transparent)] hover:text-[#ffb3c0]"
                            : "text-[#c9bfc3] hover:bg-white/[0.07] hover:text-[#fbf7f4]",
                    )}
                  >
                    <Icon className="relative z-[1] size-4" strokeWidth={2.2} aria-hidden="true" />
                    {isArmed && (
                      <span
                        aria-hidden="true"
                        className="delete-confirm-bar pointer-events-none absolute bottom-0 left-0 z-[2] h-[2px] w-full origin-left rounded-full bg-white/90"
                        style={{ animationDuration: `${action.confirm?.durationMs ?? 3000}ms` }}
                      />
                    )}
                  </button>
                </Tooltip>
              );
            })}
          </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </>
  );
}
