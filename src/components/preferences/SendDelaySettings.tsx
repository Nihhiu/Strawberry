import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import {
  UNDO_SEND_OPTIONS,
  useComposerSettings,
  type UndoSendSeconds,
} from "../../lib/composerSettings";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import { Switch } from "../ui/Switch";

const UNDO_OPTIONS: readonly {
  id: UndoSendSeconds;
  label: TranslationKey;
  desc: TranslationKey;
}[] = [
  {
    id: 0,
    label: "settings.undoSendImmediate",
    desc: "settings.undoSendImmediateDesc",
  },
  {
    id: 5,
    label: "settings.undoSend5",
    desc: "settings.undoSend5Desc",
  },
  {
    id: 10,
    label: "settings.undoSend10",
    desc: "settings.undoSend10Desc",
  },
  {
    id: 20,
    label: "settings.undoSend20",
    desc: "settings.undoSend20Desc",
  },
];

/**
 * Settings → Funcionalidades → Envio: janela de "Anular envio" (0/5/10/20 s)
 * e "Juntar envio" opcional (off por omissão).
 */
export function SendDelaySettings() {
  const { t } = useI18n();
  const undoSendSeconds = useComposerSettings((s) => s.undoSendSeconds);
  const setUndoSendSeconds = useComposerSettings((s) => s.setUndoSendSeconds);
  const joinShortMessages = useComposerSettings((s) => s.joinShortMessages);
  const setJoinShortMessages = useComposerSettings((s) => s.setJoinShortMessages);

  return (
    <div data-setting-id="setting-send-delay" className="scroll-mt-4 border-t border-line py-4">
      <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-secondary">
        {t("settings.sendSection")}
      </p>

      <div data-setting-id="setting-undo-send" className="mt-2.5 scroll-mt-4">
        <p className="text-[13px] font-semibold text-ink">{t("settings.undoSendLabel")}</p>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-secondary">
          {t("settings.undoSendDesc")}
        </p>
        <fieldset className="mt-2.5 min-w-0">
          <legend className="sr-only">{t("settings.undoSendLabel")}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {UNDO_OPTIONS.filter((item) => UNDO_SEND_OPTIONS.includes(item.id)).map((item) => {
              const active = undoSendSeconds === item.id;
              return (
                <label
                  key={item.id}
                  className={cn(
                    "relative flex cursor-pointer items-start gap-2.5 rounded-[14px] border px-3 py-2.5 transition-all duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-berry/50",
                    active
                      ? "border-berry/45 bg-berry/[0.06] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
                      : "border-line bg-panel hover:border-line-soft hover:bg-inset/60",
                  )}
                >
                  <input
                    type="radio"
                    name="undo-send-seconds"
                    value={item.id}
                    checked={active}
                    onChange={() => setUndoSendSeconds(item.id)}
                    className="sr-only"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1.5">
                      <span className="text-[13px] font-semibold leading-snug text-ink">
                        {t(item.label)}
                      </span>
                      {active && (
                        <Check className="size-4 shrink-0 text-berry" strokeWidth={2.4} aria-hidden />
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-relaxed text-ink-secondary">
                      {t(item.desc)}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <p className="mt-3 text-[11.5px] leading-relaxed text-ink-secondary">
          {t("settings.undoSendHelper")}
        </p>
      </div>

      <div
        data-setting-id="setting-join-send"
        className="mt-4 scroll-mt-4 border-t border-line pt-4"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">{t("settings.joinSendLabel")}</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-secondary">
              {t("settings.joinSendDesc")}
            </p>
          </div>
          <Switch
            checked={joinShortMessages}
            onCheckedChange={setJoinShortMessages}
            aria-label={t("settings.joinSendLabel")}
          />
        </div>
        <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
          {t("settings.joinSendHelper")}
        </p>
      </div>
    </div>
  );
}
