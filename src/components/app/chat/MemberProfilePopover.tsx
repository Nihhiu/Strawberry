import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Check,
  Copy,
  Fingerprint,
  MessageCircle,
  MessagesSquare,
  NotebookPen,
  Phone,
  Quote,
  UserRound,
  X,
} from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { cn } from "../../../lib/cn";
import { findDirectConversation, type GroupMember } from "../../../lib/groupChat";
import { memberContactInfo, type MemberContactInfo } from "../../../lib/memberInfo";
import { mentionLabel } from "../../../lib/mentions";
import { personOfConversation } from "../../../lib/people";
import { resolvedSelfName, useProfileStore } from "../../../lib/profile";
import type { Conversation } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { Avatar, AvatarPhotoButton } from "../../ui/Avatar";
import type { LightboxImage } from "./BubbleImage";
import { PhoneText } from "../../ui/PhoneText";
import { Tooltip } from "../../ui/Tooltip";
import { ChosenNameIcon, MemberRoleIcon } from "./MemberRoleIcon";

export interface ProfileAnchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface MemberProfilePopoverProps {
  open: boolean;
  handle?: string;
  member?: GroupMember;
  anchor?: ProfileAnchor | null;
  /** Conversa onde o perfil foi aberto (para achar a DM e a pessoa ligada). */
  conversation: Conversation;
  /** `side` encosta o cartão ao lado da linha (drawer de membros). */
  placement?: "anchored" | "side";
  /** Ação «Ver mensagens»: filtra a pesquisa da conversa para esta pessoa. */
  onShowMessages?: (member: GroupMember) => void;
  /** Clicar no avatar grande abre a foto no lightbox (e fecha este cartão). */
  onOpenImage?: (image: LightboxImage) => void;
  onClose: () => void;
}

const PANEL_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

type ProfileView = {
  handle?: string;
  member?: GroupMember;
  anchor?: ProfileAnchor | null;
};

/** Depois de fechar num pointerdown sobre o próprio trigger (mesma pessoa),
 *  engole o click que se segue para o trigger não voltar a abrir o popup. */
function suppressTriggerClick(trigger: HTMLElement) {
  let timer = 0;
  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Node && trigger.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
    cleanup();
  };
  const cleanup = () => {
    window.clearTimeout(timer);
    window.removeEventListener("click", onClick, true);
  };
  timer = window.setTimeout(cleanup, 600);
  window.addEventListener("click", onClick, true);
}

/**
 * Cartão compacto de perfil de um membro do grupo: avatar, nome (e origem),
 * cargo, contacto/ID do provider com cópia, descrição pública, nota pessoal
 * (se a DM estiver ligada a uma pessoa) e ações para ver as mensagens desta
 * pessoa ou abrir a conversa direta. Animação igual à do Schedule/Emoji.
 */
export function MemberProfilePopover({
  open,
  handle,
  member,
  anchor,
  conversation,
  placement = "anchored",
  onShowMessages,
  onOpenImage,
  onClose,
}: MemberProfilePopoverProps) {
  const { t } = useI18n();
  const reduceMotion = useReducedMotion() ?? false;
  const allConversations = useAppStore((s) => s.conversations);
  const hiddenConversationIds = useAppStore((s) => s.hiddenConversationIds);
  const people = useAppStore((s) => s.people);
  const profileName = useProfileStore((s) => s.name);
  const localSelfName = resolvedSelfName(profileName);
  const selectConversation = useAppStore((s) => s.selectConversation);
  const setPersonNote = useAppStore((s) => s.setPersonNote);

  // Mantém o último conteúdo durante a animação de saída (o pai limpa
  // member/anchor ao fechar, mas o AnimatePresence ainda precisa dos dados).
  const [lastView, setLastView] = useState<ProfileView | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) setLastView({ handle, member, anchor });
  }, [open, handle, member, anchor]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Fechar ao carregar fora do cartão sem bloquear o clique: o pointerdown
  // apenas fecha o popup e o clique segue para o elemento por baixo. Se o
  // alvo for o mesmo trigger (mesma pessoa/handle), engole-se o click para
  // não reabrir logo a seguir.
  const triggerKey = member ? `member:${member.id}` : handle ? `handle:${handle}` : "";
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const card = cardRef.current;
      if (card && event.target instanceof Node && card.contains(event.target)) return;
      const target = event.target instanceof Element ? event.target : null;
      const trigger = target?.closest<HTMLElement>("[data-profile-trigger]");
      if (trigger && triggerKey && trigger.dataset.profileTrigger === triggerKey) {
        suppressTriggerClick(trigger);
      }
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, onClose, triggerKey]);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const view: ProfileView | null = open ? { handle, member, anchor } : lastView;
  const viewMember = view?.member;
  const viewHandle = view?.handle ?? "";
  const viewAnchor = view?.anchor ?? null;

  const visibleConversations = useMemo(
    () => allConversations.filter((c) => !hiddenConversationIds.includes(c.id)),
    [allConversations, hiddenConversationIds],
  );
  const dm = useMemo(
    () =>
      viewMember && !viewMember.isSelf
        ? findDirectConversation(
            viewMember,
            conversation,
            visibleConversations,
            hiddenConversationIds,
          )
        : undefined,
    [viewMember, conversation, visibleConversations, hiddenConversationIds],
  );
  const person = useMemo(() => {
    if (!dm) return undefined;
    const byId = new Map((people ?? []).map((p) => [p.id, p]));
    const raw = personOfConversation(people ?? [], dm.id);
    return raw ? byId.get(raw.id) : undefined;
  }, [dm, people]);

  if (!open && !lastView) return null;

  const label = viewMember && viewHandle ? mentionLabel(viewHandle, viewMember) : "";
  const displayName = viewMember
    ? viewMember.isSelf && localSelfName
      ? localSelfName
      : viewMember.name
    : label || viewHandle || "";
  const showHandle = Boolean(label && label !== displayName && label !== `@${displayName}`);
  const providerInfo: MemberContactInfo = viewMember
    ? memberContactInfo(viewMember.id, viewMember.aliases)
    : { contact: null, ids: [] };
  const infoRows: Array<{
    key: string;
    kind: "phone" | "id";
    value: string;
    hint: string;
  }> = [];
  if (providerInfo.contact) {
    infoRows.push({
      key: "contact",
      kind: "phone",
      value: providerInfo.contact,
      hint: t("chat.profileContactHint", { platform: conversation.platformName }),
    });
  }
  for (const id of providerInfo.ids.slice(0, 3)) {
    infoRows.push({
      key: `id:${id}`,
      kind: "id",
      value: id,
      hint: t("chat.profileIdHint", { platform: conversation.platformName }),
    });
  }

  async function copyValue(row: { key: string; value: string }) {
    try {
      await navigator.clipboard.writeText(row.value);
      setCopiedKey(row.key);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1400);
    } catch {
      /* clipboard indisponível: ignora */
    }
  }

  const cardWidth = 304;
  const viewportWidth = typeof window === "undefined" ? 1280 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 720 : window.innerHeight;
  const estimatedHeight = viewMember
    ? 250 +
      infoRows.length * 28 +
      (viewMember.about ? 46 : 0) +
      (person ? 92 : 0)
    : 150;

  let left: number;
  let top: number;
  if (viewAnchor && placement === "side") {
    const preferLeft = viewAnchor.left - cardWidth - 12 >= 8;
    left = preferLeft
      ? viewAnchor.left - cardWidth - 12
      : Math.min(viewportWidth - cardWidth - 8, viewAnchor.right + 12);
    top = Math.min(
      Math.max(8, viewAnchor.top - 24),
      Math.max(8, viewportHeight - estimatedHeight - 8),
    );
  } else if (viewAnchor) {
    left = Math.min(
      Math.max(8, viewAnchor.left + viewAnchor.width / 2 - cardWidth / 2),
      Math.max(8, viewportWidth - cardWidth - 8),
    );
    top =
      viewAnchor.bottom + 8 + estimatedHeight <= viewportHeight
        ? viewAnchor.bottom + 8
        : Math.max(8, viewAnchor.top - estimatedHeight - 8);
  } else {
    left = Math.max(8, (viewportWidth - cardWidth) / 2);
    top = Math.max(8, (viewportHeight - estimatedHeight) / 2);
  }

  return createPortal(
    <AnimatePresence>
      {open && view && (
        <motion.div
          key="profile-card"
          ref={cardRef}
          role="dialog"
            aria-label={t("chat.mentionDetailsAria", { name: displayName })}
            className="fixed z-[86] overflow-hidden rounded-[20px] border border-line bg-panel text-ink shadow-float"
            style={{
              left,
              top,
              width: cardWidth,
              transformOrigin: placement === "side" ? "right center" : "top center",
            }}
            initial={
              reduceMotion ? false : { opacity: 0, filter: "blur(4px)", y: 6, scale: 0.97 }
            }
            animate={{ opacity: 1, filter: "blur(0px)", y: 0, scale: 1 }}
            exit={
              reduceMotion
                ? { opacity: 0, transition: { duration: 0.01 } }
                : {
                    opacity: 0,
                    filter: "blur(3px)",
                    scale: 0.97,
                    transition: { duration: 0.1, ease: [0.4, 0, 1, 1] },
                  }
            }
            transition={
              reduceMotion ? { duration: 0.01 } : { duration: 0.28, ease: PANEL_EASE }
            }
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative h-16 bg-gradient-to-br from-berry/25 via-blush/40 to-sky/20">
              <button
                type="button"
                aria-label={t("chat.close")}
                onClick={onClose}
                className="focus-aura absolute right-2.5 top-2.5 inline-flex size-7 items-center justify-center rounded-full bg-panel/70 text-ink-muted backdrop-blur transition-colors hover:bg-panel hover:text-ink"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>

            <div className="px-4 pb-4">
              <div className="-mt-8 flex items-end justify-between gap-2">
                {viewMember ? (
                  (() => {
                    const avatarNode = (
                      <Avatar
                        initials={viewMember.initials}
                        size="2xl"
                        tone={viewMember.tone}
                        src={viewMember.avatarUrl}
                        className="rounded-full ring-4 ring-panel"
                      />
                    );
                    const photoUrl = viewMember.avatarUrl;
                    if (!photoUrl || !onOpenImage) return avatarNode;
                    return (
                      <AvatarPhotoButton
                        label={t("chat.openAvatarPhotoAria", { name: displayName })}
                        onOpen={() => {
                          onOpenImage({
                            url: photoUrl,
                            name: displayName,
                            meta: conversation.platformName,
                          });
                          // Fecha o cartão para o Escape fechar só o
                          // lightbox e não os dois overlays empilhados.
                          onClose();
                        }}
                      >
                        {avatarNode}
                      </AvatarPhotoButton>
                    );
                  })()
                ) : (
                  <span
                    aria-hidden
                    className="inline-flex size-20 shrink-0 items-center justify-center rounded-full bg-inset text-[22px] font-semibold text-ink-secondary ring-4 ring-panel"
                  >
                    @
                  </span>
                )}
                <div className="mb-1.5 flex shrink-0 items-center gap-1">
                  {viewMember?.isSelf && (
                    <Tooltip content={t("chat.thisIsYou")}>
                      <span
                        aria-label={t("chat.thisIsYou")}
                        className="inline-flex text-ink-muted"
                      >
                        <UserRound className="size-4" aria-hidden />
                      </span>
                    </Tooltip>
                  )}
                  <MemberRoleIcon role={viewMember?.role} />
                </div>
              </div>

              <div className="mt-2 min-w-0">
                <h2 className="flex items-start gap-1.5 break-words text-[15px] font-semibold leading-snug text-ink">
                  <span className="min-w-0 break-words">
                    <PhoneText value={displayName} />
                  </span>
                  {viewMember &&
                    !viewMember.isSelf &&
                    (viewMember.nameSource === "profile" ||
                      viewMember.nameSource === "fallback") && (
                      <ChosenNameIcon className="mt-0.5" />
                    )}
                </h2>
                {showHandle && (
                  <div className="mt-0.5 truncate text-[11.5px] leading-tight text-ink-muted">
                    <PhoneText value={label} />
                  </div>
                )}
              </div>

              {viewMember && infoRows.length > 0 && (
                <div className="mt-3 space-y-1 rounded-[12px] bg-inset/70 px-2.5 py-2">
                  {infoRows.map((row) => {
                    const copied = copiedKey === row.key;
                    return (
                      <div key={row.key} className="flex min-w-0 items-center gap-2">
                        <Tooltip content={row.hint}>
                          <span
                            tabIndex={0}
                            role="img"
                            aria-label={row.hint}
                            className="focus-aura inline-flex shrink-0 text-ink-muted"
                          >
                            {row.kind === "phone" ? (
                              <Phone className="size-3.5" aria-hidden />
                            ) : (
                              <Fingerprint className="size-3.5" aria-hidden />
                            )}
                          </span>
                        </Tooltip>
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] leading-snug text-ink-secondary">
                          <PhoneText value={row.value} />
                        </span>
                        <Tooltip content={copied ? t("chat.profileCopied") : t("chat.profileCopy")}>
                          <button
                            type="button"
                            onClick={() => void copyValue(row)}
                            aria-label={copied ? t("chat.profileCopied") : t("chat.profileCopy")}
                            className="focus-aura inline-flex size-6 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-panel hover:text-ink"
                          >
                            {copied ? (
                              <Check className="size-3.5 text-success" aria-hidden />
                            ) : (
                              <Copy className="size-3.5" aria-hidden />
                            )}
                          </button>
                        </Tooltip>
                      </div>
                    );
                  })}
                </div>
              )}

              {viewMember?.about && (
                <div className="mt-2.5 flex items-start gap-2 rounded-[12px] bg-inset/70 px-3 py-2">
                  <Tooltip content={t("chat.profileAboutHint")}>
                    <span
                      tabIndex={0}
                      role="img"
                      aria-label={t("chat.profileAboutHint")}
                      className="focus-aura mt-0.5 inline-flex shrink-0 text-ink-muted"
                    >
                      <Quote className="size-3.5" aria-hidden />
                    </span>
                  </Tooltip>
                  <p className="min-w-0 whitespace-pre-wrap break-words text-[12px] leading-snug text-ink-secondary">
                    {viewMember.about}
                  </p>
                </div>
              )}

              {person && (
                <div className="mt-2.5 rounded-[12px] bg-inset/70 px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <Tooltip content={t("chat.profileNoteHint")}>
                      <span
                        tabIndex={0}
                        role="img"
                        aria-label={t("chat.profileNoteHint")}
                        className="focus-aura inline-flex shrink-0 text-ink-muted"
                      >
                        <NotebookPen className="size-3.5" aria-hidden />
                      </span>
                    </Tooltip>
                    <span className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-muted">
                      {t("chat.profileNoteLabel")}
                    </span>
                  </div>
                  <textarea
                    value={person.note ?? ""}
                    onChange={(event) => setPersonNote(person.id, event.target.value)}
                    placeholder={t("chat.profileNotePlaceholder")}
                    aria-label={t("chat.profileNoteAria", { name: displayName })}
                    rows={2}
                    className="mt-1.5 w-full resize-none rounded-[8px] border border-transparent bg-panel/80 px-2 py-1.5 text-[12px] leading-snug text-ink-secondary placeholder:text-ink-muted/80 focus:border-berry/40 focus:outline-none"
                  />
                </div>
              )}

              {!viewMember && (
                <p className="mt-3 text-[11.5px] leading-snug text-ink-muted">
                  {t("chat.mentionNotFound")}
                </p>
              )}

              {viewMember && (
                <div className="mt-3.5 flex items-center gap-2">
                  {onShowMessages && (
                    <button
                      type="button"
                      onClick={() => {
                        onShowMessages(viewMember);
                        onClose();
                      }}
                      className={cn(
                        "focus-aura flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[12px] bg-berry px-3 text-[12px] font-semibold text-white transition-opacity hover:opacity-90",
                      )}
                    >
                      <MessagesSquare className="size-3.5 shrink-0" aria-hidden />
                      <span className="truncate">{t("chat.profileShowMessages")}</span>
                    </button>
                  )}
                  {dm && (
                    <Tooltip content={`${t("chat.mentionOpenChat")} · ${dm.platformName}`}>
                      <button
                        type="button"
                        onClick={() => {
                          selectConversation(dm.id);
                          onClose();
                        }}
                        aria-label={`${t("chat.mentionOpenChat")} · ${dm.platformName}`}
                        className="focus-aura inline-flex size-9 shrink-0 items-center justify-center rounded-[12px] border border-line-soft text-ink-secondary transition-colors hover:border-berry/40 hover:bg-inset/60 hover:text-ink"
                      >
                        <MessageCircle className="size-4" aria-hidden />
                      </button>
                    </Tooltip>
                  )}
                </div>
              )}
            </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
