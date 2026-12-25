import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import type { ThemeMode } from "../../lib/theme";

/** Linha vertical Aurora que separa a barra lateral da área de trabalho. */
export const AURORA_DIVIDER =
  "linear-gradient(to bottom, var(--accent-berry), var(--accent-rose) 45%, var(--accent-pink) 78%, var(--accent-peach))";

/** Cores reais da app: a sidebar é ameixa escura em ambos os temas. */
export const MINI = {
  sidebarLight: "#1a1418",
  sidebarDark: "#110c0f",
  canvasLight: "#fbf7f4",
  canvasDark: "#171214",
  panelLight: "#ffffff",
  panelDark: "#231b20",
} as const;

/** Moldura Aurora partilhada: gradiente de 2,5 px à volta de uma janela pequena. */
export function AuroraFrame({
  children,
  active = false,
  className,
}: {
  children: ReactNode;
  active?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "aurora-wash rounded-[12px] p-[2.5px] shadow-[0_2px_10px_color-mix(in_srgb,var(--accent-berry)_20%,transparent)] transition-shadow duration-150",
        active && "ring-2 ring-berry ring-offset-2 ring-offset-panel",
        className,
      )}
    >
      <div className="h-full w-full overflow-hidden rounded-[9px] ring-1 ring-black/[0.08]">
        {children}
      </div>
    </div>
  );
}

/** Janela completa de um tema: rail ameixa escuro + linha Aurora + canvas. */
export function AppearancePane({ variant }: { variant: "light" | "dark" }) {
  const light = variant === "light";
  return (
    <div
      className="flex h-full w-full"
      style={{ backgroundColor: light ? MINI.canvasLight : MINI.canvasDark }}
    >
      <div
        className="w-[22%] shrink-0"
        style={{ backgroundColor: light ? MINI.sidebarLight : MINI.sidebarDark }}
      />
      <div
        className={cn("w-[2px] shrink-0", light ? "opacity-90" : "opacity-55")}
        style={{ backgroundImage: AURORA_DIVIDER }}
      />
      <div className="min-w-0 flex-1" />
    </div>
  );
}

/** Miniatura de Light / Dark / System, no estilo da referência. */
export function ThemeThumbnail({
  mode,
  active = false,
}: {
  mode: ThemeMode;
  active?: boolean;
}) {
  return (
    <AuroraFrame active={active} className="h-[62px] w-full max-w-[112px] min-w-0">
      {mode === "system" ? (
        <div className="flex h-full w-full" style={{ backgroundColor: MINI.canvasDark }}>
          <div className="w-[22%] shrink-0" style={{ backgroundColor: MINI.sidebarLight }} />
          <div
            className="w-[2px] shrink-0 opacity-90"
            style={{ backgroundImage: AURORA_DIVIDER }}
          />
          <div className="w-[28%] shrink-0" style={{ backgroundColor: MINI.canvasLight }} />
          <div className="min-w-0 flex-1" />
        </div>
      ) : (
        <AppearancePane variant={mode} />
      )}
    </AuroraFrame>
  );
}
