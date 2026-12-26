import {
  UNDO_SEND_OPTIONS,
  useComposerSettings,
  type UndoSendSeconds,
} from "../../lib/composerSettings";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import { Dropdown, DropdownContent, DropdownRadioGroup, DropdownRadioItem, DropdownTrigger } from "../ui/Dropdown";
import { Switch } from "../ui/Switch";
import { SettingsRow } from "./SettingsLayout";

const DELAY_OPTIONS: readonly {
  id: UndoSendSeconds;
  label: TranslationKey;
}[] = [
  { id: 0, label: "settings.sendDelayImmediate" },
  { id: 5, label: "settings.sendDelay5" },
  { id: 10, label: "settings.sendDelay10" },
  { id: 20, label: "settings.sendDelay20" },
];

/**
 * Settings → Funcionalidades → Envio: atraso de envio (dropdown) e
 * "Juntar envio" opcional.
 */
export function SendDelaySettings() {
  const { t } = useI18n();
  const undoSendSeconds = useComposerSettings((s) => s.undoSendSeconds);
  const setUndoSendSeconds = useComposerSettings((s) => s.setUndoSendSeconds);
  const joinShortMessages = useComposerSettings((s) => s.joinShortMessages);
  const setJoinShortMessages = useComposerSettings((s) => s.setJoinShortMessages);

  const options = DELAY_OPTIONS.filter((item) => UNDO_SEND_OPTIONS.includes(item.id));
  const currentLabel =
    options.find((item) => item.id === undoSendSeconds)?.label ?? options[0].label;

  return (
    <div data-setting-id="setting-send-delay" className="scroll-mt-4">
      <div data-setting-id="setting-undo-send" className="scroll-mt-4">
        <p className="text-[13px] font-semibold text-ink">{t("settings.sendDelayLabel")}</p>
        <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
          {t("settings.sendDelayDesc")}
        </p>
        <div className="mt-2.5 max-w-[240px]">
          <Dropdown>
            <DropdownTrigger className="w-full" aria-label={t("settings.sendDelayLabel")}>
              <span className="truncate">{t(currentLabel)}</span>
            </DropdownTrigger>
            <DropdownContent aria-label={t("settings.sendDelayLabel")}>
              <DropdownRadioGroup
                value={String(undoSendSeconds)}
                onValueChange={(value) => setUndoSendSeconds(Number(value) as UndoSendSeconds)}
              >
                {options.map((item) => (
                  <DropdownRadioItem key={item.id} value={String(item.id)}>
                    {t(item.label)}
                  </DropdownRadioItem>
                ))}
              </DropdownRadioGroup>
            </DropdownContent>
          </Dropdown>
        </div>
      </div>

      <SettingsRow
        settingId="setting-join-send"
        title={t("settings.joinSendLabel")}
        description={t("settings.joinSendDesc")}
        trailing={
          <Switch
            checked={joinShortMessages}
            onCheckedChange={setJoinShortMessages}
            aria-label={t("settings.joinSendLabel")}
          />
        }
      />
    </div>
  );
}
