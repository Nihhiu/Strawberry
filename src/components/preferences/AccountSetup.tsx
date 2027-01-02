import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  Cookie,
  Download,
  LoaderCircle,
  LogIn,
  LogOut,
  Plug,
  RefreshCw,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";

import type { Account } from "../../lib/extensions/accounts";
import type { InstalledExtension } from "../../lib/extensions/manifest";
import { useI18n } from "../../lib/i18n";
import type { SetupInfo } from "../../lib/providers/types";
import { adapterFor, useAppStore } from "../../lib/store";
import { requestWebLogin } from "../../lib/webLogin";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { AccountSyncErrorNotice } from "../app/AccountSyncErrorNotice";

function formatBytes(bytes: number | undefined, language: string): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const formatted = new Intl.NumberFormat(language === "pt" ? "pt-PT" : "en-US", {
    maximumFractionDigits: value >= 100 || unit === 0 ? 0 : 1,
  }).format(value);
  return `${formatted} ${units[unit]}`;
}

function sourceHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Login real de contas (Bridge v1.1): orientado só pelo `auth.type` do
 * manifesto — a mesma UI serve WhatsApp/Signal (QR com polling 3 s) e
 * Instagram/Messenger (cookies). Cada conta tem o seu processo/sessão.
 *
 * Bridge v1.5: se /auth/status trouxer `setup`, mostra primeiro o cartão de
 * consentimento (o que baixar, de onde, tamanho, destino, licença) e só
 * depois de "Instalar e continuar" chama setupInstall; o QR aparece quando o
 * `setup` desaparecer da sonda seguinte.
 */
export function AccountSetup({
  ext,
  account,
  autoConnect = true,
  showStatus = true,
}: {
  ext: InstalledExtension;
  account: Account;
  autoConnect?: boolean;
  showStatus?: boolean;
}) {
  const { t, language } = useI18n();
  const auth = useAppStore((s) => s.authByAccount[account.id]);
  const connecting = useAppStore((s) => Boolean(s.connectingByAccount[account.id]));
  const refreshAccountAuth = useAppStore((s) => s.refreshAccountAuth);
  const submitAccountCookie = useAppStore((s) => s.submitAccountCookie);
  const submitAccountAuthStep = useAppStore((s) => s.submitAccountAuthStep);
  const logoutAccount = useAppStore((s) => s.logoutAccount);
  const connectAccount = useAppStore((s) => s.connectAccount);
  const disconnectAccount = useAppStore((s) => s.disconnectAccount);
  const installAccountSetup = useAppStore((s) => s.installAccountSetup);
  const cancelAccountSetup = useAppStore((s) => s.cancelAccountSetup);
  const [qr, setQr] = useState<string | null>(null);
  const [qrExpiresAt, setQrExpiresAt] = useState<number | null>(null);
  const [qrNow, setQrNow] = useState(() => Date.now());
  const [qrBusy, setQrBusy] = useState(false);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [cookie, setCookie] = useState("");
  const [challengeValues, setChallengeValues] = useState<Record<string, string>>({});
  const [challengeBusy, setChallengeBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [webBusy, setWebBusy] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const authType = ext.manifest.auth.type;
  const isQr = authType === "qr";
  const isCookies = authType === "cookies";
  // Descritor genérico do manifesto (CONTRACT §3/§5): independente do
  // `auth.type` — a sua presença basta para mostrar o login web.
  const webLogin = ext.manifest.auth.webLogin;
  const needsLogin = isQr || isCookies || Boolean(webLogin);
  const loggedIn = auth?.state === "logged_in";
  const setup: SetupInfo | undefined = auth?.setup;
  // Bridge v1.8: passo adicional pendente (ex.: password 2FA).
  // Só enquanto não houver sessão nem setup de dependências a correr.
  const challenge = !loggedIn && !setup ? auth?.challenge : undefined;
  const challengeId = challenge?.id;
  const prevChallengeIdRef = useRef<string | undefined>(undefined);
  // Limpa os valores só quando o desafio muda ou desaparece (ex.: sessão
  // iniciada) — o polling de 3 s devolve o mesmo desafio e não pode apagar
  // o que está a ser escrito.
  useEffect(() => {
    if (prevChallengeIdRef.current !== challengeId) {
      prevChallengeIdRef.current = challengeId;
      setChallengeValues({});
    }
  }, [challengeId]);
  const setupRunning = setup?.status === "downloading" || setup?.status === "extracting";
  const polling = account.enabled && account.connected;

  useEffect(() => {
    if (autoConnect && !account.enabled && !connecting && !loggedIn && needsLogin) {
      void connectAccount(account.id);
    }
    // Só na montagem/primeira ligação desta conta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.id]);

  useEffect(() => {
    if (!polling || !needsLogin || loggedIn) return;
    let alive = true;
    const tick = async () => {
      const status = await refreshAccountAuth(account.id);
      if (!alive || !isQr || status?.state === "logged_in" || status?.setup || status?.challenge)
        return;
      const adapter = adapterFor(ext, account);
      const value = await adapter.getAuthQr();
      if (alive) {
        setQr(value?.qr ?? null);
        setQrExpiresAt(value?.expiresAt ?? null);
      }
    };
    void tick();
    const timer = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [
    polling,
    account.id,
    account.endpoint,
    ext.manifest.id,
    ext.manifest.capabilities,
    isQr,
    needsLogin,
    loggedIn,
    refreshAccountAuth,
  ]);

  useEffect(() => {
    if (!qr || qr.startsWith("data:")) {
      setQrImage(null);
      return;
    }
    let alive = true;
    QRCode.toDataURL(qr, { width: 360, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => {
        if (alive) setQrImage(url);
      })
      .catch(() => {
        if (alive) setQrImage(null);
      });
    return () => {
      alive = false;
    };
  }, [qr]);

  // Contagem decrescente do QR (só quando a bridge devolve expiresAt).
  useEffect(() => {
    if (qrExpiresAt == null) return;
    setQrNow(Date.now());
    const timer = setInterval(() => setQrNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [qrExpiresAt]);

  const qrSecondsLeft =
    qrExpiresAt == null ? null : Math.max(0, Math.ceil((qrExpiresAt - qrNow) / 1000));

  const onRefreshQr = async () => {
    setQrBusy(true);
    try {
      const value = await adapterFor(ext, account).getAuthQr(true);
      setQr(value?.qr ?? null);
      setQrExpiresAt(value?.expiresAt ?? null);
      setQrNow(Date.now());
    } finally {
      setQrBusy(false);
    }
  };

  if (!needsLogin) {
    const connectButton =
      !loggedIn && !connecting ? (
        <Button size="sm" variant="secondary" onClick={() => void connectAccount(account.id)}>
          <Plug className="size-3.5" aria-hidden />
          {t("ext.connect")}
        </Button>
      ) : null;
    if (!showStatus) {
      return (
        <div className="empty:hidden space-y-2">
          <AccountSyncErrorNotice accountId={account.id} variant="card" />
          {connectButton}
        </div>
      );
    }
    return (
      <div className="space-y-2">
        <AccountSyncErrorNotice accountId={account.id} variant="card" />
        {connectButton ?? (
          <p className="flex items-center gap-2 text-[11px] font-medium text-ink-secondary">
            {connecting ? (
              <LoaderCircle className="size-3.5 animate-spin text-warning" aria-hidden />
            ) : (
              <span aria-hidden className="size-1.5 rounded-full bg-success" />
            )}
            {connecting ? t("ext.connecting") : t("ext.connected")}
          </p>
        )}
      </div>
    );
  }

  const qrImgSrc = qr?.startsWith("data:") ? qr : qrImage;
  const setupCanInstall = Boolean(setup && setup.canInstall !== false && setup.artifacts.length > 0);
  const runningArtifact = setup?.progress
    ? setup.artifacts.find((a) => a.id === setup.progress?.artifactId)
    : undefined;
  const progressPercent = setup?.progress
    ? setup.progress.phase === "extracting"
      ? 100
      : (setup.progress.percent ??
        (setup.progress.totalBytes && setup.progress.totalBytes > 0
          ? Math.round((setup.progress.downloadedBytes / setup.progress.totalBytes) * 1000) / 10
          : 0))
    : 0;
  const onSubmitChallenge = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!challenge || challengeBusy) return;
    const values: Record<string, string> = {};
    for (const field of challenge.fields) {
      values[field.key] = challengeValues[field.key] ?? "";
    }
    if (Object.values(values).some((value) => !value.trim())) return;
    setChallengeBusy(true);
    try {
      await submitAccountAuthStep(account.id, challenge.id, values);
      setChallengeValues({});
    } catch (error) {
      toast.error(t("ext.authStepError"), {
        description: error instanceof Error && error.message ? error.message : undefined,
      });
    } finally {
      setChallengeBusy(false);
    }
  };

  const onInstallSetup = () => {
    setSetupBusy(true);
    void installAccountSetup(account.id).finally(() => setSetupBusy(false));
  };
  const onCancelSetup = () => {
    if (setupRunning) {
      setSetupBusy(true);
      void cancelAccountSetup(account.id).finally(() => {
        disconnectAccount(account.id);
        setSetupBusy(false);
      });
    } else {
      disconnectAccount(account.id);
    }
  };

  const onWebLogin = async () => {
    if (!webLogin || busy || webBusy) return;
    setWebBusy(true);
    // A string de cookie fica só nesta variável local: nunca vai para o
    // estado do campo password nem para logs.
    let cookieString: string;
    try {
      cookieString = await requestWebLogin(webLogin);
    } catch (error) {
      setWebBusy(false);
      const message =
        error instanceof Error ? error.message : typeof error === "string" ? error : "";
      // Fechar a janela de login é cancelar, não falhar: sem toast.
      if (!message.includes("web-login-cancelled")) {
        toast.error(t("ext.webLoginErrorDesc"));
      }
      return;
    }
    try {
      await submitAccountCookie(account.id, cookieString);
      toast.success(t("ext.cookieToast"), {
        description: t("ext.cookieToastDesc", { name: ext.manifest.name }),
      });
    } catch {
      toast.error(t("ext.cookieError"), { description: t("ext.cookieErrorDesc") });
    } finally {
      setWebBusy(false);
    }
  };

  // Colar cookie à mão é o caminho avançado: com login web disponível fica
  // recolhido atrás do resumo; sem login web é o único caminho e fica visível.
  const manualCookieLogin = (
    <div className="space-y-1.5">
      <Input
        type="password"
        inputSize="sm"
        value={cookie}
        onChange={(e) => setCookie(e.currentTarget.value)}
        placeholder="name=value; …"
        aria-label={`${ext.manifest.name} — ${t("ext.accountOf", { platform: ext.manifest.platform.name })}`}
        className="font-mono text-[11px]"
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={busy || webBusy || !cookie.trim()}
        onClick={() => {
          setBusy(true);
          void submitAccountCookie(account.id, cookie)
            .then(() => {
              setCookie("");
              toast.success(t("ext.cookieToast"), {
                description: t("ext.cookieToastDesc", { name: ext.manifest.name }),
              });
            })
            .catch(() =>
              toast.error(t("ext.cookieError"), { description: t("ext.cookieErrorDesc") }),
            )
            .finally(() => setBusy(false));
        }}
      >
        {busy ? (
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
        ) : (
          <Cookie className="size-3.5" aria-hidden />
        )}
        {t("ext.importCookie")}
      </Button>
      <details className="rounded-[10px] border border-line-soft bg-inset/50 px-3 py-2 text-[11px] text-ink-muted">
        <summary className="cursor-pointer font-medium text-ink-secondary">
          {t("ext.moreInfo")}
        </summary>
        <p className="mt-2 leading-relaxed">{t("ext.cookieHelp")}</p>
      </details>
    </div>
  );

  return (
    <div className="space-y-3">
      {auth?.detail && !loggedIn && !setup && !challenge && (
        <p className="text-[11.5px] leading-relaxed text-ink-muted">{auth.detail}</p>
      )}
      <AccountSyncErrorNotice accountId={account.id} variant="card" />
      {setup && (
        <div className="space-y-3">
          {setup.status === "needed" && (
            <details className="rounded-[10px] border border-line-soft bg-inset/50 px-3 py-2 text-[11px] text-ink-muted">
              <summary className="cursor-pointer font-medium text-ink-secondary">
                {t("ext.moreInfo")}
              </summary>
              <p className="mt-2 leading-relaxed">
                {t("ext.setupIntro", { name: ext.manifest.name })}
              </p>
              {setupCanInstall && (
                <p className="mt-1.5 leading-relaxed">{t("ext.setupNote")}</p>
              )}
            </details>
          )}
          {setupRunning && setup.progress && (
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-ink-secondary">
                {t(
                  setup.progress.phase === "extracting"
                    ? "ext.setupExtracting"
                    : "ext.setupDownloading",
                  { name: runningArtifact?.name ?? ext.manifest.name },
                )}
              </p>
              <div
                className="h-1.5 overflow-hidden rounded-full bg-line-soft"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progressPercent)}
              >
                <div
                  className="h-full rounded-full bg-berry transition-[width] duration-300"
                  style={{ width: `${Math.max(0, Math.min(100, progressPercent))}%` }}
                />
              </div>
              {setup.progress.phase === "downloading" && (
                <p className="font-mono text-[10px] text-ink-muted">
                  {formatBytes(setup.progress.downloadedBytes, language) ?? "0 B"}
                  {setup.progress.totalBytes
                    ? ` / ${formatBytes(setup.progress.totalBytes, language)}`
                    : ""}
                </p>
              )}
            </div>
          )}
          {setup.status === "error" && setup.detail && (
            <p className="rounded-lg bg-error-bg/60 px-2.5 py-2 text-[11px] leading-relaxed text-error">
              {setup.detail}
            </p>
          )}
          {setup.artifacts.length > 0 && (
            <div>
              <p className="text-[12px] font-semibold text-ink-secondary">
                {t("ext.setupArtifactsLabel")}
              </p>
              <ul className="mt-1 space-y-1.5">
                {setup.artifacts.map((artifact) => {
                  const download = formatBytes(artifact.downloadBytes, language);
                  const disk = formatBytes(artifact.installBytes, language);
                  return (
                    <li
                      key={artifact.id}
                      className="rounded-lg border border-line-soft bg-panel/70 px-2.5 py-2"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-semibold text-ink-secondary">
                          {artifact.name}{" "}
                          <span className="font-mono font-normal text-ink-muted">
                            {artifact.version}
                          </span>
                        </span>
                        {(download || disk) && (
                          <span className="shrink-0 text-[10px] text-ink-muted">
                            {t("ext.setupSize", {
                              download: download ?? "—",
                              disk: disk ?? "—",
                            })}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 break-all text-[10px] leading-relaxed text-ink-muted">
                        {t("ext.setupDestination", { path: artifact.destination })}
                      </p>
                      <p className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] leading-relaxed text-ink-muted">
                        <a
                          href={artifact.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="underline decoration-dotted underline-offset-2 hover:text-ink-secondary"
                          title={artifact.sourceUrl}
                        >
                          {sourceHost(artifact.sourceUrl)}
                        </a>
                        {artifact.license && (
                          <span>
                            {artifact.licenseUrl ? (
                              <a
                                href={artifact.licenseUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="underline decoration-dotted underline-offset-2 hover:text-ink-secondary"
                              >
                                {t("ext.setupLicense", { license: artifact.license })}
                              </a>
                            ) : (
                              t("ext.setupLicense", { license: artifact.license })
                            )}
                          </span>
                        )}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!setupRunning && setupCanInstall && (
              <Button
                size="sm"
                variant="secondary"
                disabled={setupBusy}
                onClick={onInstallSetup}
              >
                {setupBusy ? (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                ) : setup.status === "error" ? (
                  <RefreshCw className="size-3.5" aria-hidden />
                ) : (
                  <Download className="size-3.5" aria-hidden />
                )}
                {setupBusy
                  ? t("ext.setupInstalling")
                  : setup.status === "error"
                    ? t("ext.setupRetry")
                    : t("ext.setupInstall")}
              </Button>
            )}
            <Button size="sm" variant="secondary" disabled={setupBusy} onClick={onCancelSetup}>
              <X className="size-3.5" aria-hidden />
              {t("ext.setupCancel")}
            </Button>
          </div>
        </div>
      )}
      {challenge && (
        <form onSubmit={onSubmitChallenge} className="mt-2 space-y-2">
          <div>
            <p className="text-[12px] font-semibold text-ink-secondary">
              {challenge.title?.trim() ? challenge.title : t("ext.authStepTitle")}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
              {challenge.detail?.trim() ? challenge.detail : t("ext.authStepHint")}
            </p>
          </div>
          {challenge.fields.map((field) => {
            const inputId = `auth-challenge-${account.id}-${challenge.id}-${field.key}`;
            const isSecret = field.secret === true || field.kind === "password";
            const isCode = field.kind === "code";
            return (
              <div key={field.key} className="space-y-1">
                <label
                  htmlFor={inputId}
                  className="block text-[11px] font-medium text-ink-secondary"
                >
                  {field.label}
                </label>
                <Input
                  id={inputId}
                  type={isSecret ? "password" : "text"}
                  inputMode={
                    isCode
                      ? "numeric"
                      : isSecret
                        ? undefined
                        : field.key.toLowerCase().includes("phone")
                          ? "tel"
                          : undefined
                  }
                  autoComplete={isSecret ? "current-password" : isCode ? "one-time-code" : "off"}
                  value={challengeValues[field.key] ?? ""}
                  onChange={(e) =>
                    setChallengeValues((prev) => ({
                      ...prev,
                      [field.key]: e.currentTarget.value,
                    }))
                  }
                  placeholder={field.placeholder}
                  aria-label={field.label}
                  disabled={challengeBusy}
                  inputSize="sm"
                />
              </div>
            );
          })}
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={
              challengeBusy ||
              !challenge.fields.every(
                (field) => (challengeValues[field.key] ?? "").trim().length > 0,
              )
            }
          >
            {challengeBusy ? (
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Check className="size-3.5" aria-hidden />
            )}
            {challengeBusy ? t("ext.authStepSubmitting") : t("ext.authStepSubmit")}
          </Button>
        </form>
      )}
      {!account.enabled && !connecting && !loggedIn && !setup && !challenge && (
        <Button
          size="sm"
          variant="secondary"
          className="mt-2"
          onClick={() => void connectAccount(account.id)}
        >
          <Plug className="size-3.5" aria-hidden />
          {t("ext.connect")}
        </Button>
      )}
      {isQr && !loggedIn && !setup && !challenge && account.enabled && (
        <div className="flex flex-col items-center gap-2.5">
          {qrImgSrc ? (
            <img
              src={qrImgSrc}
              alt={t("ext.qrAlt")}
              className="size-48 rounded-[12px] bg-white p-2 sm:size-56"
            />
          ) : qr ? (
            <p className="max-h-24 w-full overflow-auto break-all rounded-[10px] bg-inset/70 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-ink-secondary">
              {qr}
            </p>
          ) : (
            <p className="text-[11px] text-ink-muted">{t("ext.qrWaiting")}</p>
          )}
          {qrSecondsLeft != null && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <p className="text-[11px] text-ink-muted">
                {t("ext.qrExpiresIn", { seconds: String(qrSecondsLeft) })}
              </p>
              <Button
                size="sm"
                variant="secondary"
                disabled={qrBusy}
                onClick={() => void onRefreshQr()}
              >
                {qrBusy ? (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden />
                )}
                {t("ext.qrRefresh")}
              </Button>
            </div>
          )}
          <details className="w-full rounded-[10px] border border-line-soft bg-inset/50 px-3 py-2 text-[11px] text-ink-muted">
            <summary className="cursor-pointer font-medium text-ink-secondary">
              {t("ext.moreInfo")}
            </summary>
            <p className="mt-2 leading-relaxed">{t("ext.qrHelp")}</p>
          </details>
        </div>
      )}
      {(isCookies || webLogin) && !loggedIn && !setup && !challenge && account.enabled && (
        <div className="mt-2 space-y-1.5">
          {webLogin && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || webBusy}
              onClick={() => void onWebLogin()}
            >
              {webBusy ? (
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <LogIn className="size-3.5" aria-hidden />
              )}
              {t("ext.webLogin")}
            </Button>
          )}
          {webLogin ? (
            <details>
              <summary className="cursor-pointer text-[11px] font-medium text-ink-muted">
                {t("ext.advancedSettings")}
              </summary>
              <div className="mt-1.5">{manualCookieLogin}</div>
            </details>
          ) : (
            manualCookieLogin
          )}
        </div>
      )}
      {loggedIn && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-1"
          onClick={() => void logoutAccount(account.id).then(() => toast(t("ext.logoutToast")))}
        >
          <LogOut className="size-3.5" aria-hidden />
          {t("ext.logout")}
        </Button>
      )}
    </div>
  );
}
