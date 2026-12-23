import { useEffect, useState } from "react";
import { Check, Plug } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { BridgeAdapter } from "../../lib/extensions/bridge";
import type { InstalledExtension } from "../../lib/extensions/manifest";
import { useI18n } from "../../lib/i18n";
import { useAppStore } from "../../lib/store";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";

const AURORA_DISC =
  "linear-gradient(135deg, var(--aurora-1) 0%, var(--aurora-3) 42%, var(--aurora-8) 78%, var(--aurora-5) 100%)";

/**
 * Login real de extensões (Bridge v1.1): orientado só pelo `auth.type` do
 * manifesto — a mesma UI serve WhatsApp/Signal (QR com polling 3 s) e
 * Instagram/Messenger (cookies). Partilhado entre onboarding e Settings.
 */
export function ExtensionLogin({ ext }: { ext: InstalledExtension }) {
  const { t } = useI18n();
  const auth = useAppStore((s) => s.authByExtension[ext.manifest.id]);
  const refreshExtensionAuth = useAppStore((s) => s.refreshExtensionAuth);
  const submitExtensionCookie = useAppStore((s) => s.submitExtensionCookie);
  const logoutExtension = useAppStore((s) => s.logoutExtension);
  const [qr, setQr] = useState<string | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [cookie, setCookie] = useState("");
  const [busy, setBusy] = useState(false);
  const isQr = ext.manifest.auth.type === "qr";
  const isCookies = ext.manifest.auth.type === "cookies";
  const polling = ext.enabled && ext.connected;

  useEffect(() => {
    if (!polling || (!isQr && !isCookies) || auth?.state === "logged_in") return;
    let alive = true;
    const tick = async () => {
      const status = await refreshExtensionAuth(ext.manifest.id);
      if (!alive || !isQr || status?.state === "logged_in") return;
      const adapter = new BridgeAdapter(ext.manifest.id, ext.endpoint, ext.manifest.capabilities);
      const value = await adapter.getAuthQr();
      if (alive) setQr(value);
    };
    void tick();
    const timer = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [polling, ext.manifest.id, ext.endpoint, ext.manifest.capabilities, isQr, isCookies, auth?.state, refreshExtensionAuth]);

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

  if (!isQr && !isCookies) return null;
  const loggedIn = auth?.state === "logged_in";
  const qrImgSrc = qr?.startsWith("data:") ? qr : qrImage;

  return (
    <div className="mt-3 rounded-[14px] border border-line-soft bg-inset/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11.5px] font-semibold text-ink-secondary">
          {t("ext.accountOf", { platform: ext.manifest.platform.name })}
        </p>
        <Badge variant={loggedIn ? "success" : "soft"}>
          {auth ? t(`ext.${auth.state}`) : t("ext.pending")}
        </Badge>
      </div>
      {auth?.detail && !loggedIn && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">{auth.detail}</p>
      )}
      {isQr && !loggedIn && (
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
      {isCookies && !loggedIn && (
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
              void submitExtensionCookie(ext.manifest.id, cookie)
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
          onClick={() => void logoutExtension(ext.manifest.id).then(() => toast(t("ext.logoutToast")))}
        >
          {t("ext.logout")}
        </Button>
      )}
    </div>
  );
}

/** Cartão de ligação de contas para o passo 3 do onboarding: extensões reais
 *  (QR / cookies) + Simulador integrado, sem mocks nem atalhos falsos. */
export function AccountConnectCard() {
  const { t } = useI18n();
  const extensions = useAppStore((s) => s.extensions);
  const authByExtension = useAppStore((s) => s.authByExtension);
  const connectingByExtension = useAppStore((s) => s.connectingByExtension);
  const connectExtension = useAppStore((s) => s.connectExtension);
  const disconnectExtension = useAppStore((s) => s.disconnectExtension);
  const connectable = extensions.filter(
    (ext) => ext.manifest.auth.type === "qr" || ext.manifest.auth.type === "cookies",
  );
  const [selectedId, setSelectedId] = useState(() => connectable[0]?.manifest.id ?? "");
  const selected =
    connectable.find((ext) => ext.manifest.id === selectedId) ?? connectable[0] ?? null;

  return (
    <div className="space-y-3">
      {/* Simulador integrado: estado real local, sem login simulado */}
      <div className="flex items-center gap-3 rounded-[16px] border border-line-soft bg-inset/60 p-3">
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-[12px] font-mono text-[9.5px] font-bold text-ink-on-accent shadow-aura-sm"
          style={{ backgroundImage: AURORA_DISC }}
        >
          SIM
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-ink">{t("settings.simulatorName")}</p>
          <p className="mt-0.5 text-[10.5px] text-ink-muted">{t("settings.simulatorDesc")}</p>
        </div>
        <Badge variant="success">{t("settings.active")}</Badge>
      </div>

      {connectable.length === 0 ? (
        <p className="rounded-[14px] border border-line bg-panel p-4 text-[12px] text-ink-secondary">
          {t("onboarding.noAccount")}
        </p>
      ) : (
        <>
          <div>
            <p className="text-[12px] font-semibold text-ink">{t("settings.tabExtensions")}</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
              {t("onboarding.connectHint")}
            </p>
            <div
              role="group"
              aria-label={t("settings.tabExtensions")}
              className="mt-2.5 flex flex-wrap gap-1.5"
            >
              {connectable.map((ext) => {
                const active = selected?.manifest.id === ext.manifest.id;
                const linked = authByExtension[ext.manifest.id]?.state === "logged_in";
                return (
                  <button
                    key={ext.manifest.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedId(ext.manifest.id)}
                    className={cn(
                      "focus-aura inline-flex items-center gap-1.5 rounded-[11px] border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors",
                      active
                        ? "border-berry/45 bg-berry/[0.06] text-ink shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_22%,transparent)]"
                        : "border-line bg-panel text-ink-secondary hover:bg-inset/60",
                    )}
                  >
                    <span
                      aria-hidden
                      className="size-2 rounded-full"
                      style={{ background: ext.manifest.platform.color }}
                    />
                    {ext.manifest.platform.name}
                    {linked && <Check className="size-3 text-success" strokeWidth={2.6} aria-hidden />}
                  </button>
                );
              })}
            </div>
          </div>

          {selected && (
            <article className="rounded-[16px] border border-line-soft bg-panel p-3.5 shadow-card">
              <div className="flex items-start gap-2.5">
                <span
                  aria-hidden
                  className="mt-1 size-2.5 shrink-0 rounded-full"
                  style={{ background: selected.manifest.platform.color }}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ink">
                    {selected.manifest.name}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-ink-muted">
                    {selected.manifest.platform.name} · v{selected.manifest.version} ·{" "}
                    {selected.manifest.auth.type === "qr" ? "QR" : "Cookies"}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={Boolean(connectingByExtension[selected.manifest.id])}
                  onClick={() => void connectExtension(selected.manifest.id)}
                >
                  <Plug className="size-3.5" aria-hidden />
                  {connectingByExtension[selected.manifest.id]
                    ? t("ext.connecting")
                    : selected.connected
                      ? t("ext.reconnect")
                      : t("ext.connect")}
                </Button>
                {(selected.connected || selected.enabled) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-error"
                    disabled={Boolean(connectingByExtension[selected.manifest.id])}
                    onClick={() => disconnectExtension(selected.manifest.id)}
                  >
                    {t("ext.disconnect")}
                  </Button>
                )}
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-[11px] font-medium",
                    selected.connected ? "text-success" : "text-ink-muted",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 rounded-full",
                      selected.connected ? "bg-success" : "bg-ink-muted/50",
                    )}
                  />
                  {selected.connected ? t("ext.connected") : t("ext.disconnected")}
                </span>
              </div>
              {selected.error && (
                <p className="mt-2 rounded-[10px] bg-error-bg px-2.5 py-2 text-[11px] leading-relaxed text-error">
                  {selected.error}
                </p>
              )}
              <ExtensionLogin ext={selected} />
            </article>
          )}
        </>
      )}
    </div>
  );
}
