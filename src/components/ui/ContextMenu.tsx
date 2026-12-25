import {
  Archive,
  ArchiveRestore,
  BellOff,
  Check,
  Info,
  Mail,
  MailOpen,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { ContextMenu as RadixContextMenu } from "radix-ui";
import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { cn } from "../../lib/cn";

/**
 * "Quiet Aurora Menu" para menu de contexto (botão direito / Shift+F10),
 * com os mesmos tokens e ritmo de `ui/Dropdown`. `Root` usa `modal={false}`
 * por omissão para não bloquear o composer nem outras interacções.
 */

// Radix expõe `onOpenAutoFocus` em tempo de execução mas omite-o dos tipos do
// ContextMenu.Content; mantemos o handler tipado cá para controlar o foco.
type ContentFocusProps = { onOpenAutoFocus?: (event: Event) => void };
export type ContextMenuContentProps = ComponentProps<typeof RadixContextMenu.Content> &
  ContentFocusProps & { container?: HTMLElement | null };

// Abertura por ponteiro não deve roubar o foco do composer; por teclado
// (Shift+F10 / ContextMenu) o Radix foca o contentor e a 1ª opção.
let lastInputWasKeyboard = false;
let modalityTracked = false;

function trackInputModality() {
  if (modalityTracked || typeof document === "undefined") return;
  modalityTracked = true;
  document.addEventListener("keydown", () => { lastInputWasKeyboard = true; }, true);
  document.addEventListener("pointerdown", () => { lastInputWasKeyboard = false; }, true);
}

trackInputModality();

export function ContextMenu(props: ComponentProps<typeof RadixContextMenu.Root>): ReactNode {
  return <RadixContextMenu.Root modal={false} {...props} />;
}

export function ContextMenuTrigger(
  props: ComponentProps<typeof RadixContextMenu.Trigger>,
): ReactNode {
  return <RadixContextMenu.Trigger {...props} />;
}

export function ContextMenuContent({
  className,
  container,
  sideOffset = 4,
  collisionPadding = 12,
  sticky = "always",
  onOpenAutoFocus,
  ...props
}: ContextMenuContentProps): ReactNode {
  const contentProps: ComponentProps<typeof RadixContextMenu.Content> & ContentFocusProps = {
    sideOffset,
    collisionPadding,
    sticky,
    className: cn(
      "dropdown-popover z-[95] min-w-[220px] max-w-[calc(100vw-24px)] rounded-[16px] border border-line bg-panel p-1.5 outline-none",
      className,
    ),
    ...props,
    onOpenAutoFocus: (event: Event) => {
      onOpenAutoFocus?.(event);
      if (!event.defaultPrevented && !lastInputWasKeyboard) event.preventDefault();
    },
  };

  return (
    <RadixContextMenu.Portal container={container ?? undefined}>
      <RadixContextMenu.Content {...contentProps} />
    </RadixContextMenu.Portal>
  );
}

type RowExtras = {
  icon?: LucideIcon;
  description?: string;
  shortcut?: string;
  tone?: "default" | "danger";
};

const ITEM_CLASSES =
  "group relative flex w-full cursor-pointer select-none items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13px] font-medium text-ink outline-none transition-colors duration-150 data-[highlighted]:bg-inset data-[highlighted]:text-ink data-[disabled]:pointer-events-none";

const DANGER_CLASSES = "text-error data-[highlighted]:bg-error-bg data-[highlighted]:text-error";

function CheckMark() {
  return <Check className="size-4 shrink-0 text-berry" strokeWidth={2.4} aria-hidden />;
}

function ContextMenuRow({
  icon: Icon,
  description,
  shortcut,
  tone = "default",
  children,
  trailing,
}: RowExtras & { children: ReactNode; trailing?: ReactNode }) {
  const danger = tone === "danger";
  return (
    <>
      {Icon ? (
        <Icon
          className={cn(
            "size-4 shrink-0",
            danger ? "text-error" : "text-ink-secondary group-data-[disabled]:text-ink-muted",
          )}
          strokeWidth={1.9}
          aria-hidden
        />
      ) : null}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate",
            danger ? "text-error" : "text-ink group-data-[disabled]:text-ink-secondary",
          )}
        >
          {children}
        </span>
        {description ? (
          <span className="mt-0.5 block truncate text-[11px] leading-snug font-normal text-ink-secondary group-data-[highlighted]:text-ink">
            {description}
          </span>
        ) : null}
      </span>
      {shortcut ? (
        <kbd className="shrink-0 rounded-[6px] border border-line bg-inset px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
          {shortcut}
        </kbd>
      ) : null}
      {trailing}
    </>
  );
}

export type ContextMenuItemProps = ComponentPropsWithoutRef<typeof RadixContextMenu.Item> &
  RowExtras;

export function ContextMenuItem({
  className,
  icon,
  description,
  shortcut,
  tone = "default",
  children,
  ...props
}: ContextMenuItemProps): ReactNode {
  return (
    <RadixContextMenu.Item
      className={cn(ITEM_CLASSES, tone === "danger" && DANGER_CLASSES, className)}
      {...props}
    >
      <ContextMenuRow icon={icon} description={description} shortcut={shortcut} tone={tone}>
        {children}
      </ContextMenuRow>
    </RadixContextMenu.Item>
  );
}

export type ContextMenuCheckboxItemProps =
  ComponentPropsWithoutRef<typeof RadixContextMenu.CheckboxItem> & {
    icon?: LucideIcon;
    description?: string;
  };

export function ContextMenuCheckboxItem({
  className,
  icon,
  description,
  children,
  ...props
}: ContextMenuCheckboxItemProps): ReactNode {
  return (
    <RadixContextMenu.CheckboxItem className={cn(ITEM_CLASSES, className)} {...props}>
      <ContextMenuRow
        icon={icon}
        description={description}
        trailing={
          <RadixContextMenu.ItemIndicator>
            <CheckMark />
          </RadixContextMenu.ItemIndicator>
        }
      >
        {children}
      </ContextMenuRow>
    </RadixContextMenu.CheckboxItem>
  );
}

export function ContextMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof RadixContextMenu.Separator>): ReactNode {
  return <RadixContextMenu.Separator className={cn("my-1 h-px bg-line", className)} {...props} />;
}

export function ContextMenuLabel({
  className,
  ...props
}: ComponentProps<typeof RadixContextMenu.Label>): ReactNode {
  return (
    <RadixContextMenu.Label
      className={cn(
        "block max-w-full truncate px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary",
        className,
      )}
      {...props}
    />
  );
}

const CONFIRM_MS = 3000;

export interface ConversationMenuLabels {
  markUnread: string;
  markRead: string;
  mute: string;
  unmute: string;
  archive: string;
  unarchive: string;
  info: string;
  remove: string;
  removeConfirm: string;
  targetAria: (title: string) => string;
}

export interface ConversationMenuProps {
  conversation: { id: string; title: string };
  muted: boolean;
  archived: boolean;
  unread: boolean;
  labels: ConversationMenuLabels;
  /** Controlo opcional para abrir o menu pelo botão «⋯» (para além do botão direito nativo). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode; // elemento único que serve de trigger (ContextMenu.Trigger asChild)
  onMarkUnread: (id: string, unread: boolean) => void;
  onMute: (id: string, muted: boolean) => void;
  onArchive: (id: string, archived: boolean) => void;
  onInfo: (id: string) => void;
  onRemove: (id: string) => void;
}

type TriggerAriaProps = { "aria-label"?: string; "aria-haspopup"?: "menu" };

export function ConversationContextMenu({
  conversation,
  muted,
  archived,
  unread,
  labels,
  open,
  onOpenChange,
  children,
  onMarkUnread,
  onMute,
  onArchive,
  onInfo,
  onRemove,
}: ConversationMenuProps): ReactNode {
  const [armed, setArmed] = useState(false);
  const confirmTimerRef = useRef<number | null>(null);

  const disarm = useCallback(() => {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setArmed(false);
  }, []);

  // Limpa o timer se a conversa desaparecer enquanto a confirmação está armada.
  useEffect(() => disarm, [disarm]);

  const handleOpenChange = (next: boolean) => {
    if (!next) disarm();
    onOpenChange?.(next);
  };

  const handleRemoveSelect = (event: Event) => {
    if (!armed) {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
      setArmed(true);
      confirmTimerRef.current = window.setTimeout(() => {
        confirmTimerRef.current = null;
        setArmed(false);
      }, CONFIRM_MS);
      // 1º clique só arma a confirmação; mantém o menu aberto.
      event.preventDefault();
      return;
    }
    disarm();
    onRemove(conversation.id);
  };

  // O Slot do Radix dá prioridade às props do filho: clonamos para garantir o
  // rótulo acessível da conversa e o papel de menu no próprio trigger.
  const trigger = isValidElement(children)
    ? cloneElement(children as ReactElement<TriggerAriaProps>, {
        "aria-label": labels.targetAria(conversation.title),
        "aria-haspopup": "menu",
      })
    : children;

  const { id, title } = conversation;

  return (
    <ContextMenu open={open} onOpenChange={handleOpenChange}>
      <ContextMenuTrigger asChild>{trigger}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuLabel title={title}>{title}</ContextMenuLabel>
        <ContextMenuItem icon={unread ? MailOpen : Mail} onSelect={() => onMarkUnread(id, !unread)}>
          {unread ? labels.markRead : labels.markUnread}
        </ContextMenuItem>
        <ContextMenuCheckboxItem
          icon={BellOff}
          checked={muted}
          onCheckedChange={(checked) => onMute(id, checked)}
        >
          {labels.mute}
        </ContextMenuCheckboxItem>
        <ContextMenuItem
          icon={archived ? ArchiveRestore : Archive}
          onSelect={() => onArchive(id, !archived)}
        >
          {archived ? labels.unarchive : labels.archive}
        </ContextMenuItem>
        <ContextMenuItem icon={Info} onSelect={() => onInfo(id)}>
          {labels.info}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={Trash2}
          tone="danger"
          className={armed ? "font-semibold" : undefined}
          onSelect={handleRemoveSelect}
        >
          {armed ? labels.removeConfirm : labels.remove}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
