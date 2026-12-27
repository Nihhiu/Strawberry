/**
 * Regras puras da janela de atividade do Inbox: só conversas com atividade
 * recente (ou não-lidas / selecionadas) aparecem na lista principal; as
 * restantes continuam guardadas e acessíveis pela pesquisa e pelo menu
 * «Nova mensagem».
 */

/** Janela de atividade recente mostrada no Inbox. */
export const INBOX_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Máximo de linhas recentes no Inbox (uma pessoa ligada = uma linha). */
export const INBOX_MAX_ROWS = 50;

/** A atividade (epoch ms) é recente face a `now`? */
export function isRecentActivity(sortKey: number, now: number): boolean {
  return Number.isFinite(sortKey) && Number.isFinite(now) && sortKey >= now - INBOX_WINDOW_MS;
}
