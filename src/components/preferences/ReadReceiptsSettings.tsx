import { useReadReceiptsSettings } from "../../lib/readReceiptsSettings";
import { useI18n } from "../../lib/i18n";
import { Switch } from "../ui/Switch";
import { SettingsRow } from "./SettingsLayout";

/**
 * Settings → Funcionalidades → Confirmações de leitura: só se aplica a
 * extensões com a capability `readReceipts` (Bridge v1.4).
 */
export function ReadReceiptsSettings() {
  const { t } = useI18n();
  const sendReadReceipts = useReadReceiptsSettings((s) => s.sendReadReceipts);
  const setSendReadReceipts = useReadReceiptsSettings((s) => s.setSendReadReceipts);

  return (
    <SettingsRow
      settingId="setting-read-receipts"
      title={t("settings.readReceiptsLabel")}
      description={t("settings.readReceiptsDesc")}
      trailing={
        <Switch
          checked={sendReadReceipts}
          onCheckedChange={setSendReadReceipts}
          aria-label={t("settings.readReceiptsLabel")}
        />
      }
    />
  );
}
