import { useMemo, useState } from "react";
import { Check, Plus, Plug } from "lucide-react";
import { cn } from "../../lib/cn";
import { BUILTIN_MANIFESTS, isProviderExtension } from "../../lib/extensions/manifest";
import { useI18n } from "../../lib/i18n";
import { useAppStore } from "../../lib/store";
import { AccountSetup } from "../preferences/AccountSetup";
import { Button } from "../ui/Button";
import { ExtensionIcon } from "../ui/ExtensionIcon";

const BUILTIN_IDS = new Set(BUILTIN_MANIFESTS.map((m) => m.id));

/**
 * Passo das contas: um cartão por extensão escolhida. As contas só são criadas
 * quando o utilizador carrega em Ligar/Adicionar conta (nada é criado nem
 * apagado automaticamente); contas existentes ficam visíveis e disponíveis.
 */
export function AccountsStep({ selectedIds }: { selectedIds: ReadonlySet<string> }) {
  const { t } = useI18n();
  const extensions = useAppStore((s) => s.extensions);
  const accounts = useAppStore((s) => s.accounts);
  const authByAccount = useAppStore((s) => s.authByAccount);
  const addAccount = useAppStore((s) => s.addAccount);
  const [activeId, setActiveId] = useState<string | null>(null);

  const providers = useMemo(
    () =>
      extensions.filter(
        (ext) =>
          isProviderExtension(ext.manifest) &&
          (selectedIds.has(ext.manifest.id) || !BUILTIN_IDS.has(ext.manifest.id)),
      ),
    [extensions, selectedIds],
  );

  if (providers.length === 0) {
    return (
      <div className="rounded-[18px] border border-dashed border-line bg-inset/40 px-5 py-8 text-center">
        <p className="text-[13px] font-semibold text-ink">
          {t("onboarding.accountsEmptyTitle")}
        </p>
        <p className="mx-auto mt-1.5 max-w-[380px] text-[11.5px] leading-relaxed text-ink-muted">
          {t("onboarding.accountsEmptyDesc")}
        </p>
      </div>
    );
  }

  function createAccount(extensionId: string) {
    const created = addAccount(extensionId);
    if (created) setActiveId(created.id);
  }

  return (
    <div className="space-y-2.5">
      {providers.map((ext) => {
        const extAccounts = accounts.filter((a) => a.extensionId === ext.manifest.id);
        const active = extAccounts.find((a) => a.id === activeId) ?? null;
        const authType = ext.manifest.auth.type;
        const authHint =
          authType === "qr"
            ? t("onboarding.authQr")
            : authType === "cookies"
              ? t("onboarding.authCookies")
              : null;

        return (
          <article
            key={ext.manifest.id}
            className="rounded-[18px] border border-line-soft bg-panel p-3.5 shadow-card"
          >
            <div className="flex items-center gap-3">
              <ExtensionIcon manifest={ext.manifest} size={36} rounded="soft" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-ink">
                  {ext.manifest.platform.name}
                </p>
                {authHint && <p className="mt-0.5 text-[11px] text-ink-muted">{authHint}</p>}
              </div>
              {extAccounts.length === 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => createAccount(ext.manifest.id)}
                >
                  <Plug className="size-3.5" aria-hidden />
                  {t("ext.connect")}
                </Button>
              )}
            </div>

            {extAccounts.length > 0 && (
              <div
                role="group"
                aria-label={t("settings.tabAccounts")}
                className="mt-3 flex flex-wrap items-center gap-1.5"
              >
                {extAccounts.map((account) => {
                  const isActive = active?.id === account.id;
                  const linked = authByAccount[account.id]?.state === "logged_in";
                  return (
                    <button
                      key={account.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setActiveId(isActive ? null : account.id)}
                      className={cn(
                        "focus-aura inline-flex items-center gap-1.5 rounded-[11px] border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors",
                        isActive
                          ? "border-berry/45 bg-berry/[0.06] text-ink"
                          : "border-line bg-panel text-ink-secondary hover:bg-inset/60",
                      )}
                    >
                      {account.label}
                      {linked && (
                        <Check className="size-3 text-success" strokeWidth={2.6} aria-hidden />
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => createAccount(ext.manifest.id)}
                  className="focus-aura inline-flex items-center gap-1 rounded-[11px] border border-dashed border-line px-2.5 py-1.5 text-[11.5px] font-medium text-ink-muted transition-colors hover:bg-inset/60 hover:text-ink"
                >
                  <Plus className="size-3" aria-hidden />
                  {t("accounts.add")}
                </button>
              </div>
            )}

            {active && (
              <>
                {active.error && (
                  <p className="mt-2 rounded-[10px] bg-error-bg px-2.5 py-2 text-[11px] leading-relaxed text-error">
                    {active.error}
                  </p>
                )}
                <AccountSetup key={active.id} ext={ext} account={active} />
              </>
            )}
          </article>
        );
      })}
    </div>
  );
}
