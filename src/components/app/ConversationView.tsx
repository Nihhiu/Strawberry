import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useAppStore } from "../../lib/store";
import { fadeTransition, reducedTransition } from "../../lib/messageMotion";
import { ConversationPane } from "./conversation/ConversationPane";
import { EmptyState } from "./EmptyState";

/**
 * Ponto de entrada da área principal: sem conversa selecionada mostra o
 * EmptyState (sem montar estado/efeitos de conversa); com conversa ativa
 * delega para o ConversationPane. A troca entre os dois (e entre conversas)
 * é animada com fade + blur curtos em `mode="wait"`, sem qualquer deslocamento:
 * só um lado monta de cada vez, e a pane é remontada por conversa via key do
 * wrapper. O blur vive só na saída: a entrada é fade limpo para não deixar um
 * filtro ativo (e camada composta) sobre todo o viewport em repouso.
 */
export function ConversationView({
  onOpenMobile,
  showExpandSidebar = false,
  onExpandSidebar,
  onOpenSettings,
}: {
  onOpenMobile?: () => void;
  showExpandSidebar?: boolean;
  onExpandSidebar?: () => void;
  onOpenSettings?: () => void;
}) {
  const conversation = useAppStore((s) => s.conversations.find((c) => c.id === s.selectedId));
  const reduceMotion = useReducedMotion() ?? false;

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={conversation?.id ?? "empty"}
        className="relative flex min-w-0 flex-1"
        initial={{ opacity: 0 }}
        animate={
          reduceMotion
            ? { opacity: 1, transition: reducedTransition() }
            : { opacity: 1, transition: fadeTransition(0.22) }
        }
        exit={
          reduceMotion
            ? { opacity: 0, transition: reducedTransition() }
            : {
                opacity: 0,
                filter: "blur(6px)",
                transition: { duration: 0.18, ease: "easeIn" },
              }
        }
      >
        {conversation ? (
          <ConversationPane
            conversation={conversation}
            onOpenMobile={onOpenMobile}
            showExpandSidebar={showExpandSidebar}
            onExpandSidebar={onExpandSidebar}
            onOpenSettings={onOpenSettings}
          />
        ) : (
          <EmptyState
            onOpenMobile={onOpenMobile}
            showExpandSidebar={showExpandSidebar}
            onExpandSidebar={onExpandSidebar}
          />
        )}
      </motion.div>
    </AnimatePresence>
  );
}
