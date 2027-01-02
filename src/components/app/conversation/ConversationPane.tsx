import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type RefObject,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowDown, Ban, Loader2, Lock, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { displayMessageText } from "../../../lib/attachments";
import { cn } from "../../../lib/cn";
import {
  groupMembers,
  readWatermarks,
  receiptStatusFor,
  resolveAuthor,
  resolveTypingActors,
  typingLabelFor,
  type GroupMember,
} from "../../../lib/groupChat";
import { mentionDirectory } from "../../../lib/mentions";
import { useChatLayoutSettings } from "../../../lib/chatLayoutSettings";
import { useI18n } from "../../../lib/i18n";
import { usePerformanceSettings } from "../../../lib/performanceSettings";
import type { Conversation, Message, TypingParticipant } from "../../../lib/providers/types";
import {
  nameInitials,
  resolvedSelfName,
  SELF_AVATAR_TONE,
  useProfileStore,
} from "../../../lib/profile";
import { effectiveCapabilities } from "../../../lib/extensions/conversationCapabilities";
import { useAppStore } from "../../../lib/store";
import { scrollMessageToCenter } from "../../../lib/messageScroll";
import { MOTION, messageMotionKey } from "../../../lib/messageMotion";
import type { LightboxImage } from "../chat/BubbleImage";
import { MessageRow } from "../chat/MessageRow";
import { MemberProfilePopover, type ProfileAnchor } from "../chat/MemberProfilePopover";
import { Button } from "../../ui/Button";
import { TypingBubble } from "../chat/TypingBubble";
import { ChatLoading } from "./ChatLoading";
import { MessageInspectorDrawer, type MessageInspectorMode } from "./MessageInspectorDrawer";
import { ConversationComposer, type ConversationComposerHandle } from "./ConversationComposer";
import {
  CONVERSATION_COLUMN_CLASS,
  type ConversationHeaderBridge,
  type ConversationHeaderBridgeUpdate,
} from "./ConversationHeader";
import { ConversationPinsDock, useConversationPins } from "./ConversationPins";
import { ConversationSearchDock, useConversationSearch } from "./ConversationSearch";

// Referência estável: um `[]` novo por snapshot faz o useSyncExternalStore
// entrar em loop quando não há mensagens.
const EMPTY_MESSAGES: Message[] = [];
const EMPTY_WATERMARKS: ReadonlyMap<string, GroupMember[]> = new Map();
const EMPTY_TYPING_ACTORS: TypingParticipant[] = [];

/** Duração do clarão de vapor ao chegar mensagem com o utilizador subido
 *  (sincronizada com a animação CSS `.incoming-vapor--visible`). */
const INCOMING_VAPOR_MS = 2000;

/** Últimas rows tratadas como "recentes": mantêm projeção de layout e não
 *  usam content-visibility. As restantes são histórico antigo. */
const RECENT_ROW_WINDOW = 30;

/** Janela de renderização: número inicial de rows montadas (a partir do fim)
 *  e quantas rows revelar/carregar de cada vez ao subir. A lista completa
 *  carregada vive no store; isto só limita o DOM/React montado. */
const INITIAL_RENDER_WINDOW = 24;
const RENDER_PAGE_SIZE = 50;
/** Ecrã em branco na abertura; o aviso com o strawberry_mono só surge se demorar. */
const SLOW_LOADING_DELAY_MS = 3000;

/** Ancoragem instantânea ao fundo (sem animação de scroll). */
function pinToBottom(el: HTMLDivElement) {
  el.scrollTop = el.scrollHeight;
}

export type ConversationReadOnlyKind = "blocked" | "channel" | "permissions" | "fallback";

/**
 * Barra no lugar do composer quando a conversa não aceita escrita (Bridge
 * v1.8): bloqueada pelo utilizador, canal só de leitura, sem permissão no
 * grupo, ou sem a capability `sendText`. As ações que continuam nas
 * capacidades da conversa (reações, pesquisa, pins) ficam nas mensagens e
 * no header; só a área de escrita é substituída.
 */
function ConversationReadOnlyBar({
  kind,
  columnClass,
  canUnblock,
  unblocking,
  onUnblock,
}: {
  kind: ConversationReadOnlyKind;
  columnClass: string;
  canUnblock: boolean;
  unblocking: boolean;
  onUnblock: () => void;
}) {
  const { t } = useI18n();
  const Icon = kind === "blocked" ? Ban : kind === "permissions" ? ShieldAlert : Lock;
  const title =
    kind === "blocked"
      ? t("chat.blockedTitle")
      : kind === "channel"
        ? t("chat.channelReadOnlyTitle")
        : kind === "permissions"
          ? t("chat.permissionsReadOnlyTitle")
          : t("chat.readOnlyTitle");
  const description =
    kind === "blocked"
      ? t("chat.blockedDesc")
      : kind === "channel"
        ? t("chat.channelReadOnlyDesc")
        : kind === "permissions"
          ? t("chat.permissionsReadOnlyDesc")
          : t("chat.readOnlyDesc");
  return (
    <div className="shrink-0">
      <div className={cn(columnClass, "pb-3")}>
        <div
          role="status"
          className="flex items-center gap-3 rounded-[22px] border border-line-soft bg-panel px-4 py-3.5 shadow-card sm:px-5"
        >
          <span
            aria-hidden
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-inset text-ink-muted"
          >
            <Icon className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold leading-tight text-ink">
              {title}
            </span>
            <span className="mt-0.5 block text-[12px] leading-snug text-ink-muted">
              {description}
            </span>
          </span>
          {kind === "blocked" && canUnblock && (
            <Button
              size="sm"
              variant="secondary"
              disabled={unblocking}
              onClick={onUnblock}
              aria-label={t("chat.unblock")}
              className="shrink-0"
            >
              {unblocking && (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              )}
              {t("chat.unblock")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

interface ConversationPaneProps {
  conversation: Conversation;
  /** Ref do composer elevada ao ConversationView: é ela que recebe os
   *  ficheiros largados em qualquer ponto da janela (drop global). */
  composerRef?: RefObject<ConversationComposerHandle | null>;
  /** Painel de detalhes aberto/fechado: vive no ConversationView para
   *  sobreviver à troca de conversa (trocar de chat dentro do painel). */
  contactOpen: boolean;
  onContactOpenChange: (open: boolean) => void;
  /** Publica estado/controlos para o header persistente do ConversationView
   *  (pesquisa, pins, contacto e indicadores de presença da pane ativa). */
  onHeaderBridgeChange: (update: ConversationHeaderBridgeUpdate) => void;
  /** Abrir imagem no lightbox: o estado vive no ConversationView, com o
   *  painel de detalhes, para o drawer (fora desta pane) abrir imagens. */
  onOpenImage: (image: LightboxImage) => void;
  /** Raiz da área da conversa onde os drawers são portados, para ficarem
   *  acima do header glass (fora do stacking context isolado desta pane). */
  overlayRoot?: RefObject<HTMLElement | null>;
}

/** Visão da conversa selecionada: mensagens, pesquisa, docks e composer. O
 *  header vive no ConversationView, fora da pane animada; os overlays de
 *  contacto/lightbox também. Só é montada quando há uma conversa ativa. */
export function ConversationPane({
  conversation,
  composerRef: externalComposerRef,
  contactOpen,
  onContactOpenChange,
  onHeaderBridgeChange,
  onOpenImage,
  overlayRoot,
}: ConversationPaneProps) {
  const { t } = useI18n();
  const chatLayout = useChatLayoutSettings((s) => s.chatLayout);
  const disableBackdropBlur = usePerformanceSettings((s) => s.disableBackdropBlur);
  // O manifesto da extensão é o teto das capacidades: o snapshot em
  // `conversation.capabilities` pode vir persistido de uma versão antiga e,
  // desde a Bridge v1.8, pode declarar um subconjunto por conversa (ex.: um
  // canal só de leitura omite `sendText`). As efetivas são a interseção.
  const extensionCaps = useAppStore((s) =>
    s.extensions.find((e) => e.manifest.id === conversation.providerId)?.manifest.capabilities,
  );
  const extensionFormatting = useAppStore((s) =>
    s.extensions.find((e) => e.manifest.id === conversation.providerId)?.manifest.formatting,
  );
  const messages = useAppStore((s) => s.messages[conversation.id] ?? EMPTY_MESSAGES);
  const messagesCached = useAppStore((s) =>
    Object.prototype.hasOwnProperty.call(s.messages, conversation.id),
  );
  const conversationLoading = useAppStore((s) => !!s.conversationLoading?.[conversation.id]);
  const history = useAppStore((s) => s.historyByConversation[conversation.id]);
  const loadOlderMessages = useAppStore((s) => s.loadOlderMessages);
  const liveEvents = useAppStore((s) => s.liveEvents);
  // Só a ÚLTIMA mensagem enviada mostra o estado (sent/delivered/seen);
  // as restantes mostram só a hora, como no Signal/WhatsApp.
  const lastOutgoingId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.side === "out" && !m.deleted && m.text !== "[mensagem apagada]") return m.id;
    }
    return null;
  }, [messages]);
  const messageById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  // Grupos: membros normalizados e watermark de leitores (última mensagem
  // enviada que cada membro leu). Em DMs nada disto se aplica.
  const isGroupConversation = conversation.kind === "group";
  // Nome local para "eu": o nome definido em Settings > Profile (o mesmo da
  // sidebar) ou, sem nome definido, o pronome localizado. Nas citações de
  // mensagens minhas mostramos isto em vez do nome do perfil do provider.
  const profileName = useProfileStore((s) => s.name);
  const localSelfName = resolvedSelfName(profileName);
  const selfLabel = localSelfName || t("chat.you");
  const members = useMemo(
    () => (isGroupConversation ? groupMembers(conversation, localSelfName) : []),
    [isGroupConversation, conversation, localSelfName],
  );
  const watermarks = useMemo(
    () => (isGroupConversation ? readWatermarks(messages, members) : EMPTY_WATERMARKS),
    [isGroupConversation, messages, members],
  );
  // Modo Discord: identidade de cada lado como no cabeçalho (sou eu / o contacto).
  // O tom do próprio utilizador é sempre o mesmo do cartão da sidebar.
  const selfAuthor = useMemo<GroupMember>(() => {
    const selfMember = members.find((m) => m.isSelf);
    if (selfMember) {
      return {
        ...selfMember,
        name: selfLabel,
        initials: nameInitials(selfLabel),
        tone: SELF_AVATAR_TONE,
      };
    }
    return {
      id: "self",
      name: selfLabel,
      initials: nameInitials(selfLabel),
      tone: SELF_AVATAR_TONE,
      isSelf: true,
    };
  }, [members, selfLabel]);
  const contactAuthor = useMemo<GroupMember>(
    () => ({
      id: conversation.id,
      name: conversation.title,
      initials: conversation.initials?.trim() ? conversation.initials : nameInitials(conversation.title),
      tone: conversation.tone ?? "peach",
      ...(conversation.avatarUrl ? { avatarUrl: conversation.avatarUrl } : {}),
      isSelf: false,
    }),
    [conversation],
  );
  const typing = useAppStore((s) => !!s.typingByConversation[conversation.id]);
  const typingParticipants = useAppStore(
    (s) => s.typingActorsByConversation[conversation.id] ?? EMPTY_TYPING_ACTORS,
  );
  const attributedTypers = useMemo(
    () => (isGroupConversation ? resolveTypingActors(typingParticipants, members) : []),
    [isGroupConversation, typingParticipants, members],
  );
  const typingLabel =
    attributedTypers.length > 0
      ? typingLabelFor(attributedTypers, (key, vars) => t(key, vars))
      : undefined;
  const allConversations = useAppStore((s) => s.conversations);
  const hiddenConversationIds = useAppStore((s) => s.hiddenConversationIds);
  const mentionMembers = useMemo(
    () =>
      mentionDirectory(
        isGroupConversation ? members : [],
        allConversations,
        hiddenConversationIds,
      ),
    [isGroupConversation, members, allConversations, hiddenConversationIds],
  );
  const [mentionDetails, setMentionDetails] = useState<{
    handle: string;
    member?: GroupMember;
    anchor: ProfileAnchor;
  } | null>(null);
  const handleMentionClick = useCallback(
    (handle: string, member: GroupMember | undefined, anchor: DOMRect) => {
      setMentionDetails({ handle, member, anchor });
    },
    [],
  );
  const handleAuthorClick = useCallback((member: GroupMember, anchor: DOMRect) => {
    setMentionDetails({ handle: "", member, anchor });
  }, []);
  const contactInfoRequest = useAppStore((s) => s.contactInfoRequest);
  const clearContactInfoRequest = useAppStore((s) => s.clearContactInfoRequest);
  const authorMessagesRequest = useAppStore((s) => s.authorMessagesRequest);
  const clearAuthorMessagesRequest = useAppStore((s) => s.clearAuthorMessagesRequest);
  const setDraft = useAppStore((s) => s.setDraft);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const reactToMessage = useAppStore((s) => s.reactToMessage);
  const deleteMessage = useAppStore((s) => s.deleteMessage);
  const deleteMessageRemote = useAppStore((s) => s.deleteMessageRemote);
  const setConversationBlocked = useAppStore((s) => s.setConversationBlocked);

  const reduceMotion = useReducedMotion();
  // Seq de motion no momento em que esta conversa monta: só eventos live
  // posteriores animam (histórico, sync, reload e troca de conversa não).
  const mountSeqRef = useRef(useAppStore.getState().liveSeq ?? 0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const ownComposerRef = useRef<ConversationComposerHandle>(null);
  const composerRef = externalComposerRef ?? ownComposerRef;
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [inspector, setInspector] = useState<{
    mode: MessageInspectorMode;
    messageId: string;
  } | null>(null);
  const lastContactInfoSeqRef = useRef<number | null>(null);
  const lastAuthorMessagesSeqRef = useRef<number | null>(null);

  const conversationId = conversation.id;
  // Capacidades efetivas desta conversa (Bridge v1.8): manifesto ∩ declarado
  // pela bridge para esta conversa; sem manifesto instalado valem as da
  // conversa. Memoizadas: o header bridge depende desta referência.
  const caps = useMemo(
    () =>
      extensionCaps
        ? effectiveCapabilities(extensionCaps, conversation.capabilities)
        : conversation.capabilities,
    [extensionCaps, conversation.capabilities],
  );
  const isBlockedConversation =
    Boolean(conversation.blocked) || conversation.sendRestriction === "blocked";
  const canWriteConversation =
    !isBlockedConversation && !conversation.sendRestriction && caps.includes("sendText");
  const readOnlyKind: ConversationReadOnlyKind = isBlockedConversation
    ? "blocked"
    : conversation.sendRestriction === "channel"
      ? "channel"
      : conversation.sendRestriction === "permissions"
        ? "permissions"
        : "fallback";
  const [unblocking, setUnblocking] = useState(false);

  async function handleUnblock() {
    if (unblocking) return;
    setUnblocking(true);
    try {
      await setConversationBlocked(conversationId, false);
      toast.success(t("chat.unblockedToast"));
    } catch (error) {
      toast.error(t("chat.unblockError"), {
        description: error instanceof Error && error.message ? error.message : undefined,
      });
    } finally {
      setUnblocking(false);
    }
  }

  // «Info do contacto» no menu de contexto da sidebar: abre o drawer uma vez
  // por pedido (seq) e consome o pedido para não reabrir ao voltar à conversa.
  useEffect(() => {
    if (!contactInfoRequest || contactInfoRequest.conversationId !== conversationId) return;
    if (lastContactInfoSeqRef.current === contactInfoRequest.seq) return;
    lastContactInfoSeqRef.current = contactInfoRequest.seq;
    setInspector(null);
    onContactOpenChange(true);
    clearContactInfoRequest();
  }, [contactInfoRequest, conversationId, clearContactInfoRequest, onContactOpenChange]);

  // Utilizador subido na conversa (longe do fundo) + mensagens de entrada
  // por ler em baixo: alimentam o botão de salto e o vapor no fundo do
  // viewport. A distância ao fundo usa histerese para não piscar durante
  // scrolls suaves: afasta >160px, só volta ao fundo abaixo de 48px.
  // O vapor é só um clarão de alerta à chegada (banda sólida que aparece e
  // some em ~2s); o indicador persistente de não lidas é o selo do botão.
  const [scrolledAway, setScrolledAway] = useState(false);
  const [unreadBelow, setUnreadBelow] = useState(0);
  const [incomingFlash, setIncomingFlash] = useState(false);
  const [renderWindow, setRenderWindow] = useState({
    conversationId: conversation.id,
    limit: INITIAL_RENDER_WINDOW,
  });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const pendingAnchorRef = useRef<{
    height: number;
    top: number;
    targetLength: number;
    targetLimit: number;
  } | null>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const incomingFlashTimerRef = useRef<number | undefined>(undefined);
  const scrolledAwayRef = useRef(false);
  // Enquanto o utilizador não subir na conversa, todo o conteúdo novo (sync
  // da bridge ao abrir, imagens, typing) ancora ao fundo de forma
  // instantânea: nunca deve haver um scroll visível do topo para o fim.
  const initialPinRef = useRef(true);

  // Abertura em dois tempos: primeiro pinta o header + loader com o
  // strawberry_mono; só depois monta a lista de mensagens numa transition do
  // React (deixa o clique responder e o loader animar sem congelar a app).
  // Com mensagens em cache/localStorage não há fetch nenhum — só a montagem.
  const [bootstrapping, setBootstrapping] = useState(true);
  const [mountingMessages, startMountingMessages] = useTransition();
  const [slowLoading, setSlowLoading] = useState(false);
  const showChatLoader =
    bootstrapping || mountingMessages || (conversationLoading && !messagesCached);

  useEffect(() => {
    if (conversationLoading) {
      setBootstrapping(true);
      return;
    }
    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        startMountingMessages(() => setBootstrapping(false));
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [conversation.id, conversationLoading]);

  // Abertura normal = ecrã em branco (sem spinner). Só passado alguns segundos
  // de espera aparece o aviso com o ícone.
  useEffect(() => {
    setSlowLoading(false);
    if (!showChatLoader) return;
    const timer = window.setTimeout(() => setSlowLoading(true), SLOW_LOADING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [showChatLoader, conversation.id]);

  useEffect(() => {
    if (showChatLoader) return;
    const el = scrollRef.current;
    if (el && initialPinRef.current) pinToBottom(el);
  }, [showChatLoader, conversation.id]);

  useLayoutEffect(() => {
    // Nova conversa/mount: começa no fundo antes da primeira pintura, sem
    // pendentes nem animação.
    scrolledAwayRef.current = false;
    initialPinRef.current = true;
    setScrolledAway(false);
    setUnreadBelow(0);
    window.clearTimeout(incomingFlashTimerRef.current);
    setIncomingFlash(false);
    const el = scrollRef.current;
    if (!el) return;
    pinToBottom(el);
    const updateAwayFromBottom = () => {
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (scrolledAwayRef.current) {
        if (distanceFromBottom < 48) {
          scrolledAwayRef.current = false;
          setScrolledAway(false);
          setUnreadBelow(0);
          window.clearTimeout(incomingFlashTimerRef.current);
          setIncomingFlash(false);
        }
      } else if (distanceFromBottom > 160) {
        scrolledAwayRef.current = true;
        initialPinRef.current = false;
        setScrolledAway(true);
      }
    };
    el.addEventListener("scroll", updateAwayFromBottom, { passive: true });
    return () => {
      el.removeEventListener("scroll", updateAwayFromBottom);
      window.clearTimeout(incomingFlashTimerRef.current);
    };
  }, [conversationId]);

  // A altura do conteúdo muda após o mount (sync, imagens, pill de typing).
  // Mantém a âncora ao fundo sem animação enquanto o utilizador está no fundo;
  // se subiu, não mexe no scroll.
  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const observer = new ResizeObserver(() => {
      if (!scrolledAwayRef.current) pinToBottom(el);
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [conversationId]);

  // Só faz auto-scroll quando chegam novas mensagens (ou no mount): reações,
  // edições e eliminações não devem puxar o utilizador para o fundo.
  // Subido na conversa (>160px do fundo), nenhuma mensagem nova força o
  // salto — nem as próprias ("out") que o utilizador acabou de enviar: o
  // botão de salto já aparece por estar afastado, e as de entrada disparam
  // um clarão breve de vapor no fundo do viewport (só alerta visual; o
  // estado persistente vive no selo do botão).
  const prevMessageCountRef = useRef<number | null>(null);
  const prevLastMessageIdRef = useRef<string | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const prev = prevMessageCountRef.current;
    const prevLastId = prevLastMessageIdRef.current;
    const lastId = messages[messages.length - 1]?.id ?? null;
    prevMessageCountRef.current = messages.length;
    prevLastMessageIdRef.current = lastId;
    if (prev === null) return;
    // Prepend (página antiga / revelar histórico) não é mensagem nova: a
    // âncora de scroll é restaurada no layout effect acima.
    const appended = messages.length > prev && (prev === 0 || lastId !== prevLastId);
    if (appended) {
      const newIncomingCount =
        prev === 0 ? 0 : messages.slice(prev).filter((m) => m.side === "in").length;
      if (scrolledAwayRef.current) {
        // Nunca arrasta o utilizador para baixo: as de entrada contam para o
        // selo/vapor; as próprias apenas ficam por ler em baixo (o botão já
        // está visível por estar afastado do fundo).
        if (newIncomingCount > 0) {
          setUnreadBelow((count) => count + newIncomingCount);
          // Clarão único de ~2s (reinicia se chegarem mais): aparece com a
          // mensagem e some pouco depois, mesmo com não lidas por abrir.
          window.clearTimeout(incomingFlashTimerRef.current);
          setIncomingFlash(true);
          incomingFlashTimerRef.current = window.setTimeout(() => setIncomingFlash(false), INCOMING_VAPOR_MS);
        }
        return;
      }
      if (initialPinRef.current || prev === null || reduceMotion) {
        pinToBottom(el);
      } else {
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      }
    }
  }, [messages, reduceMotion]);

  // O pill de typing aparece com ~250 ms de atraso e aumenta a altura do
  // conteúdo; se o utilizador está no fundo, mantém-se colado ao fundo para
  // o pill não ficar cortado junto ao composer. Subido na conversa, não mexe.
  useEffect(() => {
    if (!typing) return;
    const timer = window.setTimeout(() => {
      const el = scrollRef.current;
      if (!el || scrolledAwayRef.current) return;
      if (initialPinRef.current || reduceMotion) pinToBottom(el);
      else el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }, MOTION.typingDelayMs + 20);
    return () => window.clearTimeout(timer);
  }, [typing, reduceMotion]);

  const pinsRef = useRef<{ closePins: (restoreFocus?: boolean) => void } | null>(null);
  const canSearchExtension = caps.includes("search");
  const search = useConversationSearch({
    messages,
    conversationId,
    canSearchExtension,
    members,
    scrollRef,
    reduceMotion: Boolean(reduceMotion),
    onBeforeOpen: () => {
      onContactOpenChange(false);
      setInspector(null);
      pinsRef.current?.closePins(false);
    },
  });
  // «Ver mensagens» no perfil de um membro (também pedido pelo drawer):
  // abre a pesquisa da conversa já filtrada a essa pessoa.
  useEffect(() => {
    if (!authorMessagesRequest || authorMessagesRequest.conversationId !== conversationId) {
      return;
    }
    if (lastAuthorMessagesSeqRef.current === authorMessagesRequest.seq) return;
    lastAuthorMessagesSeqRef.current = authorMessagesRequest.seq;
    const target = members.find(
      (m) =>
        m.id === authorMessagesRequest.memberId ||
        (m.aliases?.includes(authorMessagesRequest.memberId) ?? false),
    );
    clearAuthorMessagesRequest();
    if (!target) return;
    onContactOpenChange(false);
    search.openAuthorSearch(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    authorMessagesRequest,
    conversationId,
    members,
    clearAuthorMessagesRequest,
    onContactOpenChange,
  ]);
  const pins = useConversationPins({
    messages,
    conversationId,
    scrollRef,
    reduceMotion: Boolean(reduceMotion),
    onBeforeOpen: () => {
      onContactOpenChange(false);
      setInspector(null);
      search.closeSearch(false);
    },
  });
  pinsRef.current = { closePins: pins.closePins };
  const pinsApiRef = useRef(pins);
  pinsApiRef.current = pins;
  const searchApiRef = useRef(search);
  searchApiRef.current = search;
  const contactOpenRef = useRef(contactOpen);
  contactOpenRef.current = contactOpen;
  // O header vive no ConversationView (fora da pane animada). As ações são
  // lidas por referência para o header continuar a controlar a pesquisa, os
  // pins e o inspector desta pane sem voltar a registar closures a cada render.
  const headerOpsRef = useRef<Pick<
    ConversationHeaderBridge,
    "toggleSearch" | "togglePins" | "toggleContact"
  > | null>(null);
  headerOpsRef.current = {
    toggleSearch: () => {
      const current = searchApiRef.current;
      if (current.open) current.closeSearch();
      else current.openSearch();
    },
    togglePins: () => {
      const current = pinsApiRef.current;
      if (current.open) current.closePins();
      else current.openPins();
    },
    toggleContact: () => {
      const open = contactOpenRef.current;
      if (!open) {
        searchApiRef.current.closeSearch(false);
        pinsApiRef.current.closePins(false);
        setInspector(null);
      }
      onContactOpenChange(!open);
    },
  };
  useLayoutEffect(() => {
    onHeaderBridgeChange({
      conversationId,
      caps,
      typing,
      typingLabel,
      searchOpen: search.open,
      pinsOpen: pins.open,
      toggleSearch: () => headerOpsRef.current?.toggleSearch(),
      togglePins: () => headerOpsRef.current?.togglePins(),
      toggleContact: () => headerOpsRef.current?.toggleContact(),
    });
  }, [
    conversationId,
    caps,
    typing,
    typingLabel,
    search.open,
    pins.open,
    onHeaderBridgeChange,
  ]);
  // Ao sair (troca de conversa / fecho), limpa o bridge só se ainda for o
  // desta pane: uma pane nova nunca fica sem controlos por causa da anterior.
  useLayoutEffect(
    () => () => {
      onHeaderBridgeChange((previous) =>
        previous?.conversationId === conversationId ? null : previous,
      );
    },
    [conversationId, onHeaderBridgeChange],
  );

  const replyTarget = replyToId ? (messageById.get(replyToId) ?? null) : null;
  const editingTarget = editingId ? (messageById.get(editingId) ?? null) : null;
  const inspectorMessage = inspector ? (messageById.get(inspector.messageId) ?? null) : null;
  const recentRowStart = Math.max(0, messages.length - RECENT_ROW_WINDOW);
  const effectiveRenderLimit =
    renderWindow.conversationId === conversation.id ? renderWindow.limit : INITIAL_RENDER_WINDOW;
  const windowStart = Math.max(0, messages.length - effectiveRenderLimit);
  const visibleMessages = useMemo(() => messages.slice(windowStart), [messages, windowStart]);
  const hasOlderMessages = windowStart > 0 || Boolean(history?.hasMore);

  useLayoutEffect(() => {
    const anchor = pendingAnchorRef.current;
    if (!anchor) return;
    if (messages.length < anchor.targetLength || effectiveRenderLimit < anchor.targetLimit) return;
    const el = scrollRef.current;
    pendingAnchorRef.current = null;
    if (!el) return;
    el.scrollTop = Math.max(0, el.scrollHeight - anchor.height + anchor.top);
  }, [messages, effectiveRenderLimit]);

  const revealOlder = useCallback(() => {
    if (windowStart <= 0) return false;
    const el = scrollRef.current;
    const targetLimit = Math.min(messages.length, effectiveRenderLimit + RENDER_PAGE_SIZE);
    pendingAnchorRef.current = el
      ? { height: el.scrollHeight, top: el.scrollTop, targetLength: messages.length, targetLimit }
      : null;
    setRenderWindow({ conversationId: conversation.id, limit: targetLimit });
    return true;
  }, [windowStart, effectiveRenderLimit, messages.length, conversation.id]);

  const handleLoadOlder = useCallback(async () => {
    if (loadingOlderRef.current) return;
    if (revealOlder()) return;
    if (!history?.hasMore) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const snapshot = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
    const beforeLen = messages.length;
    try {
      const ok = await loadOlderMessages(conversation.id);
      if (ok) {
        const afterLen = useAppStore.getState().messages[conversation.id]?.length ?? beforeLen;
        const added = Math.max(0, afterLen - beforeLen);
        const limit = effectiveRenderLimit + Math.max(RENDER_PAGE_SIZE, added);
        if (snapshot) {
          pendingAnchorRef.current = {
            ...snapshot,
            targetLength: afterLen,
            targetLimit: limit,
          };
        }
        setRenderWindow({ conversationId: conversation.id, limit });
      }
    } catch {
      /* bridge sem histórico/paginação: mantém o que está carregado */
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [revealOlder, history?.hasMore, loadOlderMessages, conversation.id, messages.length, effectiveRenderLimit]);

  useEffect(() => {
    const sentinel = topSentinelRef.current;
    const root = scrollRef.current;
    if (!sentinel || !root || !hasOlderMessages) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void handleLoadOlder();
      },
      { root, rootMargin: "600px 0px 0px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasOlderMessages, handleLoadOlder, loadingOlder, conversation.id, effectiveRenderLimit, showChatLoader]);

  const highlightedMessageId = search.highlightedMessageId ?? pins.highlightedMessageId;
  useEffect(() => {
    if (!highlightedMessageId) return;
    const index = messages.findIndex((m) => m.id === highlightedMessageId);
    if (index < 0) return;
    const start = Math.max(0, messages.length - effectiveRenderLimit);
    if (index >= start) return;
    setRenderWindow({ conversationId: conversation.id, limit: messages.length - index + 8 });
    const raf = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        scrollMessageToCenter(scrollRef.current, highlightedMessageId, reduceMotion ? "auto" : "smooth");
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [highlightedMessageId, messages, effectiveRenderLimit, conversation.id, reduceMotion]);

  // Callbacks estáveis para as rows memoizadas: o mapa de props só muda nas
  // rows afetadas (mensagem, highlight, pin, reply/edit dessa row).
  const handleReact = useCallback(
    (m: Message) => {
      reactToMessage(conversationId, m.id, "❤️");
    },
    [reactToMessage, conversationId],
  );
  const handleReply = useCallback((m: Message) => {
    setEditingId(null);
    setReplyToId(m.id);
    composerRef.current?.focus();
  }, []);
  const handleTogglePin = useCallback((m: Message) => {
    pinsApiRef.current.togglePin(m.id);
  }, []);
  const handleEdit = useCallback(
    (m: Message) => {
      setReplyToId(null);
      setEditingId(m.id);
      // Placeholders antigos de anexo (`[CIOP.gp]`) não entram no editor.
      setDraft(conversationId, displayMessageText(m) ?? "");
      composerRef.current?.focus();
    },
    [conversationId, setDraft],
  );
  const handleDeleteLocal = useCallback(
    (m: Message) => {
      deleteMessage(conversationId, m.id);
    },
    [conversationId, deleteMessage],
  );
  const handleDeleteRemote = useCallback(
    (m: Message) => {
      void deleteMessageRemote(conversationId, m.id);
    },
    [conversationId, deleteMessageRemote],
  );
  const handleRetrySend = useCallback(
    (m: Message) => {
      deleteMessage(conversationId, m.id);
      // Os bytes (dataBase64) vivem só na mensagem em memória:
      // o Retry reenvia-os tal e qual.
      void sendMessage(conversationId, {
        text: m.text,
        attachments: m.attachments,
        replyTo: m.replyTo,
      });
    },
    [conversationId, deleteMessage, sendMessage],
  );
  const handleRetryEdit = useCallback((m: Message, text: string) => {
    void composerRef.current?.commitEdit(m.id, text);
  }, []);
  const closeInspector = useCallback(() => setInspector(null), []);
  const openInspector = useCallback(
    (m: Message, mode: MessageInspectorMode) => {
      onContactOpenChange(false);
      searchApiRef.current.closeSearch(false);
      pinsApiRef.current.closePins(false);
      setInspector({ mode, messageId: m.id });
    },
    [onContactOpenChange],
  );
  const handleOpenDetails = useCallback(
    (m: Message) => openInspector(m, "details"),
    [openInspector],
  );
  const handleOpenEditHistory = useCallback(
    (m: Message) => openInspector(m, "history"),
    [openInspector],
  );
  const handleSwitchInspectorMode = useCallback((mode: MessageInspectorMode) => {
    setInspector((prev) => (prev ? { ...prev, mode } : prev));
  }, []);

  // Salto para o fundo: o "no fundo" (e a limpeza dos pendentes) confirma-se
  // no listener de scroll ao chegar perto do fundo; aqui limpa-se já a
  // contagem para o vapor não ficar atrás durante o salto.
  function jumpToBottom() {
    const el = scrollRef.current;
    if (!el) return;
    setUnreadBelow(0);
    el.scrollTo({ top: el.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
  }

  function clearContext() {
    if (editingId) setDraft(conversation.id, "");
    setEditingId(null);
    setReplyToId(null);
  }

  function handleEditSaved(messageId: string) {
    if (editingId === messageId) {
      setEditingId(null);
      setDraft(conversation.id, "");
    }
  }

  // Coluna de leitura centrada em 1152px, com as bolhas limitadas a 432px.
  const columnClass = CONVERSATION_COLUMN_CLASS;

  return (
    <main className="relative isolate flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
      {/* Decorative Aurora bloom — very restrained, behind everything */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        {disableBackdropBlur ? (
          <>
            <div
              className="absolute right-[-146px] top-[-178px] size-[560px] rounded-full"
              style={{
                background:
                  "radial-gradient(circle, color-mix(in srgb, var(--accent-pink) 17%, transparent) 0%, color-mix(in srgb, var(--accent-pink) 9%, transparent) 36%, transparent 70%)",
              }}
            />
            <div
              className="absolute bottom-[-190px] left-[-162px] size-[520px] rounded-full"
              style={{
                background:
                  "radial-gradient(circle, color-mix(in srgb, var(--accent-peach) 27%, transparent) 0%, color-mix(in srgb, var(--accent-peach) 14%, transparent) 38%, transparent 70%)",
              }}
            />
          </>
        ) : (
          <>
            <div
              className="absolute -right-24 -top-32 size-[460px] rounded-full blur-[120px]"
              style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--accent-pink) 20%, transparent), transparent 68%)" }}
            />
            <div
              className="absolute -left-28 bottom-[-140px] size-[420px] rounded-full blur-[120px]"
              style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--accent-peach) 32%, transparent), transparent 70%)" }}
            />
          </>
        )}
      </div>

      <ConversationSearchDock
        search={search}
        conversation={conversation}
        selfLabel={selfLabel}
        columnClass={columnClass}
        reduceMotion={Boolean(reduceMotion)}
      />

      <ConversationPinsDock
        pins={pins.pins}
        highlightedMessageId={pins.highlightedMessageId}
        open={pins.open}
        onJump={pins.jumpToPin}
        onUnpin={pins.unpin}
        onClose={() => pins.closePins()}
        selfLabel={selfLabel}
        platformName={conversation.platformName}
        columnClass={columnClass}
        reduceMotion={Boolean(reduceMotion)}
      />

      {/* Viewport das mensagens: a banda de vapor vive aqui, sobre o scroll
          (alerta legível por cima das bolhas) e presa ao fundo do viewport —
          nunca sobre o composer, que é irmão abaixo. É só um alerta visual
          breve à chegada de mensagens (incomingFlash); as não lidas
          persistem no selo do botão de salto. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* A banda ocupa exatamente a coluna do composer (mesma max-w/padding),
            nunca a largura toda do viewport, e fica POR CIMA das mensagens
            (z acima do scroller z-[1]) para o alerta se ler sobre as bolhas. */}
        <div className={cn(columnClass, "pointer-events-none absolute inset-x-0 bottom-0 z-[2] flex")}>
          <span aria-hidden className={cn("incoming-vapor", incomingFlash && "incoming-vapor--visible")} />
        </div>

        {/* Scrollable conversation — starts behind the glass header so messages
            refract through it as they scroll up. */}
        <div ref={scrollRef} className="relative z-[1] min-h-0 flex-1 overflow-y-auto pt-[72px] md:pt-[88px]">
          <div ref={contentRef}>
            {showChatLoader ? (
              <div
                className={cn(
                  columnClass,
                  "flex min-h-[calc(100dvh-210px)] items-center justify-center pb-5 pt-5",
                )}
              >
                {slowLoading && <ChatLoading />}
              </div>
            ) : (
              <>
            {/* Messages — full canvas width, bubbles capped at 432px */}
            <div className={cn(columnClass, "pb-5 pt-5")}>
              <div className="mb-5 flex items-center gap-3">
                <span aria-hidden className="h-px flex-1 bg-line" />
                <span className="inline-flex h-6 items-center rounded-[12px] bg-inset px-3 text-[10.5px] font-medium leading-none text-ink-secondary">
                  {conversation.groupLabel}
                </span>
                <span aria-hidden className="h-px flex-1 bg-line" />
              </div>

              {messages.length === 0 && (
                <div className="rounded-2xl border border-dashed border-line p-6 text-center">
                  <p className="text-sm font-medium">{t("chat.noMessagesTitle")}</p>
                  <p className="mt-1 text-[12px] text-ink-muted">{t("chat.noMessagesHint")}</p>
                </div>
              )}

              {hasOlderMessages && (
                <div ref={topSentinelRef} className="mb-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => void handleLoadOlder()}
                    disabled={loadingOlder}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/70 px-3.5 py-1.5 text-[11.5px] font-medium text-ink-secondary transition-colors hover:bg-surface disabled:opacity-70"
                  >
                    {loadingOlder && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                    {loadingOlder
                      ? t("chat.loadingOlder")
                      : windowStart > 0
                        ? t("chat.showOlder")
                        : t("chat.loadOlder")}
                  </button>
                </div>
              )}

              <AnimatePresence initial={false}>
                {visibleMessages.map((message, offset) => {
                  const index = windowStart + offset;
                  const motionKey = messageMotionKey(message);
                  const prev = index > 0 ? messages[index - 1] : undefined;
                  const next = messages[index + 1];
                  const liveEventCandidate = liveEvents[motionKey];
                  const liveEvent =
                    liveEventCandidate &&
                    liveEventCandidate.conversationId === message.conversationId
                      ? liveEventCandidate
                      : undefined;
                  const outgoing = message.side === "out";
                  const sender =
                    isGroupConversation && !outgoing ? resolveAuthor(message, members) : undefined;
                  const author =
                    chatLayout === "discord"
                      ? outgoing
                        ? selfAuthor
                        : isGroupConversation
                          ? resolveAuthor(message, members)
                          : contactAuthor
                      : undefined;
                  const readers =
                    isGroupConversation && outgoing ? watermarks.get(message.id) : undefined;
                  const receiptStatus =
                    isGroupConversation && outgoing
                      ? receiptStatusFor(message, members)
                      : undefined;
                  return (
                    <MessageRow
                      key={motionKey}
                      message={message}
                      prev={prev}
                      next={next}
                      index={index}
                      caps={caps}
                      formatting={extensionFormatting}
                      platformName={conversation.platformName}
                      selfLabel={selfLabel}
                      isLastOutgoing={message.id === lastOutgoingId}
                      mountSeq={mountSeqRef.current}
                      editing={editingId === message.id}
                      replyActive={replyToId === message.id}
                      highlighted={
                        search.highlightedMessageId === message.id ||
                        pins.highlightedMessageId === message.id
                      }
                      pinned={pins.pinnedSet.has(message.id)}
                      hits={search.hitsByMessage.get(message.id)}
                      activeOrdinal={search.activeOrdinalByMessage.get(message.id)}
                      reduceMotion={Boolean(reduceMotion)}
                      liveEvent={liveEvent}
                      historical={index < recentRowStart}
                      sender={sender}
                      chatLayout={chatLayout}
                      author={author}
                      readers={readers}
                      receiptStatus={receiptStatus}
                      mentionMembers={mentionMembers}
                      onMentionClick={handleMentionClick}
                      onAuthorClick={handleAuthorClick}
                      onReact={handleReact}
                      onReply={handleReply}
                      onTogglePin={handleTogglePin}
                      onEdit={handleEdit}
                      onDeleteLocal={handleDeleteLocal}
                      onDeleteRemote={handleDeleteRemote}
                      onRetrySend={handleRetrySend}
                      onRetryEdit={handleRetryEdit}
                      onOpenImage={onOpenImage}
                      onOpenDetails={handleOpenDetails}
                      onOpenEditHistory={handleOpenEditHistory}
                    />
                  );
                })}
              </AnimatePresence>

              <TypingBubble
                show={typing}
                title={isGroupConversation ? t("chat.someone") : conversation.title}
                label={typingLabel}
                actors={attributedTypers}
                layout={chatLayout}
              />
            </div>
              </>
            )}
          </div>
        </div>

        {/* Saltar para as mensagens mais recentes: só aparece subido na
            conversa; o selo conta as entradas chegadas por baixo. O botão
            vive dentro da mesma coluna max-w das bolhas/composer (nunca
            encostado à borda da janela em ecrãs grandes). */}
        <div
          className={cn(
            columnClass,
            "pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-end",
          )}
        >
          <AnimatePresence>
            {scrolledAway && !showChatLoader && (
              <motion.button
                key="jump-to-bottom"
                type="button"
                aria-label={
                  unreadBelow > 0
                    ? t("chat.jumpUnread", { n: unreadBelow })
                    : t("chat.jumpLatest")
                }
                onClick={jumpToBottom}
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
                whileTap={reduceMotion ? undefined : { scale: 0.94 }}
                className="glass focus-aura jump-to-bottom pointer-events-auto relative flex size-10 items-center justify-center rounded-full text-ink shadow-float"
              >
                <ArrowDown className="size-[18px]" aria-hidden />
                {unreadBelow > 0 && (
                  <span
                    aria-hidden
                    className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white"
                    style={{
                      backgroundColor: "var(--accent-berry)",
                      boxShadow:
                        "0 0 0 1px var(--glass-edge), 0 2px 6px color-mix(in srgb, var(--accent-berry) 35%, transparent)",
                    }}
                  >
                    {unreadBelow > 99 ? "99+" : unreadBelow}
                  </span>
                )}
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>

      {!showChatLoader &&
        (canWriteConversation ? (
        <ConversationComposer
          ref={composerRef}
          conversation={conversation}
          caps={caps}
          formatting={extensionFormatting}
          columnClass={columnClass}
          selfLabel={selfLabel}
          replyTarget={replyTarget}
          editingId={editingId}
          editingTarget={editingTarget}
          reduceMotion={Boolean(reduceMotion)}
          onClearContext={clearContext}
          onReplyConsumed={() => setReplyToId(null)}
          onRestoreReply={(messageId) => {
            if (messageById.has(messageId)) setReplyToId(messageId);
          }}
          onEditSaved={handleEditSaved}
        />
        ) : (
          <ConversationReadOnlyBar
            kind={readOnlyKind}
            columnClass={columnClass}
            canUnblock={caps.includes("block") || isBlockedConversation}
            unblocking={unblocking}
            onUnblock={() => void handleUnblock()}
          />
        ))}

      <MemberProfilePopover
        open={mentionDetails !== null}
        handle={mentionDetails?.handle ?? ""}
        member={mentionDetails?.member}
        anchor={mentionDetails?.anchor}
        conversation={conversation}
        onShowMessages={(member) => search.openAuthorSearch(member)}
        onOpenImage={onOpenImage}
        onClose={() => setMentionDetails(null)}
      />

      <MessageInspectorDrawer
        message={inspectorMessage}
        mode={inspector?.mode ?? null}
        selfLabel={selfLabel}
        conversationTitle={conversation.title}
        groupMembers={isGroupConversation ? members : undefined}
        reduceMotion={Boolean(reduceMotion)}
        overlayRoot={overlayRoot}
        onClose={closeInspector}
        onSwitchMode={handleSwitchInspectorMode}
      />

    </main>
  );
}
