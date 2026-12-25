import { useEffect, useState } from "react";

/**
 * Relógio de baixa frequência para etiquetas relativas ("Hoje, 17:30",
 * "Amanhã, 09:00") e validações de "já passou". Atualiza por omissão a cada
 * 30 s para não fazer re-render a cada segundo.
 */
export function useNow(intervalMs: number = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
