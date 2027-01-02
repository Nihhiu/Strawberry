import type { AccountSyncError } from "./providers/types";

/**
 * Classificação honesta de falhas de sync de conversas (por conta).
 *
 * As bridges chegam à app por três vias com formatos de erro diferentes:
 * stdio (a rejeição do `invoke` Tauri é a string da mensagem da bridge — o
 * código/status estruturado perde-se no host), HTTP (mensagens
 * «Bridge 502 em /conversations» ou o detalhe `{error}` com o status no
 * fim) e objetos de erro com campos `message`/`code`/`status`. Este módulo
 * normaliza tudo para {@link AccountSyncError} sem inventar uma causa:
 * `session_expired` só quando há evidência (código `SESSION_EXPIRED`,
 * 401/403, ou palavras explícitas de sessão expirada/checkpoint/login);
 * tudo o resto é `sync_failed` genérico. É o caso do 502 do Messenger
 * («Messenger GraphQL 200: …»): falha de sync, sem prova de sessão morta.
 */

const MAX_MESSAGE_CHARS = 300;

function truncateMessage(message: string): string {
  const clean = message.replace(/\s+/g, " ").trim();
  if (clean.length <= MAX_MESSAGE_CHARS) return clean;
  return `${clean.slice(0, MAX_MESSAGE_CHARS - 1)}…`;
}

function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === "string") return obj.message;
    if (typeof obj.error === "string") return obj.error;
    if (obj.error && typeof obj.error === "object") {
      const nested = errorMessage(obj.error);
      if (nested) return nested;
    }
    if (typeof obj.detail === "string") return obj.detail;
    if (typeof obj.code === "string" && obj.code) return obj.code;
    return "";
  }
  return "";
}

/** Campo numérico de status (`status`/`statusCode`/`code` numérico ou "502"). */
function statusField(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const obj = error as Record<string, unknown>;
  for (const key of ["status", "statusCode", "code"]) {
    const value = obj[key];
    const num =
      typeof value === "number"
        ? value
        : typeof value === "string" && /^\d{3}$/.test(value.trim())
          ? Number(value.trim())
          : undefined;
    if (num !== undefined && Number.isInteger(num) && num >= 100 && num <= 599) return num;
  }
  return undefined;
}

/**
 * Status embutido no texto da mensagem, só com âncoras explícitas —
 * «Bridge 502 em …», «(Bridge 502 em …)», «HTTP 502», «status 502»,
 * «(502)» ou um número a abrir a mensagem. Um «GraphQL 200» não conta:
 * é o status upstream, não o da bridge, e não prova nada sobre a falha.
 */
function statusInMessage(message: string): number | undefined {
  const patterns = [
    /(?:bridge|http|status|code|error)\D{0,16}?([1-5]\d\d)\b/i,
    /\(([1-5]\d\d)\)/,
    /\b([1-5]\d\d)\s+em\s+\//i,
    /^\s*([1-5]\d\d)\b/,
  ];
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function explicitCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const code = (error as Record<string, unknown>).code;
  if (typeof code === "string" && code.trim()) return code.trim();
  if (typeof code === "number" && Number.isFinite(code)) return String(code);
  return undefined;
}

const SESSION_EXPIRED_TEXT =
  /SESSION_EXPIRED|session expired|sess[aã]o expirada|checkpoint|unauthorized|login required|not logged in|sign-in required/i;

/** Converte qualquer falha de sync no registo guardado por conta na store. */
export function describeSyncError(error: unknown, at: number = Date.now()): AccountSyncError {
  const rawMessage = errorMessage(error);
  const message = truncateMessage(rawMessage) || "Conversations sync failed";
  // Status/código leem-se da mensagem completa, antes do truncamento do
  // detalhe guardado — o sufixo «(Bridge 502 em …)» pode cair no corte.
  const status = statusField(error) ?? statusInMessage(rawMessage);
  const foundCode = explicitCode(error);
  const code =
    foundCode ?? (SESSION_EXPIRED_TEXT.test(rawMessage) ? "SESSION_EXPIRED" : undefined);
  const kind: AccountSyncError["kind"] =
    code === "SESSION_EXPIRED" ||
    SESSION_EXPIRED_TEXT.test(rawMessage) ||
    status === 401 ||
    status === 403
      ? "session_expired"
      : "sync_failed";
  return {
    message,
    ...(status !== undefined ? { status } : {}),
    ...(code ? { code } : {}),
    kind,
    at,
  };
}

function sameSyncError(a: AccountSyncError, b: AccountSyncError): boolean {
  return (
    a.message === b.message &&
    a.status === b.status &&
    a.code === b.code &&
    a.kind === b.kind
  );
}

/**
 * Regista (ou substitui) o erro de sync de uma conta. A mesma falha
 * repetida pelo polling devolve o registo tal qual (mesma referência,
 * `at` da primeira ocorrência) — polls iguais não notificam a UI à toa.
 */
export function recordSyncError(
  record: Record<string, AccountSyncError>,
  accountId: string,
  error: unknown,
  at: number = Date.now(),
): Record<string, AccountSyncError> {
  const next = describeSyncError(error, at);
  const current = record[accountId];
  if (current && sameSyncError(current, next)) return record;
  return { ...record, [accountId]: next };
}

/** Remove o erro de uma conta (sucesso de sync, desconexão, nova ligação). */
export function clearSyncError(
  record: Record<string, AccountSyncError>,
  accountId: string,
): Record<string, AccountSyncError> {
  if (!record[accountId]) return record;
  const next = { ...record };
  delete next[accountId];
  return next;
}

/** Remove os erros de várias contas (purga de conta/extensão). */
export function withoutSyncErrors(
  record: Record<string, AccountSyncError>,
  accountIds: Iterable<string>,
): Record<string, AccountSyncError> {
  let next: Record<string, AccountSyncError> | undefined;
  for (const accountId of accountIds) {
    if (!record[accountId]) continue;
    if (!next) next = { ...record };
    delete next[accountId];
  }
  return next ?? record;
}
