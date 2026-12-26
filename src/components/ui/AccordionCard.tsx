import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

/**
 * Cartão de acordião partilhado pelas definições (Contas, Extensões) e secções
 * aninhadas. A abertura/fecho anima altura + opacidade como os passos do
 * welcome, com as mesmas curvas do dropdown (expo-out a abrir, ease-in a
 * fechar) e o chevro a rodar em sincronia. Respeita `prefers-reduced-motion`.
 */

const EASE_OPEN: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_CLOSE: [number, number, number, number] = [0.4, 0, 1, 1];

/** Chevro com a mesma temporização do `DropdownTrigger`. */
export function AccordionChevron({
  open,
  className,
}: {
  open: boolean;
  className?: string;
}) {
  return (
    <ChevronDown
      data-state={open ? "open" : "closed"}
      className={cn(
        "size-4 shrink-0 transition-transform duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] data-[state=open]:rotate-180 data-[state=closed]:duration-150 data-[state=closed]:ease-[cubic-bezier(0.4,0,1,1)]",
        className,
      )}
      strokeWidth={2}
      aria-hidden
    />
  );
}

/** Região colapsável animada (`height: 0 ↔ auto` + fade), usada pelo cartão e
 *  por secções aninhadas. O conteúdo é desmontado após o fecho, pelo que
 *  controlos internos nunca ficam focáveis enquanto ocultos. */
export function AccordionCollapse({
  open,
  children,
  className,
  contentClassName,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="accordion-content"
          initial={reduced ? false : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={
            reduced
              ? { opacity: 0, transition: { duration: 0 } }
              : {
                  height: 0,
                  opacity: 0,
                  transition: {
                    height: { duration: 0.15, ease: EASE_CLOSE },
                    opacity: { duration: 0.09, ease: "easeIn" },
                  },
                }
          }
          transition={
            reduced
              ? { duration: 0 }
              : {
                  height: { duration: 0.24, ease: EASE_OPEN },
                  opacity: { duration: 0.18, ease: "easeOut", delay: 0.02 },
                }
          }
          className={cn("overflow-hidden", className)}
        >
          <div className={contentClassName}>{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export type AccordionCardProps = {
  /** Conteúdo à esquerda do cabeçalho (ícone + título/subtítulo com `min-w-0 flex-1`). */
  header: ReactNode;
  /** Controlos antes do chevro de detalhes (estado, Switch, contagem…). */
  actions?: ReactNode;
  /** Controlos depois do chevro de detalhes (ex.: remover). */
  trailing?: ReactNode;
  /** Aviso a toda a largura entre o cabeçalho e o conteúdo colapsável. */
  banner?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  toggleAriaLabel: string;
  toggleTitle?: string;
  settingId?: string;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  children: ReactNode;
};

export function AccordionCard({
  header,
  actions,
  trailing,
  banner,
  open,
  onOpenChange,
  toggleAriaLabel,
  toggleTitle,
  settingId,
  className,
  headerClassName,
  bodyClassName,
  children,
}: AccordionCardProps) {
  return (
    <article
      data-setting-id={settingId}
      className={cn(
        "scroll-mt-4 overflow-hidden rounded-[14px] border border-line-soft bg-panel shadow-card transition-colors",
        className,
      )}
    >
      <div className={cn("flex min-h-14 items-center gap-2.5 px-3", headerClassName)}>
        {header}
        {actions}
        <button
          type="button"
          aria-expanded={open}
          aria-label={toggleAriaLabel}
          title={toggleTitle}
          className="focus-aura inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
          onClick={() => onOpenChange(!open)}
        >
          <AccordionChevron open={open} />
        </button>
        {trailing}
      </div>

      {banner}

      <AccordionCollapse open={open}>
        <div className={cn("space-y-2.5 border-t border-line-soft px-3 py-3", bodyClassName)}>
          {children}
        </div>
      </AccordionCollapse>
    </article>
  );
}

/** Secção aninhada dentro de um `AccordionCard` (ex.: "Avançado"). */
export function AccordionSection({
  open,
  onOpenChange,
  label,
  className,
  contentClassName,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: ReactNode;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="focus-aura flex w-full items-center justify-between gap-2 rounded-[8px] px-1 py-1 text-left font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted transition-colors hover:text-ink-secondary"
      >
        {label}
        <AccordionChevron open={open} className="size-3.5" />
      </button>
      <AccordionCollapse open={open} contentClassName={contentClassName}>
        {children}
      </AccordionCollapse>
    </div>
  );
}
