import { invoke } from "@tauri-apps/api/core";

import type { WebLoginDescriptor } from "./extensions/manifest";
import { isTauriRuntime } from "./notifications";

/**
 * Login web genérico (CONTRACT §4-5): abre a janela de login do descritor
 * declarado no manifesto da extensão e devolve a string de cookie
 * (`"nome=valor; …"`): os cookies pedidos (gate) mais os restantes cookies do
 * jar da WebView nos domínios permitidos. Nenhum URL, domínio ou nome
 * de cookie de provider vive aqui — tudo vem do descritor.
 *
 * Sem runtime Tauri lança `Error("web-login-unavailable")`. Os restantes
 * erros do comando (ex.: `"web-login-cancelled"` quando o utilizador fecha
 * a janela) propagam tal como vêm, para o chamador decidir o feedback.
 * A string devolvida é segredo de sessão: nunca registar nem mostrar.
 */
export async function requestWebLogin(
  descriptor: WebLoginDescriptor,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("web-login-unavailable");
  }
  return invoke<string>("web_login", {
    url: descriptor.url,
    domains: descriptor.domains,
    cookies: descriptor.cookies,
  });
}
