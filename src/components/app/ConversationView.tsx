import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Paperclip } from "lucide-react";
import { toast } from "sonner";
import { effectiveCapabilities } from "../../lib/extensions/conversationCapabilities";
import { useI18n } from "../../lib/i18n";
import { spaceKeyOf } from "../../lib/spaces";
import { personOfConversation } from "../../lib/people";
import { useAppStore } from "../../lib/store";
import { fadeTransition, reducedTransition } from "../../lib/messageMotion";
import type { LightboxImage } from "./chat/BubbleImage";
import { ConversationPane } from "./conversation/ConversationPane";
import {
  CONVERSATION_COLUMN_CLASS,
  ConversationHeader,
  type ConversationHeaderBridge,
  type HeaderSwitcherState,
} from "./conversation/ConversationHeader";
import { ContactDrawer } from "./conversation/ContactDrawer";
import { ImageLightbox } from "./conversation/ImageLightbox";
import type { ConversationComposerHandle } from "./conversation/ConversationComposer";
import { EmptyState } from "./EmptyState";

/**
 * Ponto de entrada da área principal: sem conversa selecionada mostra o
 * EmptyState (sem montar estado/efeitos de conversa); com conversa ativa
 * delega para o ConversationPane. A troca entre os dois (e entre conversas)
 * é animada com fades curtos em `mode="wait"`, sem qualquer deslocamento nem
 * blur sobre a pane inteira: só um lado monta de cada vez. A camada exterior
 * tem key "empty" | "chat" (EmptyState vs. header + pane); a pane interior é
 * remontada por conversa via key do seu wrapper. Saída em 90 ms e entrada em
 * 120 ms para a troca ser quase imediata (~210 ms no total).
 *
 * O header vive no mesmo wrapper da pane, mas FORA do wrapper interior que
 * troca de key por conversa: entre chats a barra de vidro e as ações ficam
 * paradas; só os dados de identidade (avatar, espaço, título, estado e
 * seletor de canais/chat) atravessam um blur curto dentro do próprio header.
 * A camada exterior só muda de key entre "empty" e "chat", por isso o header
 * e a pane entram/saem sempre juntos (nunca há header sozinho sobre o
 * EmptyState). A pane ativa publica aí o estado dos seus docks (pesquisa,
 * pins, contacto) através de um bridge, para o header continuar a controlá-los.
 *
 * O arrastar-e-largar vive aqui, em listeners de janela: qualquer ficheiro
 * largado em qualquer ponto da janela (conversa, sidebar, EmptyState) entra
 * como chips pendentes no composer da conversa ativa — e largar fora de uma
 * conversa nunca deixa a webview navegar para o ficheiro. Com o diálogo de
 * definições aberto, o drop é apenas engolido (preventDefault sem anexar).
 * No Tauri isto exige `dragDropEnabled: false` na janela (ver tauri.conf.json),
 * caso contrário o SO interceta os drops e o HTML5 nunca os vê.
 */
export function ConversationView({
  onOpenMobile,
  onOpenSettings,
}: {
  onOpenMobile?: () => void;
  onOpenSettings?: () => void;
}) {
  const { t } = useI18n();
  const conversation = useAppStore((s) => s.conversations.find((c) => c.id === s.selectedId));
  // A conversa exibida é adiada (render não urgente): ao selecionar/desselecionar
  // na sidebar, a atualização urgente — realce da linha — pinta primeiro e a
  // animação da sidebar corre no compositor; só depois é que o React monta a
  // pane nova (pesada) em segundo plano, sem bloquear a app. Cliques rápidos
  // em várias pessoas interrompem a montagem intermédia.
  const displayedConversation = useDeferredValue(conversation);
  // O drawer usa a conversa urgente: ao escolher outro grupo, o cabeçalho
  // dele já existe no primeiro frame da transição (o voo avatar+título mede
  // o destino nesse frame). Ao fechar a conversa mantém-se a anterior até ao
  // fim do fade, como antes.
  const drawerConversation = conversation ?? displayedConversation;
  const extensionsOpen = useAppStore((s) => s.extensionsOpen);
  const reduceMotion = useReducedMotion() ?? false;
  const composerRef = useRef<ConversationComposerHandle>(null);
  // Raiz da área da conversa (ao lado da sidebar): alvo dos overlays que
  // precisam de ficar acima do header glass, fora do stacking context da pane.
  const overlayRootRef = useRef<HTMLDivElement>(null);
  // Painel de detalhes elevado aqui: trocar de conversa pelo painel (ou pelo
  // seletor de pessoa no header) mantém-no aberto; fechar a conversa fecha-o.
  // Vive FORA da pane animada (wrapper com key por conversa): ao trocar de
  // chat só a conversa por trás faz fade — os detalhes ficam parados.
  const [contactOpen, setContactOpen] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null);
  const [dragOver, setDragOver] = useState(false);
  // Qual seletor do header está aberto (comunidade ou pessoa): vive aqui,
  // fora da pane animada, para trocar de grupo/chat o manter aberto.
  const [headerSwitcher, setHeaderSwitcher] = useState<HeaderSwitcherState>(null);
  // Estado/controlos que a pane ativa publica para o header persistente. Só
  // vale para a conversa exibida: durante a saída/entrada da pane o header
  // fica sem ações da conversa antiga (e o fallback são as capabilities do
  // snapshot, sem typing).
  const [headerBridge, setHeaderBridge] = useState<ConversationHeaderBridge | null>(null);
  const activeHeaderBridge =
    displayedConversation && headerBridge?.conversationId === displayedConversation.id
      ? headerBridge
      : null;
  const people = useAppStore((s) => s.people);
  const extensions = useAppStore((s) => s.extensions);
  // Fallback do header antes de a pane publicar o bridge: mesmas caps
  // efetivas da pane (manifesto ∩ declarado para esta conversa, Bridge v1.8).
  const displayedCaps = useMemo(() => {
    if (!displayedConversation) return [];
    const ext = extensions.find((e) => e.manifest.id === displayedConversation.providerId);
    return ext
      ? effectiveCapabilities(ext.manifest.capabilities, displayedConversation.capabilities)
      : displayedConversation.capabilities;
  }, [displayedConversation, extensions]);
  const dragCounterRef = useRef(0);

  const handleOpenImage = useCallback((image: LightboxImage) => {
    setLightbox(image);
  }, []);

  useEffect(() => {
    if (!conversation) {
      setContactOpen(false);
      setLightbox(null);
      setHeaderSwitcher(null);
    }
  }, [conversation]);

  // Se a conversa visível deixar de pertencer ao seletor aberto (ex.: troca
  // por outro chat fora do menu), fecha o estado em vez de o reabrir depois.
  useEffect(() => {
    if (!headerSwitcher || !displayedConversation) return;
    const matches =
      headerSwitcher.kind === "space"
        ? spaceKeyOf(displayedConversation) === headerSwitcher.key
        : personOfConversation(people, displayedConversation.id)?.id === headerSwitcher.personId;
    if (!matches) setHeaderSwitcher(null);
  }, [displayedConversation, headerSwitcher, people]);

  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounterRef.current += 1;
      setDragOver(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDragLeave = () => {
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) setDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      dragCounterRef.current = 0;
      setDragOver(false);
      if (!hasFiles(e)) return;
      // Soltar um ficheiro nunca pode navegar a webview para ele.
      e.preventDefault();
      if (useAppStore.getState().extensionsOpen) return;
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return;
      if (composerRef.current) {
        void composerRef.current.addFiles(files);
      } else {
        // Sem composer montado: conversa só de leitura (Bridge v1.8) explica-se
        // como tal em vez de parecer que falta selecionar uma conversa.
        const state = useAppStore.getState();
        const active = state.conversations.find((c) => c.id === state.selectedId);
        const ext = active
          ? state.extensions.find((e) => e.manifest.id === active.providerId)
          : undefined;
        const caps = active
          ? ext
            ? effectiveCapabilities(ext.manifest.capabilities, active.capabilities)
            : active.capabilities
          : [];
        if (
          active &&
          (active.blocked || Boolean(active.sendRestriction) || !caps.includes("sendText"))
        ) {
          toast(t("chat.readOnlyTitle"), { description: t("chat.readOnlyDesc") });
        } else {
          toast(t("chat.attachments"), { description: t("chat.dropNoConversationDesc") });
        }
      }
    };
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      dragCounterRef.current = 0;
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [t]);

  // Fade curto partilhado pelas camadas que entram/saem (nunca blur nem
  // deslocamento): 90 ms a sair, 120 ms a entrar.
  const layerFade = {
    initial: { opacity: 0 },
    animate: reduceMotion
      ? { opacity: 1, transition: reducedTransition() }
      : { opacity: 1, transition: fadeTransition(0.12) },
    exit: reduceMotion
      ? { opacity: 0, transition: reducedTransition() }
      : { opacity: 0, transition: { duration: 0.09, ease: "easeIn" as const } },
  };

  return (
    <div ref={overlayRootRef} className="relative flex min-w-0 flex-1">
      {/* Camada exterior: a key só alterna entre "empty" e "chat". Abrir ou
          fechar uma conversa faz o fade do conjunto header + pane (nunca há
          header sozinho sobre o EmptyState nem flash no meio); entre chats a
          key "chat" mantém-se, o header fica parado e é a pane interior que
          faz o fade por conversa. */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={displayedConversation ? "chat" : "empty"}
          className="relative flex min-w-0 flex-1"
          {...layerFade}
        >
          {displayedConversation ? (
            <>
              <ConversationHeader
                conversation={displayedConversation}
                caps={activeHeaderBridge?.caps ?? displayedCaps}
                typing={activeHeaderBridge?.typing ?? false}
                typingLabel={activeHeaderBridge?.typingLabel}
                columnClass={CONVERSATION_COLUMN_CLASS}
                searchOpen={activeHeaderBridge?.searchOpen ?? false}
                onToggleSearch={() => activeHeaderBridge?.toggleSearch()}
                pinsOpen={activeHeaderBridge?.pinsOpen ?? false}
                onTogglePins={() => activeHeaderBridge?.togglePins()}
                contactOpen={contactOpen}
                onToggleContact={() => activeHeaderBridge?.toggleContact()}
                headerSwitcher={headerSwitcher}
                onHeaderSwitcherChange={setHeaderSwitcher}
                onOpenImage={handleOpenImage}
                onOpenMobile={onOpenMobile}
                onOpenSettings={onOpenSettings}
              />
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={displayedConversation.id}
                  className="relative flex min-w-0 flex-1"
                  {...layerFade}
                >
                  <ConversationPane
                    conversation={displayedConversation}
                    composerRef={composerRef}
                    contactOpen={contactOpen}
                    onContactOpenChange={setContactOpen}
                    onHeaderBridgeChange={setHeaderBridge}
                    onOpenImage={handleOpenImage}
                    overlayRoot={overlayRootRef}
                  />
                </motion.div>
              </AnimatePresence>
            </>
          ) : (
            <EmptyState onOpenMobile={onOpenMobile} />
          )}
        </motion.div>
      </AnimatePresence>

      {/* Detalhes + lightbox fora da pane animada: trocar de conversa só
          faz fade à conversa por trás; estes overlays não remontam nem
          fazem fade com a troca. O wrapper relativo mantém o véu/painel
          limitados a esta área (nunca sobre a sidebar). */}
      {drawerConversation && (
        <ContactDrawer
          conversation={drawerConversation}
          open={contactOpen}
          onClose={() => setContactOpen(false)}
          onOpenImage={handleOpenImage}
        />
      )}
      <ImageLightbox image={lightbox} onClose={() => setLightbox(null)} />

      {/* Arrastar-e-largar: overlay tracejado sobre toda a janela */}
      <AnimatePresence>
        {dragOver && !extensionsOpen && (
          <motion.div
            key="drop-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.15 }}
            className="pointer-events-none fixed inset-3 z-[70] flex flex-col items-center justify-center gap-2 rounded-[24px] border-2 border-dashed border-berry/70 bg-canvas/70 text-center backdrop-blur-[2px]"
            role="status"
          >
            <Paperclip className="size-7 text-berry" aria-hidden />
            <p className="text-[15px] font-semibold text-ink">{t("chat.dropTitle")}</p>
            <p className="text-[12px] text-ink-muted">{t("chat.dropHint")}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
