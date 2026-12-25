import {
  DEFAULT_EXTENSION_ENDPOINT,
  isProviderExtension,
  type ExtensionManifest,
  type InstalledExtension,
} from "./manifest";

/**
 * Conta = instância de uma extensão provider. Cada conta tem o seu processo
 * de bridge, sessão (pasta própria) e endpoint; a extensão é só a definição
 * (provedor). O `id` da conta é também o prefixo dos ids das conversas
 * (`<accountId>:<externalId>`) e a chave do processo/evento no supervisor.
 */
export interface Account {
  id: string;
  extensionId: string;
  label: string;
  endpoint: string;
  enabled: boolean;
  connected: boolean;
  remote?: boolean;
  error?: string;
}

/** Id seguro para nomes de ficheiro/eventos (o Rust sanitiza `~` → `_`). */
export function safeRuntimeId(accountId: string): string {
  return accountId.replace(/[^a-zA-Z0-9._-]/g, "_");
}

/** Pasta de sessão da conta, relativa à raiz do projeto. */
export function accountSessionDir(accountId: string): string {
  return `.strawberry-bridges/sessions/${safeRuntimeId(accountId)}`;
}

/** Primeiro id livre: o da extensão para a 1.ª conta; `~2`, `~3`… depois. */
export function makeAccountId(extensionId: string, existingIds: Iterable<string>): string {
  const used = new Set(existingIds);
  if (!used.has(extensionId)) return extensionId;
  for (let n = 2; n < 10_000; n++) {
    const id = `${extensionId}~${n}`;
    if (!used.has(id)) return id;
  }
  return `${extensionId}~${Date.now()}`;
}

/** Nome por omissão: "WhatsApp", "WhatsApp 2", "WhatsApp 3"… */
export function defaultAccountLabel(
  manifest: ExtensionManifest,
  accounts: Account[],
): string {
  const base = manifest.platform.name;
  const used = accounts.filter((a) => a.extensionId === manifest.id).length;
  return used === 0 ? base : `${base} ${used + 1}`;
}

/**
 * Endpoint local por omissão: a porta do manifesto para a 1.ª conta; +100
 * por cada conta extra (o hub do browser precisa de portas distintas; no
 * desktop stdio nem abre portas). Endpoints remotos são editáveis por conta.
 */
export function defaultAccountEndpoint(
  manifest: ExtensionManifest,
  existingCount: number,
): string {
  const base = manifest.endpoint ?? DEFAULT_EXTENSION_ENDPOINT;
  if (existingCount <= 0) return base;
  try {
    const url = new URL(base);
    const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
    url.port = String(port + existingCount * 100);
    return url.toString().replace(/\/$/, "");
  } catch {
    return base;
  }
}

/** Contas de uma extensão; só providers disponibilizam contas. */
export function accountsOfExtension(
  accounts: Account[],
  extensions: InstalledExtension[],
  extensionId: string,
): Account[] {
  const ext = extensions.find((e) => e.manifest.id === extensionId);
  if (!ext || !isProviderExtension(ext.manifest)) return [];
  return accounts.filter((a) => a.extensionId === extensionId);
}
