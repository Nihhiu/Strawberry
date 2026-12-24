/**
 * Código de pairing de bridge remota (M3b): um texto colável que carrega
 * endpoint (+ token opcional, + id da extensão) para ligar a uma bridge
 * HTTP remota — ex.: bridge a correr no PC/VPS do utilizador, acessível
 * pelo telemóvel (Android) ou por outro desktop.
 *
 * Formatos aceites (simples de gerar à mão, por QR futuro ou por outra app):
 * 1. JSON:      {"endpoint":"https://…","token":"…","id":"com.exemplo.x"}
 * 2. URL:       strawberry://pair?endpoint=https%3A%2F%2F…&token=…&id=…
 * 3. Endpoint só (http(s)://…), sem token.
 *
 * O token NUNCA é persistido: quem consome isto guarda-o só em memória de
 * runtime (`setBridgeToken` em store.ts). Este módulo é lógica pura, sem
 * React nem Tauri, para ser testável isoladamente.
 */

export interface PairingCode {
  endpoint: string;
  token?: string;
  /** Id da extensão a que o código se destina; ausente = a que estiver aberta na UI. */
  id?: string;
}

export type PairingError =
  | "empty"
  | "invalid-json"
  | "invalid-url"
  | "missing-endpoint"
  | "invalid-endpoint";

export type PairingResult = { code: PairingCode } | { error: PairingError };

function cleanEndpoint(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}

function cleanField(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value.trim();
  return clean || undefined;
}

export function parsePairingCode(text: string): PairingResult {
  const trimmed = text.trim();
  if (!trimmed) return { error: "empty" };

  // 1) JSON colado de outra app / gerado por buildPairingCode.
  if (trimmed.startsWith("{")) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return { error: "invalid-json" };
    }
    if (typeof raw !== "object" || raw === null) return { error: "invalid-json" };
    const obj = raw as Record<string, unknown>;
    const endpointRaw = cleanField(obj.endpoint) ?? cleanField(obj.url);
    if (!endpointRaw) return { error: "missing-endpoint" };
    const endpoint = cleanEndpoint(endpointRaw);
    if (!endpoint) return { error: "invalid-endpoint" };
    return {
      code: {
        endpoint,
        token: cleanField(obj.token),
        id: cleanField(obj.id),
      },
    };
  }

  // 2) URL strawberry://pair?endpoint=…&token=…&id=… (formato de QR futuro).
  if (trimmed.startsWith("strawberry://")) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return { error: "invalid-url" };
    }
    const endpointRaw = url.searchParams.get("endpoint")?.trim();
    if (!endpointRaw) return { error: "missing-endpoint" };
    const endpoint = cleanEndpoint(endpointRaw);
    if (!endpoint) return { error: "invalid-endpoint" };
    return {
      code: {
        endpoint,
        token: cleanField(url.searchParams.get("token") ?? undefined),
        id: cleanField(url.searchParams.get("id") ?? undefined),
      },
    };
  }

  // 3) Endpoint http(s) só, sem metadados.
  const endpoint = cleanEndpoint(trimmed);
  if (!endpoint) return { error: "invalid-endpoint" };
  return { code: { endpoint } };
}

/** Serializa um pairing como JSON colável (e futuro conteúdo de QR). */
export function buildPairingCode(code: PairingCode): string {
  return JSON.stringify({
    endpoint: code.endpoint,
    ...(code.token ? { token: code.token } : {}),
    ...(code.id ? { id: code.id } : {}),
  });
}

/**
 * Endpoints locais = bridges geridas (stdio no desktop, hub no browser).
 * Qualquer outro host torna a ligação remota (HTTP+token, sem processo
 * local): é o que distingue "bridge minha neste PC" de "bridge no VPS".
 */
const LOCAL_HOSTNAMES = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function isLocalEndpoint(endpoint: string): boolean {
  try {
    return LOCAL_HOSTNAMES.has(new URL(endpoint).hostname.toLowerCase());
  } catch {
    return true; // endpoint inválido: não inventar um modo remoto
  }
}

export function isRemoteEndpoint(endpoint: string): boolean {
  return !isLocalEndpoint(endpoint);
}
