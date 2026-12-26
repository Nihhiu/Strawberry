import { providerIconSrc } from "../../lib/extensions/icons";
import { useAppStore } from "../../lib/store";
import { ExtensionIcon, type ExtensionIconProps } from "./ExtensionIcon";

export interface ProviderIconProps extends Omit<ExtensionIconProps, "manifest"> {
  providerId?: string;
  platformId?: string;
  platformName?: string;
  /** Cor usada se o provedor não tiver logótipo e cair nas iniciais. */
  platformColor?: string;
}

/** Ícone do provedor de uma conversa, com o mesmo acabamento dos ícones de Account. */
export function ProviderIcon({
  providerId,
  platformId,
  platformName = "?",
  platformColor = "#FF2D55",
  ...props
}: ProviderIconProps) {
  const extensions = useAppStore((s) => s.extensions);
  return (
    <ExtensionIcon
      manifest={{
        id: providerId ?? `com.strawberry.${platformId ?? ""}`,
        platform: { name: platformName, color: platformColor },
      }}
      src={providerIconSrc(providerId, platformId, extensions)}
      {...props}
    />
  );
}
