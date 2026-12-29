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
// `block` (Bridge v1.8) exige um provider real: o simulador não bloqueia
// contactos, por isso não anuncia a capability (evita ação morta na ficha).
const BASE_CAPS = ALL_CAPABILITIES.filter((cap) => cap !== "block");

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
    // O sortKey das sementes é uma escala demo (10..90): converter para epoch
    // recente (ordem preservada) para as conversas caírem na janela do Inbox.
    sortKey: Date.now() - (1000 - partial.sortKey) * 60_000,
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
    subtitle: "Brand Director, Lisbon",
    online: true,
    unread: 2,
    priority: true,
    groupLabel: "Today",
    lastPreview: "Amazing — could you send the final files today?",
    lastAtLabel: "10:46",
    sortKey: 90,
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
    kind: "group",
    // Membros do grupo: ids iguais ao `externalId` das DMs correspondentes
    // (é o que permite clicar num membro e saltar para a conversa direta).
    members: [
      { id: "marina", name: "Marina Silva", initials: "MS", tone: "peach", role: "owner", isSelf: true },
      { id: "sofia", name: "Sofia Ribeiro", initials: "SR", tone: "mint", role: "admin" },
      { id: "tiago", name: "Tiago Almeida", initials: "TA", tone: "sky" },
      { id: "marta", name: "Marta Lopes", initials: "ML", tone: "berry" },
      { id: "ines", name: "Inês Costa", initials: "IC", tone: "sky" },
    ],
    description: "Design system, handoff e tokens — o canal onde o Kitchen Sink se decide.",
    unread: 4,
    priority: true,
    groupLabel: "Today",
    lastPreview: "Sofia: tokens v1.0 are live in the Theme Studio",
    lastAtLabel: "10:12",
    sortKey: 80,
  }),
  // Comunidade TNB (WhatsApp): 4 grupos ligados a uma comunidade-mãe.
  conv({
    id: "simulator:tnb-comunicados",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "tnb-comunicados",
    platformId: "whatsapp",
    platformName: "WhatsApp",
    title: "Comunicados",
    initials: "C",
    tone: "berry",
    kind: "group",
    space: {
      id: "simulator:tnb",
      title: "TNB",
      description: "Comunidade TNB — música, faixas e letras num só sítio.",
    },
    isSpaceAnnounce: true,
    description: "Comunicados oficiais da comunidade TNB.",
    members: [
      { id: "tnb-admin", name: "Admin TNB", initials: "AT", tone: "berry", role: "admin", isSelf: true },
      { id: "tiago", name: "Tiago Almeida", initials: "TA", tone: "sky" },
    ],
    unread: 1,
    groupLabel: "Today",
    lastPreview: "Novo álbum anunciado na comunidade.",
    lastAtLabel: "10:05",
    sortKey: 85,
  }),
  conv({
    id: "simulator:tnb-general",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "tnb-general",
    platformId: "whatsapp",
    platformName: "WhatsApp",
    title: "General",
    initials: "G",
    tone: "mint",
    kind: "group",
    space: {
      id: "simulator:tnb",
      title: "TNB",
      description: "Comunidade TNB — música, faixas e letras num só sítio.",
    },
    description: "Conversa geral da comunidade TNB.",
    members: [
      { id: "tiago", name: "Tiago Almeida", initials: "TA", tone: "sky" },
      { id: "marta", name: "Marta Lopes", initials: "ML", tone: "berry" },
      { id: "ines", name: "Inês Costa", initials: "IC", tone: "sky", isSelf: true },
    ],
    unread: 3,
    groupLabel: "Today",
    lastPreview: "Inês: ouviram a última faixa?",
    lastAtLabel: "09:58",
    sortKey: 84,
  }),
  conv({
    id: "simulator:tnb-audio",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "tnb-audio",
    platformId: "whatsapp",
    platformName: "WhatsApp",
    title: "Audio Tracks",
    initials: "AT",
    tone: "sky",
    kind: "group",
    space: {
      id: "simulator:tnb",
      title: "TNB",
      description: "Comunidade TNB — música, faixas e letras num só sítio.",
    },
    description: "Faixas de áudio partilhadas pela comunidade.",
    members: [
      { id: "marta", name: "Marta Lopes", initials: "ML", tone: "berry" },
      { id: "tiago", name: "Tiago Almeida", initials: "TA", tone: "sky", isSelf: true },
    ],
    unread: 0,
    groupLabel: "Today",
    lastPreview: "Marta: demo nova no drive.",
    lastAtLabel: "09:40",
    sortKey: 83,
  }),
  conv({
    id: "simulator:tnb-lyrics",
    providerId: SIMULATOR_PROVIDER_ID,
    externalId: "tnb-lyrics",
    platformId: "whatsapp",
    platformName: "WhatsApp",
    title: "Lyrics",
    initials: "L",
    tone: "mint",
    kind: "group",
    space: {
      id: "simulator:tnb",
      title: "TNB",
      description: "Comunidade TNB — música, faixas e letras num só sítio.",
    },
    description: "Letras, traduções e curiosidades das músicas.",
    members: [
      { id: "ines", name: "Inês Costa", initials: "IC", tone: "sky" },
      { id: "sofia", name: "Sofia Ribeiro", initials: "SR", tone: "mint", isSelf: true },
    ],
    unread: 2,
    groupLabel: "Today",
    lastPreview: "Inês: a letra do refrão é esta.",
    lastAtLabel: "09:12",
    sortKey: 82,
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
    subtitle: "iOS Engineer",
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
    subtitle: "Product Designer",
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
    subtitle: "Only you",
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

// Nota de voz de demonstração: WAV minúsculo/sample-rate baixo gerado em
// código (tom senoidal mono de 600 ms a 8 kHz, PCM 16-bit) para o player ter
// áudio real sem literais enormes no fonte. Picos acompanham a mesma
// envolvente usada no sinal, em 0..1.
function seedVoiceNote(): { url: string; waveform: number[]; durationMs: number; sizeBytes: number } {
  const durationMs = 600;
  const sampleRate = 8000;
  const samples = Math.round((durationMs / 1000) * sampleRate);
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  writeAscii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, samples * 2, true);
  const waveform: number[] = [];
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const envelope = 0.25 + 0.75 * Math.abs(Math.sin(t * Math.PI * 2 * 0.8));
    view.setInt16(44 + i * 2, Math.round(Math.sin(t * 2 * Math.PI * 440) * envelope * 0.5 * 32767), true);
    if (i % 200 === 0) waveform.push(Math.round(envelope * 100) / 100);
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return {
    url: `data:audio/wav;base64,${btoa(binary)}`,
    waveform,
    durationMs,
    sizeBytes: bytes.length,
  };
}

const SEED_VOICE = seedVoiceNote();

export const SEED_MESSAGES: Record<string, Message[]> = {
  "simulator:ana": [
    msg("simulator:ana", "a1", "in", "Hey Marina! The brand team loved the new direction. The berry gradient feels so much calmer than what we had before.", "10:42", "received"),
    msg("simulator:ana", "a2", "out", "That's great to hear! I'm polishing the last screens now — I'll send everything over today.", "10:44 · Delivered", "delivered"),
    msg("simulator:ana", "a3", "in", "Perfect. Could you also include the dark-theme tokens and button states in the handoff?", "10:45", "received"),
    msg("simulator:ana", "a-voice", "in", "", "10:45", "received", {
      attachments: [
        {
          name: "voice-note.wav",
          meta: `WAV · ${Math.max(1, Math.round(SEED_VOICE.sizeBytes / 1024))} KB`,
          kind: "voice",
          mimeType: "audio/wav",
          durationMs: SEED_VOICE.durationMs,
          waveform: SEED_VOICE.waveform,
          sizeBytes: SEED_VOICE.sizeBytes,
          url: SEED_VOICE.url,
        },
      ],
    }),
    msg("simulator:ana", "a4", "in", "Amazing — could you send the final files today?", "10:46", "received"),
  ],
  "simulator:design-team": [
    msg("simulator:design-team", "d1", "in", "Morning all — Kitchen Sink sidebar is the one we ship. Email keeps its 3rd column.", "09:58", "received", { authorName: "Sofia Ribeiro", authorId: "sofia" }),
    msg("simulator:design-team", "d2", "out", "Agreed. I'll extract Sidebar, NavItem and ConversationRow as real components this week.", "10:04", "read", { readBy: ["sofia", "tiago", "marta"] }),
    msg("simulator:design-team", "d3", "in", "tokens v1.0 are live in the Theme Studio", "10:12", "received", { authorName: "Sofia Ribeiro", authorId: "sofia" }),
  ],
  "simulator:tnb-comunicados": [
    msg("simulator:tnb-comunicados", "tc1", "in", "Novo álbum anunciado na comunidade — detalhes em breve no grupo General.", "10:05", "received", { authorName: "Admin TNB", authorId: "tnb-admin" }),
  ],
  "simulator:tnb-general": [
    msg("simulator:tnb-general", "tg1", "in", "Ouviram a última faixa? Está mesmo muito boa.", "09:58", "received", { authorName: "Inês Costa", authorId: "ines" }),
    msg("simulator:tnb-general", "tg2", "in", "Ouvi duas vezes seguidas. O refrão fica na cabeça.", "09:59", "received", { authorName: "Marta Lopes", authorId: "marta" }),
  ],
  "simulator:tnb-audio": [
    msg("simulator:tnb-audio", "ta1", "in", "Demo nova no drive — digam o que acham da mistura.", "09:40", "received", { authorName: "Marta Lopes", authorId: "marta" }),
  ],
  "simulator:tnb-lyrics": [
    msg("simulator:tnb-lyrics", "tl1", "in", "A letra do refrão é esta — confirmei com a fonte oficial.", "09:12", "received", { authorName: "Inês Costa", authorId: "ines" }),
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
      ts: Date.now(),
      status: "sending",
      replyTo: input.replyTo,
      attachments: input.attachments,
    };
    const externalId = conversationId.split(":")[1] ?? "default";
    const sent = new Date(message.ts ?? Date.now());
    const sentClock = `${String(sent.getHours()).padStart(2, "0")}:${String(sent.getMinutes()).padStart(2, "0")}`;
    const conversation = SEED_CONVERSATIONS.find((c) => c.id === conversationId);
    const isGroupConversation = conversation?.kind === "group";
    // Em grupos responde sempre um membro humano (Sofia), com o id de membro;
    // numa DM responde o contacto da conversa.
    const groupResponder = isGroupConversation
      ? (conversation?.members?.find((m) => m.id === "sofia") ??
        conversation?.members?.find((m) => !m.isSelf))
      : undefined;
    window.setTimeout(() => {
      this.emit({
        type: "message.updated",
        conversationId,
        message: { ...message, status: "delivered", atLabel: sentClock },
      });
      this.emit({ type: "typing", conversationId, typing: true });
      // Typing window long enough to actually see the indicator: the bubble
      // appears ~280 ms after typing=true (MOTION.typingDelayMs), so 1.1 s
      // left <1 s on screen — easily missed when testing the UI.
      window.setTimeout(() => {
        this.emit({ type: "typing", conversationId, typing: false });
        const pool = AUTO_REPLIES[externalId] ?? AUTO_REPLIES.default;
        const idx = this.replyIndex.get(externalId) ?? 0;
        this.replyIndex.set(externalId, idx + 1);
        this.emit({
          type: "message.created",
          conversationId,
          message: {
            id: `sim-in-${Date.now()}`,
            conversationId,
            side: "in",
            authorName:
              groupResponder?.name ?? conversation?.title ?? "Mensagem",
            ...(groupResponder ? { authorId: groupResponder.id } : {}),
            text: pool[idx % pool.length],
            atLabel: "now",
            ts: Date.now(),
            status: "received",
          },
        });
        if (groupResponder) {
          // Quem respondeu num grupo já tinha lido a mensagem: recibo de
          // leitura por membro, com atraso curto para se ver a animação.
          window.setTimeout(() => {
            this.emit({
              type: "message.updated",
              conversationId,
              message: {
                ...message,
                status: "read",
                atLabel: sentClock,
                readBy: [groupResponder.id],
              },
            });
          }, 1200);
        }
      }, 2800);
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
