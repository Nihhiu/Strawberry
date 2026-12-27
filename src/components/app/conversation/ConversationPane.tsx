import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowDown, Sparkles, X } from "lucide-react";
import { cn } from "../../../lib/cn";
import {
  groupMembers,
  readWatermarks,
  receiptStatusFor,
  resolveAuthor,
  type GroupMember,
} from "../../../lib/groupChat";
import { useChatLayoutSettings } from "../../../lib/chatLayoutSettings";
import { useI18n } from "../../../lib/i18n";
import { usePerformanceSettings } from "../../../lib/performanceSettings";
import type { Conversation, Message } from "../../../lib/providers/types";
import { nameInitials, useProfileStore } from "../../../lib/profile";
import { useAppStore } from "../../../lib/store";
import { MOTION, messageMotionKey } from "../../../lib/messageMotion";
import type { LightboxImage } from "../chat/BubbleImage";
import { MessageRow } from "../chat/MessageRow";
import { TypingBubble } from "../chat/TypingBubble";
import { ContactDrawer } from "./ContactDrawer";
import { MessageInspectorDrawer, type MessageInspectorMode } from "./MessageInspectorDrawer";
import { ConversationComposer, type ConversationComposerHandle } from "./ConversationComposer";
import { ConversationHeader } from "./ConversationHeader";
import { ConversationPinsDock, useConversationPins } from "./ConversationPins";
import { ConversationSearchDock, useConversationSearch } from "./ConversationSearch";
import { ImageLightbox } from "./ImageLightbox";

// Referência estável: um `[]` novo por snapshot faz o useSyncExternalStore
// entrar em loop quando não há mensagens.
const EMPTY_MESSAGES: Message[] = [];
const EMPTY_WATERMARKS: ReadonlyMap<string, GroupMember[]> = new Map();

/** Duração do clarão de vapor ao chegar mensagem com o utilizador subido
 *  (sincronizada com a animação CSS `.incoming-vapor--visible`). */
const INCOMING_VAPOR_MS = 2000;

/** Últimas rows tratadas como "recentes": mantêm projeção de layout e não
 *  usam content-visibility. As restantes são histórico antigo. */
const RECENT_ROW_WINDOW = 30;

/** Ancoragem instantânea ao fundo (sem animação de scroll). */
function pinToBottom(el: HTMLDivElement) {
  el.scrollTop = el.scrollHeight;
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
  onOpenMobile?: () => void;
  showExpandSidebar?: boolean;
  onExpandSidebar?: () => void;
  onOpenSettings?: () => void;
}

/** Visão da conversa selecionada: header, mensagens, pesquisa, composer e
 *  overlays (contacto + lightbox). Só é montada quando há uma conversa ativa. */
export function ConversationPane({
  conversation,
  composerRef: externalComposerRef,
  contactOpen,
  onContactOpenChange,
  onOpenMobile,
  showExpandSidebar = false,
  onExpandSidebar,
  onOpenSettings,
}: ConversationPaneProps) {
  const { t } = useI18n();
  const chatLayout = useChatLayoutSettings((s) => s.chatLayout);
  const disableBackdropBlur = usePerformanceSettings((s) => s.disableBackdropBlur);
  // O manifesto da extensão é a fonte atual das capacidades: o snapshot em
  // `conversation.capabilities` pode vir persistido de uma versão antiga.
  const extensionCaps = useAppStore((s) =>
    s.extensions.find((e) => e.manifest.id === conversation.providerId)?.manifest.capabilities,
  );
  const extensionFormatting = useAppStore((s) =>
    s.extensions.find((e) => e.manifest.id === conversation.providerId)?.manifest.formatting,
  );
  const messages = useAppStore((s) => s.messages[conversation.id] ?? EMPTY_MESSAGES);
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
  const members = useMemo(
    () => (isGroupConversation ? groupMembers(conversation) : []),
    [isGroupConversation, conversation],
  );
  const watermarks = useMemo(
    () => (isGroupConversation ? readWatermarks(messages, members) : EMPTY_WATERMARKS),
    [isGroupConversation, messages, members],
  );
  // Nome local para "eu": o nome definido em Settings > Profile (o mesmo da
  // sidebar) ou, sem nome definido, o pronome localizado. Nas citações de
  // mensagens minhas mostramos isto em vez do nome do perfil do provider.
  const profileName = useProfileStore((s) => s.name);
  const selfLabel =
    profileName?.trim() && !["You", "Você", "Eu"].includes(profileName.trim()) ? profileName.trim() : t("chat.you");
  // Modo Discord: identidade de cada lado como no cabeçalho (sou eu / o contacto).
  const selfAuthor = useMemo<GroupMember>(() => {
    const selfMember = members.find((m) => m.isSelf);
    if (selfMember) {
      return { ...selfMember, name: selfLabel, initials: nameInitials(selfLabel) };
    }
    return { id: "self", name: selfLabel, initials: nameInitials(selfLabel), tone: "berry", isSelf: true };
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
  const contactInfoRequest = useAppStore((s) => s.contactInfoRequest);
  const clearContactInfoRequest = useAppStore((s) => s.clearContactInfoRequest);
  const setDraft = useAppStore((s) => s.setDraft);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const reactToMessage = useAppStore((s) => s.reactToMessage);
  const deleteMessage = useAppStore((s) => s.deleteMessage);
  const deleteMessageRemote = useAppStore((s) => s.deleteMessageRemote);
  const dismissCatchUp = useAppStore((s) => s.dismissCatchUp);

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
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null);
  const lastContactInfoSeqRef = useRef<number | null>(null);

  const conversationId = conversation.id;
  const caps = extensionCaps ?? conversation.capabilities;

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
  const incomingFlashTimerRef = useRef<number | undefined>(undefined);
  const scrolledAwayRef = useRef(false);
  // Enquanto o utilizador não subir na conversa, todo o conteúdo novo (sync
  // da bridge ao abrir, imagens, catch-up, typing) ancora ao fundo de forma
  // instantânea: nunca deve haver um scroll visível do topo para o fim.
  const initialPinRef = useRef(true);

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

  // A altura do conteúdo muda após o mount (sync, imagens, catch-up, pill de
  // typing). Mantém a âncora ao fundo sem animação enquanto o utilizador está
  // no fundo; se subiu, não mexe no scroll.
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
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const prev = prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;
    if (prev === null || messages.length > prev) {
      const newIncomingCount =
        prev === null ? 0 : messages.slice(prev).filter((m) => m.side === "in").length;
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
  const canSearchExtension = extensionCaps?.includes("search") ?? false;
  const search = useConversationSearch({
    messages,
    conversationId,
    canSearchExtension,
    scrollRef,
    reduceMotion: Boolean(reduceMotion),
    onBeforeOpen: () => {
      onContactOpenChange(false);
      setInspector(null);
      pinsRef.current?.closePins(false);
    },
  });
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

  const replyTarget = replyToId ? (messageById.get(replyToId) ?? null) : null;
  const editingTarget = editingId ? (messageById.get(editingId) ?? null) : null;
  const inspectorMessage = inspector ? (messageById.get(inspector.messageId) ?? null) : null;
  const recentRowStart = Math.max(0, messages.length - RECENT_ROW_WINDOW);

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
      setDraft(conversationId, m.text);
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
  const handleOpenImage = useCallback((image: LightboxImage) => {
    setLightbox(image);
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

  // Com a sidebar expandida a coluna de leitura fica centrada em 1152px;
  // colapsada usa toda a largura disponível (24px de margem), com as bolhas
  // ainda limitadas a 432px.
  const columnClass = cn(
    "mx-auto w-full px-4 sm:px-6",
    showExpandSidebar ? "max-w-none" : "max-w-[1152px]",
  );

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

      <ConversationHeader
        conversation={conversation}
        caps={caps}
        typing={typing}
        columnClass={columnClass}
        searchOpen={search.open}
        onToggleSearch={() => (search.open ? search.closeSearch() : search.openSearch())}
        pinsOpen={pins.open}
        onTogglePins={() => (pins.open ? pins.closePins() : pins.openPins())}
        contactOpen={contactOpen}
        onToggleContact={() => {
          if (!contactOpen) {
            search.closeSearch(false);
            pins.closePins(false);
            setInspector(null);
          }
          onContactOpenChange(!contactOpen);
        }}
        onOpenMobile={onOpenMobile}
        showExpandSidebar={showExpandSidebar}
        onExpandSidebar={onExpandSidebar}
        onOpenSettings={onOpenSettings}
      />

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
            {/* Catch up — clean panel card with Aurora sparkle badge */}
            <AnimatePresence initial={false}>
              {conversation.catchUp && (
                <motion.div
                  key="catchup"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.22, ease: "easeOut" }}
                  className="shrink-0 overflow-hidden"
                >
                  <div className={cn(columnClass, "pt-3.5")}>
                    <div className="flex min-h-[52px] items-center gap-3 rounded-[16px] border border-line bg-panel px-3 py-2.5 shadow-card">
                      <span
                        aria-hidden
                        className="flex size-7 shrink-0 items-center justify-center rounded-[9px] text-white shadow-[0_4px_12px_color-mix(in_srgb,var(--accent-berry)_38%,transparent),inset_0_1px_0_rgba(255,255,255,0.45)]"
                        style={{
                          backgroundImage:
                            "linear-gradient(135deg, var(--aurora-1) 0%, var(--aurora-3) 42%, var(--aurora-8) 78%, var(--aurora-5) 100%)",
                        }}
                      >
                        <Sparkles className="size-[15px]" strokeWidth={2} />
                      </span>
                      <span className="shrink-0 text-[12.3px] font-semibold text-catchup">{t("chat.catchUp")}</span>
                      <p className="min-w-0 flex-1 text-[11.5px] leading-snug text-ink-secondary sm:text-[12.2px]">
                        {conversation.catchUp}
                      </p>
                      <button
                        type="button"
                        aria-label={t("chat.dismissCatchUp")}
                        onClick={() => dismissCatchUp(conversation.id)}
                        className="focus-aura -mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-inset hover:text-ink"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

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

              <AnimatePresence initial={false}>
                {messages.map((message, index) => {
                  const motionKey = messageMotionKey(message);
                  const prev = messages[index - 1];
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
                      onReact={handleReact}
                      onReply={handleReply}
                      onTogglePin={handleTogglePin}
                      onEdit={handleEdit}
                      onDeleteLocal={handleDeleteLocal}
                      onDeleteRemote={handleDeleteRemote}
                      onRetrySend={handleRetrySend}
                      onRetryEdit={handleRetryEdit}
                      onOpenImage={handleOpenImage}
                      onOpenDetails={handleOpenDetails}
                      onOpenEditHistory={handleOpenEditHistory}
                    />
                  );
                })}
              </AnimatePresence>

              <TypingBubble
                show={typing}
                title={isGroupConversation ? t("chat.someone") : conversation.title}
                layout={chatLayout}
              />
            </div>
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
            {scrolledAway && (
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

      <ContactDrawer
        conversation={conversation}
        open={contactOpen}
        onClose={() => onContactOpenChange(false)}
        onOpenImage={handleOpenImage}
      />

      <MessageInspectorDrawer
        message={inspectorMessage}
        mode={inspector?.mode ?? null}
        selfLabel={selfLabel}
        conversationTitle={conversation.title}
        groupMembers={isGroupConversation ? members : undefined}
        reduceMotion={Boolean(reduceMotion)}
        onClose={closeInspector}
        onSwitchMode={handleSwitchInspectorMode}
      />

      <ImageLightbox image={lightbox} onClose={() => setLightbox(null)} />
    </main>
  );
}
