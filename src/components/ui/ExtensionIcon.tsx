import type { CSSProperties } from "react";
import { cn } from "../../lib/cn";
import { extensionIconSrc, extensionInitials } from "../../lib/extensions/icons";

export interface ExtensionIconProps {
  manifest: {
    id: string;
    platform: {
      name: string;
      color: string;
      icon?: string;
    };
  };
  /** URL do logótipo; por omissão é resolvida a partir do manifesto. */
  src?: string;
  size?: number;
  className?: string;
  rounded?: "full" | "soft";
  /** Fundo do logótipo: branco (default), cor da plataforma ou nenhum. */
  background?: "white" | "platform" | "none";
  style?: CSSProperties;
}

/** Raio proporcional dos cantos suaves (10px a partir de ~30px, como em Account). */
function softRadius(size: number) {
  return Math.min(10, Math.round(size * 0.34));
}

/** Luminância relativa WCAG de uma cor hex; undefined para cores não-hex. */
function hexLuminance(hex: string): number | undefined {
  const raw = hex.trim().replace(/^#/, "");
  const expanded =
    raw.length === 3
      ? raw
          .split("")
          .map((char) => char + char)
          .join("")
      : raw;
  if (!/^[0-9a-f]{6}$/i.test(expanded)) return undefined;

  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(expanded.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Tinta das iniciais: branco, ou escuro quando o fundo claro não dá contraste suficiente. */
function initialsInkColor(background: string): string {
  const luminance = hexLuminance(background);
  if (luminance === undefined) return "#FFFFFF";
  const contrastWithWhite = 1.05 / (luminance + 0.05);
  return contrastWithWhite < 3 ? "#101418" : "#FFFFFF";
}

/**
 * Ícone de uma extensão: logotipo real quando disponível, senão um
 * quadrado/círculo na cor da plataforma com as iniciais.
 */
export function ExtensionIcon({
  manifest,
  src: explicitSrc,
  size = 32,
  className,
  rounded = "full",
  background = "white",
  style,
}: ExtensionIconProps) {
  const src = explicitSrc ?? extensionIconSrc(manifest);
  const shape = rounded === "full" ? "rounded-full" : undefined;
  const radiusStyle = rounded === "soft" ? { borderRadius: softRadius(size) } : undefined;

  if (src) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex shrink-0 select-none items-center justify-center overflow-hidden",
          shape,
          background === "white" && "bg-white",
          className,
        )}
        style={{
          width: size,
          height: size,
          ...(background === "platform" ? { backgroundColor: manifest.platform.color } : {}),
          ...radiusStyle,
          ...style,
        }}
      >
        <img
          src={src}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="block size-full object-contain object-center"
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center overflow-hidden font-semibold leading-none",
        shape,
        className,
      )}
      style={{
        width: size,
        height: size,
        ...radiusStyle,
        backgroundColor: manifest.platform.color,
        color: initialsInkColor(manifest.platform.color),
        fontSize: Math.max(10, Math.round(size * 0.38)),
        ...style,
      }}
    >
      {extensionInitials(manifest.platform.name)}
    </span>
  );
}
