/**
 * Contrato normalizado de providers.
 *
 * Todas as origens (simulador, bridges HTTP/SSE de extensões, futuros
 * sidecars executados pelo core Rust) convertem as suas APIs próprias
 * para estes tipos. A UI nunca fala com uma plataforma diretamente.
 */

export type PlatformId =
  | "whatsapp"
  | "telegram"
  | "slack"
  | "instagram"
  | "email"
  | "signal"
  | "matrix"
  | "strawberry"
  | "custom";

export interface PlatformMeta {
  id: PlatformId;
  name: string;
  /** CSS var ou hex usado no dot/badge. */
  color: string;
}

/** Cores canónicas do Penpot (docs/THEME.md). */
export const PLATFORMS: Record<string, PlatformMeta> = {
  whatsapp: { id: "whatsapp", name: "WhatsApp", color: "var(--platform-whatsapp)" },
  telegram: { id: "telegram", name: "Telegram", color: "var(--platform-telegram)" },
  slack: { id: "slack", name: "Slack", color: "var(--platform-slack)" },
  instagram: { id: "instagram", name: "Instagram", color: "var(--platform-instagram)" },
  email: { id: "email", name: "Email", color: "var(--platform-email)" },
  signal: { id: "signal", name: "Signal", color: "var(--platform-signal)" },
  matrix: { id: "matrix", name: "Matrix", color: "#0DBD8B" },
  strawberry: { id: "strawberry", name: "Strawberry", color: "#FF2D55" },
};

export type Capability =
  | "sendText"
  | "media"
  | "reactions"
  | "reply"
  | "edit"
  | "delete"
  | "typing"
  | "readReceipts"
  | "groups"
  | "calls"
  | "videoCalls"
  | "schedule";

export const ALL_CAPABILITIES: Capability[] = [
  "sendText",
  "media",
  "reactions",
  "reply",
  "edit",
  "delete",
  "typing",
  "readReceipts",
  "groups",
  "calls",
  "videoCalls",
  "schedule",
];

export interface Conversation {
  /** `${providerId}:${externalId}` — único entre providers. */
  id: string;
  providerId: string;
  externalId: string;
  platformId: string;
  platformName: string;
  title: string;
  initials: string;
  tone?: "peach" | "berry" | "plum" | "mint" | "sky";
  /** URL do avatar (absoluta após o BridgeAdapter); ausente = iniciais. */
  avatarUrl?: string;
  subtitle?: string;
  online?: boolean;
  kind: "dm" | "group";
  unread: number;
  priority: boolean;
  archived: boolean;
  groupLabel: "Today" | "Yesterday" | "Earlier";
  lastPreview: string;
  lastAtLabel: string;
  /** Ordenação decrescente na sidebar. */
  sortKey: number;
  catchUp?: string;
  encryptionNote?: string;
  capabilities: Capability[];
}

export type MessageStatus =
  | "sending"
  | "sent"
  | "delivered"
  | "read"
  | "received"
  | "failed";

export interface AttachmentRef {
  name: string;
  meta: string;
  kind?: "image" | "file";
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  /** Id do anexo na bridge (referência para GET /media/:id), quando aplicável. */
  id?: string;
  /** URL (absoluta ou resolvida contra a bridge) para mostrar/baixar o ficheiro. */
  url?: string;
  /**
   * Bytes em base64 SEM prefixo `data:`. Só no caminho de envio (SendInput,
   * transitório em memória para permitir Retry) — NUNCA em mensagens
   * persistidas (ver partialize na store).
   */
  dataBase64?: string;
}

export interface Message {
  id: string;
  conversationId: string;
  side: "in" | "out";
  authorName: string;
  text: string;
  atLabel: string;
  status: MessageStatus;
  /** Causa da falha de envio (só mensagens `failed`); mostrado como tooltip no meta. */
  error?: string;
  edited?: boolean;
  /** Mensagem apagada no provider (o UI mostra uma pill, sem bolha). */
  deleted?: boolean;
  replyTo?: { author: string; text: string };
  reactions?: string[];
  attachments?: AttachmentRef[];
}

export interface SendInput {
  text: string;
  replyTo?: { author: string; text: string };
  attachments?: AttachmentRef[];
}

/** Estado de login de uma extensão com sessão pessoal (Bridge v1.1). */
export type AuthState = "logged_out" | "waiting_qr" | "logged_in" | "error";

export interface AuthStatus {
  state: AuthState;
  detail?: string;
}

/** Eventos normalizados vindos de um provider (push). */
export type ProviderEvent =
  | { type: "message.created"; conversationId: string; message: Message }
  | { type: "message.updated"; conversationId: string; message: Message }
  | { type: "typing"; conversationId: string; typing: boolean }
  | { type: "login.updated"; state: AuthState; detail?: string };

export interface ProviderAdapter {
  readonly providerId: string;
  readonly capabilities: Capability[];
  listConversations(): Promise<Conversation[]>;
  listMessages(conversationId: string): Promise<Message[]>;
  sendMessage(conversationId: string, input: SendInput): Promise<Message>;
  editMessage(messageId: string, text: string): Promise<void>;
  reactToMessage(messageId: string, reaction: string): Promise<void>;
  subscribe(handler: (event: ProviderEvent) => void): () => void;
}
