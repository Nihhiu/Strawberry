import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plug } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";

import type { Account } from "../../lib/extensions/accounts";
import type { InstalledExtension } from "../../lib/extensions/manifest";
import { useI18n } from "../../lib/i18n";
import type { SetupInfo } from "../../lib/providers/types";
import { adapterFor, useAppStore } from "../../lib/store";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";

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
}: {
  ext: InstalledExtension;
  account: Account;
  autoConnect?: boolean;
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
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [cookie, setCookie] = useState("");
  const [challengeValues, setChallengeValues] = useState<Record<string, string>>({});
  const [challengeBusy, setChallengeBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const authType = ext.manifest.auth.type;
  const isQr = authType === "qr";
  const isCookies = authType === "cookies";
  const needsLogin = isQr || isCookies;
  const loggedIn = auth?.state === "logged_in";
  const setup: SetupInfo | undefined = auth?.setup;
  // Bridge v1.8: passo adicional pendente (ex.: password 2FA do Telegram).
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
      if (alive) setQr(value);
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

  if (!needsLogin) {
    if (!loggedIn && !connecting) {
      return (
        <div className="mt-2">
          <Button size="sm" variant="secondary" onClick={() => void connectAccount(account.id)}>
            <Plug className="size-3.5" aria-hidden />
            {t("ext.connect")}
          </Button>
        </div>
      );
    }
    return (
      <p className="mt-2 text-[11px] text-ink-muted">
        {connecting ? t("ext.connecting") : t("ext.connected")}
      </p>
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
  const badgeVariant = loggedIn
    ? "success"
    : setup
      ? setup.status === "error"
        ? "error"
        : setupRunning
          ? "info"
          : "warning"
      : challenge
        ? "warning"
        : "soft";
  const badgeLabel = setup
    ? setup.status === "error"
      ? t("ext.setupBadgeError")
      : setupRunning
        ? t("ext.setupBadgeRunning")
        : t("ext.setupBadgeNeeded")
    : auth
      ? challenge
        ? t("ext.waiting_step")
        : t(`ext.${auth.state}`)
      : connecting
        ? t("ext.connecting")
        : t("ext.pending");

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

  return (
    <div className="mt-2 rounded-[14px] border border-line-soft bg-inset/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11.5px] font-semibold text-ink-secondary">
          {setup
            ? t("ext.setupTitle", { platform: ext.manifest.platform.name })
            : t("ext.accountOf", { platform: ext.manifest.platform.name })}
        </p>
        <Badge variant={badgeVariant}>{badgeLabel}</Badge>
      </div>
      {auth?.detail && !loggedIn && !setup && !challenge && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">{auth.detail}</p>
      )}
      {setup && (
        <div className="mt-2 space-y-2">
          {setup.status === "needed" && (
            <p className="text-[11px] leading-relaxed text-ink-secondary">
              {t("ext.setupIntro", { name: ext.manifest.name })}
            </p>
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
          {setup.status === "needed" && setupCanInstall && (
            <p className="text-[10px] leading-relaxed text-ink-muted">{t("ext.setupNote")}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!setupRunning && setupCanInstall && (
              <Button
                size="sm"
                variant="secondary"
                disabled={setupBusy}
                onClick={onInstallSetup}
              >
                {setupBusy
                  ? t("ext.setupInstalling")
                  : setup.status === "error"
                    ? t("ext.setupRetry")
                    : t("ext.setupInstall")}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={setupBusy} onClick={onCancelSetup}>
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
        <div className="mt-2">
          {qrImgSrc ? (
            <div>
              <img src={qrImgSrc} alt={t("ext.qrAlt")} className="size-44 rounded-xl bg-white p-2" />
              {qr && !qr.startsWith("data:") && (
                <p className="mt-1 max-w-64 truncate font-mono text-[9px] text-ink-muted" title={qr}>
                  {qr}
                </p>
              )}
            </div>
          ) : qr ? (
            <p className="max-h-24 overflow-auto break-all rounded-lg bg-panel px-2.5 py-2 font-mono text-[10px] leading-relaxed text-ink-secondary">
              {qr}
            </p>
          ) : (
            <p className="text-[11px] text-ink-muted">{t("ext.qrWaiting")}</p>
          )}
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-muted">{t("ext.qrHelp")}</p>
        </div>
      )}
      {isCookies && !loggedIn && !setup && !challenge && account.enabled && (
        <div className="mt-2 space-y-1.5">
          <Input
            type="password"
            inputSize="sm"
            value={cookie}
            onChange={(e) => setCookie(e.currentTarget.value)}
            placeholder="sessionid=…; csrftoken=…"
            aria-label={`${ext.manifest.name} — ${t("ext.accountOf", { platform: ext.manifest.platform.name })}`}
            className="font-mono text-[11px]"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !cookie.trim()}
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
            {t("ext.importCookie")}
          </Button>
          <p className="text-[10.5px] leading-relaxed text-ink-muted">{t("ext.cookieHelp")}</p>
        </div>
      )}
      {loggedIn && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 text-error"
          onClick={() => void logoutAccount(account.id).then(() => toast(t("ext.logoutToast")))}
        >
          {t("ext.logout")}
        </Button>
      )}
    </div>
  );
}
