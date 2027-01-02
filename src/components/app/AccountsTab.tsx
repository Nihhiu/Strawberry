import { useMemo, useRef, useState } from "react";
import { AlertDialog, Dialog } from "radix-ui";
import { Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import type { Account } from "../../lib/extensions/accounts";
import { isProviderExtension, type InstalledExtension } from "../../lib/extensions/manifest";
import { useI18n } from "../../lib/i18n";
import { useAppStore } from "../../lib/store";
import { AccountSetup } from "../preferences/AccountSetup";
import { SettingsPage } from "../preferences/SettingsLayout";
import { AccordionCard, AccordionSection } from "../ui/AccordionCard";
import { ExtensionIcon } from "../ui/ExtensionIcon";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Switch } from "../ui/Switch";
import { RemoteBridgePairing } from "./RemoteBridgePairing";

/** Linha de conta: ícone do provider, nome, estado e menu de detalhes. */
function AccountRow({ ext, account }: { ext: InstalledExtension; account: Account }) {
  const { t } = useI18n();
  const auth = useAppStore((s) => s.authByAccount[account.id]);
  const syncError = useAppStore((s) => s.syncErrorByAccount[account.id]);
  const connecting = useAppStore((s) => Boolean(s.connectingByAccount[account.id]));
  const setAccountEnabled = useAppStore((s) => s.setAccountEnabled);
  const setAccountLabel = useAppStore((s) => s.setAccountLabel);
  const setAccountEndpoint = useAppStore((s) => s.setAccountEndpoint);
  const removeAccount = useAppStore((s) => s.removeAccount);
  const [expanded, setExpanded] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const loggedIn = auth?.state === "logged_in";
  const hasError = Boolean(account.error || syncError);
  const active = loggedIn || account.connected;
  const statusLabel = hasError
    ? syncError
      ? t("ext.syncErrorBadge")
      : t("ext.error")
    : connecting
      ? t("ext.connecting")
      : !account.enabled
        ? t("ext.disconnected")
        : active
          ? t("ext.connected")
          : t("ext.pending");
  const statusDot = hasError
    ? "bg-error"
    : connecting
      ? "bg-warning"
      : account.enabled && active
        ? "bg-success"
        : "bg-ink-muted/40";

  return (
    <>
      <AccordionCard
        settingId={`setting-account-${account.id}`}
        open={expanded}
        onOpenChange={setExpanded}
        toggleAriaLabel={t("settings.detailsAria", { name: account.label })}
        toggleTitle={t("settings.details")}
        header={
          <>
            <ExtensionIcon manifest={ext.manifest} size={34} rounded="soft" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-ink">{account.label}</p>
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-ink-muted">
                <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", statusDot)} />
                <span
                  className={cn(
                    "shrink-0 font-medium",
                    hasError ? "text-error" : connecting ? "text-warning" : "text-ink-secondary",
                  )}
                >
                  {statusLabel}
                </span>
                <span aria-hidden className="shrink-0 text-ink-muted/40">
                  ·
                </span>
                <span className="min-w-0 truncate">{ext.manifest.platform.name}</span>
              </p>
            </div>
          </>
        }
        actions={
          <Switch
            checked={account.enabled}
            disabled={connecting}
            onCheckedChange={(v) => setAccountEnabled(account.id, v)}
            aria-label={t("ext.enableAria", { name: account.label })}
          />
        }
        banner={
          account.error && (
            <p className="border-t border-line-soft bg-error-bg px-3 py-2 text-[10.5px] leading-relaxed text-error">
              {account.error}
            </p>
          )
        }
      >
        <AccountSetup ext={ext} account={account} autoConnect={false} showStatus={false} />
        <AccordionSection
          open={advancedOpen}
          onOpenChange={setAdvancedOpen}
          label={t("accounts.advanced")}
          contentClassName="space-y-3 border-t border-line-soft pt-3"
        >
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-ink-secondary">
              {t("accounts.labelLabel")}
            </span>
            <Input
              key={`label-${account.label}`}
              defaultValue={account.label}
              inputSize="sm"
              aria-label={t("accounts.renameAria")}
              onBlur={(e) => {
                const next = e.currentTarget.value.trim();
                if (next && next !== account.label) setAccountLabel(account.id, next);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-ink-secondary">
              {t("accounts.endpointLabel")}
            </span>
            <Input
              key={account.endpoint}
              defaultValue={account.endpoint}
              inputSize="sm"
              aria-label={t("ext.endpointAria", { name: account.label })}
              className="font-mono text-[11px]"
              onBlur={(e) => {
                if (e.currentTarget.value.trim() !== account.endpoint) {
                  setAccountEndpoint(account.id, e.currentTarget.value);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </label>
          <RemoteBridgePairing ext={ext} account={account} />
        </AccordionSection>
        <div className="border-t border-line-soft pt-3">
          <button
            type="button"
            aria-label={t("ext.removeAria", { name: account.label })}
            className="focus-aura inline-flex w-full items-center justify-center gap-1.5 rounded-[10px] border border-line-soft px-3 py-2 text-[11.5px] font-medium text-error transition-colors hover:bg-error-bg"
            onClick={() => setConfirmRemove(true)}
          >
            <Trash2 className="size-3.5" aria-hidden />
            {t("accounts.remove")}
          </button>
        </div>
      </AccordionCard>

      {confirmRemove && (
        <AlertDialog.Root open onOpenChange={(next) => !next && setConfirmRemove(false)}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="settings-overlay fixed inset-0 z-[80] bg-black/45 backdrop-blur-[2px]" />
            <AlertDialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[81] max-h-[calc(100dvh-32px)] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-x-hidden overflow-y-auto rounded-[24px] border border-line bg-panel p-5 text-ink shadow-float outline-none sm:p-6">
              <AlertDialog.Title className="text-[17px] font-semibold text-ink">
                {t("accounts.removeConfirmTitle", { name: account.label })}
              </AlertDialog.Title>
              <AlertDialog.Description className="mt-2 text-[12.5px] leading-relaxed text-ink-secondary">
                {t("accounts.removeConfirmDesc")}
              </AlertDialog.Description>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <AlertDialog.Cancel asChild>
                  <Button variant="ghost" size="sm">
                    {t("common.cancel")}
                  </Button>
                </AlertDialog.Cancel>
                <AlertDialog.Action asChild>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      removeAccount(account.id);
                      toast(t("accounts.removedToast"));
                    }}
                  >
                    {t("accounts.remove")}
                  </Button>
                </AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      )}
    </>
  );
}

/** Separador Contas: várias contas por extensão + picker de provedores. */
export function AccountsTab({ onGoToExtensions }: { onGoToExtensions: () => void }) {
  const { t } = useI18n();
  const extensions = useAppStore((s) => s.extensions);
  const accounts = useAppStore((s) => s.accounts);
  const addAccount = useAppStore((s) => s.addAccount);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [setupAccountId, setSetupAccountId] = useState<string | null>(null);
  const pickerReturnRef = useRef<HTMLElement | null>(null);

  const providers = useMemo(
    () => extensions.filter((e) => isProviderExtension(e.manifest)),
    [extensions],
  );
  const setupAccount = setupAccountId
    ? (accounts.find((a) => a.id === setupAccountId) ?? null)
    : null;
  const setupExt = setupAccount
    ? extensions.find((e) => e.manifest.id === setupAccount.extensionId)
    : undefined;

  return (
    <SettingsPage
      title={t("settings.tabAccounts")}
      settingId="setting-accounts"
      actions={
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5"
          onClick={(event) => {
            pickerReturnRef.current = event.currentTarget;
            setPickerOpen(true);
          }}
        >
          <Plus className="size-3.5" aria-hidden />
          {t("accounts.add")}
        </Button>
      }
    >
      {accounts.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-line bg-inset/40 p-5 text-center">
          <p className="text-[12px] text-ink-muted">{t("accounts.emptyHint")}</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3 gap-1.5"
            onClick={() => setPickerOpen(true)}
          >
            <Plus className="size-3.5" aria-hidden />
            {t("accounts.add")}
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {accounts.map((account) => {
            const ext = extensions.find((e) => e.manifest.id === account.extensionId);
            if (!ext) return null;
            return <AccountRow key={account.id} ext={ext} account={account} />;
          })}
        </div>
      )}

      {/* Picker de provedores (extensões que disponibilizam servidor/conta). */}
      <Dialog.Root
        open={pickerOpen}
        onOpenChange={(open) => {
          setPickerOpen(open);
          if (!open) {
            requestAnimationFrame(() => pickerReturnRef.current?.focus());
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="settings-overlay fixed inset-0 z-[90] bg-[#120b0f]/55 backdrop-blur-[3px]" />
          <Dialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[91] max-h-[calc(100dvh-32px)] w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-x-hidden overflow-y-auto rounded-[22px] border border-line bg-panel p-5 text-ink shadow-float outline-none">
            <div className="flex items-start justify-between gap-2">
              <div>
                <Dialog.Title className="text-[16px] font-semibold text-ink">
                  {t("accounts.addTitle")}
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-[11.5px] text-ink-muted">
                  {t("accounts.providersTitle")}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label={t("common.close")}
                  className="focus-aura inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-inset hover:text-ink"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </Dialog.Close>
            </div>

            {providers.length === 0 ? (
              <div className="mt-4 rounded-[14px] border border-dashed border-line bg-inset/40 p-4 text-center">
                <p className="text-[12px] text-ink-muted">{t("accounts.noProviders")}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3 gap-1.5"
                  onClick={() => {
                    setPickerOpen(false);
                    onGoToExtensions();
                  }}
                >
                  {t("settings.accountsEmptyAction")}
                </Button>
              </div>
            ) : (
              <div className="mt-3 space-y-1.5">
                {providers.map((ext) => {
                  const count = accounts.filter((a) => a.extensionId === ext.manifest.id).length;
                  return (
                    <button
                      key={ext.manifest.id}
                      type="button"
                      onClick={() => {
                        const created = addAccount(ext.manifest.id);
                        setPickerOpen(false);
                        if (created) setSetupAccountId(created.id);
                      }}
                      className="focus-aura flex w-full items-center gap-3 rounded-[12px] border border-line-soft bg-panel px-3 py-2.5 text-left transition-colors hover:bg-inset"
                    >
                      <ExtensionIcon manifest={ext.manifest} size={34} rounded="soft" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-semibold text-ink">
                          {ext.manifest.platform.name}
                        </span>
                        {count > 0 && (
                          <span className="block text-[10.5px] text-ink-muted">
                            {t("accounts.count", { count })}
                          </span>
                        )}
                      </span>
                      <Plus className="size-4 shrink-0 text-ink-muted" aria-hidden />
                    </button>
                  );
                })}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Setup da nova conta: nome + login do provider escolhido. */}
      <Dialog.Root
        open={Boolean(setupAccount && setupExt)}
        onOpenChange={(open) => {
          if (!open) setSetupAccountId(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="settings-overlay fixed inset-0 z-[90] bg-[#120b0f]/55 backdrop-blur-[3px]" />
          <Dialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[91] max-h-[calc(100dvh-32px)] w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-x-hidden overflow-y-auto rounded-[22px] border border-line bg-panel p-5 text-ink shadow-float outline-none">
            {setupAccount && setupExt && (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ExtensionIcon manifest={setupExt.manifest} size={36} rounded="soft" />
                    <div className="min-w-0">
                      <Dialog.Title className="truncate text-[16px] font-semibold text-ink">
                        {t("accounts.setupTitle", { platform: setupExt.manifest.platform.name })}
                      </Dialog.Title>
                      <Dialog.Description className="sr-only">
                        {setupExt.manifest.platform.name}
                      </Dialog.Description>
                    </div>
                  </div>
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label={t("common.close")}
                      className="focus-aura inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-inset hover:text-ink"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </Dialog.Close>
                </div>
                <div className="mt-4">
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium text-ink-secondary">
                      {t("accounts.labelLabel")}
                    </span>
                    <Input
                      key={setupAccount.id}
                      defaultValue={setupAccount.label}
                      inputSize="sm"
                      placeholder={t("accounts.labelPlaceholder")}
                      onBlur={(e) => {
                        const next = e.currentTarget.value.trim();
                        if (next && next !== setupAccount.label) {
                          useAppStore.getState().setAccountLabel(setupAccount.id, next);
                        }
                      }}
                    />
                  </label>
                </div>
                {setupAccount.error && (
                  <p className="mt-2 rounded-[10px] bg-error-bg px-2.5 py-2 text-[11px] leading-relaxed text-error">
                    {setupAccount.error}
                  </p>
                )}
                <AccountSetup ext={setupExt} account={setupAccount} />
                <div className="mt-4 flex justify-end">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      toast.success(t("accounts.addedToast"), {
                        description: setupAccount.label,
                      });
                      setSetupAccountId(null);
                    }}
                  >
                    {t("common.done")}
                  </Button>
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </SettingsPage>
  );
}
