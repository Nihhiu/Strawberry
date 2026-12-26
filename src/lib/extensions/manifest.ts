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
/** Tipo de extensão: providers criam contas/servidores; theme/ui ficam para o futuro. */
export type ExtensionKind = "provider" | "theme" | "ui";

const AUTH_TYPES: ExtensionAuthType[] = ["none", "apiKey", "oauth2", "qr", "cookies", "usernamePassword"];
const EXTENSION_KINDS: ExtensionKind[] = ["provider", "theme", "ui"];
const DEFAULT_ENDPOINT = "http://127.0.0.1:8787";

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
  /** Ausente = "provider" (extensão que disponibiliza contas/servidor). */
  kind?: ExtensionKind;
  platform: {
    name: string;
    color: string;
    /**
     * Logotipo incluído na extensão: caminho relativo (ex.: "icon.svg") ou
     * data URL / URL https para catálogos remotos. Sem isto a UI usa um
     * círculo na cor da plataforma com as iniciais.
     */
    icon?: string;
  };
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
  if (m.kind !== undefined && !EXTENSION_KINDS.includes(m.kind as ExtensionKind)) {
    errors.push("kind inválido (provider|theme|ui).");
  }
  let platformIcon: string | undefined;
  if (platform.icon !== undefined) {
    if (typeof platform.icon !== "string") {
      errors.push("platform.icon tem de ser texto (ex.: \"icon.svg\").");
    } else {
      const icon = platform.icon.trim();
      if (icon.length > 200_000) {
        errors.push("platform.icon demasiado grande (máx. 200 KB).");
      } else if (icon) {
        const isData = /^data:image\/(svg\+xml|png|jpeg|webp);base64,/i.test(icon);
        const isHttp = /^https?:\/\//i.test(icon);
        const isRelativeFile = /^[a-z0-9][a-z0-9._-]*\.(svg|png|jpe?g|webp)$/i.test(icon) && !icon.includes("..");
        if (!isData && !isHttp && !isRelativeFile) {
          errors.push("platform.icon inválido (icon.svg/png ou data URL de imagem).");
        } else {
          platformIcon = icon;
        }
      }
    }
  }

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
      kind: (m.kind as ExtensionKind | undefined) ?? "provider",
      platform: {
        name: platformName,
        color: typeof platform.color === "string" ? platform.color : "#FF2D55",
        ...(platformIcon ? { icon: platformIcon } : {}),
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

/**
 * Extensão instalada: só a definição (manifesto). As contas — instâncias de
 * uma extensão provider, com sessão/processo/endpoint próprios — vivem no
 * store (`accounts`). `endpoint`/`enabled` do formato antigo são migrados
 * para uma conta com o mesmo id da extensão.
 */
export interface InstalledExtension {
  manifest: ExtensionManifest;
}

/** Extensões provider são as que disponibilizam contas/servidor. */
export function isProviderExtension(manifest: ExtensionManifest): boolean {
  return (manifest.kind ?? "provider") === "provider";
}

/** Verdadeiro por omissão quando o manifesto não traz endpoint. */
export const DEFAULT_EXTENSION_ENDPOINT = DEFAULT_ENDPOINT;

/**
 * Extensões provider pré-instaladas (instaladas pelo utilizador via
 * "Adicionar extensão"). Manter em sincronia com bridges/<plataforma>/manifest.json.
 */
export const WHATSAPP_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.whatsapp",
  name: "WhatsApp",
  version: "0.1.0",
  description:
    "WhatsApp chats extension. In WhatsApp, go to Settings → Linked Devices and scan the QR code shown in Strawberry. Experimental — unofficial automation may put your account at risk.",
  kind: "provider",
  platform: { name: "WhatsApp", color: "#25D366", icon: "icon.svg" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8791",
  localBridgeDir: "bridges/whatsapp",
  capabilities: ["sendText", "media", "reactions", "reply", "edit", "delete", "typing", "readReceipts", "groups"],
  auth: { type: "qr", fields: [] },
  permissions: ["network:127.0.0.1", "network:web.whatsapp.com"],
  protocol: "bridge/1.1",
  sessionDirHint: ".strawberry-bridges/sessions/",
};

export const SIGNAL_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.signal",
  name: "Signal",
  version: "0.1.0",
  description:
    "Signal chats extension. In Signal, go to Associated Devices (Linked Devices) and scan the QR code shown in Strawberry. Needs signal-cli 0.14+ and Java 25 on your computer.",
  kind: "provider",
  platform: { name: "Signal", color: "#3A76F0", icon: "icon.svg" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8792",
  localBridgeDir: "bridges/signal",
  capabilities: ["sendText", "media", "reactions", "reply", "edit", "delete", "typing", "readReceipts", "groups"],
  auth: { type: "qr", fields: [] },
  permissions: ["network:127.0.0.1"],
  protocol: "bridge/1.1",
  sessionDirHint: ".strawberry-bridges/sessions/",
  // Coincide com o MAX_IMAGE_BYTES de bridges/signal/server.mjs.
  limits: { imageBytes: 10 * 1024 * 1024 },
};

export const INSTAGRAM_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.instagram",
  name: "Instagram",
  version: "0.1.0",
  description:
    "Instagram DMs extension. Copy the sessionid cookie from instagram.com (DevTools → Application → Cookies) and paste it into Strawberry. Unofficial — may break when Instagram changes and could put your account at risk.",
  kind: "provider",
  platform: { name: "Instagram", color: "#E1306C", icon: "icon.svg" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8793",
  localBridgeDir: "bridges/instagram",
  capabilities: ["sendText"],
  auth: { type: "cookies", fields: [{ key: "cookie", label: "Cookie de sessão (instagram.com)", secret: true }] },
  permissions: ["network:127.0.0.1", "network:www.instagram.com"],
  protocol: "bridge/1.1",
  sessionDirHint: ".strawberry-bridges/sessions/",
};

export const MESSENGER_MANIFEST: ExtensionManifest = {
  id: "com.strawberry.messenger",
  name: "Messenger",
  version: "0.1.0",
  description:
    "Messenger extension (work in progress). Copy the c_user and xs cookies from messenger.com (DevTools → Application → Cookies) and paste them into Strawberry — chats and sending aren't available yet.",
  kind: "provider",
  platform: { name: "Messenger", color: "#0084FF", icon: "icon.svg" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: "http://127.0.0.1:8794",
  localBridgeDir: "bridges/messenger",
  capabilities: ["sendText"],
  auth: { type: "cookies", fields: [{ key: "cookie", label: "Cookie de sessão (messenger.com)", secret: true }] },
  permissions: ["network:127.0.0.1", "network:www.messenger.com"],
  protocol: "bridge/1.1",
  sessionDirHint: ".strawberry-bridges/sessions/",
};

/** Extensões disponíveis para instalar (Signal, WhatsApp, Instagram, Messenger). */
export const BUILTIN_MANIFESTS: ExtensionManifest[] = [
  WHATSAPP_MANIFEST,
  SIGNAL_MANIFEST,
  INSTAGRAM_MANIFEST,
  MESSENGER_MANIFEST,
];

export function builtinInstalled(manifest: ExtensionManifest): InstalledExtension {
  return { manifest };
}