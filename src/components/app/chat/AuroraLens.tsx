import { auroraLensMode } from "../../../lib/auroraLens";
import { cn } from "../../../lib/cn";

/**
 * Phase 2 — Aurora Lens. Camada refrativa transitória e feather-masked (true
 * backdrop refraction via #sg-liquid em Chromium/WebView2; gradiente + blur
 * limpos no fallback). Vive sempre ATRÁS da bubble, nunca à volta do texto,
 * e só é montada durante o gesto de envio (no edit commit usa-se só o bloom
 * suave para não empilhar anéis com o outline).
 */
export function AuroraLens({ reduceMotion }: { reduceMotion: boolean }) {
  const mode = auroraLensMode(reduceMotion);
  if (mode === "off") return null;
  return (
    <span
      aria-hidden="true"
      data-mode={mode}
      className={cn(
        "aurora-lens pointer-events-none absolute inset-0 rounded-[inherit]",
        mode === "refract" && "aurora-lens--refract",
        mode === "fallback" && "aurora-lens--fallback",
      )}
    />
  );
}

/** Bloom local + (opcionalmente) Aurora Lens, ambos atrás da bubble. */
export function AuroraBurst({
  kind,
  lens,
  reduceMotion,
}: {
  kind: "send" | "edit";
  lens: boolean;
  reduceMotion: boolean;
}) {
  if (reduceMotion) return null;
  return (
    <span
      aria-hidden="true"
      data-kind={kind}
      className="aurora-burst pointer-events-none absolute"
    >
      <span className="aurora-bloom" />
      {lens && <AuroraLens reduceMotion={reduceMotion} />}
    </span>
  );
}
