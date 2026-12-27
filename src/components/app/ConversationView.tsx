import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Paperclip } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "../../lib/i18n";
import { useAppStore } from "../../lib/store";
import { fadeTransition, reducedTransition } from "../../lib/messageMotion";
import type { LightboxImage } from "./chat/BubbleImage";
import { ConversationPane } from "./conversation/ConversationPane";
import { ContactDrawer } from "./conversation/ContactDrawer";
import { ImageLightbox } from "./conversation/ImageLightbox";
import type { ConversationComposerHandle } from "./conversation/ConversationComposer";
import { EmptyState } from "./EmptyState";

/**
 * Ponto de entrada da área principal: sem conversa selecionada mostra o
 * EmptyState (sem montar estado/efeitos de conversa); com conversa ativa
 * delega para o ConversationPane. A troca entre os dois (e entre conversas)
 * é animada com fades curtos em `mode="wait"`, sem qualquer deslocamento nem
 * blur sobre a pane inteira: só um lado monta de cada vez, e a pane é
 * remontada por conversa via key do wrapper. Saída em 90 ms e entrada em
 * 120 ms para a troca ser quase imediata (~210 ms no total).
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
  const extensionsOpen = useAppStore((s) => s.extensionsOpen);
  const reduceMotion = useReducedMotion() ?? false;
  const composerRef = useRef<ConversationComposerHandle>(null);
  // Painel de detalhes elevado aqui: trocar de conversa pelo painel (ou pelo
  // seletor de pessoa no header) mantém-no aberto; fechar a conversa fecha-o.
  // Vive FORA da pane animada (wrapper com key por conversa): ao trocar de
  // chat só a conversa por trás faz fade — os detalhes ficam parados.
  const [contactOpen, setContactOpen] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const dragCounterRef = useRef(0);

  const handleOpenImage = useCallback((image: LightboxImage) => {
    setLightbox(image);
  }, []);

  useEffect(() => {
    if (!conversation) {
      setContactOpen(false);
      setLightbox(null);
    }
  }, [conversation]);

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
        toast(t("chat.attachments"), { description: t("chat.dropNoConversationDesc") });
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

  return (
    <div className="relative flex min-w-0 flex-1">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={displayedConversation?.id ?? "empty"}
          className="relative flex min-w-0 flex-1"
          initial={{ opacity: 0 }}
          animate={
            reduceMotion
              ? { opacity: 1, transition: reducedTransition() }
              : { opacity: 1, transition: fadeTransition(0.12) }
          }
          exit={
            reduceMotion
              ? { opacity: 0, transition: reducedTransition() }
              : {
                  opacity: 0,
                  transition: { duration: 0.09, ease: "easeIn" },
                }
          }
        >
          {displayedConversation ? (
            <ConversationPane
              conversation={displayedConversation}
              composerRef={composerRef}
              contactOpen={contactOpen}
              onContactOpenChange={setContactOpen}
              onOpenImage={handleOpenImage}
              onOpenMobile={onOpenMobile}
              onOpenSettings={onOpenSettings}
            />
          ) : (
            <EmptyState onOpenMobile={onOpenMobile} />
          )}
        </motion.div>
      </AnimatePresence>

      {/* Detalhes + lightbox fora da pane animada: trocar de conversa só
          faz fade à conversa por trás; estes overlays não remontam nem
          fazem fade com a troca. O wrapper relativo mantém o véu/painel
          limitados a esta área (nunca sobre a sidebar). */}
      {displayedConversation && (
        <ContactDrawer
          conversation={displayedConversation}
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
