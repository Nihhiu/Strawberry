import { Play } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import {
  CUSTOM_SOUNDS,
  CUSTOM_SOUND_NAMES,
  previewCustomSound,
  useNotificationsStore,
  type NotificationSound,
} from "../../lib/notifications";
import { IconButton } from "../ui/Button";
import {
  Dropdown,
  DropdownContent,
  DropdownLabel,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownSeparator,
  DropdownTrigger,
} from "../ui/Dropdown";

/** Seletor de som + botão de teste — partilhado entre onboarding e Settings. */
export function NotificationSoundControls({ className }: { className?: string }) {
  const { t } = useI18n();
  const sound = useNotificationsStore((s) => s.sound);
  const setSound = useNotificationsStore((s) => s.setSound);
  const customN = sound.startsWith("strawberry-") ? Number(sound.slice(-1)) : null;
  const soundLabel =
    customN !== null
      ? CUSTOM_SOUND_NAMES[customN]
      : sound === "none"
        ? t("settings.notifSoundNone")
        : t("settings.notifSoundSystem");

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Dropdown>
        <DropdownTrigger aria-label={t("settings.notifSound")} className="min-w-0 flex-1">
          <span className="truncate">{soundLabel}</span>
        </DropdownTrigger>
        <DropdownContent aria-label={t("settings.notifSound")}>
          <DropdownRadioGroup
            value={sound}
            onValueChange={(value) => setSound(value as NotificationSound)}
          >
            <DropdownRadioItem value="none">{t("settings.notifSoundNone")}</DropdownRadioItem>
            <DropdownRadioItem value="system">{t("settings.notifSoundSystem")}</DropdownRadioItem>
            <DropdownSeparator />
            <DropdownLabel>{t("settings.notifSoundStrawberry")}</DropdownLabel>
            {CUSTOM_SOUNDS.map((n) => (
              <DropdownRadioItem key={n} value={`strawberry-${n}`}>
                {CUSTOM_SOUND_NAMES[n]}
              </DropdownRadioItem>
            ))}
          </DropdownRadioGroup>
        </DropdownContent>
      </Dropdown>
      <IconButton
        variant="panel"
        aria-label={t("settings.notifPlay", { name: soundLabel })}
        tooltip={customN !== null ? t("settings.notifPlay", { name: soundLabel }) : undefined}
        disabled={customN === null}
        onClick={() => {
          if (customN !== null) previewCustomSound(customN);
        }}
        className="size-[42px] rounded-xl [&_svg]:size-3.5"
      >
        <Play aria-hidden />
      </IconButton>
    </div>
  );
}
