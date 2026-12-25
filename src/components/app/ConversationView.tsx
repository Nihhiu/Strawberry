import { useAppStore } from "../../lib/store";
import { ConversationPane } from "./conversation/ConversationPane";
import { EmptyState } from "./EmptyState";

/**
 * Ponto de entrada da área principal: sem conversa selecionada mostra o
 * EmptyState (sem montar estado/efeitos de conversa); com conversa ativa
 * delega para o ConversationPane.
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

  if (!conversation) {
    return (
      <EmptyState
        onOpenMobile={onOpenMobile}
        showExpandSidebar={showExpandSidebar}
        onExpandSidebar={onExpandSidebar}
      />
    );
  }

  return (
    <ConversationPane
      conversation={conversation}
      onOpenMobile={onOpenMobile}
      showExpandSidebar={showExpandSidebar}
      onExpandSidebar={onExpandSidebar}
      onOpenSettings={onOpenSettings}
    />
  );
}
