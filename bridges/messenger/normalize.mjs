// Strawberry — spike Messenger: ainda sem upstream validado.
// Este módulo só tem a validação pura do cookie importado; quando o envio
// for implementado (Passo 3 do plano), a normalização thread/item entra aqui.

/**
 * O login web do Messenger precisa dos cookies `c_user` e `xs`.
 * Devolve { ok, missing: string[] } a partir da string de cookies colada.
 */
export function parseMessengerCookie(value = "") {
  const text = String(value);
  const has = (name) => new RegExp(`(?:^|;\\s*)${name}=`).test(text);
  const missing = [];
  if (!has("c_user")) missing.push("c_user");
  if (!has("xs")) missing.push("xs");
  return { ok: missing.length === 0, missing };
}

export const PROVIDER_ID = "com.strawberry.messenger";
export const PLATFORM_NAME = "Messenger";
// Spike: nenhuma capacidade declarada até o upstream estar validado.
// (O manifesto na app declara sendText — a divergência é intencional e
//  visível no validador; ver README.)
export const CAPABILITIES = [];
