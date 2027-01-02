/**
 * Contrato normalizado de providers.
 *
 * Todas as origens (simulador, bridges HTTP/SSE de extensões, futuros
 * sidecars executados pelo core Rust) convertem as suas APIs próprias
 * para estes tipos. A UI nunca fala com uma plataforma diretamente.
 */

export type PlatformId =
  | "whatsapp"
  | "slack"
  | "instagram"
  | "messenger"
  | "signal"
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
  slack: { id: "slack", name: "Slack", color: "var(--platform-slack)" },
  instagram: { id: "instagram", name: "Instagram", color: "var(--platform-instagram)" },
  messenger: { id: "messenger", name: "Messenger", color: "var(--platform-messenger)" },
  signal: { id: "signal", name: "Signal", color: "var(--platform-signal)" },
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
  /** Bridge v1.4: enviar confirmação de leitura ao provider (ver `markConversationRead`). */
  | "readReceipts"
  | "groups"
  | "calls"
  | "videoCalls"
  | "schedule"
  /** Bridge v1.3 (opcional): pesquisa de mensagens no histórico do provider. */
  | "search"
  /** Bridge v1.6 (aditivo): envio de notas de voz — distinto de `media`. */
  | "voiceNotes"
  /** Bridge v1.8 (aditivo): bloquear/desbloquear um contacto em DMs. */
  | "block";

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
  "search",
  "voiceNotes",
  "block",
];

export type AvatarTone = "peach" | "berry" | "plum" | "mint" | "sky";

export type ConversationMemberRole = "owner" | "admin" | "member";

/** Origem do nome resolvido da extensão: contacto guardado, nome escolhido
 *  no WhatsApp (perfil) ou fallback (sem nome). */
export type ConversationMemberNameSource = "contact" | "profile" | "fallback";

/**
 * Membro de um grupo (Bridge v1.x, aditivo). Opcional: bridges antigas não o
 * enviam e a UI mostra o grupo sem lista de membros.
 */
export interface ConversationMember {
  /** Id canónico estável do membro no provider. É o mesmo `id` usado em
   *  `Message.authorId`/`Message.readBy` e, quando existe DM com a pessoa,
   *  o `externalId` dessa DM. */
  id: string;
  /** Nome já resolvido pela bridge (contacto > nome escolhido > fallback). */
  name: string;
  initials?: string;
  tone?: AvatarTone;
  avatarUrl?: string;
  role?: ConversationMemberRole;
  /** Verdadeiro no membro que representa o utilizador local nesta conta. */
  isSelf?: boolean;
  /** De onde veio `name`; `profile` = nome escolhido no WhatsApp, não é
   *  contacto guardado (a UI mostra um ícone com tooltip). */
  nameSource?: ConversationMemberNameSource;
  /** Ids/JIDs alternativos conhecidos (PN/LID) que representam o mesmo
   *  membro — usados para resolver menções `@handle` e autores. */
  aliases?: string[];
  /** Descrição/estado público do perfil no provider (ex.: «Sobre» no
   *  WhatsApp), quando conhecido. Opcional e aditivo. */
  about?: string;
}

/** Quem está a escrever numa conversa (aditivo no evento `typing`). Em DMs
 *  os campos podem vir preenchidos mas a UI só usa atribuição em grupos. */
export interface TypingParticipant {
  id: string;
  name?: string;
  avatarUrl?: string;
}

/** Snapshots do espaço-mãe de um grupo (ex.: comunidade WhatsApp, servidor
 *  Discord; desnormalizado pela bridge em cada subgrupo). O espaço em si não é
 *  uma conversa aberta. `id` já vem prefixado pela conta (`acc:externalId`). */
export interface SpaceRef {
  id: string;
  title: string;
  description?: string;
  avatarUrl?: string;
}

/** Porque é que a conversa não aceita escrita (Bridge v1.8, aditivo). */
export type ConversationSendRestriction = "channel" | "permissions" | "blocked";

export interface Conversation {
  /** `${accountId}:${externalId}` — único entre contas/providers. */
  id: string;
  providerId: string;
  /** Conta que originou a conversa (ausente no simulador/estado antigo). */
  accountId?: string;
  externalId: string;
  platformId: string;
  platformName: string;
  title: string;
  initials: string;
  tone?: AvatarTone;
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
  /** Epoch ms da mensagem de saída mais recente conhecida pela bridge para
   *  esta conversa. Ausente = desconhecido (bridges antigas não o enviam). */
  lastOutboundTs?: number;
  encryptionNote?: string;
  /** Capacidades efetivas desta conversa (já intersectadas com o manifesto
   *  pela bridge; Bridge v1.8). Ausentes em bridges antigas. */
  capabilities: Capability[];
  /** Motivo pelo qual a escrita está indisponível (Bridge v1.8, aditivo).
   *  `channel` = canal só de leitura; `permissions` = sem permissão no grupo;
   *  `blocked` = contacto bloqueado pelo utilizador. */
  sendRestriction?: ConversationSendRestriction;
  /** DM bloqueada pelo utilizador (Bridge v1.8, aditivo). */
  blocked?: boolean;
  /** Membros do grupo (só `kind === "group"`; opcional). */
  members?: ConversationMember[];
  /** Descrição do grupo, quando o provider a fornece. */
  description?: string;
  /** Espaço (ex.: comunidade WhatsApp, servidor Discord) a que este grupo
   *  pertence, se algum. */
  space?: SpaceRef;
  /** Grupo de comunicados do espaço (só admins publicam). */
  isSpaceAnnounce?: boolean;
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
  /**
   * `sticker`: imagem/vídeo reutilizável da biblioteca local. Bridges sem
   * suporte nativo caem pelo `mimeType` (image/* → imagem, video/* → vídeo).
   */
  kind?: "image" | "audio" | "voice" | "video" | "file" | "sticker";
  mimeType?: string;
  /** Duração em ms (áudio/nota de voz), quando a bridge a conhece. */
  durationMs?: number;
  /** Picos normalizados (0..1) da forma de onda (nota de voz), quando conhecidos. */
  waveform?: number[];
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

/** Versão local de uma mensagem editada (a versão atual é `Message.text`). */
export interface MessageEditVersion {
  text: string;
  /** Timestamp epoch-ms em que esta versão foi gravada localmente. */
  at: number;
}

/** Reação observada localmente, com autor e hora (quando disponíveis). */
export interface MessageReactionEvent {
  emoji: string;
  by: string;
  at: number;
  removed?: boolean;
}

export interface Message {
  id: string;
  /** Identidade estável de motion/cliente: sobrevive à reconciliação
   *  otimista → bridge id para o React não remontar a linha nem repetir a
   *  entrada. Transitória; nunca é persistida (ver partialize da store). */
  clientId?: string;
  conversationId: string;
  side: "in" | "out";
  authorName: string;
  /** Id do membro autor (`Conversation.members[].id`), quando conhecido. */
  authorId?: string;
  text: string;
  atLabel: string;
  /** Timestamp epoch-ms da mensagem (quando a bridge o fornece). Usado apenas
   *  para ordenação local de leitura/notificações — nunca para recibos. */
  ts?: number;
  status: MessageStatus;
  /** Causa da falha de envio (só mensagens `failed`); mostrado como tooltip no meta. */
  error?: string;
  edited?: boolean;
  /** Mensagem apagada no provider (o UI mostra uma pill, sem bolha). */
  deleted?: boolean;
  /** `id` = id da mensagem citada no provider (Bridge v1.2); bridges antigas
   *  só trazem o preview author/text. `authorIsYou` = a citação é de uma
   *  mensagem minha — a UI mostra o nome local ("You"/"Eu") em vez do
   *  `author` do provider. */
  replyTo?: { id?: string; author: string; text: string; authorIsYou?: boolean };
  reactions?: string[];
  attachments?: AttachmentRef[];
  /** Metadados LOCAIS (nunca enviados ao provider, persistidos com a mensagem). */
  /** Hora local em que a mensagem foi enviada/recebida pela primeira vez. */
  sentAt?: number;
  /** Versões anteriores + atual, por ordem cronológica, guardadas ao editar. */
  editHistory?: MessageEditVersion[];
  /** Hora local da última edição. */
  editedAt?: number;
  /** Hora local em que a leitura foi observada (recibo ou abertura da conversa). */
  readAt?: number;
  /** Quem leu a mensagem, quando observado: em DMs, nomes locais; em grupos,
   *  ids (ou nomes) de membros de `Conversation.members`. Nunca é inferido do
   *  título da conversa: sem `readBy` num grupo, só há checks de enviado/entregue. */
  readBy?: string[];
  /** Reações alternadas localmente com autor e hora. */
  reactionEvents?: MessageReactionEvent[];
}

export interface SendInput {
  text: string;
  /** `id` da mensagem citada quando disponível — a bridge cita por id e só
   *  usa o preview author/text como fallback (duplicados têm o mesmo texto). */
  replyTo?: { id?: string; author: string; text: string; authorIsYou?: boolean };
  attachments?: AttachmentRef[];
}

/** Resposta de `searchMessages` (Bridge v1.3, opcional). `total` permite à
 *  UI ser honesta quando a bridge devolve só um subconjunto do histórico. */
export interface SearchResult {
  messages: Message[];
  total?: number;
}

/** Paginação de mensagens (Bridge v1.7, opcional). `before` é um cursor
 *  opaco devolvido em `nextCursor`; `limit` é o número máximo de mensagens. */
export interface ListMessagesOptions {
  limit?: number;
  before?: string;
}

/** Página de mensagens em ordem ascendente (mais antiga → mais recente). */
export interface MessagePage {
  messages: Message[];
  hasMore: boolean;
  nextCursor?: string;
  total?: number;
}

/** Categoria de apresentação de um anexo para filtro de página (espelho de
 *  `people.AttachmentCategory`; precedência sticker → image → video → audio
 *  → file, a mesma de `attachmentCategory`). A app v1 não envia `kind`. */
export type AttachmentPageKind = "image" | "video" | "audio" | "sticker" | "file";

/** Opções de `listAttachmentsPage` (extensão opcional sobre o protocolo
 *  `bridge/1.7`, sem bump nem `Capability` nova). `limit` conta ENTRADAS de
 *  anexo (pós-filtro `kind`), não mensagens; `before` é o cursor opaco da
 *  página anterior (`nextCursor` = messageId da última mensagem incluída). */
export interface ListAttachmentsOptions {
  limit?: number;
  before?: string;
  kind?: AttachmentPageKind;
}

/** Uma entrada de anexo de `AttachmentPage`: só metadados allowlist do anexo
 *  (nunca texto da mensagem, `editHistory` nem bytes). Entradas da mesma
 *  mensagem vêm contíguas, pela ordem original dos anexos. */
export interface AttachmentPageEntry {
  messageId: string;
  ts?: number;
  attachment: AttachmentRef;
}

/** Página de anexos da mais recente para a mais antiga. Uma mensagem nunca é
 *  cortada entre páginas (a 1.ª da página pode exceder o `limit` inteira). */
export interface AttachmentPage {
  entries: AttachmentPageEntry[];
  hasMore: boolean;
  nextCursor?: string;
  total?: number;
}

/** Estado de login de uma extensão com sessão pessoal (Bridge v1.1).
 *  `waiting_step` (Bridge v1.8): o provider pediu um passo adicional (ex.:
 *  password 2FA) descrito em `AuthStatus.challenge`. */
export type AuthState = "logged_out" | "waiting_qr" | "waiting_step" | "logged_in" | "error";

/** Campo de um desafio de autenticação em vários passos (Bridge v1.8). */
export interface AuthChallengeField {
  key: string;
  label: string;
  kind?: "text" | "password" | "code";
  secret?: boolean;
  placeholder?: string;
}

/** Desafio pendente devolvido em `AuthStatus.challenge` (Bridge v1.8). */
export interface AuthChallenge {
  id: string;
  title?: string;
  detail?: string;
  fields: AuthChallengeField[];
}

/** Arquivo que a extensão precisa de descarregar para o computador (Bridge v1.5). */
export interface SetupArtifact {
  id: string;
  name: string;
  version: string;
  sourceUrl: string;
  downloadBytes?: number;
  installBytes?: number;
  license?: string;
  licenseUrl?: string;
  /** Pasta final no disco (ex.: ~/.strawberry-tools/signal-cli-0.14.11). */
  destination: string;
}

export interface SetupProgress {
  artifactId: string;
  phase: "downloading" | "extracting";
  downloadedBytes: number;
  totalBytes?: number;
  percent?: number;
}

/**
 * Setup de dependências da extensão (Bridge v1.5, opcional). A bridge só
 * descarrega depois de `setupInstall` / POST /setup/install, chamado pela UI
 * após autorização explícita do utilizador.
 */
export interface SetupInfo {
  status: "needed" | "downloading" | "extracting" | "error";
  detail?: string;
  canInstall?: boolean;
  artifacts: SetupArtifact[];
  progress?: SetupProgress;
}

export interface AuthStatus {
  state: AuthState;
  detail?: string;
  /** Nome da conta no provider (ex.: nome/n?mero Signal, nome WhatsApp). */
  accountLabel?: string;
  /** Presente só enquanto faltarem dependências ou a instalação falhou. */
  setup?: SetupInfo;
  /** Presente em `waiting_step`: passo de autenticação a submeter (Bridge v1.8). */
  challenge?: AuthChallenge;
}

/** Categoria de apresentação de uma falha de sync de conversas por conta. */
export type AccountSyncErrorKind = "session_expired" | "sync_failed";

/**
 * Erro do último sync de conversas com falha, por conta (efémero na store,
 * nunca persiste — ver `syncErrorByAccount` em `store.ts`). Existe para uma
 * falha de sync não parecer «conectado, zero conversas»: sucesso limpa o
 * registo; falha preserva as conversas já conhecidas. `message` é o detalhe
 * técnico da bridge (limitado); o título visível vem dos locales conforme
 * `kind` (`session_expired` só com evidência: código `SESSION_EXPIRED`,
 * 401/403 ou palavras de sessão/checkpoint na mensagem).
 */
export interface AccountSyncError {
  message: string;
  status?: number;
  code?: string;
  kind: AccountSyncErrorKind;
  /** Epoch ms da primeira falha desta assinatura (deduplicada por poll). */
  at: number;
}

/** Eventos normalizados vindos de um provider (push). */
export type ProviderEvent =
  | {
      type: "message.created";
      conversationId: string;
      message: Message;
      /** Título já apurado pela bridge (opcional): usado na notificação quando
       *  a conversa ainda não existe no estado (primeira mensagem de um chat). */
      conversationTitle?: string;
    }
  | { type: "message.updated"; conversationId: string; message: Message }
  /** Mensagem apagada/remota (por outro cliente ou por esta app noutra sessão). */
  | { type: "message.deleted"; conversationId: string; messageId: string }
  /** A conversa é nova ou mudou (título/membro/presença) — a app deve
   *  ressincronizar a lista em vez de procurar a conversa em memória.
   *  Opcional no protocolo: quem o recebe trata-o como "faz sync debounced". */
  | { type: "conversation.updated"; conversationId: string }
  /** `authorId`/`authorName` identificam quem escreve (em grupos, ex.: JID do
   *  participante no WhatsApp ou número do remetente no Signal). Bridges
   *  antigas podem omitir: a UI cai no indicador genérico. */
  | {
      type: "typing";
      conversationId: string;
      typing: boolean;
      authorId?: string;
      authorName?: string;
      avatarUrl?: string;
    }
  | {
      type: "login.updated";
      state: AuthState;
      detail?: string;
      /** Bridge v1.8: passo pendente quando `state === "waiting_step"`. */
      challenge?: AuthChallenge;
    };

export interface ProviderAdapter {
  readonly providerId: string;
  readonly capabilities: Capability[];
  listConversations(): Promise<Conversation[]>;
  listMessages(conversationId: string): Promise<Message[]>;
  /** Bridge v1.7 (opcional): página mais recente ou anterior (`before`). */
  listMessagesPage?(
    conversationId: string,
    options?: ListMessagesOptions,
    knownMedia?: ReadonlyMap<string, string>,
  ): Promise<MessagePage>;
  /** Extensão opcional (protocolo continua `bridge/1.7`): página de anexos
   *  sem carregar as mensagens. A presença do método é o sinal, como em
   *  `listMessagesPage` — sem `Capability` nova. Bridges sem o handler
   *  rejeitam com 501/404 e a store cai para extrair de `listMessagesPage`. */
  listAttachmentsPage?(
    conversationId: string,
    options?: ListAttachmentsOptions,
  ): Promise<AttachmentPage>;
  sendMessage(conversationId: string, input: SendInput): Promise<Message>;
  editMessage(messageId: string, text: string): Promise<void>;
  /** Apaga a mensagem NO provider (capability `delete`). Distinto de remover
   *  só localmente — esse comportamento vive na app/store, não no adapter. */
  deleteMessage(conversationId: string, messageId: string): Promise<void>;
  reactToMessage(messageId: string, reaction: string): Promise<void>;
  /** Bridge v1.3 (opcional): pesquisa no histórico do provider; rejeita
   *  com 404/501 quando a bridge não implementa o handler. */
  searchMessages?(conversationId: string, query: string, limit?: number): Promise<SearchResult>;
  /** Opcional: avisa o provider que o utilizador está (ou deixou de estar) a
   *  escrever nesta conversa — o outro lado mostra "a escrever…". Fire-and-
   *  forget por contrato: quem chama engole falhas (501/404 em bridges sem
   *  handler são esperadas e invisíveis). Só faz sentido com a capability
   *  `typing`; o evento de ENTRADA correspondente é o `typing` de ProviderEvent. */
  setTyping?(conversationId: string, typing: boolean): Promise<void>;
  /** Bridge v1.4 (opcional): avisa o provider de que estas mensagens foram
   *  lidas localmente (confirmação de leitura de saída, ex.: "visto"/azul do
   *  remetente). Fire-and-forget por contrato: quem chama engole falhas
   *  (501/404 em bridges sem handler são esperadas e invisíveis) e o estado
   *  local de leitura nunca depende deste envio. Só faz sentido com a
   *  capability `readReceipts`; `messageIds` são os ids recém-lidos
   *  localmente — bridges com recibo cumulativo podem usar só o
   *  último. Sem reenvio retroativo: só leituras novas contam. */
  markConversationRead?(conversationId: string, messageIds: string[]): Promise<void>;
  /** Bridge v1.8 (opcional): bloqueia/desbloqueia uma DM (capability `block`).
   *  O estado fresco chega pelo sync seguinte (`blocked`/capacidades). */
  setConversationBlocked?(conversationId: string, blocked: boolean): Promise<void>;
  /** `onReconnect`: a ligação de eventos caiu e voltou (SSE) — eventos
   *  emitidos nesse intervalo perderam-se, por isso quem chama deve
   *  ressincronizar. Na primeira ligação não dispara (o connect já sincroniza). */
  subscribe(
    handler: (event: ProviderEvent) => void,
    options?: { onReconnect?: () => void },
  ): () => void;
}
