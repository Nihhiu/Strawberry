import { ALL_CAPABILITIES, type Capability } from "../providers/types.ts";

/**
 * Manifesto de extensão Strawberry (`.strawberry-extension`).
 *
 * Uma extensão declara: quem é, como fala connosco (bridge HTTP/SSE ou
 * sidecar executado pelo core), que capabilities expõe e que
 * permissões pede. A validação aqui é a primeira barreira — a UI pede
 * confirmação explícita destas permissões antes de ativar.
 */

export type ExtensionTransport = "bridge" | "sidecar";
export type ExtensionAuthType = "none" | "apiKey" | "oauth2" | "qr" | "cookies" | "usernamePassword";

const AUTH_TYPES: ExtensionAuthType[] = ["none", "apiKey", "oauth2", "qr", "cookies", "usernamePassword"];

export interface AuthField {
  key: string;
  label: string;
  secret?: boolean;
  placeholder?: string;
}

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  platform: { name: string; color: string };
  transport: ExtensionTransport;
  /**
   * URL base HTTP. Bridge externa: é o único transporte. Sidecar gerido:
   * usado só no browser/dev (hub); no desktop o núcleo fala stdio (M2).
   */
  endpoint?: string;
  /**
   * Pasta (relativa à raiz do projeto) com o `server.mjs` da bridge local que
   * o núcleo pode arrancar/parar. Declarar isto no manifesto é o contrato que
   * permite à app iniciar a bridge ao ligar a extensão e pará-la ao desligar
   * — sem código específico da plataforma no núcleo. Ausente = bridge gerida
   * externamente (a app apenas liga ao `endpoint`).
   */
  localBridgeDir?: string;
  entrypoint?: string;
  capabilities: Capability[];
  auth: { type: ExtensionAuthType; fields: AuthField[] };
  permissions: string[];
  /** Versão do protocolo bridge (ex.: "bridge/1.1" com fluxo de login /auth/*). */
  protocol?: string;
  /**
   * Onde a bridge guarda a sua sessão local (fora da app). Mostrado na
   * confirmação de remoção: a app não apaga esta pasta (Fase Rust fá-lo-á).
   */
  sessionDirHint?: string;
  /**
   * Limites de conteúdo aceites pela bridge, em bytes. Hoje só imagens:
   * acima de `limits.imageBytes` a app comprime a imagem antes do envio.
   * Ausente = default da app (10 MiB); a bridge continua a validar o
   * tamanho final (pode rejeitar; o erro aparece na bolha falhada).
   */
  limits?: { imageBytes?: number };
}

const ID_RE = /^[a-z0-9][a-z0-9.-]+$/i;

export function validateManifest(raw: unknown): { manifest: ExtensionManifest | null; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== "object" || raw === null) {
    return { manifest: null, errors: ["O manifesto tem de ser um objeto JSON."] };
  }
  const m = raw as Record<string, unknown>;
  const str = (k: string) => (typeof m[k] === "string" ? (m[k] as string) : "");

  if (!ID_RE.test(str("id"))) errors.push("id em falta ou inválido (ex.: com.exemplo.whatsapp).");
  if (!str("name")) errors.push("name em falta.");
  if (!str("version")) errors.push("version em falta.");
  const transport = str("transport") || "bridge";
  if (transport !== "bridge" && transport !== "sidecar") errors.push("transport tem de ser 'bridge' ou 'sidecar'.");

  const platform = (typeof m.platform === "object" && m.platform !== null ? m.platform : {}) as Record<string, unknown>;
  const platformName = typeof platform.name === "string" && platform.name ? platform.name : "";
  if (!platformName) errors.push("platform.name em falta.");

  const capsRaw = Array.isArray(m.capabilities) ? (m.capabilities as unknown[]) : [];
  const capabilities = capsRaw.filter((c): c is Capability =>
    typeof c === "string" && (ALL_CAPABILITIES as string[]).includes(c),
  );
  if (capabilities.length === 0) errors.push("capabilities vazia ou inválida.");
  if (capsRaw.length !== capabilities.length) errors.push("capabilities contém valores desconhecidos.");

  const authRaw = (typeof m.auth === "object" && m.auth !== null ? m.auth : {}) as Record<string, unknown>;
  const authType = (typeof authRaw.type === "string" ? authRaw.type : "none") as ExtensionAuthType;
  if (!AUTH_TYPES.includes(authType)) errors.push("auth.type inválido (none|apiKey|oauth2|qr|cookies|usernamePassword).");
  const authFields = Array.isArray(authRaw.fields)
    ? (authRaw.fields as unknown[]).filter(
        (f): f is AuthField =>
          typeof f === "object" && f !== null &&
          typeof (f as AuthField).key === "string" && typeof (f as AuthField).label === "string",
      )
    : [];

  const endpoint = typeof m.endpoint === "string" ? m.endpoint : "";
  if (transport === "bridge" && endpoint) {
    try {
      const url = new URL(endpoint);
      if (!/^https?:$/.test(url.protocol)) errors.push("endpoint tem de ser http(s).");
    } catch {
      errors.push("endpoint inválido (ex.: http://127.0.0.1:8787).");
    }
  }
  if (transport === "sidecar" && typeof m.entrypoint !== "string") {
    errors.push("Extensão sidecar precisa de entrypoint (executado numa fase seguinte).");
  }

  const localBridgeDir = typeof m.localBridgeDir === "string" ? m.localBridgeDir.replace(/\\/g, "/") : "";
  if (localBridgeDir) {
    const segments = localBridgeDir.split("/").filter(Boolean);
    if (
      localBridgeDir.startsWith("/") ||
      /^[a-z]:/i.test(localBridgeDir) ||
      segments.includes("..") ||
      segments.length === 0
    ) {
      errors.push("localBridgeDir tem de ser um caminho relativo dentro do projeto (sem '..' nem unidades).");
    }
  }

  let limits: { imageBytes?: number } | undefined;
  if (m.limits !== undefined) {
    if (typeof m.limits !== "object" || m.limits === null || Array.isArray(m.limits)) {
      errors.push('limits tem de ser um objeto (ex.: { "imageBytes": 10485760 }).');
    } else {
      const limitsRaw = m.limits as Record<string, unknown>;
      const imageBytes = limitsRaw.imageBytes;
      limits = {};
      if (imageBytes !== undefined) {
        if (
          typeof imageBytes !== "number" ||
          !Number.isInteger(imageBytes) ||
          imageBytes <= 0
        ) {
          errors.push("limits.imageBytes tem de ser um inteiro positivo (bytes).");
        } else {
          limits.imageBytes = imageBytes;
        }
      }
    }
  }

  if (errors.length > 0) return { manifest: null, errors };

  return {
    manifest: {
      id: str("id"),
      name: str("name"),
      version: str("version"),
      description: str("description") || undefined,
      platform: {
        name: platformName,
        color: typeof platform.color === "string" ? platform.color : "#FF2D55",
      },
      transport: transport as ExtensionTransport,
      endpoint: endpoint || undefined,
      localBridgeDir: localBridgeDir || undefined,
      entrypoint: typeof m.entrypoint === "string" ? m.entrypoint : undefined,
      capabilities,
      auth: { type: authType, fields: authFields },
      permissions: Array.isArray(m.permissions)
        ? (m.permissions as unknown[]).filter((p): p is string => typeof p === "string")
        : [],
      protocol: typeof m.protocol === "string" ? m.protocol : undefined,
      sessionDirHint: typeof m.sessionDirHint === "string" ? m.sessionDirHint : undefined,
      ...(limits ? { limits } : {}),
    },
    errors: [],
  };
}

export interface InstalledExtension {
  manifest: ExtensionManifest;
  endpoint: string;
  enabled: boolean;
  connected: boolean;
  error?: string;
  /**
   * Ligação remota (M3b): endpoint fora de localhost — a bridge não corre
   * como processo local (sem stdio/hub); fala-se HTTP+token com o endpoint
   * tal como está (PC/VPS/LAN do utilizador). Definido automaticamente ao
   * trocar o endpoint para um host não-local (ver setExtensionEndpoint).
   * O token associado NÃO é persistido (só em memória — ver store.ts).
   */
  remote?: boolean;
}

/**
 * Bridges reais da Fase 2 (correm como processos externos do utilizador;
 * os segredos vivem apenas no ambiente do processo da bridge — nunca
 * no manifesto nem no localStorage da app). Manter em sincronia com
 * bridges/<plataforma>/manifest.json.
 */
export const TELEGRAM_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.telegram",
  name: "Telegram (bot)",
  version: "1.0.0",
  description:
    "Bot API oficial. Corre bridges/telegram-bot com TELEGRAM_BOT_TOKEN=<token do @BotFather>. Fala como bot, não como a tua conta pessoal.",
  platform: { name: "Telegram", color: "#2AABEE" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8788",
  localBridgeDir: "bridges/telegram-bot",
  capabilities: ["sendText", "media", "reactions", "reply", "edit", "delete", "groups"],
  auth: {
    type: "apiKey",
    fields: [{ key: "token", label: "Token do bot (@BotFather)", secret: true, placeholder: "123456:ABC-DEF..." }],
  },
  permissions: ["network:127.0.0.1", "network:api.telegram.org"],
};

export const MATRIX_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.matrix",
  name: "Matrix",
  version: "1.0.0",
  description:
    "Client-Server API v3. Corre bridges/matrix com MATRIX_USER_ID e MATRIX_ACCESS_TOKEN (ou MATRIX_PASSWORD).",
  platform: { name: "Matrix", color: "#0DBD8B" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8789",
  localBridgeDir: "bridges/matrix",
  capabilities: ["sendText", "media", "reactions", "reply", "edit", "delete", "typing", "groups"],
  auth: {
    type: "usernamePassword",
    fields: [
      { key: "homeserver", label: "Homeserver", placeholder: "https://matrix.org" },
      { key: "userId", label: "User ID", placeholder: "@marina:matrix.org" },
      { key: "accessToken", label: "Access token", secret: true, placeholder: "syt_..." },
      { key: "password", label: "Password (alternativa ao token)", secret: true },
    ],
  },
  permissions: ["network:127.0.0.1", "network:matrix.org"],
};

export const EMAIL_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.email",
  name: "Email (IMAP)",
  version: "1.0.0",
  description:
    "IMAP/SMTP da tua conta. Corre bridges/email (npm install) com IMAP_HOST, IMAP_USER e IMAP_PASS. Segredos vivem só no processo da bridge.",
  platform: { name: "Email", color: "#E8A33D" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8790",
  localBridgeDir: "bridges/email",
  capabilities: ["sendText", "media", "reply"],
  auth: {
    type: "usernamePassword",
    fields: [
      { key: "imapHost", label: "Servidor IMAP", placeholder: "imap.gmail.com" },
      { key: "imapUser", label: "Email", placeholder: "voce@gmail.com" },
      { key: "imapPass", label: "Password / app-password", secret: true },
    ],
  },
  permissions: ["network:127.0.0.1", "network:imap (configurado na bridge)"],
};

/** Exemplo pronto a copiar/importar (bridge incluída em samples/echo-bridge). */
export const ECHO_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.echo",
  name: "Echo Bridge (exemplo)",
  version: "1.0.0",
  description: "Bridge de referência: ecoa cada mensagem. Corre samples/echo-bridge e liga aqui.",
  platform: { name: "Echo", color: "#FF8FA3" },
  transport: "bridge",
  endpoint: "http://127.0.0.1:8787",
  localBridgeDir: "samples/echo-bridge",
  capabilities: ["sendText", "media", "reply", "typing", "edit", "reactions", "delete", "search"],
  auth: { type: "none", fields: [] },
  permissions: ["network:127.0.0.1"],
};

export const WHATSAPP_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.whatsapp",
  name: "WhatsApp (experimental)",
  version: "0.1.0",
  description:
    "Sessão pessoal via Baileys (protocolo WhatsApp Web). Login por QR na app. Corre bridges/whatsapp (npm install). Risco de banimento por automação não-oficial —experimental.",
  platform: { name: "WhatsApp", color: "#25D366" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8791",
  localBridgeDir: "bridges/whatsapp",
  capabilities: ["sendText", "media", "reactions", "reply", "edit", "delete", "typing", "readReceipts", "groups"],
  auth: { type: "qr", fields: [] },
  permissions: ["network:127.0.0.1", "network:web.whatsapp.com"],
  protocol: "bridge/1.1",
  sessionDirHint: "bridges/whatsapp/session/",
};

export const SIGNAL_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.signal",
  name: "Signal (experimental)",
  version: "0.1.0",
  description:
    "Via signal-cli >= 0.14 local (modo jsonRpc). Login por QR de dispositivo na app. Experimental.",
  platform: { name: "Signal", color: "#3A76F0" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8792",
  localBridgeDir: "bridges/signal",
  capabilities: ["sendText", "media", "reactions", "reply", "edit", "delete", "typing", "readReceipts", "groups"],
  auth: { type: "qr", fields: [] },
  permissions: ["network:127.0.0.1", "network:signal daemon local"],
  protocol: "bridge/1.1",
  sessionDirHint: "pasta de dados do signal-cli",
  // Coincide com o MAX_IMAGE_BYTES de bridges/signal/server.mjs.
  limits: { imageBytes: 10 * 1024 * 1024 },
};

export const INSTAGRAM_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.instagram",
  name: "Instagram (experimental)",
  version: "0.1.0",
  description:
    "DMs via API web não-oficial com cookie de sessão. Corre bridges/instagram e cola o cookie na app. Pode partir com mudanças da Meta; risco de checkpoint/banimento.",
  platform: { name: "Instagram", color: "#E1306C" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8793",
  localBridgeDir: "bridges/instagram",
  capabilities: ["sendText"],
  auth: { type: "cookies", fields: [{ key: "cookie", label: "Cookie de sessão (instagram.com)", secret: true }] },
  permissions: ["network:127.0.0.1", "network:www.instagram.com"],
  protocol: "bridge/1.1",
  sessionDirHint: "bridges/instagram/session/",
};

export const MESSENGER_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.messenger",
  name: "Messenger (spike)",
  version: "0.1.0",
  description:
    "Spike experimental: sessão por cookie guardada localmente, mas o upstream do Messenger ainda não está validado — envio/resposta devolvem 501. Corre bridges/messenger.",
  platform: { name: "Messenger", color: "#E1306C" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8794",
  localBridgeDir: "bridges/messenger",
  capabilities: ["sendText"],
  auth: { type: "cookies", fields: [{ key: "cookie", label: "Cookie de sessão (messenger.com)", secret: true }] },
  permissions: ["network:127.0.0.1", "network:www.messenger.com"],
  protocol: "bridge/1.1",
  sessionDirHint: "bridges/messenger/session/",
};

/** Extensões pré-instaladas (desligadas por defeito; o utilizador liga cada bridge). */
export const BUILTIN_MANIFESTS: ExtensionManifest[] = [
  TELEGRAM_MANIFEST,
  MATRIX_MANIFEST,
  EMAIL_MANIFEST,
  WHATSAPP_MANIFEST,
  SIGNAL_MANIFEST,
  INSTAGRAM_MANIFEST,
  MESSENGER_MANIFEST,
  ECHO_MANIFEST,
];

export function builtinInstalled(manifest: ExtensionManifest): InstalledExtension {
  return {
    manifest,
    endpoint: manifest.endpoint ?? "http://127.0.0.1:8787",
    enabled: false,
    connected: false,
  };
}
