import { create } from "zustand";
import { BridgeAdapter, clearBridgeMediaCache, createBridgeAdapter } from "./extensions/bridge";
import { effectiveCapabilities } from "./extensions/conversationCapabilities";
import { isLocalEndpoint } from "./extensions/pairing";
import {
  accountSessionDir,
  defaultAccountEndpoint,
  defaultAccountLabel,
  makeAccountId,
  type Account,
} from "./extensions/accounts";
import type { InstalledExtension } from "./extensions/manifest";
import { applyRefreshedExtensionManifests } from "./extensions/refresh";
import { defaultName, useProfileStore } from "./profile";
import { DEFAULT_EXTENSION_ENDPOINT, isProviderExtension } from "./extensions/manifest";
import {
  SEED_CONVERSATIONS,
  SEED_MESSAGES,
  SIMULATOR_PROVIDER_ID,
  simulatorAdapter,
} from "./providers/simulator";
import type {
  AccountSyncError,
  AttachmentPage,
  AttachmentRef,
  AuthStatus,
  Capability,
  Conversation,
  Message,
  MessagePage,
  SendInput,
  TypingParticipant,
} from "./providers/types";
import { clearSyncError, recordSyncError, withoutSyncErrors } from "./syncError";
import { isWindowFocused, notifyNewMessage } from "./notifications";
import { spaceKeyOf } from "./spaces";
import { mergeAttachmentMetadata } from "./attachments";

// Em dev (Vite), o simulador entra como conta de demonstração — incluindo a
// comunidade TNB — para testar a UI sem publicar/atualizar a extensão real.
// Em produção os chats template do simulador nunca aparecem (ver filtro em
// mergePersistedState). Declarado aqui no topo: o estado inicial da store
// (create, mais abaixo) já o lê durante a avaliação do módulo.
const DEV_SIMULATOR = import.meta.env.DEV;
import { messageTimestamp } from "./messageGrouping";
import { conversationPreview, groupMembers, visibleMessageText } from "./groupChat";
import {
  bumpLastNotifiedTs,
  bumpReadCutoff,
  computeUnloadedConversationUnread,
  enqueuePendingReadReceipts,
  isAlreadyReadLocally,
  isCoveredByReadCutoff,
  isNotificationSuppressedByWatermark,
  maxMessageTs,
  removePendingReadReceipts,
  sameNumberRecord,
  seedLastNotifiedTsFromSnapshot,
  seedReadCutoffFromLastOutboundTs,
} from "./readState";
import {
  messageMotionKey,
  type LiveMotionKind,
  type MessageLiveEvent,
} from "./messageMotion";
import { useReadReceiptsSettings } from "./readReceiptsSettings";
import { useTypingSettings } from "./typingSettings";
import { isWithinScheduleGrace } from "./scheduleTime";
import {
  deleteScheduledAttachments,
  listScheduledAttachmentIds,
  loadScheduledAttachmentsFor,
  saveScheduledAttachments,
} from "./scheduledAttachments";
import {
  isPendingDue,
  isPendingHeld,
  isPendingPaused,
  joinPendingText,
  pendingRemainingMs,
  type PendingSend,
  type QueuePendingSendInput,
} from "./pendingSend";
import {
  autoUnarchiveIdsOnNewMessage,
  cleanPeople,
  collectAttachments,
  type CollectedAttachment,
  isLinkableConversation,
  linkConversations as linkPeopleConversations,
  newPersonId,
  personById,
  renamePerson as renamePersonInList,
  setPersonAvatar as setPersonAvatarInList,
  setPersonNote as setPersonNoteInList,
  unlinkConversation as unlinkPersonConversation,
  type Person,
  type PersonAvatar,
} from "./people";

export type InboxView = "inbox" | "people" | "scheduled" | "archive";

/** Resultado de uma edição (a store deixa de engolir falhas). */
export interface EditMessageResult {
  ok: boolean;
  error?: string;
  conversationId?: string;
  messageId?: string;
  key?: string;
  attemptedText?: string;
}

export const INBOX_VIEWS: readonly InboxView[] = ["inbox", "people", "scheduled", "archive"];

/** Normaliza valores antigos/desconhecidos (ex.: "priority" de sessões anteriores) para "inbox". */
export function normalizeView(value: unknown): InboxView {
  return typeof value === "string" && (INBOX_VIEWS as readonly string[]).includes(value)
    ? (value as InboxView)
    : "inbox";
}

/** Mensagem agendada localmente (texto + citação + anexos, entregues pelo runner). */
export interface ScheduledMessage {
  id: string;
  conversationId: string;
  /** Epoch ms (UTC) do envio. A etiqueta visível é sempre calculada a partir daqui. */
  sendAt: number;
  text: string;
  createdAt: number;
  replyTo?: SendInput["replyTo"];
  attachments?: AttachmentRef[];
}

export interface ScheduleMessageInput {
  text: string;
  sendAt: number;
  replyTo?: SendInput["replyTo"];
  attachments?: AttachmentRef[];
}

/** Resultado de uma pesquisa na conversa: origem honesta dos resultados. */
export interface ConversationSearchOutcome {
  source: "extension" | "local";
  /** Total reportado pela bridge quando devolve só um subconjunto. */
  total?: number;
  /** `true` quando a extensão declara `search` mas falhou (501/offline). */
  fallback?: boolean;
}

export interface ConversationHistory {
  hasMore: boolean;
  nextCursor?: string;
}

/** Paginação efémera de anexos por conversa (separado de `ConversationHistory`:
 *  o cursor de anexos nunca avança nem lê o cursor principal). `source`
 *  guarda a cadeia em curso — nunca se alimenta um cursor na outra cadeia. */
export interface AttachmentsPageState {
  nextCursor?: string;
  hasMore: boolean;
  initialized: boolean;
  source: "messages" | "attachments";
  unavailable?: boolean;
}

interface AppState {
  conversations: Conversation[];
  messages: Record<string, Message[]>;
  /** Estado de paginação por conversa carregada (Bridge v1.7+). */
  historyByConversation: Record<string, ConversationHistory>;
  /** Cache efémero de anexos extraídos por conversa (só metadados; nunca
   *  persiste — ver `buildPersistedState`). Não confundir com as mensagens:
   *  alimentar este cache nunca escreve em `messages`. */
  attachmentsByConversation: Record<string, CollectedAttachment[]>;
  /** Cadeia de cursor de anexos por conversa (efémera, independente). */
  attachmentsPageByConversation: Record<string, AttachmentsPageState>;
  /** Fetch inicial de mensagens em curso por conversa (efémero; UI mostra loader). */
  conversationLoading: Record<string, boolean>;
  selectedId: string;
  platformFilter: string; // "all" | platformId
  view: InboxView;
  query: string;
  drafts: Record<string, string>;
  /** Hora escolhida no composer para o draft, por conversa; só é commitada pelo Send. */
  draftSendAt: Record<string, number>;
  typingByConversation: Record<string, boolean>;
  /** Quem está a escrever em cada conversa (atribuição em grupos; aditivo). */
  typingActorsByConversation: Record<string, TypingParticipant[]>;
  /** Agendados persistidos (vários por conversa, ordenados na UI por sendAt). */
  scheduledMessages: ScheduledMessage[];
  /** Agendados em entrega nesta sessão (efémero; nunca persiste). */
  scheduledInFlight: Record<string, true>;
  /** Envio pendente por conversa (anular envio / juntar envio). Efémero. */
  pendingSends: Record<string, PendingSend>;
  /** Envios pendentes em entrega nesta sessão (efémero; nunca persiste). */
  pendingSendInFlight: Record<string, true>;
  extensions: InstalledExtension[];
  /** Contas: instâncias de extensões provider (N por extensão). */
  accounts: Account[];
  extensionsOpen: boolean;
  /** Estado de login (Bridge v1.1) por id de CONTA; efémero, não persiste. */
  authByAccount: Record<string, AuthStatus>;
  /** Arranque de bridge em curso por id de CONTA; efémero, não persiste. */
  connectingByAccount: Record<string, boolean>;
  /** Erro do último sync de conversas com falha, por id de CONTA; efémero,
   *  não persiste. Uma falha de sync fica visível aqui (nunca como
   *  «conectado, zero conversas» em silêncio) e é limpa pelo próximo sync
   *  com sucesso — as conversas anteriores são sempre preservadas. */
  syncErrorByAccount: Record<string, AccountSyncError>;
  /** Mensagens removidas localmente pelo utilizador, por conversa. Persiste e
   * filtra todos os syncs: remover na app não apaga no provider, mas a
   * mensagem não volta a aparecer após reconnect. */
  hiddenMessageIds: Record<string, string[]>;
  /** Ids de mensagens recebidas que o utilizador já viu, por conversa.
   *  Persiste para que um resync da bridge (que mantém o seu próprio
   *  contador de não-lidas, nunca limpo pela app) não ressuscite o badge
   *  de uma conversa já aberta aqui. */
  readMessageIds: Record<string, string[]>;
  /** Marcador local de leitura por conversa (epoch ms): mensagens recebidas
   *  com `ts <= cutoff` já foram vistas aqui, mesmo sem id em `readMessageIds`.
   *  Cobre replays de histórico no reconnect e leituras/respostas noutro
   *  cliente. Nunca envia recibos ao servidor (privacidade). */
  readCutoffs: Record<string, number>;
  /** Watermark de notificação por conversa (epoch ms, persiste junto dos
   *  cutoffs): mensagem com `ts <= watermark` já foi notificada/lida ou estava
   *  no snapshot de primeiro sync — reemiti-la noutra sessão nunca renotifica.
   *  A guarda de arranque `INITIAL_SYNC_SUPPRESS_MS` mantém-se como extra. */
  lastNotifiedTs: Record<string, number>;
  /** Recibos de leitura por entregar, por conversa (persiste junto de
   *  `readMessageIds`): ids cujo `markConversationRead` falhou, reenviados no
   *  flush de fim de sync/abertura. Só sai da fila após sucesso (ou quando a
   *  definição está desligada no flush — atrasados nunca saem). */
  pendingReadReceipts: Record<string, string[]>;
  /** Ids de mensagens fixadas pelo utilizador, por conversa (ordem de fixação;
   *  a UI ordena pela ordem cronológica das mensagens). Persiste. */
  pinnedMessageIds: Record<string, string[]>;
  /** Conversas silenciadas pelo utilizador (sem toast nem som de mensagem nova). */
  mutedConversationIds: string[];
  /** Conversas removidas LOCALMENTE pelo utilizador (não apaga no provider):
   *  filtra todos os syncs/SSE/hidratação para não voltarem a aparecer. */
  hiddenConversationIds: string[];
  /** Override local de arquivo por conversa: tem precedência sobre o valor da
   *  bridge em todos os syncs; uma mensagem nova remove o override. */
  conversationArchiveOverrides: Record<string, boolean>;
  /** Pessoas: grupos manuais de conversas DM ligadas pelo utilizador (nunca
   *  automáticos; grupos nunca entram). Persiste. */
  people: Person[];
  /** Conversas marcadas como não-lidas pelo utilizador: o sync força `unread`
   *  a pelo menos 1 mesmo quando o diff de ids lidos dá 0. */
  unreadConversationIds: string[];
  /** Último grupo aberto por chave de espaço (id do espaço):
   *  clicar na linha do espaço reabre esse grupo em vez do mais recente. */
  lastSpaceGroupBySpace: Record<string, string>;
  /** Pedido de abertura da ficha de contacto (efémero; seq distincto para
   *  reaberturas do mesmo contacto não serem engolidas por um effects). */
  contactInfoRequest: { conversationId: string; seq: number } | null;
  /** Pedido de pesquisa filtrada às mensagens de um membro (efémero). */
  authorMessagesRequest: {
    conversationId: string;
    memberId: string;
    seq: number;
  } | null;
  /** Sequência e últimos eventos de motion live (efémeros; nunca persistem). */
  liveSeq: number;
  liveEvents: Record<string, MessageLiveEvent>;

  selectConversation: (id: string) => void;
  closeConversation: () => void;
  setPlatformFilter: (id: string) => void;
  setView: (view: InboxView) => void;
  setQuery: (q: string) => void;
  setDraft: (conversationId: string, text: string) => void;
  setDraftSendAt: (conversationId: string, sendAt: number | null) => void;
  stopLocalTyping: (conversationId: string) => void;
  setConversationMuted: (id: string, muted: boolean) => void;
  /** Marca não-lida/lida SEM abrir a conversa nem enviar recibos ao provider. */
  setConversationUnread: (id: string, unread: boolean) => void;
  /** Arquiva/desarquiva localmente (override com precedência sobre a bridge). */
  setConversationArchived: (id: string, archived: boolean) => void;
  /** Liga duas conversas DM na mesma pessoa (cria uma pessoa ou funde as
   *  existentes; a pessoa da primeira conversa prevalece). Devolve o id da
   *  pessoa, ou null se alguma conversa não existir/não for DM. */
  linkConversations: (conversationId: string, otherConversationId: string) => string | null;
  /** Desassocia a conversa da pessoa a que pertence (pessoa sem conversas some). */
  unlinkConversationFromPerson: (conversationId: string) => void;
  /** Nome da pessoa; vazio volta ao título da primeira conversa ligada. */
  renamePerson: (personId: string, name: string) => void;
  /** Nota pessoal da pessoa (local, só visível para ti). */
  setPersonNote: (personId: string, note: string) => void;
  /** Avatar da pessoa: `null` volta ao automático (primeira conversa ligada). */
  setPersonAvatar: (personId: string, avatar: PersonAvatar | null) => void;
  /** Arquiva/desarquiva a pessoa inteira (todas as conversas ligadas). */
  setPersonArchived: (personId: string, archived: boolean) => void;
  /** Remove a conversa só da app (com "Desfazer" via unhideConversation). */
  hideConversation: (id: string) => void;
  unhideConversation: (id: string) => void;
  requestContactInfo: (conversationId: string) => void;
  clearContactInfoRequest: () => void;
  requestAuthorMessages: (conversationId: string, memberId: string) => void;
  clearAuthorMessagesRequest: () => void;
  setExtensionsOpen: (open: boolean) => void;

  /** `true` quando a mensagem foi aceite pelo provider (sucesso); falhas ficam na bolha. */
  sendMessage: (
    conversationId: string,
    input: SendInput,
    options?: { preserveDraft?: boolean },
  ) => Promise<boolean>;
  editMessage: (conversationId: string, messageId: string, text: string) => Promise<EditMessageResult>;
  reactToMessage: (conversationId: string, messageId: string, reaction: string) => void;
  /** Fixa/desafixa uma mensagem da conversa (ignora mensagens inexistentes/apagadas). */
  togglePinMessage: (conversationId: string, messageId: string) => void;
  unpinMessage: (conversationId: string, messageId: string) => void;
  deleteMessage: (conversationId: string, messageId: string) => void;
  /** Delete remoto no provider (capability `delete`): sucesso → tombstone
   *  `deleted`; falha/501 → fallback honesto para remoção local (deleteMessage). */
  deleteMessageRemote: (conversationId: string, messageId: string) => Promise<void>;
  /** Pesquisa na conversa: usa a bridge quando declara `search`, com fallback
   *  honesto para pesquisa local sobre as mensagens carregadas. */
  searchConversation: (conversationId: string, query: string) => Promise<ConversationSearchOutcome>;
  /** Bloqueia/desbloqueia uma DM (Bridge v1.8, capability `block`). Otimista
   *  com rollback em erro; lança em falha para a UI poder mostrar toast. */
  setConversationBlocked: (conversationId: string, blocked: boolean) => Promise<void>;
  /** Carrega a página mais recente da conversa (lazy; só ao abrir). */
  loadConversationMessages: (conversationId: string) => Promise<void>;
  /** Carrega a página anterior usando o cursor da bridge (Bridge v1.7+). */
  loadOlderMessages: (conversationId: string) => Promise<boolean>;
  /** Carrega UMA página de anexos para o cache efémero (Fase 2 se o adapter
   *  tiver `listAttachmentsPage`, senão Fase 1 extrair-e-descartar via
   *  `listMessagesPage` direto). Nunca escreve na lista de mensagens da
   *  conversa nem avança o cursor principal. `true` se a página assentou. */
  loadOlderAttachments: (conversationId: string) => Promise<boolean>;
  scheduleMessage: (conversationId: string, input: ScheduleMessageInput) => ScheduledMessage | null;
  rescheduleMessage: (id: string, sendAt: number) => void;
  cancelScheduled: (id: string) => void;
  sendScheduledNow: (id: string) => Promise<boolean>;
  /** Envia os agendados dentro da janela de tolerância; devolve os entregues com sucesso. */
  dispatchDueScheduled: (now?: number) => Promise<ScheduledMessage[]>;
  /** Arranque leve dos agendados: limpa payloads órfãos no IndexedDB sem ler
   *  base64; os bytes de cada anexo são carregados só quando vai ser enviado. */
  hydrateScheduledAttachments: () => Promise<void>;
  /** Enfileira um envio com contagem decrescente (não limpa o rascunho). */
  queuePendingSend: (conversationId: string, input: QueuePendingSendInput) => PendingSend | null;
  /** Anula o pendente e devolve-o (ou null se já está a sair). */
  cancelPendingSend: (conversationId: string) => PendingSend | null;
  /** Entrega já o pendente da conversa (mesmo pausado). */
  sendPendingNow: (conversationId: string) => Promise<boolean>;
  /** Entrega os pendentes cujo tempo acabou; devolve os enviados. */
  dispatchDuePendingSends: (now?: number) => Promise<PendingSend[]>;
  pausePendingSend: (conversationId: string, now?: number) => void;
  resumePendingSend: (conversationId: string, now?: number) => void;
  /** Junta mais uma linha (parágrafo) a um pendente "Juntar envio". */
  appendJoinPending: (conversationId: string, text: string, now?: number) => PendingSend | null;
  /** Congela/retoma o pendente "Juntar envio" conforme há texto por confirmar. */
  syncJoinPendingHold: (conversationId: string, hasDraft: boolean, now?: number) => void;
  /** Devolve os buffers "Juntar envio" ao rascunho (fecho/reload: não se perde texto). */
  flushJoinPendingsToDrafts: () => void;

  installExtension: (ext: InstalledExtension) => void;
  /**
   * Relê os manifestos das extensões instaladas com bridge local a partir do
   * disco. Campos novos do manifesto (ex.: `formatting`) passam a valer sem
   * reinstalar o pacote. Só tem efeito no desktop (Tauri).
   */
  refreshInstalledExtensionManifests: () => Promise<void>;
  /** Desinstala a extensão e todas as contas/conversas dela. */
  removeExtension: (id: string) => void;
  /** Cria uma conta nova (desligada) para a extensão provider. */
  addAccount: (extensionId: string, opts?: { label?: string }) => Account | null;
  removeAccount: (accountId: string) => void;
  setAccountLabel: (accountId: string, label: string) => void;
  setAccountEnabled: (accountId: string, enabled: boolean) => void;
  setAccountEndpoint: (accountId: string, endpoint: string) => void;
  connectAccount: (
    accountId: string,
    opts?: { preserveEnabledOnFailure?: boolean },
  ) => Promise<void>;
  /** Arranque: religa (em paralelo) todas as contas locais que ficaram
   *  ligadas na sessão anterior. Idempotente — chamadas repetidas (ex.:
   *  StrictMode) devolvem a mesma promise em curso. */
  connectEnabledAccountsOnBoot: () => Promise<void>;
  disconnectAccount: (accountId: string) => void;
  /** Pára as bridges e desliga as contas de uma extensão sem as apagar
   *  (usado antes de substituir a pasta numa atualização/reinstalação). */
  disconnectExtensionAccounts: (extensionId: string) => Promise<void>;
  /** Ressincroniza (debounced/coalescido) todas as bridges já ligadas e
   *  com sessão iniciada — chamado ao voltar o foco/visibilidade à app. */
  syncConnectedAccounts: () => void;
  /** Tenta de novo sincronizar as conversas de uma conta (botão «Tentar
   *  novamente» do aviso de erro de sync). Coalescido como os outros
   *  disparos; sem adapter vivo, religa a conta. O erro só sai no sucesso. */
  retryAccountSync: (accountId: string) => void;
  refreshAccountAuth: (accountId: string) => Promise<AuthStatus | null>;
  /** Bridge v1.5: inicia a instalação das dependências da extensão (após consentimento). */
  installAccountSetup: (accountId: string) => Promise<void>;
  /** Bridge v1.5: cancela uma instalação de dependências em curso. */
  cancelAccountSetup: (accountId: string) => Promise<void>;
  submitAccountCookie: (accountId: string, value: string) => Promise<void>;
  /** Bridge v1.8: submete um passo de autenticação (ex.: password 2FA). */
  submitAccountAuthStep: (
    accountId: string,
    challengeId: string,
    values: Record<string, string>,
  ) => Promise<void>;
  logoutAccount: (accountId: string) => Promise<void>;
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item || typeof item.id !== "string" || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/**
 * Remove bytes de anexos antes de persistir/tratar mensagens vindas de fora:
 * `dataBase64` (envio, transitório) e URLs `blob:` (previews locais) nunca
 * entram no localStorage. As mensagens otimistas em memória mantêm os bytes
 * para o Retry durante a sessão. Devolve a mesma referência quando não há
 * nada a remover (evita clones em cada sync).
 */
function stripAttachmentBytes(message: Message): Message {
  if (!message.attachments?.length) return message;
  let changed = false;
  const attachments = message.attachments.map((attachment) => {
    const { dataBase64, url, ...rest } = attachment;
    const keepUrl = url && !url.startsWith("blob:") ? url : undefined;
    if (dataBase64 === undefined && keepUrl === url) return attachment;
    changed = true;
    return {
      ...rest,
      ...(keepUrl ? { url: keepUrl } : {}),
    };
  });
  if (!changed) return message;
  return { ...message, attachments };
}

/** URL de media que só existe nesta sessão (preview local, asset protocol
 *  Tauri, proxy sbmedia:): nunca é persistida no localStorage. */
function isRuntimeMediaUrl(url: string | undefined): boolean {
  if (!url) return false;
  return (
    url.startsWith("data:") ||
    url.startsWith("blob:") ||
    url.startsWith("sbmedia:") ||
    /^https?:\/\/asset\.localhost\//i.test(url)
  );
}

/** Cópia para o localStorage: sem bytes/blob/data URL/URLs de runtime nem a
 *  chave transitória de motion. */
function stripForPersistence(message: Message): Message {
  let clean = stripAttachmentBytes(message);
  if (clean.attachments?.length) {
    let attachmentsChanged = false;
    const attachments = clean.attachments.map((a) => {
      if (!isRuntimeMediaUrl(a.url)) return a;
      attachmentsChanged = true;
      const { url: _url, ...rest } = a;
      return rest;
    });
    if (attachmentsChanged) clean = { ...clean, attachments };
  }
  if (clean.clientId === undefined) return clean;
  const { clientId: _clientId, ...rest } = clean;
  return rest;
}

/** Campos LOCAIS que a bridge não conhece e devem sobreviver a syncs e
 *  atualizações de estado: hora local de envio, histórico de edições,
 *  leitura observada, eventos de reação e metadados dos anexos. */
function preserveLocalMessageFields(incoming: Message, previous?: Message): Message {
  const local: Partial<Message> = {};
  const sentAt = messageTimestamp(incoming) ?? previous?.sentAt;
  if (sentAt !== undefined) local.sentAt = sentAt;
  if (previous) {
    if (previous.editHistory?.length) {
      local.editHistory = previous.editHistory;
      // Edições locais não são confirmadas por bridges antigas: mantém o
      // marcador enquanto existir histórico guardado.
      if (previous.edited && !incoming.edited) local.edited = true;
    } else if (
      incoming.edited &&
      !incoming.editHistory?.length &&
      previous.text &&
      incoming.text !== previous.text
    ) {
      // Defesa SIGNAL2 (lado app): edição remota de bridge/extensão antiga
      // sem `editHistory`. Sintetiza anterior + atual a partir do texto
      // local anterior — mesmo formato da edição local acima (~2890):
      // `{ text, at }` com `at` = sentAt/editedAt anterior e
      // editedAt/ts da mensagem (ou agora) para a versão nova. Com
      // histórico incoming ou local (ramos acima), nunca duplica/sobrescreve.
      const editedAt = incoming.editedAt ?? incoming.ts ?? Date.now();
      local.editHistory = [
        { text: previous.text, at: previous.sentAt ?? previous.editedAt ?? editedAt },
        { text: incoming.text, at: editedAt },
      ];
    }
    if (previous.editedAt !== undefined) local.editedAt = previous.editedAt;
    if (previous.readAt !== undefined) local.readAt = previous.readAt;
    if (previous.reactionEvents?.length) local.reactionEvents = previous.reactionEvents;
  }
  if (incoming.attachments?.length && previous?.attachments?.length) {
    const attachments = mergeAttachmentMetadata(incoming.attachments, previous.attachments);
    if (attachments && attachments !== incoming.attachments) local.attachments = attachments;
  }
  // `readBy` vindo da bridge (ex.: quem leu num grupo) ganha ao snapshot
  // local; sem leitores no evento, preserva o que já estava observado.
  if (incoming.readBy?.length) {
    local.readBy = incoming.readBy;
  } else if (previous?.readBy?.length) {
    local.readBy = previous.readBy;
  }
  return Object.keys(local).length ? { ...incoming, ...local } : incoming;
}

function localReaderName(): string {
  const profile = useProfileStore.getState();
  return profile.name?.trim() || defaultName(profile.language);
}

/** Chave local de leitura: em grupos com membro `isSelf`, o id desse membro
 *  (para o watermark não me mostrar como leitor externo); senão o meu nome. */
function localReaderKey(conversation?: Pick<Conversation, "members">): string {
  const self = conversation ? groupMembers(conversation).find((m) => m.isSelf) : undefined;
  return self?.id ?? localReaderName();
}

/** Carimba a leitura LOCAL de mensagens específicas (sem enviar recibos). */
function stampLocalRead(
  messages: Record<string, Message[]>,
  conversationId: string,
  ids: Iterable<string>,
  by: string,
  at: number,
): Record<string, Message[]> | undefined {
  const list = messages[conversationId];
  if (!list?.length) return undefined;
  const idSet = new Set(ids);
  let changed = false;
  const next = list.map((m) => {
    if (!idSet.has(m.id) || m.readAt !== undefined) return m;
    changed = true;
    return { ...m, readAt: at, readBy: [by] };
  });
  return changed ? { ...messages, [conversationId]: next } : undefined;
}

/** Anexos de agendados no localStorage: só metadados; os bytes vivem no IndexedDB. */
function stripScheduledForPersistence(entry: ScheduledMessage): ScheduledMessage {
  if (!entry.attachments?.length) return entry;
  let changed = false;
  const attachments = entry.attachments.map((attachment) => {
    const { dataBase64, url, ...rest } = attachment;
    const keepUrl = url && !url.startsWith("blob:") && !url.startsWith("data:") ? url : undefined;
    if (dataBase64 === undefined && keepUrl === url) return attachment;
    changed = true;
    return {
      ...rest,
      ...(keepUrl ? { url: keepUrl } : {}),
    };
  });
  return changed ? { ...entry, attachments } : entry;
}

const APP_STORAGE_KEY = "strawberry-app-v1";
const APP_PERSIST_VERSION = 6;

/** Reassocia bytes/preview guardados no IndexedDB aos metadados do agendado. */
function mergeScheduledAttachmentPayload(
  metadata: AttachmentRef[],
  stored: AttachmentRef[],
): AttachmentRef[] {
  const byName = new Map(stored.map((a) => [a.name, a] as const));
  let changed = false;
  const merged = metadata.map((a) => {
    const extra = byName.get(a.name);
    if (!extra || (!extra.dataBase64 && !extra.url)) return a;
    changed = true;
    return {
      ...a,
      ...(extra.dataBase64 ? { dataBase64: extra.dataBase64 } : {}),
      ...(extra.url ? { url: extra.url } : {}),
    };
  });
  return changed ? merged : metadata;
}

/**
 * Acesso best-effort ao localStorage: pode encher (mensagens grandes) e
 * nunca deve lançar dentro de um `set` da store e abortar envios/syncs.
 */
function readPersistedRaw(): string | null {
  try {
    return localStorage.getItem(APP_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writePersistedRaw(value: string): boolean {
  try {
    localStorage.setItem(APP_STORAGE_KEY, value);
    return true;
  } catch (err) {
    console.warn("[store] falha a persistir estado local", err);
    return false;
  }
}

/**
 * Regista um evento de motion live e avança o seq. Guarda só o último evento
 * por chave (bursts substituem-se) e poda eventos antigos para a memória não
 * crescer. Nunca é incluído no partialize.
 */
function markLive(
  s: Pick<AppState, "liveEvents" | "liveSeq">,
  conversationId: string,
  key: string,
  kind: LiveMotionKind,
  extra?: Partial<
    Pick<MessageLiveEvent, "burst" | "status" | "error" | "previousText" | "attemptedText">
  >,
): Pick<AppState, "liveEvents" | "liveSeq"> {
  const now = Date.now();
  const seq = (s.liveSeq ?? 0) + 1;
  const liveEvents: Record<string, MessageLiveEvent> = { ...(s.liveEvents ?? {}) };
  for (const [eventKey, event] of Object.entries(liveEvents)) {
    if (now - event.at > 15_000) delete liveEvents[eventKey];
  }
  liveEvents[key] = { seq, kind, key, conversationId, at: now, ...extra };
  return { liveEvents, liveSeq: seq };
}

/** Burst de chegadas (ms): a primeira recebe o gesto completo; as seguintes
 *  entram com slide+fade curto. */
const RECEIVE_BURST_WINDOW_MS = 650;
const RECEIVE_BURST_MAX_ENTRIES = 256;
const receiveBurstState = new Map<string, { at: number; count: number }>();
function nextReceiveBurst(conversationId: string): number {
  const now = Date.now();
  const previous = receiveBurstState.get(conversationId);
  const burst = previous && now - previous.at < RECEIVE_BURST_WINDOW_MS ? previous.count + 1 : 0;
  // Reinserir no fim (Map mantém ordem de inserção): LRU simples limitado.
  if (previous) receiveBurstState.delete(conversationId);
  receiveBurstState.set(conversationId, { at: now, count: burst });
  while (receiveBurstState.size > RECEIVE_BURST_MAX_ENTRIES) {
    const oldest = receiveBurstState.keys().next().value;
    if (oldest === undefined) break;
    receiveBurstState.delete(oldest);
  }
  return burst;
}

/** Funda mensagens devolvidas pela pesquisa remota na lista carregada,
 *  mantendo a ordem cronológica da bridge em vez de as append no fim. */
function mergeMessagesInOrder(existing: Message[], remote: Message[]): Message[] {
  const present = new Set(existing.map((m) => m.id));
  const indexById = new Map(existing.map((m, i) => [m.id, i]));
  const result = [...existing];
  let insertAt = 0;
  for (const message of remote) {
    const anchor = indexById.get(message.id);
    if (anchor !== undefined) {
      insertAt = Math.max(insertAt, anchor + 1);
      continue;
    }
    if (present.has(message.id)) continue;
    result.splice(insertAt, 0, message);
    insertAt++;
  }
  return result;
}

function isHiddenMessage(
  hidden: Record<string, string[]> | undefined,
  conversationId: string,
  messageId: string,
): boolean {
  return hidden?.[conversationId]?.includes(messageId) ?? false;
}

function isIncomingVisible(message: Message): boolean {
  return message.side === "in" && !message.deleted && message.text !== "[mensagem apagada]";
}

/** Ids das mensagens recebidas visíveis de uma lista (as únicas que contam
 *  para não-lidas / registo de leitura). */
function incomingVisibleIds(list: Message[] | undefined, hiddenIds?: string[]): string[] {
  const hidden = new Set(hiddenIds ?? []);
  return (list ?? []).filter((m) => isIncomingVisible(m) && !hidden.has(m.id)).map((m) => m.id);
}

function unionIds(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing);
  return [...existing, ...incoming.filter((id) => !seen.has(id))];
}

/** Garante `id` numa lista de ids de conversa, sem duplicados. */
function withConversationId(ids: string[] | undefined, id: string): string[] {
  const list = ids ?? [];
  return list.includes(id) ? list : [...list, id];
}

/** Remove `id` de uma lista de ids de conversa; devolve a original se ausente. */
function withoutConversationId(ids: string[] | undefined, id: string): string[] {
  return ids?.includes(id) ? ids.filter((cid) => cid !== id) : (ids ?? []);
}

/** Saneia listas de ids vindas do localStorage (estado antigo pode não ter o campo). */
function normalizeIdList(value: unknown): string[] {
  return Array.isArray(value)
    ? Array.from(new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0)))
    : [];
}

/** Remove a chave de um mapa por conversa (devolve cópia só se existir). */
function withoutConversationKey<T>(
  rec: Record<string, T> | undefined,
  conversationId: string,
): Record<string, T> {
  const next = { ...(rec ?? {}) };
  delete next[conversationId];
  return next;
}

/** Mensagens apagadas nunca contam como fixadas (nem sobrevivem a um sync). */
function isPinnedMessageDeleted(message: Pick<Message, "deleted" | "text">): boolean {
  return Boolean(message.deleted || message.text === "[mensagem apagada]");
}

/** Substitui a lista de pins de uma conversa, apagando a chave quando fica vazia. */
function setConversationPins(
  rec: Record<string, string[]> | undefined,
  conversationId: string,
  ids: string[],
): Record<string, string[]> {
  const next = { ...(rec ?? {}) };
  if (ids.length === 0) delete next[conversationId];
  else next[conversationId] = ids;
  return next;
}

/** Remove um pin; devolve a referência original quando nada muda. */
function withoutPinnedMessageId(
  rec: Record<string, string[]> | undefined,
  conversationId: string,
  messageId: string,
): Record<string, string[]> | undefined {
  const ids = rec?.[conversationId];
  if (!rec || !ids?.includes(messageId)) return rec;
  return setConversationPins(rec, conversationId, ids.filter((id) => id !== messageId));
}

/** Migra o pin quando uma mensagem otimista adota o id definitivo do provider. */
function renamePinnedMessageId(
  rec: Record<string, string[]> | undefined,
  conversationId: string,
  fromId: string,
  toId: string,
): Record<string, string[]> | undefined {
  const ids = rec?.[conversationId];
  if (!rec || !ids?.includes(fromId) || fromId === toId) return rec;
  const renamed = Array.from(new Set(ids.map((id) => (id === fromId ? toId : id))));
  return setConversationPins(rec, conversationId, renamed);
}

function dedupeMessages(map: Record<string, Message[]>): Record<string, Message[]> {
  const out: Record<string, Message[]> = {};
  for (const [conversationId, list] of Object.entries(map ?? {})) {
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    out[conversationId] = list.filter((message) => {
      if (!message || typeof message.id !== "string" || seen.has(message.id)) return false;
      seen.add(message.id);
      return true;
    }).map(stripAttachmentBytes);
  }
  return out;
}

/** Igualdade estrutural para snapshots JSON-like (mensagens/conversas), para
 *  os syncs reutilizarem objetos existentes quando nada mudou. */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a !== "object") return false;
  const aObj = a as Record<string, unknown>;
  const bObj = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(aObj), ...Object.keys(bObj)]);
  for (const key of keys) {
    const av = aObj[key];
    const bv = bObj[key];
    if (av === undefined && bv === undefined) continue;
    if (!deepEqual(av, bv)) return false;
  }
  return true;
}

function sameStringArray(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Reutiliza os objetos/arrays existentes quando o candidato do sync é
 * semanticamente idêntico (preserva referências para React e impede cópias
 * novas de mensagens com media em cada poll de 60s).
 */
function reconcileMessages(existing: Message[], candidate: Message[]): Message[] {
  if (!existing.length) return candidate;
  const byId = new Map(existing.map((m) => [m.id, m] as const));
  let same = existing.length === candidate.length;
  const next = candidate.map((message, index) => {
    const previous = byId.get(message.id);
    if (previous && deepEqual(previous, message)) {
      if (same && existing[index] !== previous) same = false;
      return previous;
    }
    if (same) same = false;
    return message;
  });
  return same ? existing : next;
}

/** Data URLs já resolvidas em memória, indexadas pela URL `/media/:id` que a
 *  bridge devolve no sync — evita re-descarregar media inalterada. */
function knownMediaFromMessages(messages: Message[]): Map<string, string> | undefined {
  let known: Map<string, string> | undefined;
  for (const message of messages) {
    for (const attachment of message.attachments ?? []) {
      if (!attachment.id || !attachment.url?.startsWith("data:")) continue;
      if (!known) known = new Map();
      known.set(`/media/${encodeURIComponent(attachment.id)}`, attachment.url);
    }
  }
  return known;
}

function sameRecordOfArrays(
  a: Record<string, readonly string[]> | undefined,
  b: Record<string, readonly string[]>,
): boolean {
  const left = a ?? {};
  const aKeys = Object.keys(left);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of bKeys) {
    if (!sameStringArray(left[key], b[key])) return false;
  }
  return true;
}

function sameBooleanRecord(
  a: Record<string, boolean> | undefined,
  b: Record<string, boolean>,
): boolean {
  const left = a ?? {};
  const aKeys = Object.keys(left);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of bKeys) {
    if (left[key] !== b[key]) return false;
  }
  return true;
}

/** Tetos de retenção para listas de ids persistidas (por conversa). As
 *  mensagens carregadas são ~100 por conversa, por isso valores altos nunca
 *  tocam estado visível normal — só travam crescimento indefinido. */
const MAX_HIDDEN_MESSAGE_IDS_PER_CONVERSATION = 1000;
const MAX_READ_MESSAGE_IDS_PER_CONVERSATION = 2000;

function capIdList(ids: string[], max: number): string[] {
  return ids.length > max ? ids.slice(ids.length - max) : ids;
}

function capHiddenMessageIdRecord(
  record: Record<string, string[]> | undefined,
): Record<string, string[]> | undefined {
  if (!record) return undefined;
  let next: Record<string, string[]> | null = null;
  for (const [conversationId, ids] of Object.entries(record)) {
    if (!Array.isArray(ids)) continue;
    const capped = capIdList(ids, MAX_HIDDEN_MESSAGE_IDS_PER_CONVERSATION);
    if (capped !== ids) {
      if (!next) next = { ...record };
      next[conversationId] = capped;
    }
  }
  return next ?? undefined;
}

/**
 * Mantém mensagens locais em voo/falhadas ao substituir a lista pelo sync.
 * A bridge só conhece mensagens já confirmadas; sem isto, a bolha otimista
 * ("sending…") desaparecia no sync e uma falha posterior não tinha onde
 * ser marcada — e o envio bem-sucedido também não era reinserido.
 */
function mergeLocalOptimisticMessages(
  synced: Message[],
  local: Message[],
  hiddenIds?: string[],
): Message[] {
  const present = new Set(synced.map((m) => m.id));
  const localOnly = local.filter(
    (m) =>
      (m.status === "sending" || m.status === "failed" || m.id.startsWith("out-")) &&
      !present.has(m.id) &&
      !(hiddenIds ?? []).includes(m.id),
  );
  return localOnly.length ? [...synced, ...localOnly] : synced;
}

/** Última mensagem visível (ignora apagadas/escondidas) para o preview da
 *  conversa na sidebar. undefined = nada visível (manter o preview atual). */
function previewFromMessages(
  list: Message[],
  hiddenIds?: string[],
  conversation?: Pick<Conversation, "kind" | "members">,
): string | undefined {
  return conversationPreview(list, conversation ?? { kind: "dm" }, hiddenIds);
}

/** Atividade real da conversa: maior timestamp de mensagem visível no store
 *  (ignora apagadas e escondidas). 0 = nenhuma mensagem conhecida. */
function activityTsFromMessages(list: Message[], hiddenIds?: string[]): number {
  let max = 0;
  for (const m of list) {
    if (m.deleted) continue;
    if (hiddenIds && hiddenIds.includes(m.id)) continue;
    const at = messageTimestamp(m);
    if (at !== undefined && at > max) max = at;
  }
  return max;
}

/** Limites de memória/paginação (Bridge v1.7). Só ficam carregadas em memória
 *  as conversas mais recentes (LRU); o resto carrega ao abrir. */
const MAX_LOADED_CONVERSATIONS = 24;
const MESSAGE_PAGE_SIZE = 50;
/** Fase 2 (anexos): a página conta entradas de anexo, não mensagens. */
const ATTACHMENTS_PAGE_SIZE = 60;
const PERSISTED_WINDOW_MESSAGES = 60;

/** Ordem LRU das conversas carregadas (mais recente primeiro). */
let loadedConversationOrder: string[] = [];

/** Marca `id` como a conversa carregada mais recente e devolve a ordem. */
function touchLoadedConversation(id: string): string[] {
  loadedConversationOrder = [id, ...loadedConversationOrder.filter((cid) => cid !== id)];
  return loadedConversationOrder;
}

/** Higieniza mensagens vindas da bridge: sem bytes/blob, sem escondidas,
 *  preservando campos locais (sentAt/editHistory/...) e o clientId estável. */
function sanitizeRemoteMessages(
  remote: Message[],
  conversationId: string,
  hidden: Record<string, string[]> | undefined,
  previousById?: Map<string, Message>,
): Message[] {
  return dedupeById(remote ?? [])
    .map(stripAttachmentBytes)
    .filter((m) => !isHiddenMessage(hidden, conversationId, m.id))
    .map((m) => {
      const previous = previousById?.get(m.id);
      const preserved = preserveLocalMessageFields(m, previous);
      const clientId = preserved.clientId ?? previous?.clientId;
      return clientId ? { ...preserved, clientId } : preserved;
    });
}

/**
 * Marca `keepId` como recente e descarrega as conversas carregadas menos
 * recentes além de MAX_LOADED_CONVERSATIONS. Nunca descarrega `keepId` nem a
 * conversa selecionada; metadados/leitura/pins das conversas ficam intactos.
 * Devolve undefined quando não há nada para descarregar.
 */
function evictionPatch(
  s: Pick<AppState, "messages" | "historyByConversation" | "selectedId"> &
    Partial<Pick<AppState, "attachmentsByConversation" | "attachmentsPageByConversation">>,
  keepId: string,
):
  | (Pick<AppState, "messages" | "historyByConversation"> &
      Partial<Pick<AppState, "attachmentsByConversation" | "attachmentsPageByConversation">>)
  | undefined {
  const order = touchLoadedConversation(keepId);
  const keys = Object.keys(s.messages);
  if (keys.length <= MAX_LOADED_CONVERSATIONS) return undefined;
  const protectedIds = new Set([keepId, s.selectedId]);
  const orderIndex = new Map(order.map((cid, i) => [cid, i] as const));
  const candidates = keys
    .filter((cid) => !protectedIds.has(cid))
    .sort((a, b) => {
      const ai = orderIndex.get(a);
      const bi = orderIndex.get(b);
      // Desconhecidas na ordem contam como as mais antigas.
      if (ai === undefined && bi === undefined) return 0;
      if (ai === undefined) return -1;
      if (bi === undefined) return 1;
      return bi - ai;
    });
  const evictCount = keys.length - MAX_LOADED_CONVERSATIONS;
  const evicted = candidates.slice(0, evictCount);
  if (evicted.length === 0) return undefined;
  const evictedSet = new Set(evicted);
  const nextMessages = { ...s.messages };
  const nextHistory = { ...(s.historyByConversation ?? {}) };
  // D6: o cache efémero de anexos da conversa evictada cai na mesma função
  // (reabrir o Files re-pagina do início). Só quando o chamador passou os
  // mapas — chamadores com objetos sintéticos não apagam caches alheios.
  const nextAttachments =
    s.attachmentsByConversation !== undefined ? { ...s.attachmentsByConversation } : undefined;
  const nextAttachmentsPage =
    s.attachmentsPageByConversation !== undefined
      ? { ...s.attachmentsPageByConversation }
      : undefined;
  for (const cid of evicted) {
    delete nextMessages[cid];
    delete nextHistory[cid];
    if (nextAttachments) delete nextAttachments[cid];
    if (nextAttachmentsPage) delete nextAttachmentsPage[cid];
  }
  loadedConversationOrder = loadedConversationOrder.filter(
    (cid) => !evictedSet.has(cid) && (cid === keepId || Object.prototype.hasOwnProperty.call(nextMessages, cid)),
  );
  return {
    messages: nextMessages,
    historyByConversation: nextHistory,
    ...(nextAttachments ? { attachmentsByConversation: nextAttachments } : {}),
    ...(nextAttachmentsPage ? { attachmentsPageByConversation: nextAttachmentsPage } : {}),
  };
}

function sameConversationHistory(
  a: ConversationHistory | undefined,
  b: ConversationHistory,
): boolean {
  return Boolean(a && a.hasMore === b.hasMore && a.nextCursor === b.nextCursor);
}

const conversationLoadsInFlight = new Set<string>();
const olderLoadsInFlight = new Set<string>();
const attachmentLoadsInFlight = new Set<string>();
/** Contas cuja bridge rejeitou `listAttachmentsPage` com 501/404 nesta sessão:
 *  no máximo uma chamada falhada por conta — daqui em diante só Fase 1. */
const attachmentPhase2UnavailableAccounts = new Set<string>();

/** 501/404/método desconhecido da bridge antiga: sinal para cair da Fase 2
 *  para a Fase 1 (nunca para erros transitórios de rede). */
function isAttachmentPageUnavailableError(err: unknown): boolean {
  const detail = err instanceof Error ? err.message : String(err ?? "");
  return /\b501\b|\b404\b|unknown method|method not found|not implemented|unsupported|não suport|sem handler|m[ée]todo desconhecido/i.test(
    detail,
  );
}

/** Cursor expirado/inválido (ex.: 410): fim desta cadeia de cursor de anexos. */
function isAttachmentCursorError(err: unknown): boolean {
  const detail = err instanceof Error ? err.message : String(err ?? "");
  return /cursor|410/i.test(detail);
}

type AttachmentCacheEvent =
  | { type: "message.created" | "message.updated"; message: Message }
  | { type: "message.deleted"; messageId: string };

/**
 * Patch puro do cache efémero de anexos (D2): `created` faz upsert das
 * entradas da mensagem, `updated` substitui todas as entradas desse
 * `messageId` pelas derivadas do evento (`deleted` ⇒ remove) e `deleted`
 * remove-as. Só atua se o Files já inicializou a conversa — antes disso a
 * 1.ª página ao abrir já traz o estado atual. Devolve novo mapa ou
 * `undefined` (sem mudança). Nunca escreve na lista de mensagens: deriva as
 * chaves com `collectAttachments`, a mesma fonte de verdade do Files.
 */
function applyAttachmentCacheEvent(
  cache: Record<string, CollectedAttachment[]>,
  pageByConversation: Record<string, AttachmentsPageState> | undefined,
  conversationId: string,
  event: AttachmentCacheEvent,
): Record<string, CollectedAttachment[]> | undefined {
  const page = pageByConversation?.[conversationId];
  if (!page?.initialized) return undefined;
  const existing = cache[conversationId] ?? [];
  const messageId = event.type === "message.deleted" ? event.messageId : event.message.id;
  const derived: CollectedAttachment[] =
    event.type === "message.deleted" ||
    event.message.deleted ||
    event.message.text === "[mensagem apagada]"
      ? []
      : collectAttachments(
          { [conversationId]: [stripAttachmentBytes(event.message)] },
          [conversationId],
        );
  const firstIndex = existing.findIndex((entry) => entry.messageId === messageId);
  const without = existing.filter((entry) => entry.messageId !== messageId);
  const next = [...without];
  if (firstIndex >= 0) next.splice(Math.min(firstIndex, next.length), 0, ...derived);
  else next.push(...derived);
  const unchanged =
    next.length === existing.length &&
    next.every((entry, i) => {
      const before = existing[i];
      return (
        Boolean(before) &&
        before!.key === entry.key &&
        before!.ts === entry.ts &&
        before!.attachment === entry.attachment
      );
    });
  if (unchanged) return undefined;
  return { ...cache, [conversationId]: next };
}

/** Aplica `applyAttachmentCacheEvent` ao estado vivo nos pontos de dispatch
 *  realtime (simulador e bridge). Conversa/mensagem escondida localmente:
 *  as entradas do cache saem em vez de entrar. */
function applyRealtimeAttachmentCacheEvent(
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  event: AttachmentCacheEvent,
) {
  const state = get();
  if ((state.hiddenConversationIds ?? []).includes(conversationId)) return;
  const messageId = event.type === "message.deleted" ? event.messageId : event.message.id;
  const effective: AttachmentCacheEvent = isHiddenMessage(
    state.hiddenMessageIds,
    conversationId,
    messageId,
  )
    ? { type: "message.deleted", messageId }
    : event;
  const next = applyAttachmentCacheEvent(
    state.attachmentsByConversation ?? {},
    state.attachmentsPageByConversation,
    conversationId,
    effective,
  );
  if (next) set({ attachmentsByConversation: next });
}

const bridgeAdapters = new Map<string, BridgeAdapter>();
const bridgeUnsubs = new Map<string, () => void>();
/**
 * Resync automático (equivalente ao refresh contínuo de apps como o Beeper):
 * o push de eventos pode perder mensagens (bridge que esteve morta um
 * bocado, SSE em reconexão, conversa nova sem evento), por isso cada bridge
 * ligada ressincroniza periodicamente, ao recuperar a ligação de eventos e
 * ao voltar o foco à janela. O sync é coalescido (in-flight + fila) e os
 * pedidos por evento são debounced, para não martelar a bridge.
 */
export const BRIDGE_SYNC_INTERVAL_MS = 60_000;
const BRIDGE_SYNC_DEBOUNCE_MS = 750;
const bridgeSyncTimers = new Map<string, ReturnType<typeof setInterval>>();
const bridgeSyncDebounce = new Map<string, ReturnType<typeof setTimeout>>();
const bridgeSyncInFlight = new Map<string, Promise<void>>();
const bridgeSyncQueued = new Set<string>();
/**
 * Janela de arranque/reconexão de uma bridge: o SSE pode reemitir
 * `message.created` de mensagens antigas antes de o sync REST trazer a
 * resposta nossa (que atualiza o cutoff local). Durante esta janela ainda
 * atualizamos estado/readMessageIds/cutoffs, mas não disparamos notificação —
 * só notificações genuinely novas depois do sync são emitidas.
 * Nunca mexe em recibos nem depende de `sendReadReceipts`.
 */
const INITIAL_SYNC_SUPPRESS_MS = 10_000;
const initialSyncPending = new Map<string, ReturnType<typeof setTimeout>>();

function markInitialSyncPending(accountId: string): void {
  if (initialSyncPending.has(accountId)) return;
  const timer = setTimeout(() => {
    initialSyncPending.delete(accountId);
  }, INITIAL_SYNC_SUPPRESS_MS);
  initialSyncPending.set(accountId, timer);
}

function clearInitialSyncPending(accountId: string): void {
  const timer = initialSyncPending.get(accountId);
  if (timer !== undefined) clearTimeout(timer);
  initialSyncPending.delete(accountId);
}

/**
 * Typing nos dois sentidos. ENTRADA: quem escreve no provider avisa
 * (START_TYPING) e o indicador dele expira ao fim de ~15s, por isso cada
 * START arma uma expiração — um STOP perdido não deixa a UI presa em
 * "a escrever…" para sempre. SAÍDA: ao escrever aqui, avisamos o provider
 * (capability `typing` + `setTyping` do adapter), com refresh antes dos 15s
 * e STOP ao apagar/enviar/parar de escrever — sempre fire-and-forget.
 */
export const TYPING_INDICATOR_EXPIRY_MS = 15_000;
const OUTBOUND_TYPING_REFRESH_MS = 8_000;
const OUTBOUND_TYPING_IDLE_STOP_MS = 12_000;
const inboundTypingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const outboundTypingState = new Map<
  string,
  { lastSentAt: number; idleTimer: ReturnType<typeof setTimeout> | null }
>();

function typingActorKey(actor: Pick<TypingParticipant, "id" | "name">): string {
  return actor.id?.trim() || actor.name?.trim() || "";
}

function typingTimerKey(conversationId: string, actorKey: string): string {
  return `${conversationId}\u0000${actorKey}`;
}

function clearConversationTypingTimers(conversationId: string): void {
  const prefix = `${conversationId}\u0000`;
  for (const [key, timer] of inboundTypingTimers) {
    if (!key.startsWith(prefix)) continue;
    clearTimeout(timer);
    inboundTypingTimers.delete(key);
  }
}

function typingActorFromEvent(event: {
  authorId?: string;
  authorName?: string;
  avatarUrl?: string;
}): TypingParticipant | null {
  const id = event.authorId?.trim() || "";
  const name = event.authorName?.trim() || "";
  if (!id && !name) return null;
  return {
    id: id || name,
    ...(name ? { name } : {}),
    ...(event.avatarUrl ? { avatarUrl: event.avatarUrl } : {}),
  };
}

/**
 * `actor` presente = escrita atribuída (grupos): cada autor tem o seu timer e
 * sai sozinho no STOP ou na expiração. Sem `actor` (bridges antigas/DM simples)
 * mantém o comportamento booleano; um START antigo expira sem apagar atores
 * conhecidos e um STOP sem autor limpa todos.
 */
function applyInboundTyping(
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  typing: boolean,
  actor: TypingParticipant | null = null,
) {
  const actorKey = actor ? typingActorKey(actor) : "";
  if (!typing) {
    if (!actor) {
      clearConversationTypingTimers(conversationId);
      set((s) => ({
        typingByConversation: { ...s.typingByConversation, [conversationId]: false },
        typingActorsByConversation: { ...s.typingActorsByConversation, [conversationId]: [] },
      }));
      return;
    }
    const timerKey = typingTimerKey(conversationId, actorKey);
    const existing = inboundTypingTimers.get(timerKey);
    if (existing) clearTimeout(existing);
    inboundTypingTimers.delete(timerKey);
    set((s) => {
      const current = s.typingActorsByConversation[conversationId] ?? [];
      const next = current.filter((a) => typingActorKey(a) !== actorKey);
      return {
        typingActorsByConversation: { ...s.typingActorsByConversation, [conversationId]: next },
        typingByConversation: { ...s.typingByConversation, [conversationId]: next.length > 0 },
      };
    });
    return;
  }

  if (!actor) {
    const legacyKey = typingTimerKey(conversationId, "");
    const existing = inboundTypingTimers.get(legacyKey);
    if (existing) clearTimeout(existing);
    set((s) => ({
      typingByConversation: { ...s.typingByConversation, [conversationId]: true },
    }));
    const timer = setTimeout(() => {
      inboundTypingTimers.delete(legacyKey);
      set((s) => {
        if ((s.typingActorsByConversation[conversationId] ?? []).length > 0) return {};
        return s.typingByConversation[conversationId]
          ? { typingByConversation: { ...s.typingByConversation, [conversationId]: false } }
          : {};
      });
    }, TYPING_INDICATOR_EXPIRY_MS);
    inboundTypingTimers.set(legacyKey, timer);
    return;
  }

  const timerKey = typingTimerKey(conversationId, actorKey);
  const existing = inboundTypingTimers.get(timerKey);
  if (existing) clearTimeout(existing);
  set((s) => {
    const current = s.typingActorsByConversation[conversationId] ?? [];
    const next = [...current.filter((a) => typingActorKey(a) !== actorKey), actor];
    return {
      typingActorsByConversation: { ...s.typingActorsByConversation, [conversationId]: next },
      typingByConversation: { ...s.typingByConversation, [conversationId]: true },
    };
  });
  const timer = setTimeout(() => {
    inboundTypingTimers.delete(timerKey);
    set((s) => {
      const current = s.typingActorsByConversation[conversationId] ?? [];
      const next = current.filter((a) => typingActorKey(a) !== actorKey);
      return {
        typingActorsByConversation: { ...s.typingActorsByConversation, [conversationId]: next },
        typingByConversation: { ...s.typingByConversation, [conversationId]: next.length > 0 },
      };
    });
  }, TYPING_INDICATOR_EXPIRY_MS);
  inboundTypingTimers.set(timerKey, timer);
}

function sendOutboundTyping(get: () => AppState, conversationId: string, typing: boolean) {
  if (typing && !useTypingSettings.getState().sendTypingIndicator) return;
  const conversation = get().conversations.find((c) => c.id === conversationId);
  if (!conversation || conversation.blocked) return;
  if (!conversationCapabilities(get(), conversation).includes("typing")) return;
  if (conversation.providerId === SIMULATOR_PROVIDER_ID) return;
  const adapter = bridgeAdapters.get(conversation.accountId ?? conversation.providerId);
  if (!adapter?.setTyping) return;
  void adapter.setTyping(conversationId, typing).catch(() => {});
}

/** Ids (`conversa:messageId`) confirmados como entregues nesta sessão —
 *  dedupe em memória para o mesmo diff nunca ser enviado duas vezes. Só
 *  entra aqui DEPOIS de `markConversationRead` resolver; em falha os ids
 *  ficam/markam em `pendingReadReceipts` (persistido) para o flush seguinte.
 *  Limitado: os mais antigos saem (em memória; o sucesso também remove da
 *  fila persistida, e o diff contra `readMessageIds` nos chamadores impede
 *  reenvios antigos entre sessões). */
const READ_RECEIPTS_SENT_MAX = 4096;
const readReceiptsSent = new Set<string>();
/** Entregas em curso nesta sessão: o mesmo id nunca tem duas tentativas em
 *  paralelo (flush + despacho direto a correr ao mesmo tempo). */
const readReceiptsInFlight = new Set<string>();
function markReadReceiptSent(key: string): void {
  readReceiptsSent.add(key);
  while (readReceiptsSent.size > READ_RECEIPTS_SENT_MAX) {
    const oldest = readReceiptsSent.values().next().value;
    if (oldest === undefined) break;
    readReceiptsSent.delete(oldest);
  }
}

type StoreSet = (
  partial: Partial<AppState> | ((s: AppState) => Partial<AppState>),
) => void;

/**
 * Confirmação de leitura de SAÍDA (Bridge v1.4): só com a definição ligada,
 * só em conversas com a capability `readReceipts`, nunca no simulador nem em
 * conversas bloqueadas. O estado local de leitura nunca depende disto. Quem
 * chama passa só o DIFF de ids recém-lidos localmente.
 *
 * Só marca em `readReceiptsSent` (e remove da fila) depois de a bridge
 * resolver; em rejeição (incl. 501) mantém/acrescenta os ids a
 * `pendingReadReceipts` (dedupe, teto `MAX_READ_MESSAGE_IDS_PER_CONVERSATION`
 * da store) para o flush no fim do sync/abertura. Portas fechadas à entrada
 * (definição desligada, sem capability, bloqueada, simulador, sem adapter)
 * não tentam nem enfileiram ids novos — a fila existente fica intacta para o
 * flush decidir (limpar se desligado; manter se sem capability/bloqueada).
 * Devolve true quando todos os ids ficaram entregues (ou já estavam).
 */
async function sendReadReceipt(
  get: () => AppState,
  set: StoreSet,
  conversationId: string,
  messageIds: string[],
): Promise<boolean> {
  if (!messageIds.length) return true;
  if (!useReadReceiptsSettings.getState().sendReadReceipts) return false;
  const conversation = get().conversations.find((c) => c.id === conversationId);
  if (!conversation || conversation.blocked) return false;
  if (!conversationCapabilities(get(), conversation).includes("readReceipts")) return false;
  if (conversation.providerId === SIMULATOR_PROVIDER_ID) return false;
  const adapter = bridgeAdapters.get(conversation.accountId ?? conversation.providerId);
  if (!adapter?.markConversationRead) return false;
  const fresh = messageIds.filter((messageId) => {
    const key = `${conversationId}:${messageId}`;
    return !readReceiptsSent.has(key) && !readReceiptsInFlight.has(key);
  });
  if (!fresh.length) return true;
  for (const messageId of fresh) readReceiptsInFlight.add(`${conversationId}:${messageId}`);
  try {
    await adapter.markConversationRead(conversationId, fresh);
  } catch {
    set((s) => {
      const next = enqueuePendingReadReceipts(
        s.pendingReadReceipts,
        conversationId,
        fresh,
        MAX_READ_MESSAGE_IDS_PER_CONVERSATION,
      );
      return next === s.pendingReadReceipts ? {} : { pendingReadReceipts: next };
    });
    return false;
  } finally {
    for (const messageId of fresh) readReceiptsInFlight.delete(`${conversationId}:${messageId}`);
  }
  for (const messageId of fresh) markReadReceiptSent(`${conversationId}:${messageId}`);
  set((s) => {
    const next = removePendingReadReceipts(s.pendingReadReceipts, conversationId, fresh);
    return next === s.pendingReadReceipts ? {} : { pendingReadReceipts: next };
  });
  return true;
}

/**
 * Flush da fila de recibos pendentes. Chamado no fim de cada sync de conta
 * concluído (inclui o sync disparado pelo reconnect), na abertura de
 * conversa (só essa conversa) e antes dos despachos frescos desses caminhos.
 * Definição desligada ⇒ não enviar e LIMPAR a fila toda (privacidade:
 * atrasados nunca saem). Sem capability/simulador/bloqueada/sem adapter ⇒
 * não enviar e manter a fila dessa conversa. Sucesso remove só os ids
 * entregues; falha mantém/enfileira (lógica em `sendReadReceipt`).
 */
async function flushPendingReadReceipts(
  get: () => AppState,
  set: StoreSet,
  scope?: { accountId?: string; conversationId?: string },
): Promise<void> {
  const queued = get().pendingReadReceipts ?? {};
  if (!Object.keys(queued).length) return;
  if (!useReadReceiptsSettings.getState().sendReadReceipts) {
    set({ pendingReadReceipts: {} });
    return;
  }
  const entries = Object.entries(queued).filter(([conversationId, ids]) => {
    if (!ids.length) return false;
    if (scope?.conversationId) return conversationId === scope.conversationId;
    if (scope?.accountId) {
      const conversation = get().conversations.find((c) => c.id === conversationId);
      return (
        !!conversation &&
        (conversation.accountId ?? conversation.providerId) === scope.accountId
      );
    }
    return true;
  });
  for (const [conversationId, ids] of entries) {
    await sendReadReceipt(get, set, conversationId, [...ids]);
  }
}

function stopOutboundTyping(get: () => AppState, conversationId: string) {
  const entry = outboundTypingState.get(conversationId);
  if (!entry) return;
  outboundTypingState.delete(conversationId);
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  sendOutboundTyping(get, conversationId, false);
}

function noteOutboundTyping(get: () => AppState, conversationId: string, hasText: boolean) {
  if (!hasText) {
    stopOutboundTyping(get, conversationId);
    return;
  }
  const now = Date.now();
  let entry = outboundTypingState.get(conversationId);
  if (!entry) {
    entry = { lastSentAt: now, idleTimer: null };
    outboundTypingState.set(conversationId, entry);
    sendOutboundTyping(get, conversationId, true);
  } else if (now - entry.lastSentAt >= OUTBOUND_TYPING_REFRESH_MS) {
    entry.lastSentAt = now;
    sendOutboundTyping(get, conversationId, true);
  }
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  entry.idleTimer = setTimeout(() => stopOutboundTyping(get, conversationId), OUTBOUND_TYPING_IDLE_STOP_MS);
}
/** Ligações em curso: um segundo pedido para a mesma extensão (ex.: boot +
 *  envio de mensagem, ou duplo efeito do StrictMode) aguarda a primeira
 *  promessa em vez de voltar antes de o adapter estar registado. */
/** Purga tudo o que pertence a um conjunto de contas (conversas e estado por
 *  conversa), sem tocar em contas/extensões — os chamadores decidem isso. */
function purgeAccounts(state: AppState, accountIds: Set<string>): Partial<AppState> {
  const removedConvIds = new Set(
    state.conversations
      .filter((c) => accountIds.has(c.accountId ?? c.providerId))
      .map((c) => c.id),
  );
  const remaining = state.conversations.filter((c) => !removedConvIds.has(c.id));
  const drop = <T,>(rec: Record<string, T>) =>
    Object.fromEntries(Object.entries(rec).filter(([k]) => !removedConvIds.has(k)));
  const droppedPendingIds = new Set(
    Object.values(state.pendingSends)
      .filter((entry) => removedConvIds.has(entry.conversationId))
      .map((entry) => entry.id),
  );
  const pendingSendInFlight = Object.fromEntries(
    Object.entries(state.pendingSendInFlight).filter(([entryId]) => !droppedPendingIds.has(entryId)),
  );
  const authByAccount = { ...state.authByAccount };
  const connectingByAccount = { ...state.connectingByAccount };
  for (const id of accountIds) {
    delete authByAccount[id];
    delete connectingByAccount[id];
  }
  const syncErrorByAccount = withoutSyncErrors(state.syncErrorByAccount ?? {}, accountIds);
  for (const entry of state.scheduledMessages) {
    if (removedConvIds.has(entry.conversationId)) deleteScheduledAttachments(entry.id);
  }
  if (removedConvIds.size > 0) {
    loadedConversationOrder = loadedConversationOrder.filter((cid) => !removedConvIds.has(cid));
    for (const cid of removedConvIds) {
      conversationLoadsInFlight.delete(cid);
      olderLoadsInFlight.delete(cid);
      attachmentLoadsInFlight.delete(cid);
    }
  }
  return {
    conversations: remaining,
    messages: drop(state.messages),
    historyByConversation: drop(state.historyByConversation ?? {}),
    attachmentsByConversation: drop(state.attachmentsByConversation ?? {}),
    attachmentsPageByConversation: drop(state.attachmentsPageByConversation ?? {}),
    conversationLoading: drop(state.conversationLoading ?? {}),
    drafts: drop(state.drafts),
    draftSendAt: drop(state.draftSendAt),
    pendingSends: drop(state.pendingSends),
    pendingSendInFlight,
    readMessageIds: drop(state.readMessageIds ?? {}),
    readCutoffs: drop(state.readCutoffs ?? {}),
    lastNotifiedTs: drop(state.lastNotifiedTs ?? {}),
    pendingReadReceipts: drop(state.pendingReadReceipts ?? {}),
    hiddenMessageIds: drop(state.hiddenMessageIds ?? {}),
    pinnedMessageIds: drop(state.pinnedMessageIds ?? {}),
    mutedConversationIds: (state.mutedConversationIds ?? []).filter((cid) => !removedConvIds.has(cid)),
    // Remoções locais de conversas sobrevivem ao desligar a conta: se a bridge
    // voltar a devolver o id (ex.: logout/login), a conversa continua oculta.
    unreadConversationIds: (state.unreadConversationIds ?? []).filter((cid) => !removedConvIds.has(cid)),
    conversationArchiveOverrides: drop(state.conversationArchiveOverrides ?? {}),
    // Pessoas: ligações a conversas removidas com a conta deixam de existir.
    people: cleanPeople(
      state.people ?? [],
      new Map(remaining.map((c) => [c.id, c] as const)),
    ),
    scheduledMessages: state.scheduledMessages.filter((m) => !removedConvIds.has(m.conversationId)),
    typingByConversation: drop(state.typingByConversation),
    typingActorsByConversation: drop(state.typingActorsByConversation),
    selectedId: removedConvIds.has(state.selectedId) ? "" : state.selectedId,
    authByAccount,
    connectingByAccount,
    syncErrorByAccount,
  };
}

const accountConnectInFlight = new Map<string, Promise<void>>();
let bootConnectPromise: Promise<void> | null = null;
let refreshManifestsPromise: Promise<void> | null = null;

/** A bridge pode ressincronizar sozinha? Conta ligada e (sem auth conhecida
 *  ou com sessão iniciada) — nunca durante a espera de QR/login. */
/** Actualiza o nome da conta a partir da identidade devolvida pela bridge
 *  quando o utilizador ainda n?o a renomeou (nome por omiss?o da extens?o). */
function accountsWithIdentity(
  accounts: Account[],
  accountId: string,
  ext: InstalledExtension,
  status: { state?: string; accountLabel?: string } | null | undefined,
): Account[] {
  const label = status?.state === "logged_in" ? status.accountLabel?.trim() : undefined;
  if (!label) return accounts;
  const account = accounts.find((a) => a.id === accountId);
  if (!account || account.label === label) return accounts;
  const base = ext.manifest.platform.name;
  const isDefault = account.label === base || /^.+ \d+$/.test(account.label) && account.label.slice(0, -String(account.label.match(/\d+$/)![0]).length - 1) === base;
  if (!isDefault) return accounts;
  return accounts.map((a) => (a.id === accountId ? { ...a, label } : a));
}


function canAutoSync(state: AppState, accountId: string): boolean {
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account?.connected) return false;
  const auth = state.authByAccount[accountId];
  return !auth || auth.state === "logged_in";
}
/**
 * Tokens de bridges REMOTAS (M3a) por id de conta — só em memória de
 * runtime, nunca no estado persistido: os segredos vivem apenas no
 * ambiente do processo da bridge (política em extensions/manifest.ts),
 * por isso o token não entra no manifesto nem no localStorage. Quem faz
 * pairing (M3b) chama setBridgeToken() durante a sessão; ao reabrir a
 * app, a bridge remota volta a pedir o token.
 */
const bridgeTokens = new Map<string, string>();

export function setBridgeToken(accountId: string, token: string | null | undefined): void {
  const clean = token?.trim();
  if (clean) bridgeTokens.set(accountId, clean);
  else bridgeTokens.delete(accountId);
}

/** Há token de bridge remota ativo nesta sessão para a conta? (UI M3b) */
export function hasBridgeToken(accountId: string): boolean {
  return bridgeTokens.has(accountId);
}
let simulatorWired = false;

function unwireBridge(id: string) {
  bridgeUnsubs.get(id)?.();
  bridgeUnsubs.delete(id);
  bridgeAdapters.delete(id);
  clearInitialSyncPending(id);
  for (const [cid, entry] of outboundTypingState) {
    if (cid.startsWith(`${id}:`)) {
      outboundTypingState.delete(cid);
      if (entry.idleTimer) clearTimeout(entry.idleTimer);
    }
  }
  for (const [cid, timer] of inboundTypingTimers) {
    if (cid.startsWith(`${id}:`)) {
      inboundTypingTimers.delete(cid);
      clearTimeout(timer);
    }
  }
  const timer = bridgeSyncTimers.get(id);
  if (timer !== undefined) clearInterval(timer);
  bridgeSyncTimers.delete(id);
  const debounce = bridgeSyncDebounce.get(id);
  if (debounce !== undefined) clearTimeout(debounce);
  bridgeSyncDebounce.delete(id);
  bridgeSyncQueued.delete(id);
  bridgeSyncInFlight.delete(id);
}

/**
 * Bridges geridas pelo núcleo: o processo vive enquanto a extensão está
 * ligada (incl. a fase de login por QR) e pára ao desligar/remover/sair.
 * Desktop (Tauri): o Rust arranca/pára os processos — o utilizador nunca
 * gere terminais nem portas. Browser (dev web): pede ao hub de bridges em
 * modo `--control-only` (scripts/bridge-hub.mjs) para arrancar/parar; se o
 * hub não estiver a correr, a app apenas tenta ligar ao endpoint (útil com
 * `pnpm bridges` manual).
 */
const BRIDGE_HUB_CONTROL = "http://127.0.0.1:8795";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * M3b: conta em modo remoto? Flag persistida ou, para registos antigos,
 * derivada do endpoint: host fora de localhost = bridge HTTP remota.
 */
export function effectiveRemote(account: Account): boolean {
  return account.remote ?? !isLocalEndpoint(account.endpoint);
}

function useStdioTransport(ext: InstalledExtension, account: Account): boolean {
  return (
    // M3b: endpoint remoto (host fora de localhost) nunca é processo local.
    !effectiveRemote(account) &&
    isTauriRuntime() &&
    !!ext.manifest.localBridgeDir &&
    ext.manifest.transport === "sidecar"
  );
}

/** Capacidades efetivas de uma conversa: nunca excedem o manifesto instalado,
 *  mesmo que o snapshot persistido seja de uma versão anterior da extensão. */
function conversationCapabilities(
  state: Pick<AppState, "extensions">,
  conversation: Conversation,
): Capability[] {
  const ext = state.extensions.find((e) => e.manifest.id === conversation.providerId);
  return ext
    ? effectiveCapabilities(ext.manifest.capabilities, conversation.capabilities)
    : conversation.capabilities;
}

export function adapterFor(ext: InstalledExtension, account: Account): BridgeAdapter {
  const stdio = useStdioTransport(ext, account);
  return createBridgeAdapter(
    account.id,
    ext.manifest.id,
    account.endpoint,
    ext.manifest.capabilities,
    stdio,
    // M3a: token só faz sentido no HTTP de bridges remotas (stdio ignora).
    stdio ? undefined : bridgeTokens.get(account.id),
  );
}

async function tauriInvoke(
  cmd: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }> {
  if (!isTauriRuntime()) return { ok: false, error: "Tauri indisponível (browser)" };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke(cmd, args);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function hubControl(
  action: "start" | "stop",
  id: string,
  opts: { dir?: string; extensionId?: string; port?: number; sessionDir?: string } = {},
): Promise<boolean> {
  try {
    const url = new URL(`${BRIDGE_HUB_CONTROL}/${action}`);
    url.searchParams.set("id", id);
    if (opts.dir) url.searchParams.set("dir", opts.dir);
    if (opts.extensionId) url.searchParams.set("extensionId", opts.extensionId);
    if (opts.port) url.searchParams.set("port", String(opts.port));
    if (opts.sessionDir) url.searchParams.set("sessionDir", opts.sessionDir);
    const res = await fetch(url, { method: "POST" });
    return res.ok;
  } catch {
    return false; // hub desligado: quem decide é o /health a seguir
  }
}

async function ensureBridgeRunning(
  ext: InstalledExtension,
  account: Account,
): Promise<{ ok: boolean; error?: string }> {
  const id = account.id;
  // M3b: bridge remota corre no endpoint do utilizador (PC/VPS/LAN) — nunca
  // arrancar processo local nem pedir ao hub para arrancar a nossa cópia.
  if (effectiveRemote(account)) return { ok: true };
  const dir = ext.manifest.localBridgeDir;
  const sessionDir = accountSessionDir(id);
  if (isTauriRuntime()) {
    const started = await tauriInvoke("start_bridge", {
      id,
      dir: dir ?? null,
      stdio: useStdioTransport(ext, account),
      sessionDir,
    });
    if (started.ok) return { ok: true };
    // Sem bridge local declarada, arrancar falha — mas pode haver uma bridge
    // externa a responder no endpoint; quem decide é o /health.
    return dir ? { ok: false, error: started.error } : { ok: true };
  }
  if (dir) {
    let port: number | undefined;
    try {
      const parsed = new URL(account.endpoint);
      if (parsed.port) port = Number(parsed.port);
    } catch {
      /* endpoint inválido: hub usa a porta por omissão do manifesto */
    }
    await hubControl("start", id, { dir, extensionId: ext.manifest.id, port, sessionDir });
  }
  return { ok: true };
}

async function bridgeLogTail(id: string): Promise<string> {
  if (!isTauriRuntime()) return "";
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const tail = await invoke<string>("bridge_logs", { id });
    return tail.trim();
  } catch {
    return "";
  }
}

function stopBridgeProcess(id: string): Promise<void> {
  return (async () => {
    if (isTauriRuntime()) await tauriInvoke("stop_bridge", { id });
    else await hubControl("stop", id);
  })();
}

function wireSimulator(
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  if (simulatorWired) return;
  simulatorWired = true;
  simulatorAdapter.subscribe((event) => {
    const state = get();
    if (event.type === "message.updated") {
      applyUpdatedMessage(state, set, event.conversationId, event.message);
      applyRealtimeAttachmentCacheEvent(get, set, event.conversationId, {
        type: "message.updated",
        message: event.message,
      });
    } else if (event.type === "message.created") {
      receiveMessage(state, set, event.conversationId, event.message);
      applyRealtimeAttachmentCacheEvent(get, set, event.conversationId, {
        type: "message.created",
        message: event.message,
      });
    } else if (event.type === "message.deleted") {
      applyRealtimeAttachmentCacheEvent(get, set, event.conversationId, {
        type: "message.deleted",
        messageId: event.messageId,
      });
    } else if (event.type === "typing") {
      applyInboundTyping(set, event.conversationId, event.typing, typingActorFromEvent(event));
    }
  });
}

function applyUpdatedMessage(
  state: AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  message: Message,
) {
  if (state.hiddenConversationIds?.includes(conversationId)) return;
  if (isHiddenMessage(state.hiddenMessageIds, conversationId, message.id)) return;
  const clean = stripAttachmentBytes(message);
  const list = state.messages[conversationId] ?? [];
  const previous =
    list.find((m) => m.id === message.id) ??
    (message.clientId ? list.find((m) => m.clientId === message.clientId) : undefined);
  if (!previous) return;
  // Preserva a identidade estável de motion/clientId durante atualizações e
  // os anexos locais (metadados + preview blob:) quando o provider não os
  // devolve completos (ver preserveLocalMessageFields/carryAttachmentMetadata).
  const preserved = preserveLocalMessageFields(clean, previous);
  const attachments = clean.attachments?.length
    ? preserved.attachments
    : previous.attachments;
  const merged: Message = {
    ...preserved,
    id: clean.id || previous.id,
    clientId: previous.clientId ?? clean.clientId,
    ...(attachments !== undefined ? { attachments } : {}),
  };
  // Recibo de leitura recebido do provider: o destinatário leu a mensagem.
  const conv = state.conversations.find((c) => c.id === conversationId);
  const becameRead = merged.status === "read" && previous.status !== "read";
  if (becameRead) {
    merged.readAt = Date.now();
    // Numa DM o leitor é o destinatário (título da conversa). Num grupo só a
    // bridge sabe quem leu (`readBy` do evento); sem isso não se inventa
    // ninguém — o UI mostra apenas checks de enviado/entregue.
    if (conv?.kind !== "group") merged.readBy = [conv?.title ?? merged.authorName];
  }
  const key = messageMotionKey(previous);
  const next = list.map((m) => (m === previous ? merged : m));
  const wasDeleted = Boolean(previous.deleted || previous.text === "[mensagem apagada]");
  const isDeleted = Boolean(merged.deleted || merged.text === "[mensagem apagada]");
  const becameDeleted = isDeleted && !wasDeleted;
  const restored = wasDeleted && !isDeleted;
  const statusChanged = previous.status !== merged.status;
  let live: Partial<Pick<AppState, "liveEvents" | "liveSeq">> = {};
  if (restored) {
    live = markLive(state, conversationId, key, "restore");
  } else if (becameDeleted) {
    live = markLive(state, conversationId, key, "remote-delete");
  } else if (statusChanged) {
    live = markLive(
      state,
      conversationId,
      key,
      merged.status === "failed" ? "send-failed" : "receipt",
      { status: merged.status },
    );
  }
  const preview = isDeleted
    ? previewFromMessages(next, state.hiddenMessageIds?.[conversationId], conv)
    : undefined;
  let pinnedMessageIds: Record<string, string[]> | undefined = state.pinnedMessageIds;
  if (previous.id !== merged.id) {
    pinnedMessageIds = renamePinnedMessageId(
      pinnedMessageIds,
      conversationId,
      previous.id,
      merged.id,
    );
  }
  if (isDeleted) {
    pinnedMessageIds = withoutPinnedMessageId(pinnedMessageIds, conversationId, merged.id);
  }
  set({
    ...live,
    messages: {
      ...state.messages,
      [conversationId]: next,
    },
    ...(pinnedMessageIds !== state.pinnedMessageIds
      ? { pinnedMessageIds: pinnedMessageIds ?? {} }
      : {}),
    ...(preview !== undefined
      ? {
          conversations: state.conversations.map((c) =>
            c.id === conversationId ? { ...c, lastPreview: preview } : c,
          ),
        }
      : {}),
  });
}

/** Evento `message.deleted` (Bridge v1.2): a mensagem fica como tombstone
 *  local (`deleted`) em vez de desaparecer — mesma semântica de um delete
 *  feito noutro cliente. O X na pill chama deleteMessage (remoção local). */
function applyDeletedMessage(
  state: AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  messageId: string,
) {
  if (state.hiddenConversationIds?.includes(conversationId)) return;
  if (isHiddenMessage(state.hiddenMessageIds, conversationId, messageId)) return;
  const list = state.messages[conversationId] ?? [];
  const previous = list.find((m) => m.id === messageId);
  if (!previous) return;
  if (previous.deleted || previous.text === "[mensagem apagada]") return;
  const next = list.map((m) => (m.id === messageId ? { ...m, deleted: true } : m));
  set({
    ...markLive(state, conversationId, messageMotionKey(previous), "remote-delete"),
    messages: { ...state.messages, [conversationId]: next },
    pinnedMessageIds: withoutPinnedMessageId(state.pinnedMessageIds, conversationId, messageId) ?? {},
    conversations: state.conversations.map((c) => {
      if (c.id !== conversationId) return c;
      const preview = previewFromMessages(next, state.hiddenMessageIds?.[conversationId], c);
      // Sem mensagem visível na janela carregada mas com histórico mais antigo
      // por carregar: não apagar o preview anterior da conversa.
      const keepPrevious =
        (preview === undefined || preview === "") &&
        Boolean(state.historyByConversation?.[conversationId]?.hasMore);
      return { ...c, lastPreview: keepPrevious ? c.lastPreview : (preview ?? "") };
    }),
  });
}

function receiveMessage(
  state: AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  message: Message,
  options?: { suppressNotification?: boolean; titleHint?: string; previewHint?: string },
) {
  if (state.hiddenConversationIds?.includes(conversationId)) return;
  if (isHiddenMessage(state.hiddenMessageIds, conversationId, message.id)) return;
  message = stripAttachmentBytes(message);
  // Conversa ainda não carregada (lazy load): a mensagem não cria entrada em
  // `messages` — atualiza só preview/não-lidas/leitura e aguarda o load.
  const loaded = Object.prototype.hasOwnProperty.call(state.messages, conversationId);
  const list = loaded ? (state.messages[conversationId] ?? []) : [];
  if (loaded && list.some((m) => m.id === message.id)) return;
  // Mensagem nova numa conversa arquivada localmente: desarquiva de imediato
  // (remove o override) para não a deixar num "buraco negro" na vista Archive.
  // Se a conversa pertence a uma pessoa toda arquivada, desarquiva a pessoa
  // inteira — a mensagem nova em QUALQUER conversa ligada devolve o grupo ao Inbox.
  const autoUnarchiveIds = autoUnarchiveIdsOnNewMessage(
    state.people ?? [],
    conversationId,
    state.conversationArchiveOverrides,
  );
  const autoUnarchive = autoUnarchiveIds.length > 0;
  let conversationArchiveOverrides: Record<string, boolean> | undefined;
  if (autoUnarchive) {
    const next = { ...(state.conversationArchiveOverrides ?? {}) };
    for (const id of autoUnarchiveIds) delete next[id];
    conversationArchiveOverrides = next;
  }
  const isActive = state.selectedId === conversationId;
  // Aberta mas minimizada/sem foco não foi vista: não fica lida já — conta
  // como não-lida (e notifica; ver notifications.ts). Ao recuperar o foco,
  // o sync da conversa selecionada volta a marcá-la como lida.
  const seen = isActive && isWindowFocused();
  const alreadyRead = isIncomingVisible(message) && isAlreadyReadLocally(state, conversationId, message);
  // Conversa aberta e à vista ao chegar: fica lida já (regista o id para o próximo
  // sync não a ressuscitar como não-lida).
  const markRead = isIncomingVisible(message) && seen && !alreadyRead;
  const registerReadId =
    (markRead || alreadyRead) && !(state.readMessageIds?.[conversationId]?.includes(message.id) ?? false);
  const nextReadCutoffs = markRead
    ? bumpReadCutoff(state.readCutoffs, conversationId, message.ts ?? 0)
    : state.readCutoffs;
  const conv = state.conversations.find((c) => c.id === conversationId);
  const burst = nextReceiveBurst(conversationId);
  const sentAt = messageTimestamp(message);
  // Watermark persistido (CONTRACT §2.1): reemissão com ts <= watermark nunca
  // renotifica, mesmo passados os 10s da guarda de arranque e noutra sessão
  // (o dedupe em memória de notifications.ts continua como primeira camada).
  // O watermark avança quando a notificação é emitida por este caminho ou
  // quando a mensagem fica lida localmente (vista agora / já lida).
  const suppressedByWatermark =
    isIncomingVisible(message) &&
    isNotificationSuppressedByWatermark(state.lastNotifiedTs, conversationId, sentAt);
  const willNotify =
    isIncomingVisible(message) &&
    !alreadyRead &&
    !suppressedByWatermark &&
    !options?.suppressNotification;
  const nextLastNotifiedTs =
    isIncomingVisible(message) && (markRead || alreadyRead || willNotify)
      ? bumpLastNotifiedTs(state.lastNotifiedTs, conversationId, sentAt ?? 0)
      : state.lastNotifiedTs;
  const storedMessage: Message = {
    ...message,
    ...(sentAt !== undefined ? { sentAt } : {}),
    ...(markRead || alreadyRead
      ? {
          readAt: markRead ? Date.now() : (state.readCutoffs?.[conversationId] ?? Date.now()),
          readBy: [localReaderKey(conv)],
        }
      : {}),
  };
  let messagesPatch:
    | (Pick<AppState, "messages" | "historyByConversation"> &
        Partial<Pick<AppState, "attachmentsByConversation" | "attachmentsPageByConversation">>)
    | undefined;
  if (loaded) {
    const withMessage = { ...state.messages, [conversationId]: [...list, storedMessage] };
    const evicted = evictionPatch(
      {
        messages: withMessage,
        historyByConversation: state.historyByConversation ?? {},
        selectedId: state.selectedId,
        attachmentsByConversation: state.attachmentsByConversation ?? {},
        attachmentsPageByConversation: state.attachmentsPageByConversation ?? {},
      },
      conversationId,
    );
    messagesPatch = evicted ?? { messages: withMessage, historyByConversation: state.historyByConversation };
  }
  set({
    ...markLive(state, conversationId, messageMotionKey(message), "receive", { burst }),
    ...(messagesPatch ? { messages: messagesPatch.messages } : {}),
    ...(loaded && messagesPatch && messagesPatch.historyByConversation !== state.historyByConversation
      ? { historyByConversation: messagesPatch.historyByConversation }
      : {}),
    ...(messagesPatch?.attachmentsByConversation
      ? { attachmentsByConversation: messagesPatch.attachmentsByConversation }
      : {}),
    ...(messagesPatch?.attachmentsPageByConversation
      ? { attachmentsPageByConversation: messagesPatch.attachmentsPageByConversation }
      : {}),
    ...(conversationArchiveOverrides ? { conversationArchiveOverrides } : {}),
    ...(registerReadId
      ? {
          readMessageIds: {
            ...state.readMessageIds,
            [conversationId]: capIdList(
              [...(state.readMessageIds?.[conversationId] ?? []), message.id],
              MAX_READ_MESSAGE_IDS_PER_CONVERSATION,
            ),
          },
        }
      : {}),
    ...(nextReadCutoffs !== state.readCutoffs ? { readCutoffs: nextReadCutoffs } : {}),
    ...(nextLastNotifiedTs !== state.lastNotifiedTs
      ? { lastNotifiedTs: nextLastNotifiedTs }
      : {}),
    conversations: state.conversations.map((c) => {
      if (c.id !== conversationId) {
        // Irmãs da mesma pessoa (incluindo noutra conta): também saem do Arquivo.
        return autoUnarchive && c.archived && autoUnarchiveIds.includes(c.id)
          ? { ...c, archived: false }
          : c;
      }
      // Em grupos o preview leva o primeiro nome do autor (`Sofia: …`).
      const preview = conversationPreview([message], c);
      return {
        ...c,
        ...(autoUnarchive ? { archived: false } : {}),
        lastPreview:
          message.deleted || message.text === "[mensagem apagada]"
            ? c.lastPreview
            : (preview ?? ""),
        lastAtLabel: message.atLabel.split("·").pop()?.trim() ?? "now",
        sortKey: Date.now(),
        unread: message.deleted ? c.unread : seen ? 0 : alreadyRead ? c.unread : c.unread + 1,
      };
    }),
  });
  // Defesa SIGNAL1 (lado app): mensagem real encerra o typing do autor —
  // um STOP perdido não deixa "a escrever…" pendurado até à expiração (15s).
  // Com atores associados limpa só quem casa com o autor da mensagem
  // (participante construído tal como no evento typing: authorId preferencial,
  // nome como fallback em typingActorKey, mais nome quando o ator guardado
  // só traz nome); sem atores conhecidos, booleano legado da conversa.
  // Mensagens próprias (outro dispositivo) nunca apagam typing alheio.
  if (message.side !== "out") {
    const typingActors = state.typingActorsByConversation[conversationId] ?? [];
    const messageActor = typingActorFromEvent(message);
    const messageName = message.authorName?.trim() ?? "";
    const actorMatches =
      messageActor !== null &&
      typingActors.some(
        (a) =>
          typingActorKey(a) === typingActorKey(messageActor) ||
          (a.name !== undefined && messageName !== "" && a.name === messageName),
      );
    if (actorMatches && messageActor) {
      applyInboundTyping(set, conversationId, false, messageActor);
    } else if (!typingActors.length && state.typingByConversation[conversationId]) {
      applyInboundTyping(set, conversationId, false, null);
    }
  }
  // Conversa aberta e à vista ao chegar: a leitura local já ficou registada
  // acima — avisar o provider (v1.4) nunca a condiciona; em falha o id fica
  // na fila persistida para o flush do fim do sync/abertura.
  if (markRead) void sendReadReceipt(() => state, set, conversationId, [message.id]);
  // Notificação de mensagem nova (toast/sonner + som ou aviso do SO); as
  // regras de foco/conversa ativa/silêncio vivem em notifications.ts. O
  // watermark acima já avançou para este ts quando emitimos por aqui.
  if (willNotify) {
    notifyNewMessage({
      conversationId,
      messageId: message.id,
      messageTs: sentAt,
      title: conv?.space && conv?.title
        ? `${conv.space.title} · ${conv.title}`
        : (conv?.title ?? options?.titleHint ?? conversationId),
      preview: conv ? (conversationPreview([message], conv) ?? "") : (options?.previewHint ?? ""),
      muted: state.mutedConversationIds?.includes(conversationId) ?? false,
      isActive,
      onOpen: () => useAppStore.getState().selectConversation(conversationId),
    });
  }
}

function wireBridge(
  ext: InstalledExtension,
  account: Account,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  const accountId = account.id;
  unwireBridge(accountId); // reconexão não duplica subscrições SSE
  markInitialSyncPending(accountId);
  const adapter = adapterFor(ext, account);
  bridgeAdapters.set(accountId, adapter);
  const unsub = adapter.subscribe((event) => {
    const state = get();
    // Ids externos podem conter ':' (ex.: ids compostos de algumas bridges),
    // por isso só tratamos como completo se já tiver o prefixo da conta.
    const raw = event.type === "login.updated" ? "" : event.conversationId;
    const cid =
      event.type === "login.updated"
        ? ""
        : raw.startsWith(`${accountId}:`)
          ? raw
          : raw.startsWith(`${ext.manifest.id}:`)
            ? `${accountId}:${raw.slice(ext.manifest.id.length + 1)}`
            : `${accountId}:${raw}`;
    // Conversas removidas localmente não reentram pelo SSE (nem por
    // `conversation.created`/`conversation.updated`, nem por mensagens órfãs).
    if (event.type !== "login.updated" && (state.hiddenConversationIds ?? []).includes(cid)) return;
    if (event.type === "message.created") {
      receiveMessage(
        state,
        set,
        cid,
        { ...event.message, conversationId: cid },
        {
          suppressNotification: initialSyncPending.has(accountId),
          titleHint: event.conversationTitle,
          previewHint: visibleMessageText(event.message) ?? "",
        },
      );
      applyRealtimeAttachmentCacheEvent(get, set, cid, {
        type: "message.created",
        message: { ...event.message, conversationId: cid },
      });
      // Conversa desconhecida (primeira mensagem de um DM/grupo novo, ou
      // evento chegado antes do sync inicial): sem sync, a mensagem ficava
      // órfã — guardada mas invisível na sidebar até desligar/ligar.
      if (!state.conversations.some((c) => c.id === cid)) {
        scheduleAccountSync(accountId, get, set);
      }
    }
    if (event.type === "conversation.updated" || (event.type as string) === "conversation.created") {
      scheduleAccountSync(accountId, get, set);
    }
    if (event.type === "message.updated") {
      applyUpdatedMessage(state, set, cid, { ...event.message, conversationId: cid });
      applyRealtimeAttachmentCacheEvent(get, set, cid, {
        type: "message.updated",
        message: { ...event.message, conversationId: cid },
      });
    }
    if (event.type === "message.deleted") {
      applyDeletedMessage(state, set, cid, event.messageId);
      applyRealtimeAttachmentCacheEvent(get, set, cid, {
        type: "message.deleted",
        messageId: event.messageId,
      });
    }
    if (event.type === "typing") applyInboundTyping(set, cid, event.typing, typingActorFromEvent(event));
    if (event.type === "login.updated") {
      set({
        authByAccount: {
          ...state.authByAccount,
          [accountId]: {
            state: event.state,
            detail: event.detail,
            ...(event.challenge ? { challenge: event.challenge } : {}),
          },
        },
      });
      // Sem desafio no evento, busca o /auth/status completo (setup,
      // challenge, accountLabel) em vez de esperar pelo polling da UI.
      if (event.state === "logged_in" || event.state === "waiting_step") {
        void get().refreshAccountAuth(accountId);
      }
    }
  }, {
    // Ligação de eventos recuperada (SSE) ou estabelecida (stdio): os
    // eventos do intervalo perderam-se — ressincronizar se já estava ligada.
    onReconnect: () => {
      markInitialSyncPending(accountId);
      if (canAutoSync(get(), accountId)) scheduleAccountSync(accountId, get, set);
    },
  });
  bridgeUnsubs.set(accountId, unsub);
  // Rede de segurança periódica: mesmo que um evento se perca ou a bridge
  // tenha estado morta, o estado converge sozinho no próximo intervalo.
  const syncTimer = setInterval(() => {
    if (canAutoSync(get(), accountId)) void syncAccountConversations(accountId, get, set);
  }, BRIDGE_SYNC_INTERVAL_MS);
  bridgeSyncTimers.set(accountId, syncTimer);
  return adapter;
}

async function runSyncAccountConversations(
  accountId: string,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  const adapter = bridgeAdapters.get(accountId);
  if (!adapter) return;
  try {
    const account = get().accounts.find((a) => a.id === accountId);
    const ext = account
      ? get().extensions.find((e) => e.manifest.id === account.extensionId)
      : undefined;
    const providerId = ext?.manifest.id ?? account?.extensionId;
    const rawConversations = await adapter.listConversations();
    // Remoções locais têm precedência absoluta: a bridge não pode ressuscitar
    // uma conversa dispensada pelo utilizador (nem por sync nem por SSE).
    const hiddenConversations = get().hiddenConversationIds ?? [];
    const conversations = rawConversations
      .map((c) => ({
        ...c,
        id: c.id.startsWith(`${accountId}:`) ? c.id : `${accountId}:${c.id.includes(":") ? c.id.slice(c.id.indexOf(":") + 1) : c.id}`,
        accountId,
        ...(providerId ? { providerId } : {}),
      }))
      .filter((c) => !hiddenConversations.includes(c.id));
    const hidden = get().hiddenMessageIds ?? {};
    // Lazy load: só se atualizam mensagens de conversas que já têm entrada em
    // `messages` (carregadas ao abrir). As restantes usam os metadados da bridge.
    type PageUpdate = { list: Message[]; history: ConversationHistory; baseline: Message[] };
    const pageUpdates = new Map<string, PageUpdate>();
    for (const c of conversations) {
      const fetched = get();
      if (!Object.prototype.hasOwnProperty.call(fetched.messages, c.id)) continue;
      try {
        // Removidas localmente pelo utilizador ficam escondidas para sempre:
        // o sync não pode ressuscitar mensagens já dispensadas. Mantém também
        // o clientId de motion das mensagens já conhecidas (identidade estável
        // entre syncs, sem remount/entrance) e preserva bolhas locais ainda
        // em envio/falhadas, que a bridge ainda não conhece.
        const current = fetched.messages[c.id] ?? [];
        const knownMedia = knownMediaFromMessages(current);
        const page: MessagePage = adapter.listMessagesPage
          ? await adapter.listMessagesPage(c.id, { limit: MESSAGE_PAGE_SIZE }, knownMedia)
          : { messages: await adapter.listMessages(c.id, knownMedia), hasMore: false };
        const latestCurrent = get().messages[c.id] ?? [];
        const previousById = new Map(latestCurrent.map((m) => [m.id, m] as const));
        const remote = sanitizeRemoteMessages(page.messages, c.id, hidden, previousById);
        const remoteIds = new Set(remote.map((m) => m.id));
        // Mantém mensagens já carregadas que ficaram ANTES da janela remota
        // (ex.: páginas antigas carregadas e a página mais recente avançou);
        // o resto da janela é substituído pelo que a bridge devolveu.
        let prefix: Message[] = [];
        if (remote.length > 0) {
          const oldestRemoteId = remote[0].id;
          const anchorIndex = latestCurrent.findIndex((m) => m.id === oldestRemoteId);
          if (anchorIndex > 0) {
            prefix = latestCurrent.filter(
              (m, idx) =>
                idx < anchorIndex &&
                !remoteIds.has(m.id) &&
                !isHiddenMessage(hidden, c.id, m.id),
            );
          }
        }
        const candidate =
          remote.length === 0
            ? latestCurrent
            : mergeLocalOptimisticMessages(
                [...prefix, ...remote],
                latestCurrent,
                hidden[c.id],
              );
        const list = reconcileMessages(latestCurrent, candidate);
        const history: ConversationHistory = {
          hasMore: page.hasMore === true,
          ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
        };
        pageUpdates.set(c.id, { list, history, baseline: latestCurrent });
      } catch {
        // Falha ao carregar mensagens: mantém lista/histórico existentes.
      }
    }
    // Leituras: a app é a autoridade para o badge — reconstrói-se o contador
    // a partir dos ids já lidos, para o `unread` que a bridge devolve não
    // ressuscitar badges já limpos a cada reconnect/login.updated. (v1.4:
    // os ids recém-lidos na conversa selecionada são avisados à bridge via
    // markConversationRead — dispatch depois do set, diff contra os
    // readMessageIds anteriores a este sync; a semente de primeira-vista
    // fica excluída, não é o utilizador a ler.)
    const before = get();
    const isLoadedConversation = (cid: string) =>
      Object.prototype.hasOwnProperty.call(before.messages, cid);
    const listForConversation = (cid: string): Message[] =>
      pageUpdates.get(cid)?.list ?? before.messages[cid] ?? [];
    const syncedIds = new Set(conversations.map((c) => c.id));
    const nextReadMessageIds: Record<string, string[]> = { ...(before.readMessageIds ?? {}) };
    let nextReadCutoffs: Record<string, number> = { ...(before.readCutoffs ?? {}) };
    let nextLastNotifiedTs: Record<string, number> = { ...(before.lastNotifiedTs ?? {}) };
    const nextPendingReadReceipts: Record<string, string[]> = {
      ...(before.pendingReadReceipts ?? {}),
    };
    const nextPinnedMessageIds: Record<string, string[]> = { ...(before.pinnedMessageIds ?? {}) };
    // Overrides locais de arquivo (precedência sobre `c.archived` da bridge);
    // mensagem nova numa conversa arquivada remove o override automaticamente.
    const overrides = before.conversationArchiveOverrides ?? {};
    const nextOverrides = { ...overrides };
    const people = before.people ?? [];
    // Override de arquivo + mensagem nova: desarquiva já (a pessoa inteira se
    // estava toda arquivada; ver autoUnarchiveIdsOnNewMessage). Calculado antes
    // do mapa para as irmãs da mesma pessoa saírem do Arquivo no mesmo sync.
    // Só se aplica a conversas carregadas (é da lista carregada que vem a
    // mensagem nova; conversas não carregadas não têm diff de ids).
    const autoUnarchivedIds = new Set<string>();
    for (const c of conversations) {
      if (overrides[c.id] !== true) continue;
      if (!isLoadedConversation(c.id)) continue;
      const previousIds = new Set((before.messages[c.id] ?? []).map((m) => m.id));
      const gotNewMessage = listForConversation(c.id).some((m) => !previousIds.has(m.id));
      if (!gotNewMessage) continue;
      for (const id of autoUnarchiveIdsOnNewMessage(people, c.id, overrides)) {
        autoUnarchivedIds.add(id);
      }
    }
    for (const id of autoUnarchivedIds) delete nextOverrides[id];
    const unreadIds = before.unreadConversationIds ?? [];
    // Conversas desta conta que já não vêm no sync: descarta o registo.
    for (const old of before.conversations) {
      if ((old.accountId ?? old.providerId) === accountId && !syncedIds.has(old.id)) {
        delete nextReadMessageIds[old.id];
        delete nextReadCutoffs[old.id];
        delete nextLastNotifiedTs[old.id];
        delete nextPendingReadReceipts[old.id];
        delete nextPinnedMessageIds[old.id];
      }
    }
    // CONTRACT §1: a nossa saída mais recente conhecida pela bridge semeia o
    // cutoff local (monotónico) — vale para carregadas (suplemento ao
    // replyCutoff da janela) e não carregadas (regra do unread abaixo).
    for (const c of conversations) {
      nextReadCutoffs = seedReadCutoffFromLastOutboundTs(
        nextReadCutoffs,
        c.id,
        c.lastOutboundTs,
      );
    }
    // Pins só são removidos quando a mensagem está conhecidamente apagada na
    // janela carregada. Pins de mensagens fora da janela (histórico antigo)
    // mantêm-se; conversas não carregadas ficam intactas.
    for (const c of conversations) {
      const ids = nextPinnedMessageIds[c.id];
      if (!ids) continue;
      if (!isLoadedConversation(c.id)) continue;
      const byId = new Map(listForConversation(c.id).map((m) => [m.id, m] as const));
      const kept = Array.from(new Set(ids)).filter((mid) => {
        const message = byId.get(mid);
        return !message || !isPinnedMessageDeleted(message);
      });
      if (sameStringArray(ids, kept)) continue;
      if (kept.length === 0) delete nextPinnedMessageIds[c.id];
      else nextPinnedMessageIds[c.id] = kept;
    }
    // O preview vem da última mensagem VÍVEL da bridge — o preview que a
    // bridge declara pode referir uma mensagem apagada/escondida depois.
    const readReceiptDispatches: Array<[string, string[]]> = [];
    const syncedConversations = conversations.map((c) => {
      const archived = autoUnarchivedIds.has(c.id) ? false : (overrides[c.id] ?? c.archived);
      if (!isLoadedConversation(c.id)) {
        // Conversa não carregada: mantém preview/sortKey/atividade da bridge
        // e aplica a marcação manual de não-lida e o override de arquivo.
        // CONTRACT §1: última atividade nossa (lastOutboundTs >= sortKey > 0)
        // ⇒ unread automático 0, com precedência do override manual (helper).
        const seenSelected = c.id === before.selectedId && isWindowFocused();
        const unread = computeUnloadedConversationUnread({
          remoteUnread: c.unread ?? 0,
          sortKey: c.sortKey,
          lastOutboundTs: c.lastOutboundTs,
          manuallyUnread: unreadIds.includes(c.id),
          seenSelected,
        });
        return unread === c.unread && archived === c.archived
          ? c
          : { ...c, unread, archived };
      }
      const list = listForConversation(c.id);
      const derived = previewFromMessages(list, hidden[c.id], c);
      // A ordenação/janela do Inbox usa a atividade real das mensagens
      // visíveis; o `sortKey` da bridge só é fallback quando não há nenhuma.
      const activity = activityTsFromMessages(list, hidden[c.id]);
      const incoming = incomingVisibleIds(list, hidden[c.id]);
      const byId = new Map(list.map((m) => [m.id, m] as const));
      // Resposta nossa (aqui ou noutro cliente) = prova local de leitura das
      // mensagens anteriores; nunca é enviada ao servidor como recibo.
      const replyCutoff = maxMessageTs(list, (m) => m.side === "out");
      // Selecionada mas minimizada/sem foco não foi vista: o sync não a pode
      // dar como lida (fica não-lida e notificada); volta a sê-lo no próximo
      // sync depois de recuperar o foco (DesktopApp ressincroniza ao focar).
      const seenSelected = c.id === before.selectedId && isWindowFocused();
      const activeCutoff = seenSelected ? Math.max(Date.now(), maxMessageTs(list)) : 0;
      const prevCutoff = nextReadCutoffs[c.id] ?? 0;
      const cutoff = Math.max(prevCutoff, replyCutoff, activeCutoff);
      if (cutoff !== prevCutoff) nextReadCutoffs[c.id] = cutoff;
      // Watermark (CONTRACT §2.1): conversa carregada sem watermark é
      // semeada com o maior ts incoming do snapshot (reemissões dessas
      // mensagens nunca renotificam, mesmo passados os 10s da guarda extra
      // de arranque). Depois, avança monotonicamente até ao maior incoming
      // já lido localmente neste sync: tudo se selecionada+focada, ou o que
      // o cutoff (resposta nossa/semente lastOutboundTs) já prova lido.
      const isIncomingInSnapshot = (m: Message) =>
        isIncomingVisible(m) && !(hidden[c.id]?.includes(m.id) ?? false);
      nextLastNotifiedTs = seedLastNotifiedTsFromSnapshot(
        nextLastNotifiedTs,
        c.id,
        list,
        isIncomingInSnapshot,
      );
      const locallyReadIncomingTs = seenSelected
        ? maxMessageTs(list, isIncomingInSnapshot)
        : maxMessageTs(
            list,
            (m) =>
              isIncomingInSnapshot(m) &&
              typeof m.ts === "number" &&
              Number.isFinite(m.ts) &&
              m.ts <= cutoff,
          );
      nextLastNotifiedTs = bumpLastNotifiedTs(
        nextLastNotifiedTs,
        c.id,
        locallyReadIncomingTs,
      );
      let readIds = nextReadMessageIds[c.id];
      const seeded = readIds === undefined;
      if (seeded) {
        // Primeira vez que vemos esta conversa (ou estado anterior a esta
        // correção): sementeiam-se como lidas todas exceto as últimas N,
        // com N = não-lidas atuais (locais, ou as da bridge se for nova).
        const prevUnread = before.conversations.find((p) => p.id === c.id)?.unread ?? c.unread ?? 0;
        const tail = Math.min(Math.max(prevUnread, 0), incoming.length);
        readIds = incoming.filter(
          (mid, idx) => idx < incoming.length - tail || isCoveredByReadCutoff(cutoff, byId.get(mid)),
        );
      }
      if (seenSelected) {
        // v1.4: só o diff contra os lidos ANTES deste sync e não cobertos pelo
        // cutoff local (nunca a semente de primeira-vista nem leituras antigas)
        // vai como confirmação ao servidor.
        if (!seeded) {
          const prevRead = new Set(before.readMessageIds?.[c.id] ?? []);
          const fresh = incoming.filter(
            (mid) => !prevRead.has(mid) && !isCoveredByReadCutoff(cutoff, byId.get(mid)),
          );
          if (fresh.length) readReceiptDispatches.push([c.id, fresh]);
        }
        readIds = unionIds(readIds, incoming);
      }
      const previousReadIds = nextReadMessageIds[c.id];
      // Os ids lidos não são podados aos presentes na janela: mensagens fora
      // da página continuam lidas quando voltarem a ser carregadas.
      readIds = capIdList(readIds, MAX_READ_MESSAGE_IDS_PER_CONVERSATION);
      nextReadMessageIds[c.id] =
        previousReadIds !== undefined && sameStringArray(previousReadIds, readIds)
          ? previousReadIds
          : readIds;
      const readSet = new Set(readIds);
      const computedUnread = seenSelected
        ? 0
        : incoming.filter((mid) => !readSet.has(mid) && !isCoveredByReadCutoff(cutoff, byId.get(mid)))
            .length;
      // Marcação explícita de não-lida sobrevive a syncs em que o diff de ids
      // lidos dá 0 (ex.: conversa sem mensagens carregadas ou já lidas).
      const unread = computedUnread === 0 && unreadIds.includes(c.id) ? 1 : computedUnread;
      const withPreview = derived !== undefined ? { ...c, lastPreview: derived } : c;
      return {
        ...withPreview,
        ...(activity > 0 ? { sortKey: activity } : {}),
        unread,
        archived,
      };
    });
    const overridesChanged = Object.keys(nextOverrides).length !== Object.keys(overrides).length;
    // Set funcional que devolve o próprio estado quando nada mudou: um poll
    // de 60s sem novidades não cria arrays/objetos novos nem notifica a UI.
    set((s) => {
      const existingById = new Map(s.conversations.map((c) => [c.id, c] as const));
      const reusedSynced = syncedConversations.map((c) => {
        const existing = existingById.get(c.id);
        return existing && deepEqual(existing, c) ? existing : c;
      });
      const nextConversations = [
        ...s.conversations.filter((c) => (c.accountId ?? c.providerId) !== accountId),
        ...reusedSynced,
      ]
        // Irmãs de pessoa noutra conta que não passaram por este sync também
        // saem do Arquivo quando a pessoa toda foi desarquivada.
        .map((c) =>
          autoUnarchivedIds.has(c.id) && c.archived ? { ...c, archived: false } : c,
        )
        .sort((a, b) => b.sortKey - a.sortKey);
      const conversationsSame =
        nextConversations.length === s.conversations.length &&
        nextConversations.every((c, i) => c === s.conversations[i]);

      let nextMessages = s.messages;
      const currentHistory = s.historyByConversation ?? {};
      let nextHistoryByConversation = currentHistory;
      for (const [cid, update] of pageUpdates) {
        // Só atualiza conversas que continuam carregadas (não recria uma
        // conversa que tenha sido descarregada/removida durante o await).
        if (!Object.prototype.hasOwnProperty.call(s.messages, cid)) continue;
        const currentList = s.messages[cid];
        let list = update.list;
        if (currentList !== update.baseline) {
          // Chegaram mensagens novas enquanto o sync decorria: não as perder.
          const baselineIds = new Set(update.baseline.map((m) => m.id));
          const updateIds = new Set(update.list.map((m) => m.id));
          const concurrent = currentList.filter(
            (m) => !baselineIds.has(m.id) && !updateIds.has(m.id),
          );
          list = reconcileMessages(
            currentList,
            concurrent.length ? mergeMessagesInOrder(update.list, concurrent) : update.list,
          );
        }
        if (list !== currentList) {
          if (nextMessages === s.messages) nextMessages = { ...s.messages };
          nextMessages[cid] = list;
        }
        if (!sameConversationHistory(currentHistory[cid], update.history)) {
          if (nextHistoryByConversation === currentHistory) {
            nextHistoryByConversation = { ...currentHistory };
          }
          nextHistoryByConversation[cid] = update.history;
        }
      }
      // Ids recém-lidos na conversa aberta: carimba a leitura local observada.
      if (readReceiptDispatches.length) {
        const at = Date.now();
        for (const [cid, ids] of readReceiptDispatches) {
          const readerKey = localReaderKey(
            nextConversations.find((c) => c.id === cid) ?? s.conversations.find((c) => c.id === cid),
          );
          const stamped = stampLocalRead(nextMessages, cid, ids, readerKey, at);
          if (stamped) nextMessages = stamped;
        }
      }

      const nextRead = sameRecordOfArrays(s.readMessageIds, nextReadMessageIds)
        ? s.readMessageIds
        : nextReadMessageIds;
      const nextCutoffs = sameNumberRecord(s.readCutoffs, nextReadCutoffs)
        ? s.readCutoffs
        : nextReadCutoffs;
      const nextWatermark = sameNumberRecord(s.lastNotifiedTs, nextLastNotifiedTs)
        ? s.lastNotifiedTs
        : nextLastNotifiedTs;
      const nextPending = sameRecordOfArrays(s.pendingReadReceipts, nextPendingReadReceipts)
        ? s.pendingReadReceipts
        : nextPendingReadReceipts;
      const nextPins = sameRecordOfArrays(s.pinnedMessageIds, nextPinnedMessageIds)
        ? s.pinnedMessageIds
        : nextPinnedMessageIds;

      let nextAccounts = s.accounts;
      for (let i = 0; i < s.accounts.length; i++) {
        const account = s.accounts[i];
        if (account.id !== accountId) continue;
        if (account.enabled === true && account.connected === true) break;
        const accountsCopy = s.accounts.slice();
        accountsCopy[i] = { ...account, enabled: true, connected: true };
        nextAccounts = accountsCopy;
        break;
      }

      const cappedHidden = capHiddenMessageIdRecord(s.hiddenMessageIds);
      const partial: Partial<AppState> = {};
      if (!conversationsSame) partial.conversations = nextConversations;
      if (nextMessages !== s.messages) partial.messages = nextMessages;
      if (nextHistoryByConversation !== currentHistory) {
        partial.historyByConversation = nextHistoryByConversation;
      }
      if (nextRead !== s.readMessageIds) partial.readMessageIds = nextRead;
      if (nextCutoffs !== s.readCutoffs) partial.readCutoffs = nextCutoffs;
      if (nextWatermark !== s.lastNotifiedTs) partial.lastNotifiedTs = nextWatermark;
      if (nextPending !== s.pendingReadReceipts) partial.pendingReadReceipts = nextPending;
      if (nextPins !== s.pinnedMessageIds) partial.pinnedMessageIds = nextPins;
      if (cappedHidden) partial.hiddenMessageIds = cappedHidden;
      if (
        overridesChanged &&
        !sameBooleanRecord(s.conversationArchiveOverrides, nextOverrides)
      ) {
        partial.conversationArchiveOverrides = nextOverrides;
      }
      if (nextAccounts !== s.accounts) partial.accounts = nextAccounts;
      // Sync com sucesso: o erro anterior desta conta deixa de existir
      // (mesmo quando a lista não mudou — o aviso tem de sair da UI).
      if (s.syncErrorByAccount?.[accountId]) {
        const cleared = clearSyncError(s.syncErrorByAccount, accountId);
        if (cleared !== s.syncErrorByAccount) partial.syncErrorByAccount = cleared;
      }
      return Object.keys(partial).length ? partial : s;
    });
    // Fim de sync (inclui o sync disparado pelo reconnect): reenvia a fila
    // pendente DESTA conta antes dos despachos frescos, para uma falha nova
    // não ser tentada duas vezes no mesmo sync. Com a definição desligada o
    // flush limpa a fila sem enviar; sem capability mantém-na.
    await flushPendingReadReceipts(get, set, { accountId });
    // v1.4: confirmações de leitura dos ids recém-lidos na conversa
    // selecionada (o estado local já ficou aplicado; falha enfileira retry).
    for (const [conversationId, messageIds] of readReceiptDispatches) {
      void sendReadReceipt(get, set, conversationId, messageIds);
    }
    // Sync concluído: o cutoff local já reflete respostas nossas e conversas
    // abertas, pelo que futuros `message.created` podem voltar a notificar.
    clearInitialSyncPending(accountId);
  } catch (error) {
    // Conta desligada/removida durante o await: a purga já tratou do estado
    // e o erro não pode ressuscitá-la.
    if (!bridgeAdapters.has(accountId)) return;
    // Sincronização falhou: mantém conversas/estado anteriores (nada aqui
    // apaga) mas regista o erro por conta — sem isto, um primeiro sync
    // falhado era indistinguível de «conectado, zero conversas». O registo
    // só é limpo por um sync com sucesso (ver o `set` acima).
    set((s) => {
      const syncErrorByAccount = recordSyncError(s.syncErrorByAccount ?? {}, accountId, error);
      // A bridge está viva e ligada (falhou o sync, não a ligação): marca a
      // conta como tal, como no sucesso, para o polling de 60 s e o
      // reconnect SSE (gateados por `canAutoSync`) continuarem a tentar —
      // sem isto, a recuperação automática nunca disparava após um 1.º sync
      // falhado. O aviso de erro continua visível até um sucesso.
      const needsHeal = s.accounts.some(
        (a) => a.id === accountId && !(a.enabled === true && a.connected === true),
      );
      const accounts = needsHeal
        ? s.accounts.map((a) =>
            a.id === accountId ? { ...a, enabled: true, connected: true } : a,
          )
        : s.accounts;
      if (syncErrorByAccount === s.syncErrorByAccount && accounts === s.accounts) return s;
      return { syncErrorByAccount, accounts };
    });
  }
}

/**
 * Sync coalescido: nunca dois syncs em paralelo para a mesma bridge.
 * Um pedido durante um sync em curso fica em fila e corre logo a seguir —
 * é o que torna seguros os disparos automáticos (intervalo, foco,
 * reconexão, eventos de conversa nova) sem duplicar trabalho nem pedidos.
 */
function syncAccountConversations(
  accountId: string,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
): Promise<void> {
  const running = bridgeSyncInFlight.get(accountId);
  if (running) {
    bridgeSyncQueued.add(accountId);
    return running;
  }
  const promise = (async () => {
    try {
      await runSyncAccountConversations(accountId, get, set);
    } finally {
      bridgeSyncInFlight.delete(accountId);
      if (bridgeSyncQueued.delete(accountId)) void syncAccountConversations(accountId, get, set);
    }
  })();
  bridgeSyncInFlight.set(accountId, promise);
  return promise;
}

/** Pede um sync debounced (vários eventos seguidos = um só sync). */
function scheduleAccountSync(
  accountId: string,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  if (bridgeSyncDebounce.has(accountId)) return;
  const timer = setTimeout(() => {
    bridgeSyncDebounce.delete(accountId);
    void syncAccountConversations(accountId, get, set);
  }, BRIDGE_SYNC_DEBOUNCE_MS);
  bridgeSyncDebounce.set(accountId, timer);
}

export const useAppStore = create<AppState>()((set, get) => {
      wireSimulator(get, set);

      /**
       * Entrega um agendado pelo caminho normal de envio. Marca `inFlight`
       * de forma síncrona (evita entrega dupla entre tick/foco/clique), remove
       * a entrada no fim e devolve se o provider aceitou a mensagem.
       */
      const deliverScheduled = async (entry: ScheduledMessage): Promise<boolean> => {
        if (get().scheduledInFlight[entry.id]) return false;
        // Conversa bloqueada ou só de leitura (Bridge v1.8): não consumir o
        // agendado em silêncio; fica na lista até a conversa voltar a aceitar
        // envio (desbloquear / recuperar permissão).
        const scheduledConv = get().conversations.find((c) => c.id === entry.conversationId);
        if (
          scheduledConv &&
          (scheduledConv.blocked ||
            scheduledConv.sendRestriction === "blocked" ||
            !conversationCapabilities(get(), scheduledConv).includes("sendText"))
        ) {
          return false;
        }
        set((s) => ({
          scheduledInFlight: { ...s.scheduledInFlight, [entry.id]: true },
        }));
        let sent = false;
        try {
          // Os bytes dos anexos vivem no IndexedDB até ao envio: carrega só
          // os deste agendado quando ele vai mesmo ser entregue.
          let attachments = entry.attachments;
          if (attachments?.length) {
            const stored = await loadScheduledAttachmentsFor(entry.id).catch(() => null);
            if (stored?.length) {
              attachments = mergeScheduledAttachmentPayload(attachments, stored);
            }
          }
          sent = await get().sendMessage(entry.conversationId, {
            text: entry.text,
            ...(entry.replyTo ? { replyTo: entry.replyTo } : {}),
            ...(attachments?.length ? { attachments } : {}),
          });
        } catch {
          sent = false;
        } finally {
          deleteScheduledAttachments(entry.id);
          set((s) => {
            const scheduledInFlight = { ...s.scheduledInFlight };
            delete scheduledInFlight[entry.id];
            return {
              scheduledInFlight,
              scheduledMessages: s.scheduledMessages.filter((m) => m.id !== entry.id),
            };
          });
        }
        return sent;
      };

      /**
       * Entrega um envio pendente (anular envio / juntar envio) pelo caminho
       * normal de envio. `inFlight` é marcado de forma síncrona para que o
       * tick, o botão "Enviar já" e o Esc nunca disparem duas vezes.
       */
      const deliverPending = async (
        entry: PendingSend,
        opts: { force?: boolean } = {},
      ): Promise<boolean> => {
        if (get().pendingSendInFlight[entry.id]) return false;
        const current = get().pendingSends[entry.conversationId];
        if (!current || current.id !== entry.id) return false;
        if (!opts.force && (isPendingPaused(current) || isPendingHeld(current))) return false;
        // "Juntar envio": se entretanto começou a ser escrita a próxima linha,
        // não envia o combinado a meio (nem com o buffer desatualizado).
        if (
          !opts.force &&
          current.source === "join" &&
          (get().drafts[current.conversationId] ?? "").trim()
        ) {
          return false;
        }
        set((s) => ({
          pendingSendInFlight: { ...s.pendingSendInFlight, [entry.id]: true },
        }));
        let sent = false;
        try {
          sent = await get().sendMessage(
            current.conversationId,
            {
              text: current.text,
              ...(current.replyTo ? { replyTo: current.replyTo } : {}),
              ...(current.attachments?.length ? { attachments: current.attachments } : {}),
            },
            // "Juntar envio" envia só as linhas confirmadas: o texto que ainda
            // está no composer (por confirmar) nunca sai nem é apagado.
            { preserveDraft: current.source === "join" },
          );
        } catch {
          sent = false;
        } finally {
          set((s) => {
            const pendingSendInFlight = { ...s.pendingSendInFlight };
            delete pendingSendInFlight[entry.id];
            const pendingSends = { ...s.pendingSends };
            if (pendingSends[entry.conversationId]?.id === entry.id) {
              delete pendingSends[entry.conversationId];
            }
            return { pendingSendInFlight, pendingSends };
          });
        }
        return sent;
      };

      return {
        conversations: DEV_SIMULATOR ? SEED_CONVERSATIONS : [],
        messages: DEV_SIMULATOR ? SEED_MESSAGES : {},
        historyByConversation: {},
        attachmentsByConversation: {},
        attachmentsPageByConversation: {},
        conversationLoading: {},
        selectedId: "",
        platformFilter: "all",
        view: "inbox",
        query: "",
        drafts: {},
        draftSendAt: {},
        typingByConversation: {},
        typingActorsByConversation: {},
        scheduledMessages: [],
        scheduledInFlight: {},
        pendingSends: {},
        pendingSendInFlight: {},
        extensions: [],
        accounts: [],
        extensionsOpen: false,
        authByAccount: {},
        connectingByAccount: {},
        syncErrorByAccount: {},
        hiddenMessageIds: {},
        readMessageIds: {},
        readCutoffs: {},
        lastNotifiedTs: {},
        pendingReadReceipts: {},
        pinnedMessageIds: {},
        mutedConversationIds: [],
        hiddenConversationIds: [],
        conversationArchiveOverrides: {},
        people: [],
        unreadConversationIds: [],
        lastSpaceGroupBySpace: {},
        contactInfoRequest: null,
        authorMessagesRequest: null,
        liveSeq: 0,
        liveEvents: {},

        selectConversation: (id) => {
          const prev = get().selectedId;
          if (prev && prev !== id) stopOutboundTyping(get, prev);
          // Diff de recém-lidas ANTES de marcar: só estas vão como
          // confirmação de leitura ao servidor (v1.4, fire-and-forget).
          const beforeOpen = get();
          const byId = new Map((beforeOpen.messages[id] ?? []).map((m) => [m.id, m] as const));
          const prevRead = new Set(beforeOpen.readMessageIds?.[id] ?? []);
          const cutoff = beforeOpen.readCutoffs?.[id];
          const freshReadIds = incomingVisibleIds(beforeOpen.messages[id], beforeOpen.hiddenMessageIds?.[id]).filter(
            (mid) => !prevRead.has(mid) && !isCoveredByReadCutoff(cutoff, byId.get(mid)),
          );
          set((s) => {
            const opened = s.conversations.find((c) => c.id === id);
            const spaceKey = spaceKeyOf(opened);
            const loadedAtOpen = Object.prototype.hasOwnProperty.call(s.messages, id);
            return {
              selectedId: id,
              ...(spaceKey
                ? {
                    lastSpaceGroupBySpace: {
                      ...s.lastSpaceGroupBySpace,
                      [spaceKey]: id,
                    },
                  }
                : {}),
              conversations: s.conversations.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
              // Abrir a conversa também limpa a marcação local de não-lida.
              unreadConversationIds: withoutConversationId(s.unreadConversationIds, id),
              // Abrir a conversa marca todas as recebidas atuais como lidas —
              // persistido, para o próximo sync não repô-las como não-lidas.
              readMessageIds: {
                ...s.readMessageIds,
                [id]: capIdList(
                  unionIds(
                    s.readMessageIds?.[id] ?? [],
                    incomingVisibleIds(s.messages[id], s.hiddenMessageIds?.[id]),
                  ),
                  MAX_READ_MESSAGE_IDS_PER_CONVERSATION,
                ),
              },
              // Conversa ainda não carregada: NÃO bump de Date.now() aqui —
              // o registo pós-load em loadConversationMessages faz isso com a
              // lista real e mantém o cutoff pré-fetch genuíno (anterior à
              // abertura) para o diff do recibo pós-load não sair vazio.
              readCutoffs: bumpReadCutoff(
                s.readCutoffs,
                id,
                loadedAtOpen
                  ? Math.max(Date.now(), maxMessageTs(s.messages[id]))
                  : maxMessageTs(s.messages[id]),
              ),
              // Leitura local na abertura avança o watermark até ao maior
              // incoming visível já carregado (nada a avançar se não carregada;
              // o pós-load avança para a lista fetchada).
              lastNotifiedTs: bumpLastNotifiedTs(
                s.lastNotifiedTs,
                id,
                maxMessageTs(s.messages[id], (m) =>
                  isIncomingVisible(m) && !(s.hiddenMessageIds?.[id]?.includes(m.id) ?? false),
                ),
              ),
              ...(stampLocalRead(
                s.messages,
                id,
                freshReadIds,
                localReaderKey(s.conversations.find((c) => c.id === id)),
                Date.now(),
              ) ?? {}),
            };
          });
          // Abertura: flush da fila desta conversa antes do despacho fresco
          // (com a definição desligada limpa a fila sem enviar).
          void (async () => {
            await flushPendingReadReceipts(get, set, { conversationId: id });
            await sendReadReceipt(get, set, id, freshReadIds);
          })();
          const evicted = evictionPatch(get(), id);
          if (evicted) set(evicted);
          void get().loadConversationMessages(id);
        },
        closeConversation: () => {
          const prev = get().selectedId;
          if (prev) stopOutboundTyping(get, prev);
          set({ selectedId: "" });
        },
        setPlatformFilter: (platformFilter) => set({ platformFilter }),
        setView: (view) => set({ view: normalizeView(view) }),
        setQuery: (query) => set({ query }),
        setDraft: (conversationId, text) => {
          set((s) => ({ drafts: { ...s.drafts, [conversationId]: text } }));
          noteOutboundTyping(get, conversationId, text.trim().length > 0);
        },
        setDraftSendAt: (conversationId, sendAt) => {
          set((s) => {
            const draftSendAt = { ...s.draftSendAt };
            if (sendAt == null) delete draftSendAt[conversationId];
            else draftSendAt[conversationId] = sendAt;
            return { draftSendAt };
          });
        },
        stopLocalTyping: (conversationId) => stopOutboundTyping(get, conversationId),
        setConversationMuted: (id, muted) =>
          set((s) => ({
            mutedConversationIds: muted
              ? Array.from(new Set([...(s.mutedConversationIds ?? []), id]))
              : (s.mutedConversationIds ?? []).filter((c) => c !== id),
          })),
        setConversationUnread: (id, unread) =>
          set((s) => {
            const incoming = incomingVisibleIds(s.messages[id], s.hiddenMessageIds?.[id]);
            if (unread) {
              const remove = new Set(incoming);
              const readCutoffs = { ...(s.readCutoffs ?? {}) };
              delete readCutoffs[id];
              return {
                // Sem abrir a conversa nem enviar recibos: só o estado local.
                readMessageIds: {
                  ...s.readMessageIds,
                  [id]: (s.readMessageIds?.[id] ?? []).filter((mid) => !remove.has(mid)),
                },
                readCutoffs,
                conversations: s.conversations.map((c) =>
                  c.id === id ? { ...c, unread: Math.max(1, incoming.length) } : c,
                ),
                unreadConversationIds: withConversationId(s.unreadConversationIds, id),
              };
            }
            return {
              readMessageIds: {
                ...s.readMessageIds,
                [id]: capIdList(
                  unionIds(s.readMessageIds?.[id] ?? [], incoming),
                  MAX_READ_MESSAGE_IDS_PER_CONVERSATION,
                ),
              },
              readCutoffs: bumpReadCutoff(
                s.readCutoffs,
                id,
                Math.max(Date.now(), maxMessageTs(s.messages[id])),
              ),
              // Marcar lida localmente (sem recibos, como esta ação) também
              // avança o watermark até ao maior incoming visível carregado.
              lastNotifiedTs: bumpLastNotifiedTs(
                s.lastNotifiedTs,
                id,
                maxMessageTs(s.messages[id], (m) =>
                  isIncomingVisible(m) && !(s.hiddenMessageIds?.[id]?.includes(m.id) ?? false),
                ),
              ),
              conversations: s.conversations.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
              unreadConversationIds: withoutConversationId(s.unreadConversationIds, id),
            };
          }),
        setConversationArchived: (id, archived) =>
          set((s) => ({
            conversationArchiveOverrides: {
              ...(s.conversationArchiveOverrides ?? {}),
              [id]: archived,
            },
            conversations: s.conversations.map((c) => (c.id === id ? { ...c, archived } : c)),
          })),
        linkConversations: (conversationId, otherConversationId) => {
          const state = get();
          const first = state.conversations.find((c) => c.id === conversationId);
          const second = state.conversations.find((c) => c.id === otherConversationId);
          if (!first || !second) return null;
          if (!isLinkableConversation(first) || !isLinkableConversation(second)) return null;
          const current = state.people ?? [];
          const result = linkPeopleConversations(
            current,
            conversationId,
            otherConversationId,
            newPersonId(current),
          );
          if (result.changed) set({ people: result.people });
          return result.personId || null;
        },
        unlinkConversationFromPerson: (conversationId) =>
          set((s) => {
            const current = s.people ?? [];
            const people = unlinkPersonConversation(current, conversationId);
            return people === current ? s : { people };
          }),
        renamePerson: (personId, name) =>
          set((s) => ({ people: renamePersonInList(s.people ?? [], personId, name) })),
        setPersonNote: (personId, note) =>
          set((s) => ({ people: setPersonNoteInList(s.people ?? [], personId, note) })),
        setPersonAvatar: (personId, avatar) =>
          set((s) => ({ people: setPersonAvatarInList(s.people ?? [], personId, avatar) })),
        setPersonArchived: (personId, archived) =>
          set((s) => {
            const person = personById(s.people ?? [], personId);
            if (!person || person.conversationIds.length === 0) return s;
            const linked = new Set(person.conversationIds);
            const conversationArchiveOverrides = { ...(s.conversationArchiveOverrides ?? {}) };
            for (const id of linked) conversationArchiveOverrides[id] = archived;
            return {
              conversationArchiveOverrides,
              conversations: s.conversations.map((c) =>
                linked.has(c.id) && c.archived !== archived ? { ...c, archived } : c,
              ),
            };
          }),
        hideConversation: (id) => {
          if (get().selectedId === id) stopOutboundTyping(get, id);
          loadedConversationOrder = loadedConversationOrder.filter((cid) => cid !== id);
          olderLoadsInFlight.delete(id);
          attachmentLoadsInFlight.delete(id);
          set((s) => {
            const messages = { ...s.messages };
            delete messages[id];
            return {
              hiddenConversationIds: withConversationId(s.hiddenConversationIds, id),
              mutedConversationIds: withoutConversationId(s.mutedConversationIds, id),
              unreadConversationIds: withoutConversationId(s.unreadConversationIds, id),
              readMessageIds: withoutConversationKey(s.readMessageIds, id),
              readCutoffs: withoutConversationKey(s.readCutoffs, id),
              lastNotifiedTs: withoutConversationKey(s.lastNotifiedTs, id),
              pendingReadReceipts: withoutConversationKey(s.pendingReadReceipts, id),
              pinnedMessageIds: withoutConversationKey(s.pinnedMessageIds, id),
              conversationArchiveOverrides: withoutConversationKey(s.conversationArchiveOverrides, id),
              messages,
              historyByConversation: withoutConversationKey(s.historyByConversation, id),
              attachmentsByConversation: withoutConversationKey(
                s.attachmentsByConversation ?? {},
                id,
              ),
              attachmentsPageByConversation: withoutConversationKey(
                s.attachmentsPageByConversation ?? {},
                id,
              ),
              ...(s.selectedId === id ? { selectedId: "" } : {}),
            };
          });
        },
        unhideConversation: (id) =>
          set((s) => ({
            hiddenConversationIds: withoutConversationId(s.hiddenConversationIds, id),
          })),
        requestContactInfo: (conversationId) =>
          set((s) => ({
            contactInfoRequest: {
              conversationId,
              seq: (s.contactInfoRequest?.seq ?? 0) + 1,
            },
          })),
        clearContactInfoRequest: () => set({ contactInfoRequest: null }),
        requestAuthorMessages: (conversationId, memberId) =>
          set((s) => ({
            authorMessagesRequest: {
              conversationId,
              memberId,
              seq: (s.authorMessagesRequest?.seq ?? 0) + 1,
            },
          })),
        clearAuthorMessagesRequest: () => set({ authorMessagesRequest: null }),
        setExtensionsOpen: (extensionsOpen) => set({ extensionsOpen }),

        sendMessage: async (conversationId, input, options) => {
          const state = get();
          const conversation = state.conversations.find((c) => c.id === conversationId);
          if (!conversation || (!input.text.trim() && !input.attachments?.length)) return false;
          // Bridge v1.8: nunca enviar para conversas restritas/bloqueadas nem
          // usar capacidades que a conversa não tem (defesa para além da UI).
          if (conversation.blocked || conversation.sendRestriction === "blocked") return false;
          const caps = conversationCapabilities(state, conversation);
          if (!caps.includes("sendText")) return false;
          if (
            input.attachments?.length &&
            !caps.includes("media") &&
            !caps.includes("voiceNotes")
          ) {
            return false;
          }
          // Auto-Ligar ao enviar: após um reload a extensão fica desligada
          // (nada corre entre sessões) e sem adapter o envio falhava com
          // "Extensão não ligada". Se houver manifesto para este provider,
          // ligamos primeiro (arranca a bridge via hub/Tauri e regista o
          // adapter); se a ligação não trouxer a conversa, desistimos.
          const convAccountId = conversation.accountId ?? conversation.providerId;
          if (
            conversation.providerId !== SIMULATOR_PROVIDER_ID &&
            !bridgeAdapters.has(convAccountId)
          ) {
            const account = get().accounts.find((a) => a.id === convAccountId);
            if (account) {
              try {
                await get().connectAccount(account.id);
              } catch {
                // connectAccount já regista o erro; segue para o throw abaixo.
              }
              if (!get().conversations.some((c) => c.id === conversationId)) return false;
            }
          }
          stopOutboundTyping(get, conversationId);
          const sentAt = Date.now();
          const unique = `${sentAt}-${Math.random().toString(36).slice(2, 8)}`;
          const clientId = `client-${conversationId}-${unique}`;
          const optimistic: Message = {
            id: `out-${unique}`,
            clientId,
            conversationId,
            side: "out",
            authorName: useProfileStore.getState().name || defaultName(useProfileStore.getState().language),
            text: input.text.trim(),
            atLabel: "Sending…",
            ts: sentAt,
            status: "sending",
            replyTo: input.replyTo,
            attachments: input.attachments,
          };
          set((s) => ({
            ...markLive(s, conversationId, clientId, "send"),
            messages: { ...s.messages, [conversationId]: [...(s.messages[conversationId] ?? []), optimistic] },
            // Resposta nossa = prova local de leitura das mensagens anteriores
            // (sem confirmar leitura ao servidor).
            readCutoffs: bumpReadCutoff(s.readCutoffs, conversationId, sentAt),
            conversations: s.conversations.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    lastPreview: visibleMessageText(optimistic) ?? "",
                    lastAtLabel: "now",
                    sortKey: Date.now(),
                  }
                : c,
            ),
            ...(options?.preserveDraft
              ? {}
              : {
                  drafts: { ...s.drafts, [conversationId]: "" },
                  draftSendAt: (() => {
                    const next = { ...s.draftSendAt };
                    delete next[conversationId];
                    return next;
                  })(),
                }),
          }));

          // Reconciliação otimista → id do provider, preservando o clientId
          // estável (a linha/bubble não remonta nem repete a entrada).
          const reconcileSent = (sent: Message) => {
            const cleanSent = stripAttachmentBytes(sent);
            set((s) => {
              const list = s.messages[conversationId] ?? [];
              // Adopta o id da bridge (ex.: `conv:ts`) / simulador
              // (`sim-out-…`): os eventos seguintes (recibos delivered/read,
              // reações, edits) vêm com esse id — com o id otimista `out-…`
              // nunca casavam. Se o eco de sync já trouxe a mensagem com esse
              // id, descarta a otimista (dedupe) preservando o clientId nela.
              const bridgeId = cleanSent.id || optimistic.id;
              const existingSynced = list.find((m) => m.id === bridgeId && m.id !== optimistic.id);
              const optimisticEntry = list.find(
                (m) => m.id === optimistic.id || m.clientId === clientId,
              );
              let nextList: Message[];
              if (existingSynced) {
                const localAttachments = optimisticEntry?.attachments ?? optimistic.attachments;
                nextList = list
                  .map((m) => {
                    if (m.id !== bridgeId) return m;
                    const attachments = mergeAttachmentMetadata(m.attachments, localAttachments);
                    return {
                      ...m,
                      clientId: m.clientId ?? clientId,
                      ...(attachments !== undefined && attachments !== m.attachments
                        ? { attachments }
                        : {}),
                    };
                  })
                  .filter((m) => m.id !== optimistic.id);
              } else if (optimisticEntry) {
                nextList = list.map((m) => {
                  if (m !== optimisticEntry) return m;
                  // Mantém os metadados locais (dimensões reais, kind/mime,
                  // duração, waveform) e o preview local (blob:) quando a
                  // bridge confirma sem os devolver — a bolha não pode saltar
                  // da proporção original para a caixa 4/3 ao terminar o envio.
                  const attachments = mergeAttachmentMetadata(
                    cleanSent.attachments?.length ? cleanSent.attachments : m.attachments,
                    m.attachments,
                  );
                  return {
                    ...cleanSent,
                    id: bridgeId,
                    clientId: m.clientId ?? clientId,
                    atLabel: cleanSent.atLabel || m.atLabel || "Sent",
                    ts: cleanSent.ts ?? m.ts ?? optimistic.ts,
                    ...(attachments !== undefined ? { attachments } : {}),
                  };
                });
              } else {
                // Um sync pode ter substituído a lista sem a bolha otimista
                // (ex.: mensagem enviada durante o sync). Reinsere a
                // confirmada em vez de a perder até ao próximo sync.
                const attachments = mergeAttachmentMetadata(
                  cleanSent.attachments?.length ? cleanSent.attachments : optimistic.attachments,
                  optimistic.attachments,
                );
                const confirmed: Message = {
                  ...cleanSent,
                  id: bridgeId,
                  clientId,
                  atLabel: cleanSent.atLabel || "Sent",
                  ts: cleanSent.ts ?? optimistic.ts,
                  ...(attachments !== undefined ? { attachments } : {}),
                };
                nextList = [
                  ...list.filter((m) => m.clientId !== clientId && m.id !== bridgeId),
                  confirmed,
                ];
              }
              const reconciled =
                nextList.find((m) => m.id === bridgeId && m.clientId === clientId) ??
                nextList.find((m) => m.id === bridgeId);
              const statusChanged = Boolean(reconciled && reconciled.status !== optimistic.status);
              return {
                ...(statusChanged && reconciled
                  ? markLive(
                      s,
                      conversationId,
                      clientId,
                      reconciled.status === "failed" ? "send-failed" : "receipt",
                      { status: reconciled.status },
                    )
                  : {}),
                messages: { ...s.messages, [conversationId]: nextList },
                readCutoffs: bumpReadCutoff(s.readCutoffs, conversationId, cleanSent.ts ?? sentAt),
                pinnedMessageIds:
                  renamePinnedMessageId(
                    s.pinnedMessageIds,
                    conversationId,
                    optimistic.id,
                    bridgeId,
                  ) ?? {},
              };
            });
          };

          try {
            if (conversation.providerId === SIMULATOR_PROVIDER_ID) {
              const sent = await simulatorAdapter.sendMessage(conversationId, input);
              reconcileSent(sent);
            } else {
              const adapter = bridgeAdapters.get(convAccountId);
              if (!adapter) throw new Error("Extensão não ligada");
              const sent = await adapter.sendMessage(conversationId, input);
              reconcileSent(sent);
            }
          } catch (err) {
            const error = err instanceof Error && err.message ? err.message : "o envio falhou";
            set((s) => {
              const list = s.messages[conversationId] ?? [];
              let found = false;
              const failedList = list.map((m) => {
                if (m.id !== optimistic.id && m.clientId !== clientId) return m;
                found = true;
                return { ...m, status: "failed" as const, atLabel: "Failed", error };
              });
              if (!found) {
                // A bolha otimista desapareceu (ex.: sync antigo): a falha
                // fica visível na mesma, com Retry/Remove, em vez de sumir.
                failedList.push({ ...optimistic, status: "failed", atLabel: "Failed", error });
              }
              return {
                ...markLive(s, conversationId, clientId, "send-failed", {
                  error,
                  status: "failed",
                }),
                messages: { ...s.messages, [conversationId]: failedList },
              };
            });
            return false;
          }
          return true;
        },

        editMessage: async (conversationId, messageId, text) => {
          const before = get().messages[conversationId]?.find((m) => m.id === messageId);
          if (!before) return { ok: false, error: "Mensagem não encontrada" };
          const currentConv = get().conversations.find((c) => c.id === conversationId);
          if (
            currentConv &&
            (currentConv.blocked ||
              (!conversationCapabilities(get(), currentConv).includes("edit") &&
                currentConv.providerId !== SIMULATOR_PROVIDER_ID))
          ) {
            return { ok: false, error: "Não é possível editar mensagens nesta conversa." };
          }
          // Auto-Ligar também ao editar: após reload/HMR o adapter pode não
          // estar registado; sem isto a edição falhava com "Extensão não ligada".
          const currentAccountId = currentConv
            ? (currentConv.accountId ?? currentConv.providerId)
            : undefined;
          if (
            currentConv &&
            currentAccountId &&
            currentConv.providerId !== SIMULATOR_PROVIDER_ID &&
            !bridgeAdapters.has(currentAccountId)
          ) {
            const account = get().accounts.find((a) => a.id === currentAccountId);
            if (account) {
              try {
                await get().connectAccount(account.id);
              } catch {
                // connectAccount já regista o erro; o try abaixo devolve falha.
              }
            }
          }
          const key = messageMotionKey(before);
          const editedAt = Date.now();
          const editHistory = [
            ...(before.editHistory?.length
              ? before.editHistory
              : [{ text: before.text, at: before.sentAt ?? before.editedAt ?? editedAt }]),
            { text, at: editedAt },
          ];
          set((s) => ({
            ...markLive(s, conversationId, key, "edit-commit", {
              previousText: before.text,
              attemptedText: text,
            }),
            messages: {
              ...s.messages,
              [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                m.id === messageId ? { ...m, text, edited: true, editedAt, editHistory } : m,
              ),
            },
          }));
          try {
            const conv = get().conversations.find((c) => c.id === conversationId);
            if (conv?.providerId === SIMULATOR_PROVIDER_ID) {
              await simulatorAdapter.editMessage(messageId, text);
            } else {
              const convAccountId = conv ? (conv.accountId ?? conv.providerId) : undefined;
              const adapter = convAccountId ? bridgeAdapters.get(convAccountId) : undefined;
              if (!adapter) throw new Error("Extensão não ligada");
              await adapter.editMessage(messageId, text);
            }
            return { ok: true };
          } catch (err) {
            const error = err instanceof Error && err.message ? err.message : "A edição falhou";
            set((s) => ({
              ...markLive(s, conversationId, key, "edit-failed", {
                error,
                previousText: before.text,
                attemptedText: text,
              }),
              messages: {
                ...s.messages,
                [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                  m.id === messageId
                    ? {
                        ...m,
                        text: before.text,
                        edited: before.edited,
                        editedAt: before.editedAt,
                        editHistory: before.editHistory,
                        clientId: m.clientId ?? before.clientId,
                      }
                    : m,
                ),
              },
            }));
            return {
              ok: false,
              error,
              conversationId,
              messageId,
              key,
              attemptedText: text,
            };
          }
        },

        reactToMessage: (conversationId, messageId, reaction) => {
          const before = get().messages[conversationId]?.find((m) => m.id === messageId);
          if (!before) return;
          const conv = get().conversations.find((c) => c.id === conversationId);
          if (
            conv &&
            conv.providerId !== SIMULATOR_PROVIDER_ID &&
            (!conversationCapabilities(get(), conv).includes("reactions") || conv.blocked)
          ) {
            return;
          }
          const removed = before.reactions?.includes(reaction) ?? false;
          const reactionEvents = [
            ...(before.reactionEvents ?? []),
            { emoji: reaction, by: localReaderName(), at: Date.now(), removed },
          ].slice(-100);
          set((s) => ({
            messages: {
              ...s.messages,
              [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      reactions: removed
                        ? m.reactions?.filter((r) => r !== reaction)
                        : [...(m.reactions ?? []), reaction],
                      reactionEvents,
                    }
                  : m,
              ),
            },
          }));
          const convAccountId = conv ? (conv.accountId ?? conv.providerId) : undefined;
          const adapter = convAccountId ? bridgeAdapters.get(convAccountId) : undefined;
          if (!adapter) return;
          void adapter.reactToMessage(messageId, reaction).catch(() => {
            set((s) => ({
              messages: {
                ...s.messages,
                [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                  m.id === messageId ? before : m,
                ),
              },
            }));
          });
        },

        togglePinMessage: (conversationId, messageId) => {
          set((s) => {
            const current = s.pinnedMessageIds?.[conversationId] ?? [];
            if (current.includes(messageId)) {
              return {
                pinnedMessageIds: setConversationPins(
                  s.pinnedMessageIds,
                  conversationId,
                  current.filter((id) => id !== messageId),
                ),
              };
            }
            const target = (s.messages[conversationId] ?? []).find((m) => m.id === messageId);
            if (!target || isPinnedMessageDeleted(target)) return {};
            return {
              pinnedMessageIds: setConversationPins(s.pinnedMessageIds, conversationId, [
                ...current,
                messageId,
              ]),
            };
          });
        },
        unpinMessage: (conversationId, messageId) => {
          set((s) => {
            const current = s.pinnedMessageIds?.[conversationId];
            if (!current?.includes(messageId)) return {};
            return {
              pinnedMessageIds: setConversationPins(
                s.pinnedMessageIds,
                conversationId,
                current.filter((id) => id !== messageId),
              ),
            };
          });
        },

        deleteMessage: (conversationId, messageId) => {
          set((s) => {
            const list = (s.messages[conversationId] ?? []).filter((m) => m.id !== messageId);
            // Regista a remoção para os próximos syncs não a ressuscitarem.
            const hiddenList = isHiddenMessage(s.hiddenMessageIds, conversationId, messageId)
              ? (s.hiddenMessageIds[conversationId] ?? [])
              : capIdList(
                  [...(s.hiddenMessageIds?.[conversationId] ?? []), messageId],
                  MAX_HIDDEN_MESSAGE_IDS_PER_CONVERSATION,
                );
            // D2 trivial: a remoção local também tira os anexos do cache
            // efémero do Files (só se já inicializado; ver patch realtime).
            const nextAttachments = applyAttachmentCacheEvent(
              s.attachmentsByConversation ?? {},
              s.attachmentsPageByConversation,
              conversationId,
              { type: "message.deleted", messageId },
            );
            return {
              messages: {
                ...s.messages,
                [conversationId]: list,
              },
              ...(nextAttachments ? { attachmentsByConversation: nextAttachments } : {}),
              hiddenMessageIds: {
                ...s.hiddenMessageIds,
                [conversationId]: hiddenList,
              },
              pinnedMessageIds:
                withoutPinnedMessageId(s.pinnedMessageIds, conversationId, messageId) ?? {},
              // Preview volta a ser a última mensagem visível que resta.
              conversations: s.conversations.map((c) =>
                c.id === conversationId
                  ? { ...c, lastPreview: previewFromMessages(list, hiddenList, c) ?? "" }
                  : c,
              ),
            };
          });
          // E pede à bridge para a ocultar também do lado dela (quando
          // implementa /messages/hide) — sobrevive mesmo se esta app perder
          // o registo local. Fire-and-forget: falha silenciosa.
          const conv = get().conversations.find((c) => c.id === conversationId);
          const providerId = conv?.providerId;
          const accountId = conv ? (conv.accountId ?? conv.providerId) : undefined;
          const registered = accountId ? bridgeAdapters.get(accountId) : undefined;
          // Sem ligação ativa, um adapter efémero a partir do manifesto chega
          // para o POST /messages/hide (não regista SSE nem estado).
          const ext = providerId
            ? get().extensions.find((e) => e.manifest.id === providerId)
            : undefined;
          const account = accountId
            ? get().accounts.find((a) => a.id === accountId)
            : undefined;
          const adapter =
            registered ??
            (ext && account ? adapterFor(ext, account) : undefined);
          if (adapter) void adapter.hideMessage(conversationId, messageId);
        },

        deleteMessageRemote: async (conversationId, messageId) => {
          const before = get().messages[conversationId]?.find((m) => m.id === messageId);
          if (!before) return;
          // Apagar remotamente só as MINHAS: mensagens de terceiros nunca
          // entram no fluxo (nem tombstone otimista nem degradação local).
          // A remoção local dessas continua disponível via deleteMessage
          // (pill de apagada / mensagem falhada).
          if (before.side !== "out") return;
          const conv = get().conversations.find((c) => c.id === conversationId);
          if (
            conv &&
            conv.providerId !== SIMULATOR_PROVIDER_ID &&
            !conversationCapabilities(get(), conv).includes("delete")
          ) {
            get().deleteMessage(conversationId, messageId);
            return;
          }
          const providerId = conv?.providerId;
          const accountId = conv ? (conv.accountId ?? conv.providerId) : undefined;
          const ext = providerId
            ? get().extensions.find((e) => e.manifest.id === providerId)
            : undefined;
          const account = accountId
            ? get().accounts.find((a) => a.id === accountId)
            : undefined;
          const registered = accountId ? bridgeAdapters.get(accountId) : undefined;
          const adapter =
            registered ??
            (ext && account ? adapterFor(ext, account) : undefined);
          // Sem adapter (simulador/desligada): nada remoto para apagar — o
          // comportamento histórico (só local) é o único honesto aqui.
          if (!adapter) {
            get().deleteMessage(conversationId, messageId);
            return;
          }
          // Otimista: tombstone imediato; se a bridge recusar, repõe — e só
          // degrada para remoção local+hide quando não sabe apagar (501).
          const key = messageMotionKey(before);
          const wasPinned = get().pinnedMessageIds?.[conversationId]?.includes(messageId) ?? false;
          const wasDeleted = Boolean(before.deleted || before.text === "[mensagem apagada]");
          set((s) => ({
            ...markLive(s, conversationId, key, "remote-delete"),
            messages: {
              ...s.messages,
              [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                m.id === messageId ? { ...m, deleted: true } : m,
              ),
            },
            pinnedMessageIds: withoutPinnedMessageId(s.pinnedMessageIds, conversationId, messageId) ?? {},
          }));
          try {
            await adapter.deleteMessage(conversationId, messageId);
            // Sucesso remoto: tira os anexos do cache efémero do Files. Em
            // falha explícita a mensagem é reposta e o cache fica intacto;
            // em 501 degrada para deleteMessage local (que também limpa).
            applyRealtimeAttachmentCacheEvent(get, set, conversationId, {
              type: "message.deleted",
              messageId,
            });
          } catch (err) {
            // Degrada para remoção local SÓ quando a bridge não sabe apagar
            // remotamente (501/sem handler). Uma recusa explícita (400/
            // permissão/rede) repõe a mensagem e não apaga nada.
            const detail = err instanceof Error ? err.message : "";
            if (/501|not implemented|unsupported|não suport|sem handler|unknown method/i.test(detail)) {
              get().deleteMessage(conversationId, messageId);
              return;
            }
            set((s) => {
              const currentPins = s.pinnedMessageIds?.[conversationId] ?? [];
              const restorePin =
                wasPinned && !wasDeleted && !currentPins.includes(messageId);
              return {
                ...markLive(s, conversationId, key, "restore"),
                messages: {
                  ...s.messages,
                  [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                    m.id === messageId
                      ? {
                          ...m,
                          deleted: before.deleted,
                          clientId: m.clientId ?? before.clientId,
                        }
                      : m,
                  ),
                },
                ...(restorePin
                  ? {
                      pinnedMessageIds: setConversationPins(s.pinnedMessageIds, conversationId, [
                        ...currentPins,
                        messageId,
                      ]),
                    }
                  : {}),
              };
            });
          }
        },

        searchConversation: async (conversationId, query) => {
          const q = query.trim();
          const conv = get().conversations.find((c) => c.id === conversationId);
          const providerId = conv?.providerId;
          const accountId = conv ? (conv.accountId ?? conv.providerId) : undefined;
          const ext = providerId
            ? get().extensions.find((e) => e.manifest.id === providerId)
            : undefined;
          const account = accountId
            ? get().accounts.find((a) => a.id === accountId && a.enabled && a.connected)
            : undefined;
          const canSearchRemote = Boolean(
            conv &&
              ext &&
              account &&
              conversationCapabilities(get(), conv).includes("search"),
          );
          const registered = accountId ? bridgeAdapters.get(accountId) : undefined;
          const adapter = canSearchRemote
            ? (registered ?? (ext && account ? adapterFor(ext, account) : undefined))
            : undefined;
          if (!adapter?.searchMessages) return { source: "local" };

          try {
            const result = await adapter.searchMessages(
              conversationId,
              q,
              100,
              knownMediaFromMessages(get().messages[conversationId] ?? []),
            );
            const hidden = get().hiddenMessageIds[conversationId] ?? [];
            const hits = dedupeById(result.messages ?? [])
              .map(stripAttachmentBytes)
              .filter((m) => !hidden.includes(m.id));
            if (hits.length > 0) {
              set((s) => {
                const existing = s.messages[conversationId] ?? [];
                const merged = mergeMessagesInOrder(existing, hits);
                return merged === existing || merged.length === existing.length
                  ? s
                  : {
                      messages: { ...s.messages, [conversationId]: merged },
                    };
              });
            }
            return {
              source: "extension",
              ...(result.total != null ? { total: result.total } : {}),
            };
          } catch {
            // 501 / 404 / bridge offline: pesquisa local sobre o que já temos,
            // sem fingir que o histórico remoto foi pesquisado.
            return { source: "local", fallback: true };
          }
        },

        setConversationBlocked: async (conversationId, blocked) => {
          const state = get();
          const conversation = state.conversations.find((c) => c.id === conversationId);
          if (!conversation) throw new Error("Conversa não encontrada.");
          if (conversation.kind !== "dm") {
            throw new Error("Só é possível bloquear contactos em conversas diretas.");
          }
          const caps = conversationCapabilities(state, conversation);
          // Desbloquear é sempre permitido quando a bridge reporta `blocked`,
          // mesmo que tenha omitido `block` das capacidades da conversa.
          if (!caps.includes("block") && !(conversation.blocked && !blocked)) {
            throw new Error("Esta extensão não permite bloquear contactos.");
          }
          const accountId = conversation.accountId ?? conversation.providerId;
          const ext = state.extensions.find((e) => e.manifest.id === conversation.providerId);
          const account = state.accounts.find((a) => a.id === accountId);
          const adapter =
            bridgeAdapters.get(accountId) ??
            (ext && account ? adapterFor(ext, account) : undefined);
          if (!adapter?.setConversationBlocked) {
            throw new Error("A extensão não está ligada.");
          }
          const before = {
            blocked: conversation.blocked,
            sendRestriction: conversation.sendRestriction,
          };
          set((s) => ({
            conversations: s.conversations.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    ...(blocked
                      ? { blocked: true, sendRestriction: "blocked" as const }
                      : { blocked: undefined, sendRestriction: undefined }),
                  }
                : c,
            ),
            ...(blocked
              ? {
                  typingByConversation: { ...s.typingByConversation, [conversationId]: false },
                  typingActorsByConversation: {
                    ...s.typingActorsByConversation,
                    [conversationId]: [],
                  },
                }
              : {}),
          }));
          try {
            await adapter.setConversationBlocked(conversationId, blocked);
            scheduleAccountSync(accountId, get, set);
          } catch (err) {
            set((s) => ({
              conversations: s.conversations.map((c) =>
                c.id === conversationId
                  ? { ...c, blocked: before.blocked, sendRestriction: before.sendRestriction }
                  : c,
              ),
            }));
            throw err;
          }
        },

        loadConversationMessages: async (conversationId) => {
          if (conversationLoadsInFlight.has(conversationId)) return;
          const state = get();
          const conversation = state.conversations.find((c) => c.id === conversationId);
          if (!conversation) return;
          // Já carregada (memória ou localStorage hidratado): abertura
          // instantânea, sem fetch. O sync periódico/SSE mantém a janela fresca.
          if (Object.prototype.hasOwnProperty.call(state.messages, conversationId)) {
            const evicted = evictionPatch(get(), conversationId);
            if (evicted) set(evicted);
            return;
          }
          const accountId = conversation.accountId ?? conversationId.split(":")[0];
          const adapter = bridgeAdapters.get(accountId);
          if (!adapter || (!adapter.listMessagesPage && !adapter.listMessages)) return;
          // CONTRACT §2.2: snapshot pré-fetch dos ids já lidos e do cutoff
          // pré-load — o diff do recibo pós-load exclui ambos. (Na abertura
          // via selectConversation, conversa não carregada não leva bump de
          // Date.now() antes desta chamada, pelo que o cutoff aqui é ainda o
          // genuinamente anterior à abertura.)
          const readIdsBeforeLoad = new Set(state.readMessageIds?.[conversationId] ?? []);
          const cutoffBeforeLoad = state.readCutoffs?.[conversationId];
          conversationLoadsInFlight.add(conversationId);
          set((s) =>
            s.conversationLoading[conversationId]
              ? s
              : { conversationLoading: { ...s.conversationLoading, [conversationId]: true } },
          );
          try {
            const current = get().messages[conversationId] ?? [];
            const knownMedia = knownMediaFromMessages(current);
            let page: MessagePage;
            try {
              page = adapter.listMessagesPage
                ? await adapter.listMessagesPage(
                    conversationId,
                    { limit: MESSAGE_PAGE_SIZE },
                    knownMedia,
                  )
                : { messages: await adapter.listMessages(conversationId, knownMedia), hasMore: false };
            } catch (err) {
              console.warn("[store] falha a carregar mensagens da conversa", conversationId, err);
              return;
            }
            const history: ConversationHistory = {
              hasMore: page.hasMore === true,
              ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
            };
            const hiddenAtStart = state.hiddenMessageIds ?? {};
            const synced = sanitizeRemoteMessages(
              page.messages,
              conversationId,
              hiddenAtStart,
              undefined,
            );
            set((s) => {
              const conv = s.conversations.find((c) => c.id === conversationId);
              if (!conv) return s;
              const existing = s.messages[conversationId] ?? [];
              const hiddenNow = s.hiddenMessageIds ?? {};
              const existingById = new Map(existing.map((m) => [m.id, m] as const));
              // Preserva campos locais/clientId de mensagens que já estejam em
              // memória (ex.: bolha otimista reconciliada durante o await).
              const remoteNow = synced
                .filter((m) => !isHiddenMessage(hiddenNow, conversationId, m.id))
                .map((m) => {
                  const previous = existingById.get(m.id);
                  if (!previous) return m;
                  const preserved = preserveLocalMessageFields(m, previous);
                  const clientId = preserved.clientId ?? previous.clientId;
                  return clientId ? { ...preserved, clientId } : preserved;
                });
              const candidate = mergeLocalOptimisticMessages(
                remoteNow,
                existing,
                hiddenNow[conversationId],
              );
              const nextList = reconcileMessages(existing, candidate);
              const withMessages = { ...s.messages, [conversationId]: nextList };
              const withHistory = {
                ...(s.historyByConversation ?? {}),
                [conversationId]: history,
              };
              const evicted = evictionPatch(
                {
                  messages: withMessages,
                  historyByConversation: withHistory,
                  selectedId: s.selectedId,
                  attachmentsByConversation: s.attachmentsByConversation ?? {},
                  attachmentsPageByConversation: s.attachmentsPageByConversation ?? {},
                },
                conversationId,
              );
              const convUpdates: Partial<Conversation> = {};
              if (nextList.length > 0) {
                const derived = previewFromMessages(nextList, hiddenNow[conversationId], conv);
                if (derived !== undefined && derived !== conv.lastPreview) {
                  convUpdates.lastPreview = derived;
                }
                const activity = activityTsFromMessages(nextList, hiddenNow[conversationId]);
                if (activity > 0 && activity !== conv.sortKey) convUpdates.sortKey = activity;
              }
              if (conversationId === s.selectedId && conv.unread !== 0) convUpdates.unread = 0;
              const partial: Partial<AppState> = {
                messages: evicted?.messages ?? withMessages,
                historyByConversation: evicted?.historyByConversation ?? withHistory,
                ...(evicted?.attachmentsByConversation
                  ? { attachmentsByConversation: evicted.attachmentsByConversation }
                  : {}),
                ...(evicted?.attachmentsPageByConversation
                  ? { attachmentsPageByConversation: evicted.attachmentsPageByConversation }
                  : {}),
              };
              if (Object.keys(convUpdates).length > 0) {
                partial.conversations = s.conversations.map((c) =>
                  c.id === conversationId ? { ...c, ...convUpdates } : c,
                );
              }
              return partial;
            });
            // CONTRACT §2.2 recibo pós-load: só se a conversa continua
            // selecionada. O registo local (ids lidos + cutoff + watermark)
            // espelha o clique em selectConversation para qualquer foco —
            // protege o badge no próximo sync; o envio do recibo ao provider
            // exige adicionalmente janela focada, tal como especificado.
            const afterLoad = get();
            if (
              afterLoad.selectedId === conversationId &&
              afterLoad.conversations.some((c) => c.id === conversationId)
            ) {
              const loadedList = afterLoad.messages[conversationId] ?? [];
              const byIdAfterLoad = new Map(loadedList.map((m) => [m.id, m] as const));
              const incomingAfterLoad = incomingVisibleIds(
                loadedList,
                afterLoad.hiddenMessageIds?.[conversationId],
              );
              const postLoadReceiptIds = incomingAfterLoad.filter(
                (mid) =>
                  !readIdsBeforeLoad.has(mid) &&
                  !isCoveredByReadCutoff(cutoffBeforeLoad, byIdAfterLoad.get(mid)),
              );
              if (incomingAfterLoad.length > 0) {
                set((s) => ({
                  readMessageIds: {
                    ...s.readMessageIds,
                    [conversationId]: capIdList(
                      unionIds(
                        s.readMessageIds?.[conversationId] ?? [],
                        incomingVisibleIds(
                          s.messages[conversationId],
                          s.hiddenMessageIds?.[conversationId],
                        ),
                      ),
                      MAX_READ_MESSAGE_IDS_PER_CONVERSATION,
                    ),
                  },
                  readCutoffs: bumpReadCutoff(
                    s.readCutoffs,
                    conversationId,
                    Math.max(Date.now(), maxMessageTs(s.messages[conversationId])),
                  ),
                  lastNotifiedTs: bumpLastNotifiedTs(
                    s.lastNotifiedTs,
                    conversationId,
                    maxMessageTs(s.messages[conversationId], (m) =>
                      isIncomingVisible(m) &&
                      !(s.hiddenMessageIds?.[conversationId]?.includes(m.id) ?? false),
                    ),
                  ),
                }));
              }
              if (isWindowFocused() && postLoadReceiptIds.length > 0) {
                void sendReadReceipt(get, set, conversationId, postLoadReceiptIds);
              }
            }
          } finally {
            conversationLoadsInFlight.delete(conversationId);
            set((s) => {
              if (!s.conversationLoading[conversationId]) return s;
              const conversationLoading = { ...s.conversationLoading };
              delete conversationLoading[conversationId];
              return { conversationLoading };
            });
          }
        },

        loadOlderMessages: async (conversationId) => {
          if (olderLoadsInFlight.has(conversationId)) return false;
          const state = get();
          const conversation = state.conversations.find((c) => c.id === conversationId);
          if (!conversation) return false;
          const accountId = conversation.accountId ?? conversationId.split(":")[0];
          const adapter = bridgeAdapters.get(accountId);
          if (!adapter?.listMessagesPage) return false;
          if (!Object.prototype.hasOwnProperty.call(state.messages, conversationId)) return false;
          const current = state.messages[conversationId] ?? [];
          const history = state.historyByConversation?.[conversationId];
          if (!history?.hasMore || !history.nextCursor) return false;
          olderLoadsInFlight.add(conversationId);
          try {
            let page: MessagePage;
            try {
              page = await adapter.listMessagesPage(
                conversationId,
                { limit: MESSAGE_PAGE_SIZE, before: history.nextCursor },
                knownMediaFromMessages(current),
              );
            } catch (err) {
              const detail = err instanceof Error ? err.message : String(err ?? "");
              // Cursor expirado/inválido (ex.: 410): não há mais páginas antigas.
              if (/cursor|410/i.test(detail)) {
                set((s) => {
                  const loadedHistory = s.historyByConversation?.[conversationId];
                  if (
                    !loadedHistory ||
                    !Object.prototype.hasOwnProperty.call(s.messages, conversationId)
                  ) {
                    return s;
                  }
                  return {
                    historyByConversation: {
                      ...s.historyByConversation,
                      [conversationId]: { hasMore: false },
                    },
                  };
                });
              }
              return false;
            }
            const nextHistory: ConversationHistory = {
              hasMore: page.hasMore === true,
              ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
            };
            let applied = false;
            set((s) => {
              if (!Object.prototype.hasOwnProperty.call(s.messages, conversationId)) return s;
              if (!s.conversations.some((c) => c.id === conversationId)) return s;
              applied = true;
              const existing = s.messages[conversationId] ?? [];
              const hiddenNow = s.hiddenMessageIds ?? {};
              const existingById = new Map(existing.map((m) => [m.id, m] as const));
              const older = sanitizeRemoteMessages(
                page.messages,
                conversationId,
                hiddenNow,
                existingById,
              ).filter((m) => !existingById.has(m.id));
              const olderIds = new Set(older.map((m) => m.id));
              const nextList = reconcileMessages(existing, [
                ...older,
                ...existing.filter((m) => !olderIds.has(m.id)),
              ]);
              const withMessages = { ...s.messages, [conversationId]: nextList };
              const withHistory = {
                ...(s.historyByConversation ?? {}),
                [conversationId]: nextHistory,
              };
              const evicted = evictionPatch(
                {
                  messages: withMessages,
                  historyByConversation: withHistory,
                  selectedId: s.selectedId,
                  attachmentsByConversation: s.attachmentsByConversation ?? {},
                  attachmentsPageByConversation: s.attachmentsPageByConversation ?? {},
                },
                conversationId,
              );
              const partial: Partial<AppState> = {};
              if ((evicted?.messages ?? withMessages) !== s.messages) {
                partial.messages = evicted?.messages ?? withMessages;
              }
              partial.historyByConversation = evicted?.historyByConversation ?? withHistory;
              if (evicted?.attachmentsByConversation) {
                partial.attachmentsByConversation = evicted.attachmentsByConversation;
              }
              if (evicted?.attachmentsPageByConversation) {
                partial.attachmentsPageByConversation = evicted.attachmentsPageByConversation;
              }
              return partial;
            });
            return applied;
          } finally {
            olderLoadsInFlight.delete(conversationId);
          }
        },

        loadOlderAttachments: async (conversationId) => {
          if (attachmentLoadsInFlight.has(conversationId)) return false;
          const initialState = get();
          const conversation = initialState.conversations.find((c) => c.id === conversationId);
          if (!conversation) return false;
          if ((initialState.hiddenConversationIds ?? []).includes(conversationId)) return false;
          const accountId = conversation.accountId ?? conversationId.split(":")[0];
          const adapter = bridgeAdapters.get(accountId);
          let pageState: AttachmentsPageState | undefined =
            initialState.attachmentsPageByConversation?.[conversationId];
          // A conta foi marcada indisponível para a Fase 2 noutra conversa a
          // meio desta cadeia: reinício limpo pela Fase 1, sem misturar cursores.
          if (
            pageState?.source === "attachments" &&
            attachmentPhase2UnavailableAccounts.has(accountId)
          ) {
            set((s) => ({
              attachmentsByConversation: withoutConversationKey(
                s.attachmentsByConversation ?? {},
                conversationId,
              ),
              attachmentsPageByConversation: withoutConversationKey(
                s.attachmentsPageByConversation ?? {},
                conversationId,
              ),
            }));
            pageState = undefined;
          }
          if (pageState?.initialized && !pageState.hasMore) return false;
          const phase2Available =
            Boolean(adapter?.listAttachmentsPage) &&
            !attachmentPhase2UnavailableAccounts.has(accountId);
          const source: AttachmentsPageState["source"] =
            pageState?.source ?? (phase2Available ? "attachments" : "messages");

          const markUnavailable = () => {
            set((s) => {
              if (!s.conversations.some((c) => c.id === conversationId)) return s;
              return {
                attachmentsPageByConversation: {
                  ...(s.attachmentsPageByConversation ?? {}),
                  [conversationId]: {
                    source: "messages",
                    hasMore: false,
                    initialized: true,
                    unavailable: true,
                  } satisfies AttachmentsPageState,
                },
              };
            });
          };
          const finishChain = (chainSource: AttachmentsPageState["source"]) => {
            set((s) => {
              if (!s.conversations.some((c) => c.id === conversationId)) return s;
              const existing = s.attachmentsPageByConversation?.[conversationId];
              return {
                attachmentsPageByConversation: {
                  ...(s.attachmentsPageByConversation ?? {}),
                  [conversationId]: {
                    ...(existing?.unavailable ? { unavailable: true } : {}),
                    hasMore: false,
                    initialized: true,
                    source: chainSource,
                  } satisfies AttachmentsPageState,
                },
              };
            });
          };

          if (
            !adapter ||
            (source === "attachments" && !adapter.listAttachmentsPage) ||
            (source === "messages" && !adapter.listMessagesPage)
          ) {
            markUnavailable();
            return false;
          }

          attachmentLoadsInFlight.add(conversationId);
          try {
            const resetChain = () => {
              set((s) => ({
                attachmentsByConversation: withoutConversationKey(
                  s.attachmentsByConversation ?? {},
                  conversationId,
                ),
                attachmentsPageByConversation: withoutConversationKey(
                  s.attachmentsPageByConversation ?? {},
                  conversationId,
                ),
              }));
            };

            // Fase 1 extrair-e-descartar: página direta do adapter, higienizada
            // e extraída para o cache; a página em si é descartada.
            const loadMessagesPhase = async (): Promise<boolean> => {
              if (!adapter.listMessagesPage) {
                markUnavailable();
                return false;
              }
              const before = get().attachmentsPageByConversation?.[conversationId]?.nextCursor;
              const loadedAtStart = get().messages[conversationId] ?? [];
              let page: MessagePage;
              try {
                page = await adapter.listMessagesPage(
                  conversationId,
                  { limit: MESSAGE_PAGE_SIZE, ...(before ? { before } : {}) },
                  knownMediaFromMessages(loadedAtStart),
                );
              } catch (err) {
                if (isAttachmentCursorError(err)) finishChain("messages");
                else if (isAttachmentPageUnavailableError(err)) markUnavailable();
                return false;
              }
              let applied = false;
              set((s) => {
                if (!s.conversations.some((c) => c.id === conversationId)) return s;
                applied = true;
                const loadedNow = s.messages[conversationId] ?? [];
                const loadedById = new Map(loadedNow.map((m) => [m.id, m] as const));
                const cleanPage = sanitizeRemoteMessages(
                  page.messages,
                  conversationId,
                  s.hiddenMessageIds ?? {},
                  loadedById,
                );
                const extracted = collectAttachments(
                  { [conversationId]: cleanPage },
                  [conversationId],
                );
                const existingCache = s.attachmentsByConversation?.[conversationId] ?? [];
                const cacheKeys = new Set(existingCache.map((entry) => entry.key));
                const loadedKeys = new Set(
                  collectAttachments({ [conversationId]: loadedNow }, [conversationId]).map(
                    (entry) => entry.key,
                  ),
                );
                const fresh = extracted.filter(
                  (entry) => !cacheKeys.has(entry.key) && !loadedKeys.has(entry.key),
                );
                const nextPage: AttachmentsPageState = {
                  hasMore: page.hasMore === true && Boolean(page.nextCursor),
                  ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
                  initialized: true,
                  source: "messages",
                };
                return {
                  attachmentsByConversation: {
                    ...(s.attachmentsByConversation ?? {}),
                    [conversationId]: [...existingCache, ...fresh],
                  },
                  attachmentsPageByConversation: {
                    ...(s.attachmentsPageByConversation ?? {}),
                    [conversationId]: nextPage,
                  },
                };
              });
              return applied;
            };

            if (source === "attachments") {
              const before = pageState?.nextCursor;
              let result: AttachmentPage;
              try {
                result = await adapter.listAttachmentsPage!(conversationId, {
                  limit: ATTACHMENTS_PAGE_SIZE,
                  ...(before ? { before } : {}),
                });
              } catch (err) {
                if (isAttachmentPageUnavailableError(err)) {
                  // 501/404 ao primeiro contacto (ou a meio): marca a conta,
                  // limpa esta cadeia e recomeça pela Fase 1 na mesma chamada.
                  attachmentPhase2UnavailableAccounts.add(accountId);
                  resetChain();
                  return loadMessagesPhase();
                }
                if (isAttachmentCursorError(err)) finishChain("attachments");
                return false;
              }
              let applied = false;
              set((s) => {
                if (!s.conversations.some((c) => c.id === conversationId)) return s;
                applied = true;
                const existingCache = s.attachmentsByConversation?.[conversationId] ?? [];
                const cacheKeys = new Set(existingCache.map((entry) => entry.key));
                const loadedNow = s.messages[conversationId] ?? [];
                const loadedKeys = new Set(
                  collectAttachments({ [conversationId]: loadedNow }, [conversationId]).map(
                    (entry) => entry.key,
                  ),
                );
                const hiddenNow = new Set(s.hiddenMessageIds?.[conversationId] ?? []);
                const counters = new Map<string, number>();
                const derived: CollectedAttachment[] = [];
                for (const entry of result.entries) {
                  const index = counters.get(entry.messageId) ?? 0;
                  counters.set(entry.messageId, index + 1);
                  if (hiddenNow.has(entry.messageId)) continue;
                  derived.push({
                    key: `${conversationId}:${entry.messageId}:${index}`,
                    conversationId,
                    messageId: entry.messageId,
                    attachment: entry.attachment,
                    ts: entry.ts ?? 0,
                  });
                }
                const fresh = derived.filter(
                  (entry) => !cacheKeys.has(entry.key) && !loadedKeys.has(entry.key),
                );
                const derivedCursor =
                  result.nextCursor ??
                  result.entries[result.entries.length - 1]?.messageId;
                const nextPage: AttachmentsPageState = {
                  hasMore: result.hasMore === true && Boolean(derivedCursor),
                  ...(derivedCursor ? { nextCursor: derivedCursor } : {}),
                  initialized: true,
                  source: "attachments",
                };
                return {
                  attachmentsByConversation: {
                    ...(s.attachmentsByConversation ?? {}),
                    [conversationId]: [...existingCache, ...fresh],
                  },
                  attachmentsPageByConversation: {
                    ...(s.attachmentsPageByConversation ?? {}),
                    [conversationId]: nextPage,
                  },
                };
              });
              return applied;
            }

            return loadMessagesPhase();
          } finally {
            attachmentLoadsInFlight.delete(conversationId);
          }
        },

        scheduleMessage: (conversationId, input) => {
          const text = input.text.trim();
          if ((!text && !input.attachments?.length) || !Number.isFinite(input.sendAt)) return null;
          if (!get().conversations.some((c) => c.id === conversationId)) return null;
          const entry: ScheduledMessage = {
            id: `sched-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            conversationId,
            sendAt: input.sendAt,
            text,
            createdAt: Date.now(),
            ...(input.replyTo ? { replyTo: { ...input.replyTo } } : {}),
            ...(input.attachments?.length ? { attachments: input.attachments } : {}),
          };
          if (entry.attachments?.length) {
            saveScheduledAttachments(entry.id, entry.attachments);
          }
          // Estado em memória fica só com metadados (payload no IndexedDB,
          // como depois de um reload); a entrega reassocia os bytes.
          const storedEntry = stripScheduledForPersistence(entry);
          set((s) => ({
            scheduledMessages: [...s.scheduledMessages, storedEntry],
            draftSendAt: (() => {
              const next = { ...s.draftSendAt };
              delete next[conversationId];
              return next;
            })(),
          }));
          return entry;
        },
        rescheduleMessage: (id, sendAt) => {
          if (!Number.isFinite(sendAt)) return;
          set((s) => ({
            scheduledMessages: s.scheduledMessages.map((m) =>
              m.id === id ? { ...m, sendAt } : m,
            ),
          }));
        },
        cancelScheduled: (id) =>
          set((s) => {
            // Um agendado em entrega já não pode ser cancelado com segurança.
            if (s.scheduledInFlight[id]) return s;
            deleteScheduledAttachments(id);
            return { scheduledMessages: s.scheduledMessages.filter((m) => m.id !== id) };
          }),
        sendScheduledNow: async (id) => {
          const entry = get().scheduledMessages.find((m) => m.id === id);
          if (!entry) return false;
          return deliverScheduled(entry);
        },
        dispatchDueScheduled: async (now = Date.now()) => {
          const due = get()
            .scheduledMessages.filter(
              (m) => isWithinScheduleGrace(m.sendAt, now) && !get().scheduledInFlight[m.id],
            )
            .sort((a, b) => a.sendAt - b.sendAt);
          const delivered: ScheduledMessage[] = [];
          for (const entry of due) {
            const ok = await deliverScheduled(entry);
            if (ok) delivered.push(entry);
          }
          return delivered;
        },
        queuePendingSend: (conversationId, input) => {
          const text = input.text.trim();
          if ((!text && !input.attachments?.length) || !Number.isFinite(input.delayMs) || input.delayMs <= 0) {
            return null;
          }
          if (!get().conversations.some((c) => c.id === conversationId)) return null;
          if (get().pendingSends[conversationId]) return null;
          const now = input.now ?? Date.now();
          const entry: PendingSend = {
            id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            conversationId,
            text,
            createdAt: now,
            sendAt: now + input.delayMs,
            delayMs: input.delayMs,
            source: input.source,
            ...(input.replyTo ? { replyTo: { ...input.replyTo } } : {}),
            ...(input.attachments?.length ? { attachments: input.attachments } : {}),
          };
          set((s) => ({
            pendingSends: { ...s.pendingSends, [conversationId]: entry },
          }));
          stopOutboundTyping(get, conversationId);
          return entry;
        },
        cancelPendingSend: (conversationId) => {
          const entry = get().pendingSends[conversationId];
          if (!entry || get().pendingSendInFlight[entry.id]) return null;
          set((s) => {
            const pendingSends = { ...s.pendingSends };
            delete pendingSends[conversationId];
            return { pendingSends };
          });
          return entry;
        },
        sendPendingNow: async (conversationId) => {
          const entry = get().pendingSends[conversationId];
          if (!entry) return false;
          return deliverPending(entry, { force: true });
        },
        dispatchDuePendingSends: async (now = Date.now()) => {
          const state = get();
          const due = Object.values(state.pendingSends)
            .filter((entry) => {
              if (!isPendingDue(entry, now) || state.pendingSendInFlight[entry.id]) return false;
              // "Juntar envio" nunca leva texto por confirmar agarrado por engano.
              if (entry.source === "join" && (state.drafts[entry.conversationId] ?? "").trim()) {
                return false;
              }
              return true;
            })
            .sort((a, b) => a.sendAt - b.sendAt);
          const delivered: PendingSend[] = [];
          for (const entry of due) {
            const ok = await deliverPending(entry);
            if (ok) delivered.push(entry);
          }
          return delivered;
        },
        pausePendingSend: (conversationId, now = Date.now()) => {
          const entry = get().pendingSends[conversationId];
          if (!entry || get().pendingSendInFlight[entry.id] || isPendingPaused(entry)) return;
          set((s) => {
            if (s.pendingSends[conversationId]?.id !== entry.id) return s;
            return {
              pendingSends: {
                ...s.pendingSends,
                [conversationId]: {
                  ...entry,
                  pausedAt: now,
                  pausedRemainingMs: pendingRemainingMs(entry, now),
                },
              },
            };
          });
        },
        resumePendingSend: (conversationId, now = Date.now()) => {
          const entry = get().pendingSends[conversationId];
          if (!entry || get().pendingSendInFlight[entry.id] || !isPendingPaused(entry)) return;
          const remaining = Math.max(0, entry.pausedRemainingMs ?? 0);
          set((s) => {
            if (s.pendingSends[conversationId]?.id !== entry.id) return s;
            const resumed: PendingSend = {
              ...entry,
              sendAt: now + remaining,
              createdAt: now + remaining - entry.delayMs,
            };
            delete resumed.pausedAt;
            delete resumed.pausedRemainingMs;
            return { pendingSends: { ...s.pendingSends, [conversationId]: resumed } };
          });
        },
        appendJoinPending: (conversationId, text, now = Date.now()) => {
          const addition = text.trim();
          const entry = get().pendingSends[conversationId];
          if (
            !addition ||
            !entry ||
            entry.source !== "join" ||
            get().pendingSendInFlight[entry.id]
          ) {
            return null;
          }
          const updated: PendingSend = {
            ...entry,
            text: joinPendingText(entry.text, addition),
            createdAt: now,
            sendAt: now + entry.delayMs,
          };
          // A linha foi confirmada: deixa de estar à espera do draft. Se a
          // contagem estava pausada, o congelamento mantém-se.
          delete updated.heldByDraft;
          set((s) => {
            if (s.pendingSends[conversationId]?.id !== entry.id) return s;
            return { pendingSends: { ...s.pendingSends, [conversationId]: updated } };
          });
          return updated;
        },
        syncJoinPendingHold: (conversationId, hasDraft, now = Date.now()) => {
          const entry = get().pendingSends[conversationId];
          if (
            !entry ||
            entry.source !== "join" ||
            get().pendingSendInFlight[entry.id] ||
            isPendingHeld(entry) === hasDraft
          ) {
            return;
          }
          set((s) => {
            const current = s.pendingSends[conversationId];
            if (
              !current ||
              current.id !== entry.id ||
              current.source !== "join" ||
              s.pendingSendInFlight[current.id] ||
              isPendingHeld(current) === hasDraft
            ) {
              return s;
            }
            const next: PendingSend = { ...current };
            if (hasDraft) {
              // Há uma linha a ser escrita: espera por Enter (ou por o draft
              // esvaziar) em vez de disparar a meio.
              next.heldByDraft = true;
              next.sendAt = now + next.delayMs;
            } else {
              delete next.heldByDraft;
              if (!isPendingPaused(next)) {
                next.createdAt = now;
                next.sendAt = now + next.delayMs;
              }
            }
            return { pendingSends: { ...s.pendingSends, [conversationId]: next } };
          });
        },
        flushJoinPendingsToDrafts: () => {
          const state = get();
          const flushable = Object.entries(state.pendingSends).filter(
            ([, entry]) => entry.source === "join" && !state.pendingSendInFlight[entry.id],
          );
          if (!flushable.length) return;
          let drafts = state.drafts;
          const pendingSends = { ...state.pendingSends };
          for (const [conversationId, entry] of flushable) {
            drafts = {
              ...drafts,
              [conversationId]: joinPendingText(entry.text, drafts[conversationId] ?? ""),
            };
            delete pendingSends[conversationId];
          }
          set({ drafts, pendingSends });
        },
        hydrateScheduledAttachments: async () => {
          // Arranque leve: só as chaves do IndexedDB (sem ler base64). Os
          // metadados já vieram do localStorage; o payload é carregado apenas
          // no envio. Aproveita para limpar órfãos de agendados já removidos.
          const ids = await listScheduledAttachmentIds();
          if (!ids.length) return;
          const present = new Set(get().scheduledMessages.map((m) => m.id));
          for (const id of ids) {
            if (!present.has(id)) deleteScheduledAttachments(id);
          }
        },
        installExtension: (ext) =>
          set((s) => ({
            extensions: [...s.extensions.filter((e) => e.manifest.id !== ext.manifest.id), ext],
          })),
        removeExtension: (id) => {
          const accountIds = new Set(
            get().accounts.filter((a) => a.extensionId === id).map((a) => a.id),
          );
          for (const accountId of accountIds) {
            bridgeTokens.delete(accountId);
            clearBridgeMediaCache(accountId);
            unwireBridge(accountId);
            void stopBridgeProcess(accountId);
          }
          set((s) => ({
            ...purgeAccounts(s, accountIds),
            accounts: s.accounts.filter((a) => a.extensionId !== id),
            extensions: s.extensions.filter((e) => e.manifest.id !== id),
          }));
        },
        addAccount: (extensionId, opts) => {
          const ext = get().extensions.find((e) => e.manifest.id === extensionId);
          if (!ext || !isProviderExtension(ext.manifest)) return null;
          const existing = get().accounts;
          const id = makeAccountId(
            extensionId,
            existing.map((a) => a.id),
          );
          const sameExtension = existing.filter((a) => a.extensionId === extensionId);
          const account: Account = {
            id,
            extensionId,
            label:
              opts?.label?.trim() ||
              defaultAccountLabel(ext.manifest, sameExtension),
            endpoint: defaultAccountEndpoint(ext.manifest, sameExtension.length),
            enabled: false,
            connected: false,
          };
          set((s) => ({ accounts: [...s.accounts, account] }));
          return account;
        },
        removeAccount: (accountId) => {
          bridgeTokens.delete(accountId);
          clearBridgeMediaCache(accountId);
          unwireBridge(accountId);
          void stopBridgeProcess(accountId);
          set((s) => ({
            ...purgeAccounts(s, new Set([accountId])),
            accounts: s.accounts.filter((a) => a.id !== accountId),
          }));
        },
        setAccountLabel: (accountId, label) => {
          const clean = label.trim();
          if (!clean) return;
          set((s) => ({
            accounts: s.accounts.map((a) => (a.id === accountId ? { ...a, label: clean } : a)),
          }));
        },
        setAccountEnabled: (accountId, enabled) => {
          if (!enabled) {
            get().disconnectAccount(accountId);
            return;
          }
          set((s) => ({
            accounts: s.accounts.map((a) => (a.id === accountId ? { ...a, enabled: true } : a)),
          }));
          void get().connectAccount(accountId);
        },
        syncConnectedAccounts: () => {
          for (const id of [...bridgeAdapters.keys()]) {
            if (canAutoSync(get(), id)) scheduleAccountSync(id, get, set);
          }
        },
        retryAccountSync: (accountId) => {
          if (bridgeAdapters.has(accountId)) {
            void syncAccountConversations(accountId, get, set);
          } else {
            void get().connectAccount(accountId);
          }
        },
        disconnectAccount: (accountId) => {
          clearBridgeMediaCache(accountId);
          unwireBridge(accountId);
          void stopBridgeProcess(accountId);
          set((s) => ({
            authByAccount: { ...s.authByAccount, [accountId]: { state: "logged_out" as const } },
            syncErrorByAccount: clearSyncError(s.syncErrorByAccount ?? {}, accountId),
            accounts: s.accounts.map((a) =>
              a.id === accountId ? { ...a, enabled: false, connected: false } : a,
            ),
          }));
        },
        disconnectExtensionAccounts: async (extensionId) => {
          const accountIds = get()
            .accounts.filter((a) => a.extensionId === extensionId)
            .map((a) => a.id);
          if (accountIds.length === 0) return;
          for (const accountId of accountIds) {
            bridgeTokens.delete(accountId);
            clearBridgeMediaCache(accountId);
            unwireBridge(accountId);
          }
          set((s) => {
            const authByAccount = { ...s.authByAccount };
            for (const accountId of accountIds) {
              authByAccount[accountId] = { state: "logged_out" as const };
            }
            return {
              authByAccount,
              syncErrorByAccount: withoutSyncErrors(s.syncErrorByAccount ?? {}, accountIds),
              accounts: s.accounts.map((a) =>
                accountIds.includes(a.id) ? { ...a, enabled: false, connected: false } : a,
              ),
            };
          });
          await Promise.all(accountIds.map((accountId) => stopBridgeProcess(accountId)));
        },
        setAccountEndpoint: (accountId, endpoint) => {
          const clean = endpoint.trim().replace(/\/$/, "");
          if (!clean) return;
          bridgeTokens.delete(accountId);
          clearBridgeMediaCache(accountId);
          unwireBridge(accountId);
          void stopBridgeProcess(accountId);
          const remote = !isLocalEndpoint(clean);
          set((s) => {
            const authByAccount = { ...s.authByAccount };
            delete authByAccount[accountId];
            return {
              authByAccount,
              syncErrorByAccount: clearSyncError(s.syncErrorByAccount ?? {}, accountId),
              accounts: s.accounts.map((a) =>
                a.id === accountId
                  ? { ...a, endpoint: clean, remote, enabled: false, connected: false, error: undefined }
                  : a,
              ),
            };
          });
        },

        connectAccount: async (accountId, opts) => {
          const inFlight = accountConnectInFlight.get(accountId);
          if (inFlight) return inFlight;
          const account = get().accounts.find((a) => a.id === accountId);
          const ext = account
            ? get().extensions.find((e) => e.manifest.id === account.extensionId)
            : undefined;
          if (!account || !ext) return;
          const task = (async () => {
            set((s) => ({
              connectingByAccount: { ...s.connectingByAccount, [accountId]: true },
              // Nova tentativa de ligação: o erro de sync anterior caduca
              // aqui; se o sync desta ligação falhar, o catch volta a pô-lo.
              syncErrorByAccount: clearSyncError(s.syncErrorByAccount ?? {}, accountId),
              accounts: s.accounts.map((a) =>
                a.id === accountId ? { ...a, enabled: true, error: undefined } : a,
              ),
            }));
            try {
              const started = await ensureBridgeRunning(ext, account);
              const adapter = wireBridge(ext, account, get, set);
              let healthy = await adapter.health();
              for (let i = 0; i < 40 && !healthy; i++) {
                await new Promise((r) => setTimeout(r, 500));
                healthy = await adapter.health();
              }
              if (!healthy) {
                const tail = await bridgeLogTail(accountId);
                throw new Error(
                  [
                    "Bridge não responde em /health.",
                    started.ok ? "" : started.error,
                    tail ? `Log da bridge:\n${tail}` : "",
                    isTauriRuntime()
                      ? "Na app desktop a bridge arranca automaticamente ao ligar — vê o log acima."
                      : "No browser: corre `node scripts/bridge-hub.mjs --control-only` (ou `pnpm bridges`) e tenta outra vez.",
                  ]
                    .filter(Boolean)
                    .join(" "),
                );
              }
              const needsLogin = ext.manifest.auth.type === "qr" || ext.manifest.auth.type === "cookies";
              const authStatus = needsLogin ? await adapter.getAuthStatus() : null;
              if (authStatus) {
                set((s) => ({
                  authByAccount: { ...s.authByAccount, [accountId]: authStatus },
                  accounts: accountsWithIdentity(s.accounts, accountId, ext, authStatus),
                }));
              }
              if (authStatus && authStatus.state !== "logged_in") {
                set((s) => ({
                  conversations: s.conversations.filter(
                    (c) => (c.accountId ?? c.providerId) !== accountId,
                  ),
                  accounts: s.accounts.map((a) =>
                    a.id === accountId ? { ...a, enabled: true, connected: true } : a,
                  ),
                }));
                return;
              }
              await syncAccountConversations(accountId, get, set);
            } catch (err) {
              clearBridgeMediaCache(accountId);
              unwireBridge(accountId);
              void stopBridgeProcess(accountId);
              set((s) => ({
                accounts: s.accounts.map((a) =>
                  a.id === accountId
                    ? {
                        ...a,
                        enabled: opts?.preserveEnabledOnFailure ? a.enabled : false,
                        connected: false,
                        error: err instanceof Error ? err.message : "Falha de ligação",
                      }
                    : a,
                ),
              }));
            } finally {
              set((s) => {
                const connectingByAccount = { ...s.connectingByAccount };
                delete connectingByAccount[accountId];
                return { connectingByAccount };
              });
            }
          })();
          accountConnectInFlight.set(accountId, task);
          try {
            await task;
          } finally {
            if (accountConnectInFlight.get(accountId) === task) {
              accountConnectInFlight.delete(accountId);
            }
          }
        },

        connectEnabledAccountsOnBoot: () => {
          if (bootConnectPromise) return bootConnectPromise;
          const candidates = get().accounts.filter(
            (a) => a.enabled && !a.connected && !effectiveRemote(a),
          );
          bootConnectPromise = Promise.allSettled(
            candidates.map((a) =>
              get().connectAccount(a.id, { preserveEnabledOnFailure: true }),
            ),
          ).then(() => undefined);
          return bootConnectPromise;
        },

        refreshInstalledExtensionManifests: () => {
          if (refreshManifestsPromise) return refreshManifestsPromise;
          const candidates = get().extensions;
          if (!isTauriRuntime() || candidates.length === 0) {
            return Promise.resolve();
          }
          refreshManifestsPromise = (async () => {
            try {
              const { invoke } = await import("@tauri-apps/api/core");
              const diskById: Record<string, unknown> = {};
              await Promise.all(
                candidates.map(async (ext) => {
                  try {
                    const raw = await invoke<string | null>("read_extension_manifest", {
                      id: ext.manifest.id,
                    });
                    if (typeof raw !== "string") return;
                    try {
                      diskById[ext.manifest.id] = JSON.parse(raw) as unknown;
                    } catch {
                      // JSON inválido: mantém o snapshot instalado.
                    }
                  } catch {
                    // Sem manifesto em disco acessível: mantém o snapshot instalado.
                  }
                }),
              );
              set((s) => {
                const result = applyRefreshedExtensionManifests(s.extensions, diskById);
                return result.changed ? { extensions: result.extensions } : s;
              });
            } catch {
              // Tauri indisponível ou leitura falhou: mantém os manifestos atuais.
            } finally {
              refreshManifestsPromise = null;
            }
          })();
          return refreshManifestsPromise;
        },

        refreshAccountAuth: async (accountId) => {
          const account = get().accounts.find((a) => a.id === accountId);
          const ext = account
            ? get().extensions.find((e) => e.manifest.id === account.extensionId)
            : undefined;
          if (!account || !ext) return null;
          const adapter = bridgeAdapters.get(accountId) ?? adapterFor(ext, account);
          const status = await adapter.getAuthStatus();
          if (!status) return null;
          set((s) => ({
            authByAccount: { ...s.authByAccount, [accountId]: status },
            accounts: accountsWithIdentity(s.accounts, accountId, ext, status),
          }));
          if (status.state === "logged_in") {
            if (bridgeAdapters.has(accountId)) await syncAccountConversations(accountId, get, set);
            else await get().connectAccount(accountId);
          }
          return status;
        },

        installAccountSetup: async (accountId) => {
          const account = get().accounts.find((a) => a.id === accountId);
          const ext = account
            ? get().extensions.find((e) => e.manifest.id === account.extensionId)
            : undefined;
          if (!account || !ext) return;
          const adapter = bridgeAdapters.get(accountId) ?? adapterFor(ext, account);
          try {
            const info = await adapter.runSetup();
            if (info) {
              set((s) => ({
                authByAccount: {
                  ...s.authByAccount,
                  [accountId]: {
                    ...(s.authByAccount[accountId] ?? { state: "error" as const }),
                    state: "error",
                    setup: info,
                  },
                },
              }));
            } else {
              await get().refreshAccountAuth(accountId);
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            set((s) => ({
              authByAccount: {
                ...s.authByAccount,
                [accountId]: {
                  ...(s.authByAccount[accountId] ?? { state: "error" as const }),
                  state: "error",
                  detail: message,
                  setup: {
                    status: "error",
                    detail: message,
                    canInstall: (s.authByAccount[accountId]?.setup?.artifacts.length ?? 0) > 0,
                    artifacts: s.authByAccount[accountId]?.setup?.artifacts ?? [],
                  },
                },
              },
            }));
          }
        },

        cancelAccountSetup: async (accountId) => {
          const account = get().accounts.find((a) => a.id === accountId);
          const ext = account
            ? get().extensions.find((e) => e.manifest.id === account.extensionId)
            : undefined;
          if (!account || !ext) return;
          const adapter = bridgeAdapters.get(accountId) ?? adapterFor(ext, account);
          await adapter.cancelSetup().catch(() => undefined);
          await get().refreshAccountAuth(accountId);
        },

        submitAccountCookie: async (accountId, value) => {
          const account = get().accounts.find((a) => a.id === accountId);
          const ext = account
            ? get().extensions.find((e) => e.manifest.id === account.extensionId)
            : undefined;
          if (!account || !ext || !value.trim()) return;
          const adapter = adapterFor(ext, account);
          const status = await adapter.submitAuthCookie(value.trim());
          set((s) => ({ authByAccount: { ...s.authByAccount, [accountId]: status } }));
          if (status.state === "logged_in") await get().connectAccount(accountId);
        },

        submitAccountAuthStep: async (accountId, challengeId, values) => {
          const account = get().accounts.find((a) => a.id === accountId);
          const ext = account
            ? get().extensions.find((e) => e.manifest.id === account.extensionId)
            : undefined;
          if (!account || !ext || !challengeId) return;
          const adapter = bridgeAdapters.get(accountId) ?? adapterFor(ext, account);
          const status = await adapter.submitAuthStep(challengeId, values);
          set((s) => ({ authByAccount: { ...s.authByAccount, [accountId]: status } }));
          if (status.state === "logged_in") await get().refreshAccountAuth(accountId);
        },

        logoutAccount: async (accountId) => {
          const account = get().accounts.find((a) => a.id === accountId);
          const ext = account
            ? get().extensions.find((e) => e.manifest.id === account.extensionId)
            : undefined;
          if (!account || !ext) return;
          const adapter = bridgeAdapters.get(accountId) ?? adapterFor(ext, account);
          await adapter.logout().catch(() => undefined);
          clearBridgeMediaCache(accountId);
          unwireBridge(accountId);
          void stopBridgeProcess(accountId);
          set((s) => ({
            ...purgeAccounts(s, new Set([accountId])),
            authByAccount: { ...s.authByAccount, [accountId]: { state: "logged_out" as const } },
            accounts: s.accounts.map((a) =>
              a.id === accountId ? { ...a, enabled: false, connected: false } : a,
            ),
          }));
        },

      };

});

/** Avatar de conversa/membro sem URLs de runtime (data:/blob:/sbmedia:/asset). */
function stripPersistedConversation(c: Conversation): Conversation {
  const stripAvatar = isRuntimeMediaUrl(c.avatarUrl);
  const stripMemberAvatars = Boolean(c.members?.some((m) => isRuntimeMediaUrl(m.avatarUrl)));
  if (!stripAvatar && !stripMemberAvatars) return c;
  return {
    ...c,
    ...(stripAvatar ? { avatarUrl: undefined } : {}),
    ...(stripMemberAvatars && c.members
      ? {
          members: c.members.map((m) =>
            isRuntimeMediaUrl(m.avatarUrl) ? { ...m, avatarUrl: undefined } : m,
          ),
        }
      : {}),
  };
}

/**
 * Snapshot persistido no localStorage. Mantém o formato antigo
 * (`{ state: {...}, version: 6 }` em "strawberry-app-v1") para compatibilidade
 * total com o estado já guardado e com migrações.
 */
function buildPersistedState(s: AppState) {
  return {
    // Avatares resolvidos em data URL (stdio: /media → data URL via getMedia)
    // pesam dezenas de KB por conversa e estouram a quota do localStorage com
    // muitas conversas; ficam só em memória — o sync de cada conta volta a
    // resolvê-los via bridge depois de hidratar.
    conversations: s.conversations.map(stripPersistedConversation),
    // Bytes transitórios (dataBase64/blob:) e o clientId de motion nunca
    // persistem no localStorage. Só a janela mais recente de cada conversa
    // carregada é persistida (o histórico antigo vem da bridge ao rolar).
    messages: Object.fromEntries(
      Object.entries(s.messages).map(([id, list]) => [
        id,
        list.slice(-PERSISTED_WINDOW_MESSAGES).map(stripForPersistence),
      ]),
    ),
    historyByConversation: s.historyByConversation ?? {},
    // `selectedId` não persiste: a app abre sempre sem conversa aberta.
    hiddenMessageIds: s.hiddenMessageIds,
    readMessageIds: s.readMessageIds,
    readCutoffs: s.readCutoffs,
    lastNotifiedTs: s.lastNotifiedTs ?? {},
    pendingReadReceipts: s.pendingReadReceipts ?? {},
    pinnedMessageIds: s.pinnedMessageIds ?? {},
    mutedConversationIds: s.mutedConversationIds ?? [],
    hiddenConversationIds: s.hiddenConversationIds ?? [],
    conversationArchiveOverrides: s.conversationArchiveOverrides ?? {},
    // Pessoas (ligações manuais de DMs, nome, avatar local e nota). O avatar
    // carregado é uma data URL pequena (comprimida antes de guardar).
    people: s.people ?? [],
    unreadConversationIds: s.unreadConversationIds ?? [],
    lastSpaceGroupBySpace: s.lastSpaceGroupBySpace ?? {},
    // Pedidos efémeros (contactInfo/authorMessages) nunca persistem.
    drafts: s.drafts,
    draftSendAt: s.draftSendAt,
    scheduledMessages: s.scheduledMessages.map(stripScheduledForPersistence),
    extensions: s.extensions,
    // `enabled` é a intenção do utilizador e persiste entre sessões;
    // `connected` e `error` são transitórios da sessão anterior.
    accounts: s.accounts.map(({ connected: _c, error: _e, ...a }) => ({ ...a, connected: false })),
  };
}

// Estado persistido antigo pode conter conversas/mensagens duplicadas
// (ou ids de vista antigos como "priority"): normaliza na hidratação.
/** Migra campos antigos `community`/`isCommunityAnnounce` para `space`/`isSpaceAnnounce`. */
function migrateSpaceFields(c: Conversation): Conversation {
  const legacy = c as Conversation & {
    community?: Conversation["space"];
    isCommunityAnnounce?: boolean;
  };
  if (!("community" in legacy) && !("isCommunityAnnounce" in legacy)) return c;
  const next = { ...c } as Conversation & {
    community?: Conversation["space"];
    isCommunityAnnounce?: boolean;
  };
  if (!next.space && legacy.community) next.space = legacy.community;
  if (next.isSpaceAnnounce === undefined && legacy.isCommunityAnnounce !== undefined) {
    next.isSpaceAnnounce = legacy.isCommunityAnnounce;
  }
  delete next.community;
  delete next.isCommunityAnnounce;
  return next;
}

function mergePersistedState(persisted: unknown, current: AppState): AppState {
        const saved = (persisted ??
          {}) as Partial<AppState> & { lastCommunityGroupByCommunity?: Record<string, string> };
        // Remoções locais de conversas: NÃO filtrar por `conversationIds` — o
        // id pode não estar em `saved.conversations` e tem de continuar oculto
        // quando a bridge o devolver num sync.
        const hiddenConversationIds = normalizeIdList(
          saved.hiddenConversationIds ?? current.hiddenConversationIds ?? [],
        );
        // Chats template do simulador foram removidos do produto: mesmo que
        // existam no estado persistido antigo, não voltam a aparecer — exceto
        // em dev, onde o simulador é a conta de demonstração (DEV_SIMULATOR).
        const conversations = dedupeById([
          ...(saved.conversations ?? current.conversations ?? []).map(migrateSpaceFields),
          ...(DEV_SIMULATOR ? SEED_CONVERSATIONS : []),
        ]).filter(
          (c) =>
            (DEV_SIMULATOR || c.providerId !== SIMULATOR_PROVIDER_ID) &&
            !hiddenConversationIds.includes(c.id),
        );
        const conversationIds = new Set(conversations.map((c) => c.id));
        const rawMessages: Record<string, Message[]> = {
          ...(saved.messages ?? current.messages ?? {}),
        };
        if (DEV_SIMULATOR) {
          // Sementes do simulador completam as mensagens guardadas (as
          // guardadas vêm primeiro e vencem em dedupeMessages).
          for (const [cid, seedList] of Object.entries(SEED_MESSAGES)) {
            rawMessages[cid] = [...(rawMessages[cid] ?? []), ...seedList];
          }
        }
        const dedupedMessages = dedupeMessages(rawMessages);
        // Mensagens dispensadas pelo utilizador nunca voltam, nem do disco.
        const allHiddenMessageIds = saved.hiddenMessageIds ?? current.hiddenMessageIds ?? {};
        const hiddenMessageIds = Object.fromEntries(
          Object.entries(allHiddenMessageIds)
            .filter(([cid, ids]) => conversationIds.has(cid) && Array.isArray(ids))
            .map(([cid, ids]) => [
              cid,
              capIdList(ids as string[], MAX_HIDDEN_MESSAGE_IDS_PER_CONVERSATION),
            ]),
        );
        const messages = Object.fromEntries(
          Object.entries(dedupedMessages)
            .filter(([cid]) => conversationIds.has(cid))
            .map(([cid, list]) => [
              cid,
              list
                .filter((m) => !isHiddenMessage(hiddenMessageIds, cid, m.id))
                // Um envio que estava em "sending" quando a app fechou/crashou
                // já não tem pedido vivo nesta sessão: nunca pode reaparecer
                // como spinner infinito; passa a falhado (com Retry/Remove).
                .map((m) =>
                  m.status === "sending"
                    ? {
                        ...m,
                        status: "failed" as const,
                        atLabel: "Failed",
                        error: "envio interrompido — tenta novamente",
                      }
                    : m,
                ),
            ]),
        );
        const onlyForConversations = <T,>(rec: Record<string, T> | undefined) =>
          Object.fromEntries(Object.entries(rec ?? {}).filter(([cid]) => conversationIds.has(cid)));
        // Leituras persistidas: só para conversas existentes. Mantém-se a lista
        // guardada (limitada ao teto) mesmo para ids fora da janela persistida:
        // mensagens mais antigas continuam lidas quando voltarem a carregar.
        // Estado antigo não traz o campo → {}.
        const readMessageIds = Object.fromEntries(
          Object.entries(onlyForConversations(saved.readMessageIds ?? current.readMessageIds ?? {})).map(
            ([cid, ids]) => [
              cid,
              capIdList(
                (Array.isArray(ids) ? ids : []).filter(
                  (mid): mid is string => typeof mid === "string" && mid.length > 0,
                ),
                MAX_READ_MESSAGE_IDS_PER_CONVERSATION,
              ),
            ],
          ),
        );
        // Cutoffs persistem independentemente dos ids de mensagens (que são
        // podados na hidratação): são a defesa contra replays no reconnect.
        const readCutoffs = Object.fromEntries(
          Object.entries(onlyForConversations(saved.readCutoffs ?? current.readCutoffs ?? {})).filter(
            ([, at]) => typeof at === "number" && Number.isFinite(at),
          ),
        );
        // Watermark de notificação: mesma disciplina dos cutoffs (conversas
        // existentes, valores finite). Estado antigo sem o campo ⇒ {}.
        const lastNotifiedTs = Object.fromEntries(
          Object.entries(onlyForConversations(saved.lastNotifiedTs ?? current.lastNotifiedTs ?? {})).filter(
            ([, at]) => typeof at === "number" && Number.isFinite(at),
          ),
        );
        // Fila de recibos pendentes: junto de readMessageIds (strings não
        // vazias, dedupe pelo helper, teto por conversa da store).
        let pendingReadReceipts: Record<string, string[]> = {};
        for (const [cid, ids] of Object.entries(
          onlyForConversations(saved.pendingReadReceipts ?? current.pendingReadReceipts ?? {}),
        )) {
          if (!Array.isArray(ids)) continue;
          pendingReadReceipts = enqueuePendingReadReceipts(
            pendingReadReceipts,
            cid,
            ids.filter((mid): mid is string => typeof mid === "string" && mid.length > 0),
            MAX_READ_MESSAGE_IDS_PER_CONVERSATION,
          );
        }
        // Pins persistidos: só conversas existentes, sem duplicados e sem
        // mensagens conhecidamente apagadas na janela. Pins de mensagens fora
        // da janela persistida mantêm-se; listas vazias somem.
        const pinnedMessageIds: Record<string, string[]> = {};
        for (const [cid, ids] of Object.entries(
          onlyForConversations(saved.pinnedMessageIds ?? current.pinnedMessageIds ?? {}),
        )) {
          if (!Array.isArray(ids)) continue;
          const byId = new Map((messages[cid] ?? []).map((m) => [m.id, m] as const));
          const clean: string[] = [];
          for (const mid of ids) {
            if (typeof mid !== "string" || mid.length === 0 || clean.includes(mid)) continue;
            const message = byId.get(mid);
            if (message && isPinnedMessageDeleted(message)) continue;
            clean.push(mid);
          }
          if (clean.length > 0) pinnedMessageIds[cid] = clean;
        }
        // IDs de extensões antigas removidas do produto: não voltam mesmo que
        // existam no estado persistido antigo.
        const REMOVED_IDS = new Set(["com.strawberry.echo"]);
        // As extensões oficiais deixaram de estar empacotadas em `bridges/`:
        // registos antigos que apontam para lá são removidos para serem
        // reinstalados a partir do catálogo (pasta de dados da app).
        const legacyBridgeDir = (dir: string | undefined) =>
          !!dir && /^bridges(\/|$)/.test(dir.replace(/\\/g, "/"));
        const savedExtensions: InstalledExtension[] = (saved.extensions ?? current.extensions).filter(
          (e) =>
            e?.manifest &&
            !REMOVED_IDS.has(e.manifest.id) &&
            !legacyBridgeDir(e.manifest.localBridgeDir),
        );
        const extensionIds = new Set(savedExtensions.map((e) => e.manifest.id));
        const rawAccounts = Array.isArray(saved.accounts)
          ? saved.accounts
          : // Migração v4 → v5: cada extensão instalada passa a ser uma conta
            // com o mesmo id (os ids das conversas existentes mantêm-se).
            (saved.extensions ?? []).map((old) => {
              const legacy = old as unknown as {
                manifest: InstalledExtension["manifest"];
                endpoint?: string;
                enabled?: boolean;
                remote?: boolean;
              };
              return {
                id: legacy.manifest.id,
                extensionId: legacy.manifest.id,
                label: legacy.manifest.platform.name,
                endpoint: legacy.endpoint ?? DEFAULT_EXTENSION_ENDPOINT,
                enabled: legacy.enabled ?? false,
                connected: false,
                ...(legacy.remote ? { remote: true } : {}),
              };
            });
        const seenAccountIds = new Set<string>();
        const accounts: Account[] = [];
        for (const raw of rawAccounts) {
          if (!raw || typeof raw.id !== "string" || typeof raw.extensionId !== "string") continue;
          if (!extensionIds.has(raw.extensionId) || seenAccountIds.has(raw.id)) continue;
          const ext = savedExtensions.find((e) => e.manifest.id === raw.extensionId);
          if (!ext || !isProviderExtension(ext.manifest)) continue;
          seenAccountIds.add(raw.id);
          accounts.push({
            id: raw.id,
            extensionId: raw.extensionId,
            label: typeof raw.label === "string" && raw.label.trim() ? raw.label : ext.manifest.platform.name,
            endpoint:
              typeof raw.endpoint === "string" && raw.endpoint
                ? raw.endpoint
                : DEFAULT_EXTENSION_ENDPOINT,
            enabled: Boolean(raw.enabled),
            connected: false,
            ...(raw.remote ? { remote: true } : {}),
          });
        }
        const accountIds = new Set(accounts.map((a) => a.id));
        const accountConversations = conversations
          .map((c) => {
            const accountId = c.accountId ?? c.providerId;
            return c.accountId === accountId ? c : { ...c, accountId };
          })
          .filter((c) => accountIds.has(c.accountId ?? c.providerId));
        const accountConversationIds = new Set(accountConversations.map((c) => c.id));
        for (const cid of [...conversationIds]) {
          if (!accountConversationIds.has(cid)) conversationIds.delete(cid);
        }
        // Paginação persistida (v6): entradas válidas só para conversas
        // existentes; estado antigo (v5 ou anterior) não traz o campo → {}.
        const historyByConversation: Record<string, ConversationHistory> = {};
        const rawHistory = saved.historyByConversation;
        if (rawHistory && typeof rawHistory === "object" && !Array.isArray(rawHistory)) {
          for (const [cid, entry] of Object.entries(rawHistory as Record<string, unknown>)) {
            if (!conversationIds.has(cid) || !entry || typeof entry !== "object") continue;
            const record = entry as { hasMore?: unknown; nextCursor?: unknown };
            if (typeof record.hasMore !== "boolean") continue;
            const nextCursor =
              typeof record.nextCursor === "string" && record.nextCursor
                ? record.nextCursor
                : undefined;
            historyByConversation[cid] = nextCursor
              ? { hasMore: record.hasMore, nextCursor }
              : { hasMore: record.hasMore };
          }
        }
        // Overrides locais de arquivo e marcações de não-lida: só para
        // conversas existentes; defaults seguros para estado antigo (v5).
        const rawOverrides = saved.conversationArchiveOverrides ?? current.conversationArchiveOverrides ?? {};
        const conversationArchiveOverrides: Record<string, boolean> = {};
        for (const [cid, value] of Object.entries(rawOverrides ?? {})) {
          if (conversationIds.has(cid) && typeof value === "boolean") {
            conversationArchiveOverrides[cid] = value;
          }
        }
        const unreadConversationIds = normalizeIdList(
          saved.unreadConversationIds ?? current.unreadConversationIds ?? [],
        ).filter((cid) => conversationIds.has(cid));
        // Pessoas: só conversas existentes (e DMs), sem duplicados; ligações
        // órfãs a conversas que já não existem são limpas aqui na hidratação.
        const people = cleanPeople(
          Array.isArray(saved.people) ? saved.people : current.people,
          new Map(accountConversations.map((c) => [c.id, c] as const)),
        );
        // As conversas também guardam um snapshot de capabilities da altura
        // da sincronização: refresca a partir dos manifestos já refrescados,
        // SEM perder as restrições por conversa (Bridge v1.8: canal só de
        // leitura, DM bloqueada). O snapshot persistido nunca pode ganhar
        // capacidades novas só porque o manifesto mudou.
        const capsByProvider = new Map(savedExtensions.map((e) => [e.manifest.id, e.manifest.capabilities]));
        const refreshedConversations = accountConversations.map((rawConv) => {
          const c = stripPersistedConversation(rawConv);
          const manifestCaps = capsByProvider.get(c.providerId);
          const caps = manifestCaps ? effectiveCapabilities(manifestCaps, c.capabilities) : undefined;
          // O preview guardado pode referir uma mensagem depois apagada/escondida.
          // Sem mensagens persistidas (conversa não carregada) mantém o preview
          // guardado da conversa.
          const persistedList = messages[c.id] ?? [];
          const derived =
            persistedList.length > 0
              ? previewFromMessages(persistedList, hiddenMessageIds[c.id], c)
              : undefined;
          const archived = conversationArchiveOverrides[c.id];
          return caps || derived !== undefined || archived !== undefined
            ? {
                ...c,
                ...(caps ? { capabilities: caps } : {}),
                ...(derived !== undefined ? { lastPreview: derived } : {}),
                ...(archived !== undefined ? { archived } : {}),
              }
            : c;
        });
        // Agendados persistidos: só conversas existentes, entradas válidas e
        // sem duplicados. O antigo `scheduledByConversation` (etiqueta falsa
        // "Hoje, 17:30") é descartado de propósito.
        const rawScheduled = Array.isArray(saved.scheduledMessages) ? saved.scheduledMessages : [];
        const seenScheduled = new Set<string>();
        const scheduledMessages: ScheduledMessage[] = [];
        for (const entry of rawScheduled) {
          if (
            entry &&
            typeof entry.id === "string" &&
            typeof entry.conversationId === "string" &&
            conversationIds.has(entry.conversationId) &&
            typeof entry.sendAt === "number" &&
            Number.isFinite(entry.sendAt) &&
            typeof entry.text === "string" &&
            (entry.text.trim().length > 0 ||
              (Array.isArray(entry.attachments) && entry.attachments.length > 0)) &&
            !seenScheduled.has(entry.id)
          ) {
            seenScheduled.add(entry.id);
            scheduledMessages.push({
              id: entry.id,
              conversationId: entry.conversationId,
              sendAt: entry.sendAt,
              text: entry.text,
              createdAt: typeof entry.createdAt === "number" ? entry.createdAt : entry.sendAt,
              ...(entry.replyTo && typeof entry.replyTo.text === "string"
                ? { replyTo: entry.replyTo }
                : {}),
              ...(Array.isArray(entry.attachments) && entry.attachments.length > 0
                ? {
                    attachments: entry.attachments
                      .filter((a) => a && typeof a.name === "string" && typeof a.meta === "string")
                      .map(({ dataBase64: _bytes, url, ...rest }) => ({
                        ...rest,
                        ...(url && !url.startsWith("blob:") && !url.startsWith("data:") ? { url } : {}),
                      })),
                  }
                : {}),
            });
          }
        }
        return {
          ...current,
          ...saved,
          conversations: refreshedConversations,
          messages,
          historyByConversation,
          // Cache de anexos é efémero: nunca vem do disco nem persiste.
          attachmentsByConversation: {},
          attachmentsPageByConversation: {},
          hiddenMessageIds,
          readMessageIds,
          readCutoffs,
          lastNotifiedTs,
          pendingReadReceipts,
          pinnedMessageIds,
          mutedConversationIds: (Array.isArray(saved.mutedConversationIds)
            ? saved.mutedConversationIds
            : current.mutedConversationIds ?? []
          ).filter((id) => conversationIds.has(id)),
          hiddenConversationIds,
          conversationArchiveOverrides,
          people,
          unreadConversationIds,
          lastSpaceGroupBySpace: Object.fromEntries(
            Object.entries(
              saved.lastSpaceGroupBySpace && typeof saved.lastSpaceGroupBySpace === "object"
                ? saved.lastSpaceGroupBySpace
                : saved.lastCommunityGroupByCommunity &&
                    typeof saved.lastCommunityGroupByCommunity === "object"
                  ? saved.lastCommunityGroupByCommunity
                  : current.lastSpaceGroupBySpace ?? {},
            ).flatMap(([, cid]) => {
              if (typeof cid !== "string") return [];
              const conv = conversations.find((c) => c.id === cid);
              const key = conv ? spaceKeyOf(conv) : null;
              return key ? [[key, cid] as const] : [];
            }),
          ),
          contactInfoRequest: null,
          authorMessagesRequest: null,
          drafts: onlyForConversations(saved.drafts),
          draftSendAt: Object.fromEntries(
            Object.entries(onlyForConversations(saved.draftSendAt)).filter(
              ([, at]) => typeof at === "number" && Number.isFinite(at),
            ),
          ),
          scheduledMessages,
          scheduledInFlight: {},
          pendingSends: {},
          pendingSendInFlight: {},
          selectedId: "",
          platformFilter: "all",
          view: normalizeView(saved.view),
          query: "",
          extensionsOpen: false,
          extensions: savedExtensions,
          accounts,
          authByAccount: {},
          connectingByAccount: {},
          // Erro de sync é efémero (como o auth): nunca sobrevive a restart.
          syncErrorByAccount: {},
        };
}

/* -------------------------------------------------------------------------- */
/* Persistência diferida (substitui o setItem síncrono do middleware persist)  */
/* -------------------------------------------------------------------------- */

const APP_PERSIST_DEBOUNCE_MS = 800;
const APP_PERSIST_MAX_WAIT_MS = 4000;

/** Hidratação síncrona no arranque (sem flash de UI) com o mesmo merge antigo. */
const bootRaw = readPersistedRaw();
let bootSavedState: unknown;
let bootHasSaved = false;
let bootMigrated = false;
if (bootRaw !== null) {
  try {
    const parsed = JSON.parse(bootRaw) as { state?: unknown; version?: unknown } | null;
    if (parsed && typeof parsed === "object") {
      bootHasSaved = true;
      bootSavedState = parsed.state;
      bootMigrated = typeof parsed.version === "number" && parsed.version !== APP_PERSIST_VERSION;
    }
  } catch (err) {
    console.warn("[store] estado local inválido; a usar estado inicial", err);
  }
}
{
  const current = useAppStore.getState();
  const merged = mergePersistedState(bootHasSaved ? bootSavedState : undefined, current);
  useAppStore.setState(merged, true);
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistMaxTimer: ReturnType<typeof setTimeout> | null = null;
let persistDirty = false;
let lastPersistedSerialized: string | null = bootRaw;

function clearPersistTimers(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (persistMaxTimer !== null) {
    clearTimeout(persistMaxTimer);
    persistMaxTimer = null;
  }
}

/** Serializa e escreve só se o payload mudou; chamado por timer ou pagehide. */
function flushPersistedState(): void {
  clearPersistTimers();
  if (!persistDirty) return;
  persistDirty = false;
  let serialized: string;
  try {
    serialized = JSON.stringify({
      state: buildPersistedState(useAppStore.getState()),
      version: APP_PERSIST_VERSION,
    });
  } catch (err) {
    console.warn("[store] falha a serializar estado local", err);
    return;
  }
  if (serialized === lastPersistedSerialized) return;
  if (writePersistedRaw(serialized)) lastPersistedSerialized = serialized;
}

/** Debounce (800ms) com teto de espera (4s) durante escrita contínua. */
function schedulePersist(): void {
  persistDirty = true;
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    flushPersistedState();
  }, APP_PERSIST_DEBOUNCE_MS);
  if (persistMaxTimer === null) {
    persistMaxTimer = setTimeout(() => {
      persistMaxTimer = null;
      flushPersistedState();
    }, APP_PERSIST_MAX_WAIT_MS);
  }
}

function persistedSlicesChanged(a: AppState, b: AppState): boolean {
  return (
    a.conversations !== b.conversations ||
    a.messages !== b.messages ||
    a.historyByConversation !== b.historyByConversation ||
    a.drafts !== b.drafts ||
    a.draftSendAt !== b.draftSendAt ||
    a.scheduledMessages !== b.scheduledMessages ||
    a.extensions !== b.extensions ||
    a.accounts !== b.accounts ||
    a.hiddenMessageIds !== b.hiddenMessageIds ||
    a.readMessageIds !== b.readMessageIds ||
    a.readCutoffs !== b.readCutoffs ||
    a.lastNotifiedTs !== b.lastNotifiedTs ||
    a.pendingReadReceipts !== b.pendingReadReceipts ||
    a.pinnedMessageIds !== b.pinnedMessageIds ||
    a.mutedConversationIds !== b.mutedConversationIds ||
    a.hiddenConversationIds !== b.hiddenConversationIds ||
    a.conversationArchiveOverrides !== b.conversationArchiveOverrides ||
    a.people !== b.people ||
    a.unreadConversationIds !== b.unreadConversationIds ||
    a.lastSpaceGroupBySpace !== b.lastSpaceGroupBySpace
  );
}

useAppStore.subscribe((state, previous) => {
  if (persistedSlicesChanged(state, previous)) schedulePersist();
});

if (typeof window !== "undefined") {
  const flushOnLeave = () => flushPersistedState();
  window.addEventListener("pagehide", flushOnLeave);
  window.addEventListener("beforeunload", flushOnLeave);
}
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPersistedState();
  });
}

// Como o persist antigo: estado migrado de uma versão anterior é regravado
// já normalizado (uma única escrita no arranque, não a cada set).
if (bootHasSaved && bootMigrated) {
  persistDirty = true;
  flushPersistedState();
}
