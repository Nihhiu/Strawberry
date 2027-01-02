import { useState, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { sanitizeInitials } from "../../lib/initials";
import { useInView } from "../../lib/media/useInView";
import { useResolvedMediaUrl } from "../../lib/media/useResolvedMediaUrl";

const SIZES = {
  xs: "size-6 text-[8px]",
  sm: "size-7 text-[9px]",
  row: "size-8 text-[9.5px]",
  md: "size-9 text-[10.5px]",
  lg: "size-10 text-[12px]",
  header: "size-11 text-[12.5px]",
  xl: "size-14 text-[15px]",
  "2xl": "size-20 text-[22px]",
} as const;

export type AvatarSize = keyof typeof SIZES;

export interface AvatarProps extends HTMLAttributes<HTMLSpanElement> {
  initials: string;
  size?: AvatarSize;
  online?: boolean;
  platformColor?: string;
  tone?: "peach" | "berry" | "plum" | "mint" | "sky";
  /** Imagem do avatar; se falhar a carregar, volta às iniciais. */
  src?: string;
}

const TONES: Record<NonNullable<AvatarProps["tone"]>, { bg: [string, string]; fg: string }> = {
  peach: { bg: ["#FFE0D2", "var(--avatar-coral)"], fg: "#4A1420" },
  berry: { bg: ["var(--accent-blush)", "var(--accent-pink)"], fg: "#4A1420" },
  plum: { bg: ["#7A3560", "#4A1F2A"], fg: "#FFF2EF" },
  mint: { bg: ["#D6F0E2", "#8FD9B8"], fg: "#14523A" },
  sky: { bg: ["#CFE6FF", "#8CC2FF"], fg: "#172654" },
};

export function Avatar({
  initials,
  size = "md",
  online,
  platformColor,
  tone = "peach",
  src,
  className,
  style,
  ...props
}: AvatarProps) {
  const palette = TONES[tone];
  const { ref: viewRef, inView } = useInView<HTMLSpanElement>();
  const media = useResolvedMediaUrl(src, { enabled: inView });
  const resolvedSrc = media.status === "ready" ? media.src : undefined;
  const [failedSrc, setFailedSrc] = useState<string | undefined>(undefined);
  // Enquanto a URL lazy (`sbmedia://`) resolve — ou se falhar — ficam as
  // iniciais, sem flash de imagem partida.
  const showImg = Boolean(resolvedSrc) && failedSrc !== resolvedSrc;
  // Sem foto, nunca mostrar caracteres especiais vindos do provider
  // («(A» → «A»); só ficam se não houver nenhuma letra/dígito.
  const displayInitials = sanitizeInitials(initials);
  return (
    <span className={cn("relative inline-flex shrink-0", className)} {...props}>
      <span
        ref={viewRef}
        aria-hidden
        className={cn(
          "relative inline-flex items-center justify-center overflow-hidden rounded-full font-mono font-bold tracking-[0.06em] ring-1 ring-black/5",
          SIZES[size],
        )}
        style={{
          backgroundImage: `linear-gradient(135deg, ${palette.bg[0]} 0%, ${palette.bg[1]} 100%)`,
          color: palette.fg,
          ...style,
        }}
      >
        {showImg ? (
          <img
            src={resolvedSrc}
            alt=""
            className="absolute inset-0 size-full object-cover"
            onError={() => setFailedSrc(resolvedSrc)}
          />
        ) : (
          displayInitials
        )}
      </span>
      {platformColor && (
        <span
          aria-hidden
          className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-panel"
          style={{ backgroundColor: platformColor }}
        />
      )}
      {/* Online fica por cima do badge de plataforma: presença vence o dot decorativo. */}
      {online && (
        <span
          aria-label="Online"
          className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-panel bg-success"
        />
      )}
    </span>
  );
}

/**
 * Botão que envolve um avatar (ou avatar + badges) para o abrir como foto
 * no lightbox. Só deve ser usado quando há imagem real para mostrar:
 * sem foto, o avatar fica estático com as iniciais. O clique não se
 * propaga para a linha/botão que o contém.
 */
export function AvatarPhotoButton({
  label,
  onOpen,
  className,
  children,
}: {
  /** `aria-label`/`title`: «Ver a foto de …». */
  label: string;
  onOpen: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      className={cn(
        "focus-aura relative inline-flex shrink-0 cursor-zoom-in rounded-full",
        className,
      )}
    >
      {children}
    </button>
  );
}
