import type { CSSProperties } from "react";
import { cn } from "../../lib/cn";
import { providerIconSrc } from "../../lib/extensions/icons";
import { alphanumericWords, initialsFromName } from "../../lib/initials";
import type { PersonAvatarView } from "../../lib/people";
import { PLATFORMS, type SpaceRef, type Conversation } from "../../lib/providers/types";
import { useAppStore } from "../../lib/store";
import { Avatar, type AvatarSize } from "../ui/Avatar";
import { ProviderIcon } from "../ui/ProviderIcon";

/**
 * Avatares com o badge da plataforma: o da conversa (uma conversa = um badge)
 * e o da pessoa (avatar escolhido + um badge por plataforma distinta das
 * conversas ligadas). Partilhados pela sidebar, pelo header, pelo seletor de
 * conversas da pessoa e pelo painel de detalhes.
 */

export type PlatformBadgeSource = Pick<Conversation, "providerId" | "platformId" | "platformName">;

type ConversationAvatarSource = Pick<
  Conversation,
  "providerId" | "platformId" | "platformName" | "initials" | "tone" | "avatarUrl"
>;

const PLATFORM_GLYPH: Record<string, string> = {
  whatsapp: "W",
  signal: "S",
  instagram: "I",
  messenger: "M",
  slack: "SL",
  strawberry: "ST",
  custom: "C",
};

/** Hex espelhado dos tokens `--platform-*` (usado só para calcular o contraste do glifo). */
const PLATFORM_HEX: Record<string, string> = {
  whatsapp: "#25D366",
  slack: "#E01E5A",
  instagram: "#E1306C",
  messenger: "#0064D1",
  signal: "#3A76F0",
  strawberry: "#FF2D55",
  custom: "#FF2D55",
};

export function platformColor(id: string) {
  return PLATFORMS[id]?.color ?? "#FF2D55";
}

/** Luminância relativa (WCAG) de um hex #RRGGBB. */
function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0;
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Tinta do glifo: ink plum em fundos claros (ex.: WhatsApp, Instagram), branco nos escuros. */
export function platformGlyphInk(id: string) {
  const hex = PLATFORM_HEX[id] ?? "#FF2D55";
  return relativeLuminance(hex) > 0.3 ? "#2B0F18" : "#FFFFFF";
}

export function platformGlyph(id: string, name: string) {
  return PLATFORM_GLYPH[id] ?? (name.slice(0, 2).toUpperCase() || "?");
}

/**
 * Badge de plataforma (14px por omissão): ícone real do provider quando a
 * extensão o tem; senão o glifo (W / S / I / M / SL…) na cor da
 * plataforma. Decorativo: a plataforma está sempre acessível como texto.
 */
export function PlatformBadge({
  conversation,
  size = 14,
  className,
  style,
}: {
  conversation: PlatformBadgeSource;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const extensions = useAppStore((s) => s.extensions);
  const iconSrc = providerIconSrc(conversation.providerId, conversation.platformId, extensions);
  if (iconSrc) {
    return (
      <ProviderIcon
        providerId={conversation.providerId}
        platformId={conversation.platformId}
        platformName={conversation.platformName}
        platformColor={platformColor(conversation.platformId)}
        size={size}
        rounded="soft"
        background="white"
        className={className}
        style={style}
      />
    );
  }
  const glyph = platformGlyph(conversation.platformId, conversation.platformName);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-mono font-bold uppercase leading-none tracking-[-0.02em]",
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: glyph.length > 1 ? size * 0.44 : size * 0.52,
        backgroundColor: platformColor(conversation.platformId),
        color: platformGlyphInk(conversation.platformId),
        ...style,
      }}
    >
      {glyph}
    </span>
  );
}

/**
 * Avatar de uma conversa com o glifo da plataforma no canto inferior direito.
 * `ringClassName` é a cor do anel do badge: o fundo onde o avatar vive
 * (`border-sidebar` na sidebar, `border-panel` no painel/menus).
 */
export function ConversationAvatar({
  conversation,
  size = "row",
  badgeSize = 14,
  ringClassName = "border-panel",
  badgeClassName,
  className,
  showPlatformBadge = true,
}: {
  conversation: ConversationAvatarSource;
  size?: AvatarSize;
  badgeSize?: number;
  ringClassName?: string;
  badgeClassName?: string;
  className?: string;
  /** Nas informações (drawer) o avatar principal não leva identificador de plataforma. */
  showPlatformBadge?: boolean;
}) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar
        initials={conversation.initials}
        size={size}
        tone={conversation.tone}
        src={conversation.avatarUrl}
      />
      {showPlatformBadge && (
        <PlatformBadge
          conversation={conversation}
          size={badgeSize}
          className={cn("absolute -bottom-px -right-px border-[1.6px]", ringClassName, badgeClassName)}
        />
      )}
    </span>
  );
}

const AVATAR_PX: Record<AvatarSize, number> = {
  xs: 24,
  sm: 28,
  row: 32,
  md: 36,
  lg: 40,
  header: 44,
  xl: 56,
  "2xl": 80,
};

function spaceInitials(title: string): string {
  const words = alphanumericWords(title);
  if (words.length >= 2) {
    const first = Array.from(words[0])[0] ?? "";
    const second = Array.from(words[1])[0] ?? "";
    return `${first}${second}`.toUpperCase();
  }
  if (words.length === 1) return Array.from(words[0]).slice(0, 2).join("").toUpperCase();
  return initialsFromName(title);
}

/**
 * Avatar da comunidade: foto da comunidade quando existe; senão mosaico 2×2
 * com os avatares dos primeiros subgrupos (azulejos vazios quando faltam).
 * Um só badge de plataforma (todos partilham a mesma).
 */
export function SpaceMosaicAvatar({
  groups,
  space,
  size = "row",
  badgeSize = 14,
  ringClassName = "border-panel",
  className,
  showPlatformBadge = true,
}: {
  groups: readonly Conversation[];
  space?: SpaceRef;
  size?: AvatarSize;
  badgeSize?: number;
  ringClassName?: string;
  className?: string;
  showPlatformBadge?: boolean;
}) {
  const source = groups[0];
  const px = AVATAR_PX[size];
  const badge = showPlatformBadge && source && (
    <PlatformBadge
      conversation={source}
      size={badgeSize}
      className={cn("absolute -bottom-px -right-px border-[1.6px]", ringClassName)}
    />
  );
  if (space?.avatarUrl) {
    return (
      <span className={cn("relative inline-flex shrink-0", className)}>
        <Avatar initials={spaceInitials(space.title)} size={size} src={space.avatarUrl} />
        {badge}
      </span>
    );
  }
  if (groups.length === 1) {
    return (
      <span className={cn("relative inline-flex shrink-0", className)}>
        <Avatar
          initials={groups[0].initials}
          size={size}
          tone={groups[0].tone}
          src={groups[0].avatarUrl}
        />
        {badge}
      </span>
    );
  }
  const tiles = groups.slice(0, 4);
  const empty = Math.max(0, 4 - tiles.length);
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <span
        aria-hidden
        className="grid grid-cols-2 gap-px overflow-hidden rounded-full bg-line"
        style={{ width: px, height: px }}
      >
        {tiles.map((g) => (
          <Avatar
            key={g.id}
            initials={g.initials}
            size="xs"
            tone={g.tone}
            src={g.avatarUrl}
            className="size-full min-w-0"
            style={{ width: "100%", height: "100%", borderRadius: 0, fontSize: Math.max(6, px * 0.16) }}
          />
        ))}
        {Array.from({ length: empty }).map((_, i) => (
          <span key={`empty-${i}`} className="size-full bg-inset" />
        ))}
      </span>
      {badge}
    </span>
  );
}

/** Avatar da pessoa + um badge por plataforma distinta (até `maxBadges`, por omissão 3, em diagonal). */
export function PersonAvatar({
  avatar,
  platforms,
  size = "row",
  badgeSize = 14,
  maxBadges = 3,
  ringClassName = "border-panel",
  className,
  showBadges = true,
}: {
  avatar: PersonAvatarView;
  platforms: readonly Conversation[];
  size?: AvatarSize;
  badgeSize?: number;
  /** Limite de badges visíveis; na sidebar mostra só o primeiro no canto inferior direito. */
  maxBadges?: number;
  ringClassName?: string;
  className?: string;
  /** Nas informações (drawer) o avatar principal não leva identificadores de plataforma. */
  showBadges?: boolean;
}) {
  const badges = showBadges ? platforms.slice(0, maxBadges) : [];
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar initials={avatar.initials} size={size} tone={avatar.tone} src={avatar.src} />
      {badges.map((c, index) => (
        <PlatformBadge
          key={c.platformId}
          conversation={c}
          size={badgeSize}
          className={cn("absolute border-[1.6px]", ringClassName)}
          style={{ right: index * (badgeSize - 6), bottom: index * (badgeSize - 6) }}
        />
      ))}
    </span>
  );
}
