import { AlertCircle, RefreshCw } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { useAppStore } from "../../lib/store";
import { cn } from "../../lib/cn";
import { Button } from "../ui/Button";

/**
 * Aviso visível do último erro de sync de conversas de uma conta
 * (`syncErrorByAccount` na store). Existe para uma falha de sync nunca mais
 * parecer «conectado, zero conversas»: é anunciado com `role="alert"`,
 * mostra o detalhe técnico da bridge e oferece «Tentar novamente». O erro
 * só desaparece quando um sync tiver sucesso. Sem erro, não renderiza nada.
 *
 * Variantes: `card` (painéis de conta, tema claro do painel) e `sidebar`
 * (lista de conversas, sobre o fundo escuro da sidebar).
 */
export function AccountSyncErrorNotice({
  accountId,
  accountLabel,
  variant = "card",
  className,
}: {
  accountId: string;
  /** Nome da conta: prefixa o título quando há avisos de várias contas. */
  accountLabel?: string;
  variant?: "card" | "sidebar";
  className?: string;
}) {
  const { t } = useI18n();
  const syncError = useAppStore((s) => s.syncErrorByAccount[accountId]);
  const retryAccountSync = useAppStore((s) => s.retryAccountSync);
  if (!syncError) return null;

  const sessionExpired = syncError.kind === "session_expired";
  const title = sessionExpired ? t("ext.syncSessionExpiredTitle") : t("ext.syncErrorTitle");
  const heading = accountLabel ? `${accountLabel}: ${title}` : title;
  const retryLabel = accountLabel
    ? t("ext.syncRetryAria", { name: accountLabel })
    : t("ext.syncRetry");

  return (
    <div
      role="alert"
      className={cn(
        variant === "sidebar"
          ? "rounded-[14px] border border-error/30 bg-error-bg/15 px-3 py-2.5 text-sidebar-ink"
          : "rounded-lg border border-error/25 bg-error-bg/60 px-2.5 py-2 text-ink",
        className,
      )}
    >
      <p
        className={cn(
          "flex items-start gap-1.5 font-semibold leading-snug",
          variant === "sidebar" ? "text-[11.5px] text-error" : "text-[11.5px] text-error",
        )}
      >
        <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0">{heading}</span>
      </p>
      {sessionExpired && (
        <p
          className={cn(
            "mt-1 leading-snug",
            variant === "sidebar" ? "text-[11px] text-sidebar-ink-secondary" : "text-[11px] text-ink-secondary",
          )}
        >
          {t("ext.syncSessionExpiredHint")}
        </p>
      )}
      {syncError.message && (
        <p
          className={cn(
            "mt-1 break-all leading-snug",
            variant === "sidebar" ? "text-[10.5px] text-sidebar-ink-muted" : "text-[10.5px] text-ink-muted",
          )}
        >
          {syncError.message}
        </p>
      )}
      <div className="mt-2">
        {variant === "sidebar" ? (
          <button
            type="button"
            aria-label={retryLabel}
            onClick={() => retryAccountSync(accountId)}
            className="focus-aura inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-sidebar-ink transition-colors hover:bg-white/10"
          >
            <RefreshCw className="size-3.5" aria-hidden />
            {t("ext.syncRetry")}
          </button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            className="h-7 gap-1.5 rounded-[9px] px-2.5 text-[11.5px]"
            aria-label={accountLabel ? retryLabel : undefined}
            onClick={() => retryAccountSync(accountId)}
          >
            <RefreshCw className="size-3.5" aria-hidden />
            {t("ext.syncRetry")}
          </Button>
        )}
      </div>
    </div>
  );
}
