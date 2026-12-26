import { usePerformanceSettings } from "../../lib/performanceSettings";

/**
 * Diffuse coloured vapour behind a `.focus-gradient` host (Input, composer).
 * Seven soft blobs anchored around the host perimeter; while the host is
 * typing (`data-typing="true"`, set by useTypingGlow) each blob rises/falls,
 * drifts and breathes on its own duration/delay/keyframes — irregular local
 * oscillation, never an orbit around the box. Purely decorative.
 */
export function FocusVapor() {
  const disabled = usePerformanceSettings((s) => s.disableTypingGlow);
  if (disabled) return null;

  return (
    <span className="focus-vapor" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}
