import { useState } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { createBridgeAdapter } from "../../lib/extensions/bridge";
import type { Account } from "../../lib/extensions/accounts";
import type { InstalledExtension } from "../../lib/extensions/manifest";
import { isRemoteEndpoint, parsePairingCode, type PairingError } from "../../lib/extensions/pairing";
import { hasBridgeToken, setBridgeToken, useAppStore } from "../../lib/store";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";

/**
 * Emparelhamento de bridge remota (M3b): cola um código (JSON ou
 * strawberry://…) com endpoint+token, ou usa o endpoint já configurado +
 * campo de token. O token fica SÓ em memória (`setBridgeToken`) — nunca
 * no estado persistido. "Testar" fala com a bridge candidata sem tocar
 * na store; "Aplicar" testa primeiro e só então troca endpoint/token e
 * liga. Endpoint fora de localhost liga automaticamente o modo remoto
 * (sem processo local — ver effectiveRemote em store.ts).
 */
export function RemoteBridgePairing({
  ext,
  account,
}: {
  ext: InstalledExtension;
  account: Account;
}) {
  const { t } = useI18n();
  const setAccountEndpoint = useAppStore((s) => s.setAccountEndpoint);
  const connectAccount = useAppStore((s) => s.connectAccount);
  const [codeText, setCodeText] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState<"test" | "apply" | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [tokenActive, setTokenActive] = useState(() => hasBridgeToken(account.id));

  const parseErrorText = (error: PairingError): string => {
    switch (error) {
      case "empty":
        return t("pairing.errEmpty");
      case "invalid-json":
        return t("pairing.errInvalidJson");
      case "invalid-url":
        return t("pairing.errInvalidUrl");
      case "missing-endpoint":
        return t("pairing.errMissingEndpoint");
      case "invalid-endpoint":
        return t("pairing.errInvalidEndpoint");
      default:
        return t("pairing.errInvalidEndpoint");
    }
  };

  /** Endpoint/token candidatos a partir do código colado ou dos campos atuais. */
  function candidate(): { endpoint: string; token?: string } | { errorText: string } {
    const manualToken = tokenInput.trim() || undefined;
    if (!codeText.trim()) return { endpoint: account.endpoint, token: manualToken };
    const parsed = parsePairingCode(codeText);
    if ("error" in parsed) return { errorText: parseErrorText(parsed.error) };
    if (parsed.code.id && parsed.code.id !== ext.manifest.id) {
      return { errorText: t("pairing.errWrongExtension", { id: parsed.code.id }) };
    }
    return { endpoint: parsed.code.endpoint, token: parsed.code.token ?? manualToken };
  }

  async function testCandidate(endpoint: string, token?: string): Promise<string | null> {
    try {
      const adapter = createBridgeAdapter(
        account.id,
        ext.manifest.id,
        endpoint,
        ext.manifest.capabilities,
        false, // remoto é sempre HTTP, nunca stdio
        token,
      );
      // /conversations exige token válido (o /health é aberto de propósito):
      // 200 = candidato certo; 401 = token errado; resto = sem resposta.
      await adapter.listConversations();
      return null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return message.includes("401") ? t("pairing.errUnauthorized") : t("pairing.errUnreachable");
    }
  }

  async function onTest() {
    const cand = candidate();
    if ("errorText" in cand) {
      setStatus({ kind: "error", text: cand.errorText });
      return;
    }
    setBusy("test");
    setStatus(null);
    const errorText = await testCandidate(cand.endpoint, cand.token);
    setBusy(null);
    setStatus(
      errorText ? { kind: "error", text: errorText } : { kind: "ok", text: t("pairing.testOk") },
    );
  }

  async function onApply() {
    const cand = candidate();
    if ("errorText" in cand) {
      setStatus({ kind: "error", text: cand.errorText });
      return;
    }
    setBusy("apply");
    setStatus(null);
    const errorText = await testCandidate(cand.endpoint, cand.token);
    if (errorText) {
      setBusy(null);
      setStatus({ kind: "error", text: errorText });
      return;
    }
    // Endpoint novo primeiro (limpa o token antigo e desliga), token depois:
    // a ordem garante que o token nunca fica associado ao endpoint anterior.
    if (cand.endpoint !== account.endpoint) {
      setAccountEndpoint(account.id, cand.endpoint);
    }
    setBridgeToken(account.id, cand.token ?? null);
    setTokenActive(typeof cand.token === "string" && cand.token.length > 0);
    setBusy(null);
    setStatus({ kind: "ok", text: t("pairing.applied") });
    void connectAccount(account.id);
  }

  const cand = candidate();
  const effectiveEndpoint = "endpoint" in cand ? cand.endpoint : account.endpoint;
  const insecure =
    isRemoteEndpoint(effectiveEndpoint) && effectiveEndpoint.toLowerCase().startsWith("http://");

  return (
    <div className="space-y-2 rounded-[10px] bg-inset/40 p-2.5">
      <p className="flex items-center gap-1.5 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
        <KeyRound className="size-3.5" aria-hidden />
        {t("pairing.title")}
      </p>

      <label className="block">
        <span className="sr-only">{t("pairing.codeLabel")}</span>
        <textarea
          value={codeText}
          onChange={(e) => setCodeText(e.target.value)}
          placeholder={t("pairing.codePlaceholder")}
          rows={2}
          spellCheck={false}
          className="w-full resize-y rounded-[10px] border border-line-soft bg-panel px-2.5 py-2 font-mono text-[11px] leading-relaxed text-ink outline-none placeholder:text-ink-muted"
        />
      </label>

      <Input
        type={showToken ? "text" : "password"}
        inputSize="sm"
        value={tokenInput}
        onChange={(e) => setTokenInput(e.target.value)}
        placeholder={t("pairing.tokenPlaceholder")}
        aria-label={t("pairing.tokenLabel")}
        autoComplete="off"
        className="font-mono text-[11px]"
        trailing={
          <button
            type="button"
            onClick={() => setShowToken((v) => !v)}
            aria-label={t(showToken ? "pairing.hideToken" : "pairing.showToken")}
            title={t(showToken ? "pairing.hideToken" : "pairing.showToken")}
            className="focus-aura inline-flex size-7 items-center justify-center rounded-sm text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
          >
            {showToken ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </button>
        }
      />

      {insecure && (
        <p className="text-[10.5px] leading-relaxed text-warning">{t("pairing.insecureWarning")}</p>
      )}
      <p className="text-[10.5px] leading-relaxed text-ink-muted">
        {t("pairing.memoryNote")}
        {tokenActive && <span className="text-success"> {t("pairing.tokenActive")}</span>}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void onTest()}>
          {busy === "test" ? t("pairing.testing") : t("pairing.test")}
        </Button>
        <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => void onApply()}>
          {busy === "apply" ? t("pairing.testing") : t("pairing.apply")}
        </Button>
      </div>

      {status && (
        <p
          role="status"
          className={cn(
            "rounded-[8px] px-2.5 py-1.5 text-[11px] leading-relaxed",
            status.kind === "error" ? "bg-error-bg text-error" : "bg-success-bg text-success",
          )}
        >
          {status.text}
        </p>
      )}
    </div>
  );
}
