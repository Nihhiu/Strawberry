import { useEffect, useState } from "react";

/**
 * Observa se o elemento está (ou esteve) perto do viewport, para só então
 * ligar a resolução lazy de mídia (`useResolvedMediaUrl(..., { enabled })`).
 * Fica `true` para sempre depois da primeira interseção (não desliga ao fazer
 * scroll para fora). Sem IntersectionObserver, assume visível.
 */
export function useInView<T extends Element>(
  rootMargin = "200px",
): { ref: (node: T | null) => void; inView: boolean } {
  const [node, setNode] = useState<T | null>(null);
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === "undefined",
  );

  useEffect(() => {
    if (inView || !node) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setInView(true);
      },
      { rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, inView, rootMargin]);

  return { ref: setNode, inView };
}
