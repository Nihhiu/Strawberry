import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { ComponentProps, ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "../../lib/cn";

/**
 * "Quiet Aurora Menu" — centralized Radix dropdown primitive for menus and
 * select-like controls. Paper-warm panel, hairline borders, inset highlight,
 * and the berry ink check as the only selected signal. Built entirely on
 * semantic tokens so it follows Light/Dark, every accent and every glass mode.
 *
 * Props pass straight through to `DropdownMenu.Root`: `open`/`onOpenChange`
 * for controlled use and `modal` (Radix default `true`; pass `modal={false}`
 * when outside controls must act in a single click while the menu is open,
 * e.g. the composer attachment tray alongside the non-modal emoji popover).
 *
 * Disabled rows stay non-interactive (`pointer-events-none`, skipped by
 * keyboard nav) without whole-item opacity: they mute through AA tokens
 * (`text-ink-secondary` title/description, `text-ink-muted` icon). Item
 * `description` also uses `text-ink-secondary` and steps up to `text-ink` on
 * `data-highlighted`, so it stays >= 4.5:1 over `bg-inset` in both themes.
 */

export function Dropdown(props: ComponentProps<typeof DropdownMenu.Root>) {
  return <DropdownMenu.Root {...props} />;
}

const TRIGGER_CLASSES =
  "focus-aura group inline-flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2.5 text-left text-[13px] font-medium text-ink transition-colors duration-150 hover:border-line-soft hover:bg-inset/60 disabled:pointer-events-none disabled:opacity-50";

export type DropdownTriggerProps = ComponentProps<typeof DropdownMenu.Trigger> & {
  /** Chevron is injected only for the default select-like trigger; ignored with `asChild`. */
  showChevron?: boolean;
};

export function DropdownTrigger({
  className,
  children,
  showChevron = true,
  asChild = false,
  ...props
}: DropdownTriggerProps) {
  return (
    <DropdownMenu.Trigger
      asChild={asChild}
      className={asChild ? className : cn(TRIGGER_CLASSES, className)}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {children}
          {showChevron ? (
            <ChevronDown
              className="size-4 shrink-0 text-ink-muted transition-transform duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] group-data-[state=open]:rotate-180 group-data-[state=closed]:duration-150 group-data-[state=closed]:ease-[cubic-bezier(0.4,0,1,1)]"
              strokeWidth={2}
              aria-hidden
            />
          ) : null}
        </>
      )}
    </DropdownMenu.Trigger>
  );
}

export type DropdownSurface = "default" | "sidebar";

const CONTENT_SURFACE_CLASSES: Record<DropdownSurface, string> = {
  default: "border-line bg-panel",
  sidebar: "sidebar-popover border-sidebar-line bg-sidebar text-sidebar-ink",
};

export type DropdownContentProps = ComponentProps<typeof DropdownMenu.Content> & {
  container?: HTMLElement | null;
  /** `sidebar` ports the dark sidebar surface (with its own overlay motion) to menus anchored there. */
  surface?: DropdownSurface;
};

export function DropdownContent({
  className,
  side = "bottom",
  align = "start",
  sideOffset = 6,
  collisionPadding = 12,
  sticky = "always",
  container,
  surface = "default",
  ...props
}: DropdownContentProps) {
  return (
    <DropdownMenu.Portal container={container ?? undefined}>
      <DropdownMenu.Content
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        sticky={sticky}
        className={cn(
          "dropdown-popover z-[95] min-w-[var(--radix-dropdown-menu-trigger-width)] max-w-[calc(100vw-24px)] rounded-[16px] border p-1.5 outline-none",
          CONTENT_SURFACE_CLASSES[surface],
          className,
        )}
        {...props}
      />
    </DropdownMenu.Portal>
  );
}

type RowSurfaceProps = {
  surface?: DropdownSurface;
};

type RowExtras = RowSurfaceProps & {
  icon?: LucideIcon;
  description?: string;
  shortcut?: string;
  tone?: "default" | "danger";
};

const ITEM_CLASSES =
  "group relative flex w-full cursor-pointer select-none items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13px] font-medium text-ink outline-none transition-colors duration-150 data-[highlighted]:bg-inset data-[highlighted]:text-ink data-[disabled]:pointer-events-none";

const SIDEBAR_ITEM_CLASSES =
  "text-sidebar-ink data-[highlighted]:bg-sidebar-raised data-[highlighted]:text-sidebar-ink";

const DANGER_CLASSES = "text-error data-[highlighted]:bg-error-bg data-[highlighted]:text-error";

function CheckMark() {
  return <Check className="size-4 shrink-0 text-berry" strokeWidth={2.4} aria-hidden />;
}

function DropdownRow({
  icon: Icon,
  description,
  shortcut,
  tone = "default",
  surface = "default",
  children,
  trailing,
}: RowExtras & { children: ReactNode; trailing?: ReactNode }) {
  const danger = tone === "danger";
  const sidebar = surface === "sidebar";
  return (
    <>
      {Icon ? (
        <Icon
          className={cn(
            "size-4 shrink-0",
            danger
              ? "text-error"
              : sidebar
                ? "text-sidebar-ink-muted group-data-[disabled]:text-sidebar-ink-secondary"
                : "text-ink-secondary group-data-[disabled]:text-ink-muted",
          )}
          strokeWidth={1.9}
          aria-hidden
        />
      ) : null}
      <span className="min-w-0 flex-1">
        {/* Disabled rows mute via AA tokens (ink-secondary) instead of whole-item
            opacity; on the inset highlight the description steps up to ink so it
            stays >= 4.5:1 in both themes. */}
        <span
          className={cn(
            "block truncate",
            danger
              ? "text-error"
              : sidebar
                ? "text-sidebar-ink group-data-[disabled]:text-sidebar-ink-secondary"
                : "text-ink group-data-[disabled]:text-ink-secondary",
          )}
        >
          {children}
        </span>
        {description ? (
          <span
            className={cn(
              "mt-0.5 block truncate text-[11px] leading-snug font-normal",
              sidebar
                ? "text-sidebar-ink-secondary group-data-[highlighted]:text-sidebar-ink"
                : "text-ink-secondary group-data-[highlighted]:text-ink",
            )}
          >
            {description}
          </span>
        ) : null}
      </span>
      {shortcut ? (
        <kbd
          className={cn(
            "shrink-0 rounded-[6px] border px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.12em]",
            sidebar
              ? "border-white/10 bg-white/[0.06] text-sidebar-ink-muted"
              : "border-line bg-inset text-ink-muted",
          )}
        >
          {shortcut}
        </kbd>
      ) : null}
      {trailing}
    </>
  );
}

export type DropdownItemProps = ComponentPropsWithoutRef<typeof DropdownMenu.Item> &
  RowExtras & {
    /**
     * Visual indicator only — renders the berry check and `data-selected`,
     * without `aria-checked` or `data-[state=checked]`.
     * Use `DropdownRadioItem` / `DropdownCheckboxItem` for selectable semantics.
     */
    selected?: boolean;
  };

function itemClasses(
  surface: DropdownSurface,
  tone: "default" | "danger",
  className?: string,
) {
  return cn(
    ITEM_CLASSES,
    tone === "danger" && DANGER_CLASSES,
    surface === "sidebar" && SIDEBAR_ITEM_CLASSES,
    className,
  );
}

/**
 * Low-level Radix menu item with the shared highlight/surface classes, for rows
 * with bespoke layouts (e.g. space groups with avatar, description, time).
 */
export function DropdownItemShell({
  surface = "default",
  tone = "default",
  className,
  ...props
}: ComponentPropsWithoutRef<typeof DropdownMenu.Item> &
  RowSurfaceProps & { tone?: "default" | "danger" }) {
  return <DropdownMenu.Item className={itemClasses(surface, tone, className)} {...props} />;
}

export function DropdownItem({
  className,
  icon,
  description,
  shortcut,
  selected = false,
  tone = "default",
  surface = "default",
  children,
  ...props
}: DropdownItemProps) {
  return (
    <DropdownItemShell
      data-selected={selected || undefined}
      surface={surface}
      tone={tone}
      className={className}
      {...props}
    >
      <DropdownRow
        icon={icon}
        description={description}
        shortcut={shortcut}
        tone={tone}
        surface={surface}
        trailing={selected ? <CheckMark /> : undefined}
      >
        {children}
      </DropdownRow>
    </DropdownItemShell>
  );
}

export type DropdownRadioGroupProps = ComponentProps<typeof DropdownMenu.RadioGroup>;

export function DropdownRadioGroup(props: DropdownRadioGroupProps) {
  return <DropdownMenu.RadioGroup {...props} />;
}

export type DropdownRadioItemProps = ComponentPropsWithoutRef<typeof DropdownMenu.RadioItem> &
  RowExtras;

/** Selectable item with real `role="menuitemradio"` / `aria-checked` state from Radix. */
export function DropdownRadioItem({
  className,
  icon,
  description,
  shortcut,
  tone = "default",
  surface = "default",
  children,
  ...props
}: DropdownRadioItemProps) {
  return (
    <DropdownMenu.RadioItem
      className={itemClasses(surface, tone, className)}
      {...props}
    >
      <DropdownRow
        icon={icon}
        description={description}
        shortcut={shortcut}
        tone={tone}
        surface={surface}
        trailing={
          <DropdownMenu.ItemIndicator>
            <CheckMark />
          </DropdownMenu.ItemIndicator>
        }
      >
        {children}
      </DropdownRow>
    </DropdownMenu.RadioItem>
  );
}

export type DropdownCheckboxItemProps = ComponentPropsWithoutRef<typeof DropdownMenu.CheckboxItem> &
  RowExtras;

/** Selectable item with real `role="menuitemcheckbox"` / `aria-checked` state from Radix. */
export function DropdownCheckboxItem({
  className,
  icon,
  description,
  shortcut,
  tone = "default",
  surface = "default",
  children,
  ...props
}: DropdownCheckboxItemProps) {
  return (
    <DropdownMenu.CheckboxItem
      className={itemClasses(surface, tone, className)}
      {...props}
    >
      <DropdownRow
        icon={icon}
        description={description}
        shortcut={shortcut}
        tone={tone}
        surface={surface}
        trailing={
          <DropdownMenu.ItemIndicator>
            <CheckMark />
          </DropdownMenu.ItemIndicator>
        }
      >
        {children}
      </DropdownRow>
    </DropdownMenu.CheckboxItem>
  );
}

export function DropdownLabel({
  className,
  surface = "default",
  ...props
}: ComponentProps<typeof DropdownMenu.Label> & RowSurfaceProps) {
  return (
    <DropdownMenu.Label
      className={cn(
        "px-2.5 py-1.5 text-[11px] font-semibold",
        surface === "sidebar" ? "text-sidebar-ink-muted" : "text-ink-muted",
        className,
      )}
      {...props}
    />
  );
}

export function DropdownSeparator({
  className,
  surface = "default",
  ...props
}: ComponentProps<typeof DropdownMenu.Separator> & RowSurfaceProps) {
  return (
    <DropdownMenu.Separator
      className={cn("my-1 h-px", surface === "sidebar" ? "bg-white/[0.07]" : "bg-line", className)}
      {...props}
    />
  );
}

export function DropdownGroup(props: ComponentProps<typeof DropdownMenu.Group>) {
  return <DropdownMenu.Group {...props} />;
}
