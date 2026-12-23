import {
  Children,
  cloneElement,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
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
  tone?: "default" | "danger";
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
  onPointerEnter?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: ReactPointerEvent<HTMLElement>) => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLElement>) => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void;
  onClick?: (event: ReactMouseEvent<HTMLElement>) => void;
  tabIndex?: number;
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
 *   outside. Right-clicking while the hover toolbar is open pins it.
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
  openDelay = 260,
  closeDelay = 160,
  open,
  defaultOpen = false,
  onOpenChange,
  contentClassName,
}: MessageToolbarProps) {
  const isControlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = isControlled ? open : uncontrolledOpen;

  const anchorRef = useRef<HTMLElement | null>(null);
  const openReasonRef = useRef<OpenReason>("hover");
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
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

  useEffect(() => clearTimers, []);

  const setOpenState = (next: boolean) => {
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
        if (!isControlled) setUncontrolledOpen(true);
        onOpenChange?.(true);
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
    setOpenState(false);
  };

  const scheduleHoverClose = () => {
    if (!isOpen || openReasonRef.current !== "hover") return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (openReasonRef.current === "hover") setOpenState(false);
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

  const handleContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    anchorProps.onContextMenu?.(event);
    if (event.defaultPrevented || !trigger.includes("context-menu")) return;
    event.preventDefault();
    anchorRef.current = event.currentTarget;
    clearTimers();
    openReasonRef.current = "context";
    restoreFocusRef.current = false;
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
    if (!trigger.includes("click")) {
      // Radix Trigger toggles on click; keep plain message clicks inert.
      event.preventDefault();
      return;
    }
    anchorRef.current = event.currentTarget;
    openReasonRef.current = "click";
  };

  const handlePopoverOpenChange = (next: boolean) => {
    clearTimers();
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
    hide();
  };

  const composedAnchor = cloneElement(anchor, {
    tabIndex: anchorProps.tabIndex ?? 0,
    onPointerEnter: handleAnchorPointerEnter,
    onPointerLeave: handleAnchorPointerLeave,
    onContextMenu: handleContextMenu,
    onKeyDown: handleKeyDown,
    onClick: handleClick,
  });

  return (
    <Popover.Root open={isOpen} onOpenChange={handlePopoverOpenChange} modal={false}>
      <Popover.Anchor asChild>
        <Popover.Trigger asChild>{composedAnchor}</Popover.Trigger>
      </Popover.Anchor>

      <Popover.Portal>
        <Popover.Content
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={12}
          sticky="always"
          role="dialog"
          aria-label={label}
          className="overlay-popover z-[80] outline-none"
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
              "flex h-[38px] items-center gap-[7px] rounded-[13px] border border-white/10 bg-[#2a2025] pl-[7px] pr-[13px] shadow-[0_10px_26px_rgba(7,4,6,0.5)]",
              contentClassName,
            )}
          >
            {actions.map((action) => {
              const Icon = action.icon;
              return (
                <Tooltip key={action.id} content={action.label} side="top" sideOffset={10}>
                  <button
                    type="button"
                    aria-label={action.label}
                    aria-pressed={action.active || undefined}
                    disabled={action.disabled}
                    onClick={() => handleAction(action)}
                    className={cn(
                      "focus-aura inline-flex h-[30px] w-10 shrink-0 items-center justify-center rounded-[9px] outline-none transition-[background-color,color,transform] duration-150 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-35",
                      action.active
                        ? "bg-[color-mix(in_srgb,#ff2d55_24%,transparent)] text-[#ff9aaf] hover:bg-[color-mix(in_srgb,#ff2d55_32%,transparent)]"
                        : action.tone === "danger"
                          ? "text-[#c9bfc3] hover:bg-[color-mix(in_srgb,#ff2d55_18%,transparent)] hover:text-[#ffb3c0]"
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
