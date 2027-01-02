import { useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Menu, Phone, Pin, Settings, Info, Search, Users, Video } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import { conversationSubtitle } from "../../../lib/groupChat";
import { useI18n } from "../../../lib/i18n";
import { reducedTransition } from "../../../lib/messageMotion";
import { buildSpaceIndex, spaceKeyOf } from "../../../lib/spaces";
import { personDisplayName, personOfConversation } from "../../../lib/people";
import type { Capability, Conversation } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { Avatar, AvatarPhotoButton } from "../../ui/Avatar";
import { IconButton } from "../../ui/Button";
import { Keycap } from "../../ui/Keycap";
import { PhoneText } from "../../ui/PhoneText";
import { PlatformBadge } from "../ChatAvatars";
import type { LightboxImage } from "../chat/BubbleImage";
import { SpaceGroupSwitcher } from "./SpaceGroupSwitcher";
import { PersonChatSwitcher } from "./PersonChatSwitcher";
import { IS_MAC, SEARCH_SHORTCUT } from "./ConversationSearch";

/** Coluna de leitura centrada em 1152px (header, docks, mensagens e composer). */
export const CONVERSATION_COLUMN_CLASS = "mx-auto w-full max-w-[1152px] px-4 sm:px-6";

/** Seletor de chat aberto no header; o estado vive no ConversationView para
 *  sobreviver à remontagem da pane ao trocar de conversa/grupo. */
export type HeaderSwitcherState =
  | { kind: "space"; key: string }
  | { kind: "person"; personId: string }
  | null;

/** Estado e ações que a pane ativa publica para o header persistente. A
 *  pesquisa, os pins e o inspector continuam a viver na pane; o header só
 *  reflete o estado e dispara os toggles. */
export interface ConversationHeaderBridge {
  conversationId: string;
  caps: Capability[];
  typing: boolean;
  /** Em grupos: quem está a escrever ("Ana está a escrever"). */
  typingLabel?: string;
  searchOpen: boolean;
  pinsOpen: boolean;
  toggleSearch: () => void;
  togglePins: () => void;
  toggleContact: () => void;
}

/** A pane publica o seu bridge e, ao desmontar, limpa-o só se ainda for o
 *  dono (o ConversationView guarda-o em estado). */
export type ConversationHeaderBridgeUpdate =
  | ConversationHeaderBridge
  | null
  | ((previous: ConversationHeaderBridge | null) => ConversationHeaderBridge | null);

interface ConversationHeaderProps {
  conversation: Conversation;
  caps: Capability[];
  typing: boolean;
  /** Em grupos: quem está a escrever ("Ana está a escrever"). */
  typingLabel?: string;
  columnClass: string;
  searchOpen: boolean;
  onToggleSearch: () => void;
  pinsOpen: boolean;
  onTogglePins: () => void;
  contactOpen: boolean;
  onToggleContact: () => void;
  headerSwitcher: HeaderSwitcherState;
  onHeaderSwitcherChange: (state: HeaderSwitcherState) => void;
  /** Abrir a foto do avatar da conversa no lightbox; sem isto (ou sem foto)
   *  o avatar do header fica estático. */
  onOpenImage?: (image: LightboxImage) => void;
  onOpenMobile?: () => void;
  onOpenSettings?: () => void;
}

/** Header — 88px on desktop, 4 always-on actions. Vive fora da pane animada
 *  (no ConversationView); ao trocar de conversa só os dados de identidade
 *  (avatar, espaço, nome, estado e seletor) atravessam um blur curto, enquanto
 *  a barra de vidro e as ações ficam paradas. */
export function ConversationHeader({
  conversation,
  caps,
  typing,
  typingLabel,
  columnClass,
  searchOpen,
  onToggleSearch,
  pinsOpen,
  onTogglePins,
  contactOpen,
  onToggleContact,
  headerSwitcher,
  onHeaderSwitcherChange,
  onOpenImage,
  onOpenMobile,
  onOpenSettings,
}: ConversationHeaderProps) {
  const { t } = useI18n();
  const reduceMotion = useReducedMotion() ?? false;
  const setExtensionsOpen = useAppStore((s) => s.setExtensionsOpen);
  const people = useAppStore((s) => s.people);
  const allConversations = useAppStore((s) => s.conversations);
  // A plataforma não se repete sob o nome: fica no badge do avatar e em
  // «Plataforma ligada» no drawer. Aqui importa presença e contexto do contacto.
  // Grupos com membros mostram «Grupo · N membros»; DMs mantêm o contexto.
  const detail = conversationSubtitle(conversation, t("chat.groupCap"), (count) =>
    count === 1 ? t("chat.groupMembersOne") : t("chat.groupMembers", { count }),
  );
  const statusLabel = typing
    ? typingLabel || t("chat.typing")
    : conversation.online
      ? t("chat.online")
      : undefined;

  // Pessoa da conversa ativa (só DMs ligadas): com 2+ conversas ligadas, o
  // header ganha o seletor compacto para trocar de chat da mesma pessoa. O
  // avatar/badge do header continuam a ser os da CONVERSA ATIVA.
  const person = conversation.kind === "dm" ? personOfConversation(people, conversation.id) : undefined;
  const conversationsById = useMemo(
    () => new Map(allConversations.map((c) => [c.id, c] as const)),
    [allConversations],
  );
  const linked = useMemo(() => {
    if (!person) return [] as Conversation[];
    return person.conversationIds
      .map((id) => conversationsById.get(id))
      .filter((c): c is Conversation => !!c);
  }, [person, conversationsById]);
  const personName = person ? personDisplayName(person, conversationsById) : "";

  // Comunidade da conversa ativa (só grupos): o nome aparece por cima do
  // título e, com 2+ grupos, um seletor permite trocar de grupo no header.
  const spaceEntry = useMemo(() => {
    const key = spaceKeyOf(conversation);
    if (!key) return undefined;
    return buildSpaceIndex(allConversations).get(key);
  }, [conversation, allConversations]);
  const hasPersonSwitcher = Boolean(person && linked.length >= 2);
  const hasSpaceSwitcher = Boolean(spaceEntry && spaceEntry.groups.length >= 2);

  // Transição dos dados de identidade: saída e entrada em blur curto (sem
  // deslocamento). Com movimento reduzido fica só um fade rápido.
  const identityInitial = reduceMotion ? { opacity: 0 } : { opacity: 0, filter: "blur(10px)" };
  const identityAnimate = reduceMotion
    ? { opacity: 1, transition: reducedTransition() }
    : {
        opacity: 1,
        filter: "blur(0px)",
        transition: { duration: 0.26, ease: [0.22, 1, 0.36, 1] as const },
      };
  const identityExit = reduceMotion
    ? { opacity: 0, transition: reducedTransition() }
    : {
        opacity: 0,
        filter: "blur(8px)",
        transition: { duration: 0.14, ease: "easeIn" as const },
      };

  // Avatar da conversa ativa: com foto e handler, clicar abre a foto no
  // lightbox; sem foto (só iniciais) fica estático.
  const headerAvatarNode = (
    <span className="relative inline-flex shrink-0">
      <Avatar
        initials={conversation.initials}
        size="header"
        tone={conversation.tone}
        src={conversation.avatarUrl}
      />
      <PlatformBadge
        conversation={conversation}
        size={15}
        className="absolute -bottom-0.5 -right-0.5 border-[1.6px] border-canvas"
      />
    </span>
  );
  const headerAvatar =
    conversation.avatarUrl && onOpenImage ? (
      <AvatarPhotoButton
        label={t("chat.openAvatarPhotoAria", { name: conversation.title })}
        onOpen={() =>
          onOpenImage({
            url: conversation.avatarUrl as string,
            name: conversation.title,
            meta: conversation.platformName,
          })
        }
      >
        {headerAvatarNode}
      </AvatarPhotoButton>
    ) : (
      headerAvatarNode
    );

  return (
    <header className="glass app-header-glass pointer-events-auto absolute inset-x-0 top-0 z-20 flex h-[72px] items-center md:h-[88px]">
      <div className={cn(columnClass, "flex h-full items-center gap-2 sm:gap-3")}>
        {onOpenMobile && (
          <IconButton
            variant="panel"
            size="action"
            aria-label={t("chat.openConversations")}
            tooltip={t("chat.openConversations")}
            onClick={onOpenMobile}
            className="md:hidden max-[359px]:size-8 max-[359px]:[&_svg]:size-4"
          >
            <Menu />
          </IconButton>
        )}
        {/* Identidade da conversa ativa numa célula de grelha: a versão que
            sai e a que entra sobrepõem-se exatamente no mesmo lugar, cada uma
            com o seu blur/fade. A largura é sempre a do bloco, por isso o
            título trunca sem empurrar nada à volta. */}
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] items-center">
          <AnimatePresence initial={false}>
            <motion.div
              key={conversation.id}
              initial={identityInitial}
              animate={identityAnimate}
              exit={identityExit}
              className="col-start-1 row-start-1 flex min-w-0 items-center gap-2 sm:gap-3"
            >
              {/* Avatar e plataforma da CONVERSA ATIVA (mesmo quando a conversa
                  pertence a uma pessoa): identifica de onde vem a mensagem. O badge
                  fica em baixo à direita, como em todo o lado (ConversationAvatar);
                  a presença lê-se no texto sob o título, sem dot no avatar. */}
              {headerAvatar}
              <div className="min-w-0 flex-1">
                {conversation.space && (
                  <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold leading-none text-ink-muted">
                    <Users className="size-3 shrink-0" strokeWidth={2} aria-hidden />
                    <span className="min-w-0 truncate">{conversation.space.title}</span>
                  </div>
                )}
                <div className="min-w-0 truncate text-[17px] font-semibold leading-[1.25] tracking-[-0.01em] text-ink sm:text-[18px]">
                  <PhoneText value={conversation.title} />
                </div>
                {/* Linha sob o nome: o seletor de canais/chat fica sempre
                    encostado ao início da coluna de texto (nunca a seguir ao
                    título), por isso a posição não muda com o comprimento do
                    nome ao trocar de grupo. Estado/presença seguem ao lado. */}
                {(hasPersonSwitcher || hasSpaceSwitcher || statusLabel || detail) && (
                  <div className="mt-1 flex min-w-0 items-center gap-2">
                    {person && hasPersonSwitcher && (
                      <PersonChatSwitcher
                        conversation={conversation}
                        linked={linked}
                        personName={personName}
                        switcherOpen={
                          headerSwitcher?.kind === "person" &&
                          headerSwitcher.personId === person.id
                        }
                        onSwitcherOpenChange={(open) =>
                          onHeaderSwitcherChange(
                            open && person ? { kind: "person", personId: person.id } : null,
                          )
                        }
                      />
                    )}
                    {spaceEntry && hasSpaceSwitcher && (
                      <SpaceGroupSwitcher
                        conversation={conversation}
                        groups={spaceEntry.groups}
                        spaceName={spaceEntry.ref.title}
                        switcherOpen={
                          headerSwitcher?.kind === "space" &&
                          headerSwitcher.key === spaceEntry.key
                        }
                        onSwitcherOpenChange={(open) =>
                          onHeaderSwitcherChange(
                            open && spaceEntry
                              ? { kind: "space", key: spaceEntry.key }
                              : null,
                          )
                        }
                      />
                    )}
                    {(statusLabel || detail) && (
                      <div
                        className={cn(
                          "flex min-w-0 items-center gap-1 text-[12.5px] leading-none sm:gap-1.5",
                          // Em ecrãs estreitos o seletor sozinho já ocupa a
                          // linha; o texto ficaria reduzido a "G…" ao lado.
                          (hasPersonSwitcher || hasSpaceSwitcher) && "hidden sm:flex",
                        )}
                      >
                        {statusLabel && (
                          <>
                            <span
                              aria-hidden
                              className={cn(
                                "size-1.5 shrink-0 rounded-full",
                                typing ? "bg-berry" : "bg-success",
                              )}
                            />
                            <span
                              className={cn(
                                // Presença curta ("online") nunca é cortada;
                                // quem cede espaço é o detalhe longo ao lado.
                                // Em "a escrever" o rótulo pode ser longo e trunca.
                                typing ? "min-w-0 truncate" : "shrink-0",
                                "font-semibold",
                                typing ? "text-berry" : "text-ink",
                              )}
                            >
                              {statusLabel}
                            </span>
                            {detail && <span aria-hidden className="text-ink-muted">·</span>}
                          </>
                        )}
                        {detail && <span className="truncate text-ink-muted">{detail}</span>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Em ecrãs < sm as definições vivem no cartão de conta do drawer
              de conversas: esconder o atalho aqui liberta largura para o
              título da conversa (375px). Entre sm e md fica o atalho direto
              (mesmo [data-settings-trigger] da sidebar para o foco no fecho). */}
          <IconButton
            variant="panel"
            size="action"
            data-settings-trigger
            aria-label={t("sidebar.settings")}
            tooltip={t("sidebar.settings")}
            onClick={() => (onOpenSettings ? onOpenSettings() : setExtensionsOpen(true))}
            className="hidden sm:inline-flex md:hidden"
          >
            <Settings />
          </IconButton>
          {caps.includes("calls") && (
            <IconButton
              variant="panel"
              size="action"
              aria-label={t("chat.callAria", { title: conversation.title })}
              tooltip={t("chat.call")}
              onClick={() => toast(t("chat.call"), { description: t("chat.callsUnsupported") })}
              className="hidden sm:inline-flex"
            >
              <Phone />
            </IconButton>
          )}
          {caps.includes("videoCalls") && (
            <IconButton
              variant="panel"
              size="action"
              aria-label={t("chat.videoCallAria", { title: conversation.title })}
              tooltip={t("chat.videoCall")}
              onClick={() => toast(t("chat.videoCall"), { description: t("chat.callsUnsupported") })}
              className="hidden sm:inline-flex"
            >
              <Video />
            </IconButton>
          )}
          <IconButton
            variant="panel"
            size="action"
            data-search-trigger
            aria-label={t("chat.searchConversation")}
            tooltip={
              <span className="inline-flex items-center gap-1.5">
                {t("chat.searchConversation")}
                <span className="inline-flex items-center gap-0.5">
                  {IS_MAC ? (
                    <Keycap variant="ink" className="h-[18px] rounded-[5px] px-1 text-[10px]">
                      ⌘
                    </Keycap>
                  ) : (
                    <>
                      <Keycap variant="ink" className="h-[18px] rounded-[5px] px-1 text-[10px]">
                        Ctrl
                      </Keycap>
                      <span className="text-[10px] opacity-60">+</span>
                    </>
                  )}
                  <Keycap variant="ink" className="h-[18px] rounded-[5px] px-1 text-[10px]">
                    F
                  </Keycap>
                </span>
              </span>
            }
            aria-expanded={searchOpen}
            aria-controls="conversation-search"
            aria-keyshortcuts={SEARCH_SHORTCUT}
            onClick={onToggleSearch}
            className={cn(searchOpen && "border-berry/30 text-berry", "max-[359px]:size-8 max-[359px]:[&_svg]:size-4")}
          >
            <Search />
          </IconButton>
          <IconButton
            variant="panel"
            size="action"
            data-pins-trigger
            aria-label={t("chat.pinnedMessages")}
            tooltip={t("chat.pinnedMessages")}
            aria-expanded={pinsOpen}
            aria-controls="conversation-pins"
            onClick={onTogglePins}
            className={cn(pinsOpen && "border-berry/30 text-berry", "max-[359px]:size-8 max-[359px]:[&_svg]:size-4")}
          >
            <Pin />
          </IconButton>
          <IconButton
            variant="panel"
            size="action"
            aria-label={t("chat.contactInfo")}
            tooltip={t("chat.contactInfo")}
            aria-pressed={contactOpen}
            onClick={onToggleContact}
            // Em ecrãs muito estreitos (320px) o botão de info sai do header
            // para o título/switchers respirarem; continua acessível pelo
            // menu «⋯» de cada conversa no drawer.
            className={cn(contactOpen && "border-berry/30 text-berry", "max-[359px]:hidden")}
          >
            <Info />
          </IconButton>
        </div>
      </div>
    </header>
  );
}
