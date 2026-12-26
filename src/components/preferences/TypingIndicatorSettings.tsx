import { useI18n } from "../../lib/i18n";
import { useAppStore } from "../../lib/store";
import { useTypingSettings } from "../../lib/typingSettings";
import { Switch } from "../ui/Switch";
import { SettingsRow } from "./SettingsLayout";

/**
 * Settings → Funcionalidades → Mensagens → indicador de escrita: só se aplica
 * a extensões com a capability `typing`.
 */
export function TypingIndicatorSettings() {
  const { t } = useI18n();
  const sendTypingIndicator = useTypingSettings((s) => s.sendTypingIndicator);
  const setSendTypingIndicator = useTypingSettings((s) => s.setSendTypingIndicator);

  return (
    <SettingsRow
      settingId="setting-typing-indicator"
      title={t("settings.sendTypingLabel")}
      description={t("settings.sendTypingDesc")}
      trailing={
        <Switch
          checked={sendTypingIndicator}
          onCheckedChange={(value) => {
            setSendTypingIndicator(value);
            if (!value) {
              const selectedId = useAppStore.getState().selectedId;
              if (selectedId) useAppStore.getState().stopLocalTyping(selectedId);
            }
          }}
          aria-label={t("settings.sendTypingLabel")}
        />
      }
    />
  );
}
