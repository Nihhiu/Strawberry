import { useReadReceiptsSettings } from "../../lib/readReceiptsSettings";
import { useI18n } from "../../lib/i18n";
import { Switch } from "../ui/Switch";

/**
 * Settings → Funcionalidades → Confirmação de leitura: ligado por omissão,
 * só para extensões com a capability `readReceipts` (Bridge v1.4). Desligar
 * deixa ler sem avisar o remetente; a leitura local nunca muda.
 */
export function ReadReceiptsSettings() {
  const { t } = useI18n();
  const sendReadReceipts = useReadReceiptsSettings((s) => s.sendReadReceipts);
  const setSendReadReceipts = useReadReceiptsSettings((s) => s.setSendReadReceipts);

  return (
    <div data-setting-id="setting-read-receipts" className="scroll-mt-4 border-t border-line py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink">{t("settings.readReceiptsLabel")}</p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-secondary">
            {t("settings.readReceiptsDesc")}
          </p>
        </div>
        <Switch
          checked={sendReadReceipts}
          onCheckedChange={setSendReadReceipts}
          aria-label={t("settings.readReceiptsLabel")}
        />
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
        {t("settings.readReceiptsHelper")}
      </p>
    </div>
  );
}
