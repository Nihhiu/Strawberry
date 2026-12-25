import { useMemo } from "react";
import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { BUILTIN_MANIFESTS } from "../../lib/extensions/manifest";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import { useAppStore } from "../../lib/store";
import { ExtensionIcon } from "../ui/ExtensionIcon";

const DESCRIPTION_KEYS: Record<string, TranslationKey> = {
  "com.strawberry.whatsapp": "onboarding.ext.whatsappDesc",
  "com.strawberry.signal": "onboarding.ext.signalDesc",
  "com.strawberry.instagram": "onboarding.ext.instagramDesc",
  "com.strawberry.messenger": "onboarding.ext.messengerDesc",
};

/**
 * Passo das extensões: escolher que extensões base instalar. As que já estão
 * instaladas (das definições ou de uma passagem anterior) ficam assinaladas
 * e não podem ser desmarcadas aqui — remover só nas definições.
 */
export function ExtensionsStep({
  selectedIds,
  onToggle,
}: {
  selectedIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  const { t } = useI18n();
  const extensions = useAppStore((s) => s.extensions);
  const installedIds = useMemo(() => new Set(extensions.map((e) => e.manifest.id)), [extensions]);

  return (
    <div
      role="group"
      aria-label={t("onboarding.step3Title")}
      className="grid gap-2.5 sm:grid-cols-2"
    >
      {BUILTIN_MANIFESTS.map((manifest) => {
        const installed = installedIds.has(manifest.id);
        const selected = installed || selectedIds.has(manifest.id);
        const descriptionKey = DESCRIPTION_KEYS[manifest.id];
        const description = descriptionKey
          ? t(descriptionKey)
          : (manifest.description ?? "");

        return (
          <button
            key={manifest.id}
            type="button"
            role="checkbox"
            aria-checked={selected}
            disabled={installed}
            onClick={() => onToggle(manifest.id)}
            className={cn(
              "focus-aura flex items-start gap-3 rounded-[16px] border p-3.5 text-left transition-[background-color,border-color] duration-150",
              selected
                ? "border-berry/45 bg-berry/[0.05]"
                : "border-line bg-panel hover:border-line-soft hover:bg-inset/50",
              installed && "cursor-default",
            )}
          >
            <ExtensionIcon manifest={manifest} size={36} rounded="soft" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="truncate text-[13px] font-semibold text-ink">
                  {manifest.platform.name}
                </span>
                {installed && (
                  <span className="text-[10.5px] font-medium text-ink-muted">
                    {t("onboarding.installed")}
                  </span>
                )}
              </span>
              <span className="mt-1 block text-[11.5px] leading-snug text-ink-muted">
                {description}
              </span>
            </span>
            <span
              aria-hidden
              className={cn(
                "mt-0.5 inline-flex size-[18px] shrink-0 items-center justify-center rounded-[6px] border transition-colors",
                selected
                  ? "border-berry bg-berry text-ink-on-accent"
                  : "border-line bg-panel text-transparent",
              )}
            >
              <Check className="size-3" strokeWidth={3} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
