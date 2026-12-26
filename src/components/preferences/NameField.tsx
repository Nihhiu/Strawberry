import { useId, type KeyboardEvent } from "react";
import { Input } from "../ui/Input";
import { useI18n } from "../../lib/i18n";
import { useProfileStore } from "../../lib/profile";

/** Nome do utilizador: fonte única para onboarding e Settings. */
export function NameField({
  autoFocus,
  onEnter,
  hideHelper = false,
  hideLabel = false,
}: {
  autoFocus?: boolean;
  onEnter?: () => void;
  hideHelper?: boolean;
  hideLabel?: boolean;
}) {
  const { t } = useI18n();
  const name = useProfileStore((s) => s.name);
  const setName = useProfileStore((s) => s.setName);
  const labelId = useId();
  const helperId = useId();

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onEnter?.();
    }
  }

  return (
    <div className="space-y-2">
      <span
        id={labelId}
        className={hideLabel ? "sr-only" : "block text-[13px] font-semibold text-ink"}
      >
        {t("prefs.nameLabel")}
      </span>
      <Input
        autoFocus={autoFocus}
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
        onKeyDown={onKeyDown}
        placeholder={t("prefs.namePlaceholder")}
        aria-labelledby={labelId}
        aria-describedby={hideHelper ? undefined : helperId}
        wrapperClassName="h-12 rounded-[14px] px-4"
      />
      {!hideHelper && (
        <p id={helperId} className="text-[11.5px] leading-relaxed text-ink-muted">
          {t("prefs.nameHelper")}
        </p>
      )}
    </div>
  );
}
