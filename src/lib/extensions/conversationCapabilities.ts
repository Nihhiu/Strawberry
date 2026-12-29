import {
  ALL_CAPABILITIES,
  type Capability,
  type ConversationSendRestriction,
} from "../providers/types.ts";

const CAPABILITY_SET = new Set<string>(ALL_CAPABILITIES);
const SEND_RESTRICTIONS = new Set<string>(["channel", "permissions", "blocked"]);

export function isCapability(value: unknown): value is Capability {
  return typeof value === "string" && CAPABILITY_SET.has(value);
}

/**
 * Capacidades efetivas de uma conversa (Bridge v1.8): a bridge pode declarar
 * um subconjunto das capacidades do manifesto para aquela conversa (ex.: um
 * canal só de leitura omite `sendText`/`media`). Nunca pode acrescentar nada
 * ao manifesto; sem declaração (bridges antigas), valem as do manifesto.
 */
export function effectiveCapabilities(
  manifest: readonly Capability[],
  declared?: readonly unknown[] | null,
): Capability[] {
  const allowed = new Set<string>(manifest);
  if (declared == null) return manifest.filter((cap) => allowed.has(cap));
  const conversation = new Set(declared.filter(isCapability));
  return manifest.filter((cap) => allowed.has(cap) && conversation.has(cap));
}

/** Normaliza `sendRestriction`; `blocked` implica `"blocked"` se nada for dito. */
export function normalizeSendRestriction(
  value: unknown,
  blocked = false,
): ConversationSendRestriction | undefined {
  if (blocked) return "blocked";
  return typeof value === "string" && SEND_RESTRICTIONS.has(value)
    ? (value as ConversationSendRestriction)
    : undefined;
}
