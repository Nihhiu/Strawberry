import { useEffect, useState } from "react";
import { Plug } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";

import type { Account } from "../../lib/extensions/accounts";
import type { InstalledExtension } from "../../lib/extensions/manifest";
import { useI18n } from "../../lib/i18n";
import { adapterFor, useAppStore } from "../../lib/store";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";

/**
 * Login real de contas (Bridge v1.1): orientado só pelo `auth.type` do
 * manifesto — a mesma UI serve WhatsApp/Signal (QR com polling 3 s) e
 * Instagram/Messenger (cookies). Cada conta tem o seu processo/sessão.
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
  const { t } = useI18n();
  const auth = useAppStore((s) => s.authByAccount[account.id]);
  const connecting = useAppStore((s) => Boolean(s.connectingByAccount[account.id]));
  const refreshAccountAuth = useAppStore((s) => s.refreshAccountAuth);
  const submitAccountCookie = useAppStore((s) => s.submitAccountCookie);
  const logoutAccount = useAppStore((s) => s.logoutAccount);
  const connectAccount = useAppStore((s) => s.connectAccount);
  const [qr, setQr] = useState<string | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [cookie, setCookie] = useState("");
  const [busy, setBusy] = useState(false);
  const authType = ext.manifest.auth.type;
  const isQr = authType === "qr";
  const isCookies = authType === "cookies";
  const needsLogin = isQr || isCookies;
  const loggedIn = auth?.state === "logged_in";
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
      if (!alive || !isQr || status?.state === "logged_in") return;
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

  return (
    <div className="mt-2 rounded-[14px] border border-line-soft bg-inset/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11.5px] font-semibold text-ink-secondary">
          {t("ext.accountOf", { platform: ext.manifest.platform.name })}
        </p>
        <Badge variant={loggedIn ? "success" : "soft"}>
          {auth ? t(`ext.${auth.state}`) : connecting ? t("ext.connecting") : t("ext.pending")}
        </Badge>
      </div>
      {auth?.detail && !loggedIn && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">{auth.detail}</p>
      )}
      {!account.enabled && !connecting && !loggedIn && (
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
      {isQr && !loggedIn && account.enabled && (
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
      {isCookies && !loggedIn && account.enabled && (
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
