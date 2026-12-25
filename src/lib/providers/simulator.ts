import {
  ALL_CAPABILITIES,
  type Conversation,
  type Message,
  type ProviderAdapter,
  type ProviderEvent,
  type SendInput,
} from "./types";

/**
 * Provider simulado (built-in). Nenhuma ligação real: serve para
 * desenvolver e testar toda a UI Kitchen Sink antes de qualquer
 * provider real. Conversa com a app apenas através do ProviderAdapter
 * e emite eventos normalizados, tal como uma bridge real faria.
 */

export const SIMULATOR_PROVIDER_ID = "simulator";

// Demo (kitchen sink): declara tudo, incluindo calls/videoCalls — os botões
// de chamada só aparecem quando o provider declara a capability.
const BASE_CAPS = ALL_CAPABILITIES;

type ConvSeed = Partial<Conversation> &
  Pick<
    Conversation,
    "id" | "providerId" | "externalId" | "platformId" | "platformName" | "title" | "initials" | "groupLabel" | "lastPreview" | "lastAtLabel" | "sortKey"
  >;

function conv(partial: ConvSeed): Conversation {
  return {
    priority: false,
    archived: false,
    kind: "dm",
    unread: 0,
    ...partial,
    capabilities: partial.capabilities ?? BASE_CAPS,
  } as Conversation;
}

export const SEED_CONVERSATIONS: Conversation[] = [
  conv({
    id: "simulator:ana",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "ana",
    platformId: "whatsapp",
    platformName: "WhatsApp",
    title: "Ana Martins",
    initials: "AM",
    subtitle: "WhatsApp · online",
    online: true,
    unread: 2,
    priority: true,
    groupLabel: "Today",
    lastPreview: "Amazing — could you send the final files today?",
    lastAtLabel: "10:46",
    sortKey: 90,
    catchUp: "Ana approved the new direction. Final brand files are due today by 17:00.",
    encryptionNote: "Encrypted in transit on WhatsApp",
  }),
  conv({
    id: "simulator:design-team",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "design-team",
    platformId: "slack",
    platformName: "Slack",
    title: "Design Team",
    initials: "DT",
    tone: "plum",
    subtitle: "Slack · group",
    kind: "group",
    unread: 4,
    priority: true,
    groupLabel: "Today",
    lastPreview: "Sofia: tokens v1.0 are live in the Theme Studio",
    lastAtLabel: "10:12",
    sortKey: 80,
  }),
  conv({
    id: "simulator:sofia",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "sofia",
    platformId: "email",
    platformName: "Email",
    title: "Sofia Ribeiro",
    initials: "SR",
    tone: "mint",
    subtitle: "Email · Brand Lead, Lisbon",
    unread: 1,
    groupLabel: "Today",
    lastPreview: "Re: handoff — thank you, this is exactly the calm direction we wanted.",
    lastAtLabel: "09:31",
    sortKey: 70,
    encryptionNote: "Delivered over IMAP",
  }),
  conv({
    id: "simulator:tiago",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "tiago",
    platformId: "telegram",
    platformName: "Telegram",
    title: "Tiago Almeida",
    initials: "TA",
    tone: "sky",
    subtitle: "Telegram · online",
    online: true,
    unread: 1,
    priority: true,
    groupLabel: "Today",
    lastPreview: "Push is green — build 0.1.0 is ready to look at.",
    lastAtLabel: "09:02",
    sortKey: 60,
  }),
  conv({
    id: "simulator:marta",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "marta",
    platformId: "email",
    platformName: "Email",
    title: "Marta Lopes",
    initials: "ML",
    tone: "berry",
    subtitle: "Email",
    unread: 0,
    groupLabel: "Yesterday",
    lastPreview: "Invoice attachments are in the shared folder.",
    lastAtLabel: "Yesterday",
    sortKey: 50,
  }),
  conv({
    id: "simulator:ines",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "ines",
    platformId: "signal",
    platformName: "Signal",
    title: "Inês Costa",
    initials: "IC",
    tone: "sky",
    subtitle: "Signal · online",
    online: true,
    unread: 0,
    groupLabel: "Yesterday",
    lastPreview: "Call notes are with you — nothing sensitive in them.",
    lastAtLabel: "Yesterday",
    sortKey: 40,
    encryptionNote: "Encrypted on Signal",
  }),
  conv({
    id: "simulator:joao",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "joao",
    platformId: "instagram",
    platformName: "Instagram",
    title: "João Pereira",
    initials: "JP",
    tone: "berry",
    subtitle: "Instagram",
    unread: 0,
    groupLabel: "Earlier",
    lastPreview: "Sent the studio photos.",
    lastAtLabel: "Mon",
    sortKey: 30,
  }),
  conv({
    id: "simulator:arquivo",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "arquivo",
    platformId: "strawberry",
    platformName: "Strawberry",
    title: "Arquivo pessoal",
    initials: "AP",
    tone: "plum",
    subtitle: "Strawberry · só para ti",
    unread: 0,
    archived: true,
    groupLabel: "Earlier",
    lastPreview: "Ideias para o lançamento.",
    lastAtLabel: "Mon",
    sortKey: 20,
  }),
];

function msg(
  conversationId: string,
  id: string,
  side: "in" | "out",
  text: string,
  atLabel: string,
  status: Message["status"],
  extra?: Partial<Message>,
): Message {
  return {
    id,
    conversationId,
    side,
    authorName: side === "in" ? "Ana Martins" : "Marina Silva",
    text,
    atLabel,
    status,
    ...extra,
  };
}

export const SEED_MESSAGES: Record<string, Message[]> = {
  "simulator:ana": [
    msg("simulator:ana", "a1", "in", "Hey Marina! The brand team loved the new direction. The berry gradient feels so much calmer than what we had before.", "10:42", "received"),
    msg("simulator:ana", "a2", "out", "That's great to hear! I'm polishing the last screens now — I'll send everything over today.", "10:44 · Delivered", "delivered"),
    msg("simulator:ana", "a3", "in", "Perfect. Could you also include the dark-theme tokens and button states in the handoff?", "10:45", "received"),
    msg("simulator:ana", "a4", "in", "Amazing — could you send the final files today?", "10:46", "received"),
  ],
  "simulator:design-team": [
    msg("simulator:design-team", "d1", "in", "Morning all — Kitchen Sink sidebar is the one we ship. Email keeps its 3rd column.", "09:58", "received", { authorName: "Sofia Ribeiro" }),
    msg("simulator:design-team", "d2", "out", "Agreed. I'll extract Sidebar, NavItem and ConversationRow as real components this week.", "10:04 · Delivered", "delivered"),
    msg("simulator:design-team", "d3", "in", "tokens v1.0 are live in the Theme Studio", "10:12", "received", { authorName: "Sofia Ribeiro" }),
  ],
  "simulator:sofia": [
    msg("simulator:sofia", "s1", "in", "Re: handoff — thank you, this is exactly the calm direction we wanted. One note: keep the sidebar dark in both themes.", "09:31", "received", { authorName: "Sofia Ribeiro" }),
  ],
  "simulator:tiago": [
    msg("simulator:tiago", "t1", "in", "Push is green — build 0.1.0 is ready to look at.", "09:02", "received", { authorName: "Tiago Almeida" }),
  ],
  "simulator:marta": [
    msg("simulator:marta", "m1", "in", "Invoice attachments are in the shared folder.", "Yesterday", "received", { authorName: "Marta Lopes" }),
  ],
  "simulator:ines": [
    msg("simulator:ines", "i1", "in", "Call notes are with you — nothing sensitive in them.", "Yesterday", "received", { authorName: "Inês Costa" }),
  ],
  "simulator:joao": [
    msg("simulator:joao", "j1", "in", "Sent the studio photos.", "Monday", "received", { authorName: "João Pereira" }),
  ],
  "simulator:arquivo": [
    msg("simulator:arquivo", "p1", "out", "Ideias para o lançamento: demo ao vivo, sem screenshots estáticos.", "Monday · Delivered", "delivered"),
  ],
};

const AUTO_REPLIES: Record<string, string[]> = {
  ana: [
    "Already on it — you'll have everything before 5pm.",
    "Perfect, thank you! I'll review as soon as it lands.",
    "Got it. Adding it to the handoff now.",
  ],
  default: [
    "Recebido — obrigado!",
    "Perfeito, falo já contigo sobre isso.",
    "Combinado. 👍",
  ],
};

export class SimulatorAdapter implements ProviderAdapter {
  readonly providerId = SIMULATOR_PROVIDER_ID;
  readonly capabilities = BASE_CAPS;
  private handlers = new Set<(event: ProviderEvent) => void>();
  private replyIndex = new Map<string, number>();

  async listConversations(): Promise<Conversation[]> {
    return SEED_CONVERSATIONS;
  }

  async listMessages(conversationId: string): Promise<Message[]> {
    return SEED_MESSAGES[conversationId] ?? [];
  }

  async sendMessage(conversationId: string, input: SendInput): Promise<Message> {
    const message: Message = {
      id: `sim-out-${Date.now()}`,
      conversationId,
      side: "out",
      authorName: "Marina Silva",
      text: input.text,
      atLabel: "Sending…",
      status: "sending",
      replyTo: input.replyTo,
      attachments: input.attachments,
    };
    const externalId = conversationId.split(":")[1] ?? "default";
    window.setTimeout(() => {
      this.emit({
        type: "message.updated",
        conversationId,
        message: { ...message, status: "delivered", atLabel: "Delivered" },
      });
      this.emit({ type: "typing", conversationId, typing: true });
      window.setTimeout(() => {
        this.emit({ type: "typing", conversationId, typing: false });
        const pool = AUTO_REPLIES[externalId] ?? AUTO_REPLIES.default;
        const idx = this.replyIndex.get(externalId) ?? 0;
        this.replyIndex.set(externalId, idx + 1);
        const title = SEED_CONVERSATIONS.find((c) => c.id === conversationId)?.title ?? "Mensagem";
        this.emit({
          type: "message.created",
          conversationId,
          message: {
            id: `sim-in-${Date.now()}`,
            conversationId,
            side: "in",
            authorName: title,
            text: pool[idx % pool.length],
            atLabel: "now",
            status: "received",
          },
        });
      }, 1100);
    }, 900);
    return message;
  }

  async editMessage(_messageId: string, _text: string): Promise<void> {}
  async deleteMessage(): Promise<void> {}
  async reactToMessage(): Promise<void> {}

  subscribe(handler: (event: ProviderEvent) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }
  // (sem onReconnect: o simulador nunca perde a ligação)

  private emit(event: ProviderEvent) {
    this.handlers.forEach((h) => h(event));
  }
}

export const simulatorAdapter = new SimulatorAdapter();
